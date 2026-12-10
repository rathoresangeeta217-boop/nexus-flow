import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Trash2,
  Copy,
  Image as ImageIcon,
  Check,
  RefreshCw,
} from 'lucide-react';
import { Product, updateProductData, deleteProductsBulk } from '../lib/products';
import { getProductFile, saveProductFile, saveProductImages } from '../lib/fileStorage';
import { enhanceProductImageHD, getImageDimensions } from '../lib/imageEnhancer';
import {
  computeImageFingerprint,
  areImageFingerprintsDuplicate,
  ImageFingerprint,
} from '../lib/imageHash';

interface CategoryQualityModalProps {
  isOpen: boolean;
  onClose: () => void;
  categoryLabel: string;
  products: Product[];
  initialTab?: 'enhance' | 'duplicates';
  onProductImageEnhanced?: (docId: string, enhancedDataUrl: string) => void;
}

interface ScannedProductRow {
  product: Product;
  docId: string;
  imageSrc: string;
  width: number;
  height: number;
  isLowRes: boolean;
  selected: boolean;
  status: 'idle' | 'enhancing' | 'done' | 'local_only' | 'error';
  statusNote?: string;
  enhancedPreview?: string;
}

interface DuplicateGroup {
  groupKey: string;
  items: {
    product: Product;
    docId: string;
    imageSrc: string;
    width: number;
    height: number;
  }[];
  keepDocId: string;
}

const getBestLocalImage = async (product: Product): Promise<string> => {
  const docId = product.docId || product.id;
  if (docId) {
    try {
      const local = await getProductFile(docId);
      if (local) return local;
    } catch {}
  }
  return (
    product.productImageData ||
    product.images?.[0] ||
    product.details?.productImageData ||
    product.thumbnailData ||
    product.variants?.find((v) => v?.imageData)?.imageData ||
    ''
  );
};

export function CategoryQualityModal({
  isOpen,
  onClose,
  categoryLabel,
  products,
  initialTab = 'enhance',
  onProductImageEnhanced,
}: CategoryQualityModalProps) {
  const [activeTab, setActiveTab] = useState<'enhance' | 'duplicates'>(initialTab);
  const [scanning, setScanning] = useState(false);
  const [rows, setRows] = useState<ScannedProductRow[]>([]);
  const [duplicateGroups, setDuplicateGroups] = useState<DuplicateGroup[]>([]);
  const [sharpnessPreset, setSharpnessPreset] = useState<'standard' | 'high'>('high');
  const [runningEnhance, setRunningEnhance] = useState(false);
  const [enhanceProgress, setEnhanceProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });
  const [quotaWarning, setQuotaWarning] = useState<string | null>(null);
  const [confirmDeleteDups, setConfirmDeleteDups] = useState(false);
  const [deletingDups, setDeletingDups] = useState(false);
  const [dupResultMsg, setDupResultMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setQuotaWarning(null);
      setConfirmDeleteDups(false);
      setDupResultMsg(null);
    }
  }, [isOpen, initialTab]);

  const scanCategoryProducts = async () => {
    setScanning(true);
    setQuotaWarning(null);
    setDupResultMsg(null);
    setConfirmDeleteDups(false);
    try {
      const validProducts = products.filter(
        (p): p is Product & { docId: string } =>
          Boolean(p?.docId) && p.docId !== 'alfa_workstation_default'
      );

      const scanned: ScannedProductRow[] = [];
      const fpEntries: {
        product: Product;
        docId: string;
        imageSrc: string;
        width: number;
        height: number;
        fp: ImageFingerprint;
      }[] = [];

      for (const p of validProducts) {
        const src = await getBestLocalImage(p);
        const dims = src ? await getImageDimensions(src) : null;
        const w = dims?.width || 0;
        const h = dims?.height || 0;
        const isLowRes = Boolean(src) && (w < 950 || h < 950 || Math.abs(w - h) > Math.max(w, h) * 0.15);

        scanned.push({
          product: p,
          docId: p.docId,
          imageSrc: src,
          width: w,
          height: h,
          isLowRes,
          selected: isLowRes,
          status: 'idle',
        });

        if (src) {
          const fp = await computeImageFingerprint(src);
          if (fp.dHash || fp.exactKey) {
            fpEntries.push({
              product: p,
              docId: p.docId,
              imageSrc: src,
              width: w,
              height: h,
              fp,
            });
          }
        }
      }

      setRows(scanned);

      // Cluster duplicate image groups using perceptual dHash matching
      const visited = new Set<number>();
      const groups: DuplicateGroup[] = [];

      for (let i = 0; i < fpEntries.length; i++) {
        if (visited.has(i)) continue;
        const cluster = [fpEntries[i]];
        visited.add(i);

        for (let j = i + 1; j < fpEntries.length; j++) {
          if (visited.has(j)) continue;
          if (areImageFingerprintsDuplicate(fpEntries[i].fp, fpEntries[j].fp, 6)) {
            cluster.push(fpEntries[j]);
            visited.add(j);
          }
        }

        if (cluster.length > 1) {
          // Score each item to pick the best primary item to keep
          const scored = [...cluster].sort((a, b) => {
            const score = (item: typeof a) => {
              let s = 0;
              const priceNum = parseFloat(String(item.product.price || '0').replace(/[^0-9.]/g, '')) || 0;
              if (priceNum > 0) s += 30;
              if ((item.product.variants?.length || 0) > 0) s += 25;
              if ((item.product.specifications?.length || 0) > 0) s += 15;
              s += Math.min(20, Math.round((item.width * item.height) / 50000));
              return s;
            };
            return score(b) - score(a);
          });

          groups.push({
            groupKey: fpEntries[i].fp.dHash || fpEntries[i].fp.exactKey || fpEntries[i].docId,
            items: scored.map(({ product, docId, imageSrc, width, height }) => ({
              product,
              docId,
              imageSrc,
              width,
              height,
            })),
            keepDocId: scored[0].docId,
          });
        }
      }

      setDuplicateGroups(groups);
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    void scanCategoryProducts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, categoryLabel]);

  const selectedCount = useMemo(
    () => rows.filter((r) => r.selected && Boolean(r.imageSrc)).length,
    [rows]
  );

  const lowResCount = useMemo(
    () => rows.filter((r) => r.isLowRes && Boolean(r.imageSrc)).length,
    [rows]
  );

  const duplicateDeleteTargets = useMemo(() => {
    const targets: Product[] = [];
    for (const g of duplicateGroups) {
      for (const item of g.items) {
        if (item.docId !== g.keepDocId) {
          targets.push(item.product);
        }
      }
    }
    return targets;
  }, [duplicateGroups]);

  const toggleRow = (docId: string) => {
    setRows((prev) =>
      prev.map((r) => (r.docId === docId ? { ...r, selected: !r.selected } : r))
    );
  };

  const selectLowResOnly = () => {
    setRows((prev) =>
      prev.map((r) => ({ ...r, selected: r.isLowRes && Boolean(r.imageSrc) }))
    );
  };

  const selectAllWithImage = () => {
    setRows((prev) => prev.map((r) => ({ ...r, selected: Boolean(r.imageSrc) })));
  };

  const clearSelection = () => {
    setRows((prev) => prev.map((r) => ({ ...r, selected: false })));
  };

  const handleRunBulkEnhance = async () => {
    const targets = rows.filter((r) => r.selected && Boolean(r.imageSrc));
    if (targets.length === 0 || runningEnhance) return;

    setRunningEnhance(true);
    setQuotaWarning(null);
    setEnhanceProgress({ done: 0, total: targets.length });

    let hitQuota = false;
    let done = 0;

    for (const row of targets) {
      setRows((prev) =>
        prev.map((r) =>
          r.docId === row.docId ? { ...r, status: 'enhancing', statusNote: 'Enhancing to 1200×1200 HD...' } : r
        )
      );

      try {
        const result = await enhanceProductImageHD(row.imageSrc, {
          targetSize: 1200,
          fillRatio: 0.94,
          sharpenAmount: sharpnessPreset === 'high' ? 0.72 : 0.48,
          studioClarity: true,
          jpegQuality: 0.92,
        });

        const fp = await computeImageFingerprint(result.dataUrl);
        const existingGallery = Array.isArray(row.product.images) ? row.product.images : [];
        const updatedGallery = [
          result.dataUrl,
          ...existingGallery.filter((img) => img && img !== row.imageSrc && img !== row.product.thumbnailData),
        ].slice(0, 12);

        // Save locally first so this browser immediately shows crisp 1200x1200 HD images
        await saveProductFile(row.docId, result.dataUrl).catch(() => {});
        await saveProductImages(row.docId, updatedGallery).catch(() => {});
        onProductImageEnhanced?.(row.docId, result.dataUrl);

        if (!hitQuota) {
          try {
            await updateProductData(row.docId, {
              productImageData: result.dataUrl,
              images: updatedGallery,
              ...(fp.dHash ? { imageHash: fp.dHash } : {}),
            });
            setRows((prev) =>
              prev.map((r) =>
                r.docId === row.docId
                  ? {
                      ...r,
                      imageSrc: result.dataUrl,
                      enhancedPreview: result.dataUrl,
                      width: result.outputWidth,
                      height: result.outputHeight,
                      isLowRes: false,
                      selected: false,
                      status: 'done',
                      statusNote: `${result.originalWidth}×${result.originalHeight} → ${result.outputWidth}×${result.outputHeight} HD`,
                    }
                  : r
              )
            );
          } catch (saveErr: any) {
            const msg = String(saveErr?.message || saveErr || '');
            if (msg.toLowerCase().includes('quota') || msg.toLowerCase().includes('resource-exhausted')) {
              hitQuota = true;
              setQuotaWarning(
                'Firestore daily free-tier quota is currently exceeded. Upgraded HD images were saved locally on this device — re-run after midnight Pacific or upgrading Firestore to sync them to all devices.'
              );
            }
            setRows((prev) =>
              prev.map((r) =>
                r.docId === row.docId
                  ? {
                      ...r,
                      imageSrc: result.dataUrl,
                      enhancedPreview: result.dataUrl,
                      width: result.outputWidth,
                      height: result.outputHeight,
                      isLowRes: false,
                      status: 'local_only',
                      statusNote: `${result.outputWidth}×${result.outputHeight} HD (saved locally)`,
                    }
                  : r
              )
            );
          }
        } else {
          setRows((prev) =>
            prev.map((r) =>
              r.docId === row.docId
                ? {
                    ...r,
                    imageSrc: result.dataUrl,
                    enhancedPreview: result.dataUrl,
                    width: result.outputWidth,
                    height: result.outputHeight,
                    isLowRes: false,
                    status: 'local_only',
                    statusNote: `${result.outputWidth}×${result.outputHeight} HD (saved locally)`,
                  }
                : r
            )
          );
        }
      } catch (err: any) {
        setRows((prev) =>
          prev.map((r) =>
            r.docId === row.docId
              ? { ...r, status: 'error', statusNote: err?.message || 'Enhancement failed' }
              : r
          )
        );
      }

      done += 1;
      setEnhanceProgress({ done, total: targets.length });
    }

    setRunningEnhance(false);
  };

  const handleDeleteDuplicates = async () => {
    if (duplicateDeleteTargets.length === 0 || deletingDups) return;
    setDeletingDups(true);
    setQuotaWarning(null);
    setDupResultMsg(null);

    try {
      const res = await deleteProductsBulk(duplicateDeleteTargets);
      if (res.deletedCount > 0) {
        const deletedSet = new Set(res.deletedDocIds);
        setDuplicateGroups((prev) =>
          prev
            .map((g) => ({
              ...g,
              items: g.items.filter((i) => !deletedSet.has(i.docId)),
            }))
            .filter((g) => g.items.length > 1)
        );
        setRows((prev) => prev.filter((r) => !deletedSet.has(r.docId)));
        setDupResultMsg(
          `Deleted ${res.deletedCount} duplicate product${res.deletedCount === 1 ? '' : 's'}${
            res.failedCount > 0 ? ` (${res.failedCount} failed)` : ''
          }.`
        );
      } else if (res.failedCount > 0) {
        setQuotaWarning(
          'Could not delete duplicate products right now (Firestore daily quota may be exceeded). Please try again once quota resets or after upgrading.'
        );
      }
      setConfirmDeleteDups(false);
    } catch (err: any) {
      setQuotaWarning(err?.message || 'Failed to delete duplicate products.');
    } finally {
      setDeletingDups(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-slate-50/70">
          <div>
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-indigo-600" />
              <span>{categoryLabel} — Image Quality & Cleanup</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Upgrade low-resolution thumbnails to crisp 1200×1200 1:1 HD studio photos or remove duplicate product designs.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={runningEnhance || deletingDups}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 pt-3 border-b border-slate-200 flex items-center justify-between gap-3 flex-wrap bg-white">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('enhance')}
              className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-2 ${
                activeTab === 'enhance'
                  ? 'border-indigo-600 text-indigo-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span>HD Quality Upgrade</span>
              <span className="text-xs px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                {lowResCount} low-res
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('duplicates')}
              className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors cursor-pointer flex items-center gap-2 ${
                activeTab === 'duplicates'
                  ? 'border-rose-600 text-rose-700'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Copy className="w-4 h-4" />
              <span>Duplicate Images</span>
              <span
                className={`text-xs px-1.5 py-0.5 rounded ${
                  duplicateDeleteTargets.length > 0
                    ? 'bg-rose-100 text-rose-700'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {duplicateDeleteTargets.length}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => void scanCategoryProducts()}
            disabled={scanning || runningEnhance || deletingDups}
            className="mb-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
            Rescan
          </button>
        </div>

        {/* Alerts */}
        {quotaWarning && (
          <div className="mx-6 mt-4 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>{quotaWarning}</span>
          </div>
        )}
        {dupResultMsg && (
          <div className="mx-6 mt-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{dupResultMsg}</span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {scanning ? (
            <div className="py-16 flex flex-col items-center justify-center text-slate-500 gap-3">
              <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
              <p className="text-sm font-medium">
                Scanning {products.length} {categoryLabel} product images...
              </p>
            </div>
          ) : activeTab === 'enhance' ? (
            <div className="space-y-4">
              {/* Controls bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={selectLowResOnly}
                    disabled={runningEnhance}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-white border border-slate-200 text-slate-700 hover:border-indigo-300 hover:text-indigo-700 cursor-pointer"
                  >
                    Select Low-Res ({lowResCount})
                  </button>
                  <button
                    type="button"
                    onClick={selectAllWithImage}
                    disabled={runningEnhance}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-white border border-slate-200 text-slate-700 hover:border-indigo-300 hover:text-indigo-700 cursor-pointer"
                  >
                    Select All ({rows.filter((r) => Boolean(r.imageSrc)).length})
                  </button>
                  <button
                    type="button"
                    onClick={clearSelection}
                    disabled={runningEnhance}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Clear
                  </button>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-600">Crispness:</span>
                  <select
                    value={sharpnessPreset}
                    onChange={(e) => setSharpnessPreset(e.target.value as 'standard' | 'high')}
                    disabled={runningEnhance}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold text-slate-700"
                  >
                    <option value="high">High Clarity (Best for Excel photos)</option>
                    <option value="standard">Balanced Studio</option>
                  </select>
                </div>
              </div>

              {runningEnhance && (
                <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-indigo-900 mb-2">
                    <span className="flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                      Upgrading product images to 1200×1200 HD 1:1...
                    </span>
                    <span>
                      {enhanceProgress.done} / {enhanceProgress.total}
                    </span>
                  </div>
                  <div className="w-full h-2 bg-indigo-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 transition-all duration-300"
                      style={{
                        width: `${
                          enhanceProgress.total > 0
                            ? Math.round((enhanceProgress.done / enhanceProgress.total) * 100)
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {rows.length === 0 ? (
                <div className="py-12 text-center text-slate-500 text-sm">
                  No products found in {categoryLabel}.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {rows.map((row) => (
                    <div
                      key={row.docId}
                      onClick={() => !runningEnhance && row.imageSrc && toggleRow(row.docId)}
                      className={`p-3 rounded-xl border transition-all flex items-center gap-3 ${
                        row.imageSrc ? 'cursor-pointer' : 'opacity-60'
                      } ${
                        row.selected
                          ? 'border-indigo-500 bg-indigo-50/40 shadow-xs'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={row.selected}
                        disabled={!row.imageSrc || runningEnhance}
                        onChange={() => toggleRow(row.docId)}
                        onClick={(e) => e.stopPropagation()}
                        className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 shrink-0"
                      />
                      <div className="w-16 h-16 rounded-lg bg-white border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
                        {row.imageSrc ? (
                          <img
                            src={row.enhancedPreview || row.imageSrc}
                            alt={row.product.name}
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <ImageIcon className="w-6 h-6 text-slate-300" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-900 truncate" title={row.product.name}>
                          {row.product.name}
                        </p>
                        <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                          {row.imageSrc ? (
                            <span
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                row.isLowRes
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {row.width}×{row.height} {row.isLowRes ? '· Low Res' : '· HD'}
                            </span>
                          ) : (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                              No image
                            </span>
                          )}
                        </div>
                        {row.statusNote && (
                          <p
                            className={`text-[10px] mt-1 font-medium truncate ${
                              row.status === 'error'
                                ? 'text-rose-600'
                                : row.status === 'done'
                                ? 'text-emerald-700'
                                : row.status === 'local_only'
                                ? 'text-amber-700'
                                : 'text-indigo-600'
                            }`}
                            title={row.statusNote}
                          >
                            {row.statusNote}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {duplicateGroups.length === 0 ? (
                <div className="py-14 flex flex-col items-center justify-center text-center gap-2">
                  <CheckCircle2 className="w-10 h-10 text-emerald-500" />
                  <p className="text-base font-bold text-slate-900">
                    No duplicate product images found in {categoryLabel}
                  </p>
                  <p className="text-xs text-slate-500 max-w-md">
                    Every product in this category currently has a unique image design.
                  </p>
                </div>
              ) : (
                <>
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-rose-900">
                      <span className="font-bold">
                        Found {duplicateGroups.length} duplicate image group
                        {duplicateGroups.length === 1 ? '' : 's'} ({duplicateDeleteTargets.length}{' '}
                        extra product{duplicateDeleteTargets.length === 1 ? '' : 's'} to remove).
                      </span>{' '}
                      Click any card to change which copy to keep.
                    </div>
                    {!confirmDeleteDups ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteDups(true)}
                        disabled={deletingDups}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete {duplicateDeleteTargets.length} Duplicate
                        {duplicateDeleteTargets.length === 1 ? '' : 's'}
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteDups(false)}
                          disabled={deletingDups}
                          className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteDuplicates()}
                          disabled={deletingDups}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                        >
                          {deletingDups ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                          Confirm Delete ({duplicateDeleteTargets.length})
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="space-y-4">
                    {duplicateGroups.map((group, gIdx) => (
                      <div
                        key={group.groupKey}
                        className="border border-slate-200 rounded-xl p-4 bg-slate-50/50"
                      >
                        <div className="text-xs font-bold text-slate-700 mb-3">
                          Matching Image Group #{gIdx + 1} · {group.items.length} products
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          {group.items.map((item) => {
                            const isKeep = item.docId === group.keepDocId;
                            return (
                              <button
                                key={item.docId}
                                type="button"
                                onClick={() =>
                                  setDuplicateGroups((prev) =>
                                    prev.map((g) =>
                                      g.groupKey === group.groupKey
                                        ? { ...g, keepDocId: item.docId }
                                        : g
                                    )
                                  )
                                }
                                className={`text-left p-3 rounded-xl border transition-all flex items-center gap-3 cursor-pointer ${
                                  isKeep
                                    ? 'border-emerald-500 bg-emerald-50/60'
                                    : 'border-rose-200 bg-white hover:border-rose-400'
                                }`}
                              >
                                <div className="w-16 h-16 rounded-lg bg-white border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                                  <img
                                    src={item.imageSrc}
                                    alt={item.product.name}
                                    className="w-full h-full object-contain"
                                  />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-bold text-slate-900 truncate">
                                    {item.product.name}
                                  </p>
                                  <p className="text-[11px] text-slate-500 mt-0.5">
                                    ₹{item.product.price || '0'} · {item.width}×{item.height}
                                  </p>
                                  <span
                                    className={`inline-flex items-center gap-1 mt-1.5 text-[10px] font-bold px-2 py-0.5 rounded ${
                                      isKeep
                                        ? 'bg-emerald-600 text-white'
                                        : 'bg-rose-100 text-rose-700'
                                    }`}
                                  >
                                    {isKeep ? (
                                      <>
                                        <Check className="w-3 h-3" /> Keep
                                      </>
                                    ) : (
                                      <>
                                        <Trash2 className="w-3 h-3" /> Will Delete
                                      </>
                                    )}
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <div className="text-xs text-slate-500">
            {activeTab === 'enhance'
              ? `${selectedCount} product${selectedCount === 1 ? '' : 's'} selected for 1200×1200 HD 1:1 enhancement`
              : `${duplicateDeleteTargets.length} duplicate image product${
                  duplicateDeleteTargets.length === 1 ? '' : 's'
                } marked for removal`}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={runningEnhance || deletingDups}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              Close
            </button>
            {activeTab === 'enhance' && (
              <button
                type="button"
                onClick={() => void handleRunBulkEnhance()}
                disabled={runningEnhance || selectedCount === 0}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-xs cursor-pointer disabled:opacity-50"
              >
                {runningEnhance ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                <span>
                  {runningEnhance
                    ? `Enhancing (${enhanceProgress.done}/${enhanceProgress.total})...`
                    : `Upgrade ${selectedCount} to HD 1:1`}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
