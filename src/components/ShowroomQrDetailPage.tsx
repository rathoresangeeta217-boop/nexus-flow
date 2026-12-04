import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Tag,
  MapPin,
  QrCode,
  Package,
  Download,
  Copy,
  Check,
  Receipt,
  Store,
  Layers,
  Ruler,
  Palette,
  Info,
  RotateCcw,
  AlertTriangle
} from 'lucide-react';
import QRCode from 'qrcode';
import { useAuth } from '../contexts/AuthContext';
import {
  ShowroomQrUnit,
  ShowroomStockItem,
  ShowroomScanLog,
  fetchShowroomQrFullDetails,
  buildShowroomQrScanUrl,
  getIsoWeekKey,
  getWeekDateRangeLabel,
  updateShowroomQrUnit,
  upsertShowroomStockItem,
  recordShowroomScan,
  SHOWROOM_FLOOR_ZONES
} from '../lib/showroom';
import {
  Product,
  loadProductMediaFromFirestore,
  parsePriceNumber
} from '../lib/products';
import { getProductFile } from '../lib/fileStorage';

interface ShowroomQrDetailPageProps {
  qrCode: string;
  auditWeek?: string;
  autoVerifyOnOpen?: boolean;
  isOverlay?: boolean;
  onClose?: () => void;
  onBillProduct?: (stockItem: ShowroomStockItem) => void;
  onUnitMutated?: () => void;
}

function formatDateTime(ts: any): string {
  if (!ts) return 'Just now';
  try {
    const d = typeof ts?.toDate === 'function' ? ts.toDate() : new Date(ts);
    if (Number.isNaN(d.getTime())) return 'Just now';
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return 'Just now';
  }
}

export function ShowroomQrDetailPage({
  qrCode,
  auditWeek,
  autoVerifyOnOpen = true,
  isOverlay = false,
  onClose,
  onBillProduct,
  onUnitMutated
}: ShowroomQrDetailPageProps) {
  const { profile, user } = useAuth();
  const targetWeek = auditWeek || getIsoWeekKey();
  const weekRangeLabel = useMemo(() => getWeekDateRangeLabel(targetWeek), [targetWeek]);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [unit, setUnit] = useState<ShowroomQrUnit | null>(null);
  const [stockItem, setStockItem] = useState<ShowroomStockItem | null>(null);
  const [catalogProduct, setCatalogProduct] = useState<Product | null>(null);
  const [unitScans, setUnitScans] = useState<ShowroomScanLog[]>([]);
  const [galleryImages, setGalleryImages] = useState<string[]>([]);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [qrDataUrl, setQrDataUrl] = useState('');

  const [verifyBanner, setVerifyBanner] = useState<string>('');
  const [staffNameInput, setStaffNameInput] = useState(
    () => profile?.displayName || profile?.email || ''
  );
  const [scanNoteInput, setScanNoteInput] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const canManage =
    !user ||
    profile?.role === 'super_admin' ||
    profile?.role === 'admin' ||
    profile?.role === 'sales_executive';

  useEffect(() => {
    if (profile?.displayName || profile?.email) {
      setStaffNameInput((prev) => prev || profile.displayName || profile.email || '');
    }
  }, [profile]);

  // Load full details from Firestore and optionally auto-verify weekly availability (+0 qty)
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg('');
    setVerifyBanner('');
    setActiveImageIdx(0);

    (async () => {
      try {
        const res = await fetchShowroomQrFullDetails(qrCode);
        if (cancelled) return;

        let resolvedUnit = res.unit;
        let resolvedScans = res.unitScans;

        // Auto-verify weekly availability (+0 qty added) when opened via phone QR scan
        if (
          autoVerifyOnOpen &&
          resolvedUnit &&
          resolvedUnit.docId &&
          resolvedUnit.status === 'available'
        ) {
          const actor = profile?.displayName || profile?.email || 'Salesperson (QR Scan)';
          const nowIso = new Date().toISOString();
          const alreadyVerified = resolvedUnit.lastScannedWeek === targetWeek;

          if (!alreadyVerified) {
            await updateShowroomQrUnit(resolvedUnit.docId, {
              lastScannedWeek: targetWeek,
              lastScannedAt: nowIso,
              lastScannedBy: actor
            });
            resolvedUnit = {
              ...resolvedUnit,
              lastScannedWeek: targetWeek,
              lastScannedAt: nowIso,
              lastScannedBy: actor
            };
          }

          const newScanId = await recordShowroomScan({
            code: resolvedUnit.qrCode,
            stockItemId: res.stockItem?.docId || resolvedUnit.stockDocId,
            qrUnitId: resolvedUnit.docId,
            productName: resolvedUnit.productName,
            category: resolvedUnit.category,
            floorZone: resolvedUnit.floorZone,
            action: 'weekly_verify',
            quantityDelta: 0,
            previousQty: res.stockItem?.quantity,
            resultingQty: res.stockItem?.quantity,
            auditWeek: targetWeek,
            scannedBy: actor,
            notes: alreadyVerified
              ? `Re-scanned QR details page for ${targetWeek} (0 qty added)`
              : `QR details page opened — verified available for ${targetWeek} (0 qty added)`
          });

          resolvedScans = [
            {
              id: newScanId,
              docId: newScanId,
              code: resolvedUnit.qrCode,
              stockItemId: res.stockItem?.docId || resolvedUnit.stockDocId,
              qrUnitId: resolvedUnit.docId,
              productName: resolvedUnit.productName,
              category: resolvedUnit.category,
              floorZone: resolvedUnit.floorZone,
              action: 'weekly_verify',
              quantityDelta: 0,
              previousQty: res.stockItem?.quantity,
              resultingQty: res.stockItem?.quantity,
              auditWeek: targetWeek,
              scannedBy: actor,
              notes: alreadyVerified
                ? `Re-scanned QR details page for ${targetWeek} (0 qty added)`
                : `QR details page opened — verified available for ${targetWeek} (0 qty added)`,
              createdAt: nowIso
            },
            ...resolvedScans
          ];

          setVerifyBanner(
            alreadyVerified
              ? `Already verified available for ${targetWeek} — no quantity added (+0 Qty).`
              : `Weekly availability verified for ${targetWeek} — no quantity added (+0 Qty).`
          );
          onUnitMutated?.();
        } else if (resolvedUnit && resolvedUnit.status === 'available' && resolvedUnit.lastScannedWeek === targetWeek) {
          setVerifyBanner(
            `Verified available on showroom floor for ${targetWeek} — no quantity added (+0 Qty).`
          );
        }

        setUnit(resolvedUnit);
        setStockItem(res.stockItem);
        setCatalogProduct(res.catalogProduct);
        setUnitScans(resolvedScans);

        // Gather all available product images (immediate + lazy cloud media)
        const initialImgs: string[] = [];
        const addImg = (src?: string) => {
          if (src && typeof src === 'string' && !initialImgs.includes(src)) {
            initialImgs.push(src);
          }
        };
        addImg(res.catalogProduct?.productImageData);
        addImg(res.catalogProduct?.thumbnailData);
        addImg(res.catalogProduct?.details?.productImageData);
        (res.catalogProduct?.images || []).forEach(addImg);
        (res.catalogProduct?.details?.images || []).forEach(addImg);
        addImg(res.stockItem?.imageData);
        addImg(resolvedUnit?.imageData);
        setGalleryImages(initialImgs);

        const prodId = resolvedUnit?.productId || res.stockItem?.productId || res.catalogProduct?.docId;
        if (prodId) {
          try {
            const localImg = await getProductFile(prodId);
            if (!cancelled && localImg) {
              setGalleryImages((prev) => (prev.includes(localImg) ? prev : [localImg, ...prev]));
            }
          } catch {
            // ignore local cache miss
          }
          try {
            const cloudMedia = await loadProductMediaFromFirestore(prodId);
            if (!cancelled) {
              const extra: string[] = [];
              if (cloudMedia.primaryImage) extra.push(cloudMedia.primaryImage);
              (cloudMedia.images || []).forEach((im) => {
                if (im && !extra.includes(im)) extra.push(im);
              });
              if (extra.length > 0) {
                setGalleryImages((prev) => {
                  const merged = [...prev];
                  extra.forEach((im) => {
                    if (!merged.includes(im)) merged.push(im);
                  });
                  return merged;
                });
              }
            }
          } catch {
            // ignore cloud media miss
          }
        }
      } catch (err: any) {
        if (!cancelled) {
          setErrorMsg(err?.message || 'Unable to load product QR details.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [qrCode, targetWeek, autoVerifyOnOpen]);

  // Render scannable URL QR code for this unit
  useEffect(() => {
    const code = unit?.qrCode || qrCode;
    if (!code) return;
    let cancelled = false;
    const scanUrl = buildShowroomQrScanUrl(code);
    QRCode.toDataURL(scanUrl, {
      width: 220,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' }
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [unit?.qrCode, qrCode]);

  const productName =
    stockItem?.productName ||
    unit?.productName ||
    catalogProduct?.name ||
    catalogProduct?.productName ||
    'Showroom Product';

  const productCategory =
    stockItem?.category ||
    unit?.category ||
    catalogProduct?.category ||
    catalogProduct?.details?.category ||
    'Ready to Ship';

  const floorZone = stockItem?.floorZone || unit?.floorZone || SHOWROOM_FLOOR_ZONES[0];

  const resolvedPrice =
    Number(stockItem?.unitPrice) ||
    Number(unit?.unitPrice) ||
    (typeof catalogProduct?.salesRate === 'number' ? catalogProduct.salesRate : 0) ||
    parsePriceNumber(catalogProduct?.price) ||
    parsePriceNumber(catalogProduct?.details?.totalUnitPrice) ||
    parsePriceNumber(catalogProduct?.details?.perUnitPrice) ||
    0;

  const dimensions =
    stockItem?.dimensions ||
    catalogProduct?.specification ||
    catalogProduct?.details?.specification ||
    (catalogProduct?.details as any)?.size ||
    (catalogProduct?.details as any)?.dimensions ||
    '';

  const finishColor = stockItem?.finishColor || '';

  const descriptionText =
    catalogProduct?.description ||
    catalogProduct?.details?.description ||
    catalogProduct?.details?.details ||
    stockItem?.notes ||
    '';

  const specificationsList = useMemo(() => {
    const list: Array<{ label: string; value: string }> = [];
    const seen = new Set<string>();
    const pushSpec = (label: string, value?: string) => {
      const cleanVal = (value || '').trim();
      if (!cleanVal) return;
      const key = label.trim().toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push({ label: label.trim(), value: cleanVal });
    };

    pushSpec('Dimensions / Spec', dimensions);
    pushSpec('Finish / Color', finishColor);
    pushSpec('Floor Display Zone', floorZone);
    pushSpec('Category', productCategory);
    if (catalogProduct?.details?.measuringMetric) {
      pushSpec('Measuring Metric', catalogProduct.details.measuringMetric);
    }
    if (catalogProduct?.vendorName || catalogProduct?.details?.vendorName) {
      pushSpec('Manufacturer / Source', catalogProduct.vendorName || catalogProduct.details?.vendorName);
    }
    (catalogProduct?.specifications || []).forEach((s) => pushSpec(s.label, s.value));
    (catalogProduct?.details?.specifications || []).forEach((s) => pushSpec(s.label, s.value));

    return list;
  }, [dimensions, finishColor, floorZone, productCategory, catalogProduct]);

  const variants = catalogProduct?.variants || [];

  const handleManualVerifyWithNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unit?.docId || actionBusy) return;
    setActionBusy(true);
    try {
      const actor =
        staffNameInput.trim() || profile?.displayName || profile?.email || 'Salesperson';
      const nowIso = new Date().toISOString();

      await updateShowroomQrUnit(unit.docId, {
        status: 'available',
        lastScannedWeek: targetWeek,
        lastScannedAt: nowIso,
        lastScannedBy: actor
      });

      const scanId = await recordShowroomScan({
        code: unit.qrCode,
        stockItemId: stockItem?.docId || unit.stockDocId,
        qrUnitId: unit.docId,
        productName,
        category: productCategory,
        floorZone,
        action: 'weekly_verify',
        quantityDelta: 0,
        previousQty: stockItem?.quantity,
        resultingQty: stockItem?.quantity,
        auditWeek: targetWeek,
        scannedBy: actor,
        notes: scanNoteInput.trim() || `Confirmed available in showroom for ${targetWeek} (0 qty added)`
      });

      setUnit((prev) =>
        prev
          ? {
              ...prev,
              status: 'available',
              lastScannedWeek: targetWeek,
              lastScannedAt: nowIso,
              lastScannedBy: actor
            }
          : prev
      );
      setUnitScans((prev) => [
        {
          id: scanId,
          docId: scanId,
          code: unit.qrCode,
          stockItemId: stockItem?.docId || unit.stockDocId,
          qrUnitId: unit.docId,
          productName,
          category: productCategory,
          floorZone,
          action: 'weekly_verify',
          quantityDelta: 0,
          previousQty: stockItem?.quantity,
          resultingQty: stockItem?.quantity,
          auditWeek: targetWeek,
          scannedBy: actor,
          notes: scanNoteInput.trim() || `Confirmed available in showroom for ${targetWeek} (0 qty added)`,
          createdAt: nowIso
        },
        ...prev
      ]);
      setScanNoteInput('');
      setVerifyBanner(`Availability saved by ${actor} for ${targetWeek} — 0 quantity added.`);
      onUnitMutated?.();
    } finally {
      setActionBusy(false);
    }
  };

  const handleMarkSoldFromPage = async () => {
    if (!unit?.docId || actionBusy) return;
    setActionBusy(true);
    try {
      const actor =
        staffNameInput.trim() || profile?.displayName || profile?.email || 'Staff';
      const nowIso = new Date().toISOString();

      await updateShowroomQrUnit(unit.docId, {
        status: 'sold',
        soldAt: nowIso,
        soldBy: actor
      });

      let nextQty: number | undefined = stockItem?.quantity;
      if (stockItem) {
        const prevQty = Math.max(0, Number(stockItem.quantity) || 0);
        nextQty = Math.max(0, prevQty - 1);
        await upsertShowroomStockItem(stockItem.docId || stockItem.id, {
          sku: stockItem.sku,
          productId: stockItem.productId || '',
          productName: stockItem.productName,
          category: stockItem.category || 'Ready to Ship',
          floorZone: stockItem.floorZone || SHOWROOM_FLOOR_ZONES[0],
          dimensions: stockItem.dimensions || '',
          finishColor: stockItem.finishColor || '',
          quantity: nextQty,
          minStockLevel: stockItem.minStockLevel || 2,
          unitPrice: Number(stockItem.unitPrice) || 0,
          costPrice: Number(stockItem.costPrice) || 0,
          imageData: stockItem.imageData || '',
          notes: stockItem.notes || '',
          createdBy: stockItem.createdBy || actor,
          hasExistingDoc: true
        });
        setStockItem((prev) => (prev ? { ...prev, quantity: nextQty! } : prev));
      }

      const scanId = await recordShowroomScan({
        code: unit.qrCode,
        stockItemId: stockItem?.docId || unit.stockDocId,
        qrUnitId: unit.docId,
        productName,
        category: productCategory,
        floorZone,
        action: 'marked_sold',
        quantityDelta: -1,
        previousQty: stockItem?.quantity,
        resultingQty: nextQty,
        auditWeek: targetWeek,
        scannedBy: actor,
        notes: 'Confirmed sold from QR product details page (-1 qty)'
      });

      setUnit((prev) =>
        prev ? { ...prev, status: 'sold', soldAt: nowIso, soldBy: actor } : prev
      );
      setUnitScans((prev) => [
        {
          id: scanId,
          docId: scanId,
          code: unit.qrCode,
          stockItemId: stockItem?.docId || unit.stockDocId,
          qrUnitId: unit.docId,
          productName,
          category: productCategory,
          floorZone,
          action: 'marked_sold',
          quantityDelta: -1,
          previousQty: stockItem?.quantity,
          resultingQty: nextQty,
          auditWeek: targetWeek,
          scannedBy: actor,
          notes: 'Confirmed sold from QR product details page (-1 qty)',
          createdAt: nowIso
        },
        ...prev
      ]);
      setVerifyBanner('Marked as Sold and deducted 1 unit from showroom stock.');
      onUnitMutated?.();
    } finally {
      setActionBusy(false);
    }
  };

  const handleRestoreFromPage = async () => {
    if (!unit?.docId || actionBusy) return;
    setActionBusy(true);
    try {
      const actor =
        staffNameInput.trim() || profile?.displayName || profile?.email || 'Staff';
      const nowIso = new Date().toISOString();

      await updateShowroomQrUnit(unit.docId, {
        status: 'available',
        lastScannedWeek: targetWeek,
        lastScannedAt: nowIso,
        lastScannedBy: actor,
        soldAt: '',
        soldBy: '',
        billNo: ''
      });

      if (stockItem) {
        const nextQty = Math.max(0, Number(stockItem.quantity) || 0) + 1;
        await upsertShowroomStockItem(stockItem.docId || stockItem.id, {
          sku: stockItem.sku,
          productId: stockItem.productId || '',
          productName: stockItem.productName,
          category: stockItem.category || 'Ready to Ship',
          floorZone: stockItem.floorZone || SHOWROOM_FLOOR_ZONES[0],
          dimensions: stockItem.dimensions || '',
          finishColor: stockItem.finishColor || '',
          quantity: nextQty,
          minStockLevel: stockItem.minStockLevel || 2,
          unitPrice: Number(stockItem.unitPrice) || 0,
          costPrice: Number(stockItem.costPrice) || 0,
          imageData: stockItem.imageData || '',
          notes: stockItem.notes || '',
          createdBy: stockItem.createdBy || actor,
          hasExistingDoc: true
        });
        setStockItem((prev) => (prev ? { ...prev, quantity: nextQty } : prev));
      }

      setUnit((prev) =>
        prev
          ? {
              ...prev,
              status: 'available',
              lastScannedWeek: targetWeek,
              lastScannedAt: nowIso,
              lastScannedBy: actor,
              soldAt: '',
              soldBy: ''
            }
          : prev
      );
      setVerifyBanner(`Restored to Available for ${targetWeek} (+1 qty).`);
      onUnitMutated?.();
    } finally {
      setActionBusy(false);
    }
  };

  const handleCopyScanUrl = async () => {
    const code = unit?.qrCode || qrCode;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(buildShowroomQrScanUrl(code));
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadQrPng = () => {
    if (!qrDataUrl || !unit) return;
    const link = document.createElement('a');
    link.download = `QR-${unit.qrCode}.png`;
    link.href = qrDataUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExitExternal = () => {
    if (onClose) {
      onClose();
      return;
    }
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', '/');
      window.location.reload();
    }
  };

  const handleOpenAdmin = () => {
    if (onClose) {
      onClose();
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.href = '/admin';
    }
  };

  const wrapperClass = isOverlay
    ? 'fixed inset-0 z-50 bg-slate-50 overflow-y-auto'
    : 'min-h-screen bg-slate-50 text-slate-900';

  const isVerifiedThisWeek =
    unit?.status === 'available' && unit?.lastScannedWeek === targetWeek;

  return (
    <div className={wrapperClass}>
      {/* Clean 3-Zone Top Bar */}
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {isOverlay && onClose ? (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to Scans
              </button>
            ) : (
              <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
                SRK Modular Showroom
              </span>
            )}
          </div>

          <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500 whitespace-nowrap">
            <span>Product QR Verification</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono font-semibold text-slate-700">{unit?.qrCode || qrCode}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isOverlay && (
              <>
                <button
                  type="button"
                  onClick={handleExitExternal}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  Storefront
                </button>
                <button
                  type="button"
                  onClick={handleOpenAdmin}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <Store className="w-3.5 h-3.5" />
                  Showroom Panel
                </button>
              </>
            )}
            {isOverlay && (
              <button
                type="button"
                onClick={handleCopyScanUrl}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap cursor-pointer"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedLink ? 'Link Copied' : 'Copy QR Link'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {loading ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 h-96 rounded-xl border border-slate-200 bg-white animate-pulse" />
            <div className="lg:col-span-6 h-96 rounded-xl border border-slate-200 bg-white animate-pulse" />
          </div>
        ) : errorMsg ? (
          <div className="bg-white border border-rose-200 rounded-xl p-8 text-center max-w-lg mx-auto space-y-3">
            <AlertTriangle className="w-8 h-8 text-rose-600 mx-auto" />
            <h2 className="text-base font-bold text-slate-900">Unable to Load Product Details</h2>
            <p className="text-xs text-slate-600">{errorMsg}</p>
            <button
              type="button"
              onClick={handleExitExternal}
              className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg cursor-pointer"
            >
              Return
            </button>
          </div>
        ) : !unit && !stockItem ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-lg mx-auto space-y-3">
            <QrCode className="w-10 h-10 text-slate-300 mx-auto" />
            <h2 className="text-lg font-bold text-slate-900">QR Code Not Found</h2>
            <p className="text-sm text-slate-500">
              No showroom product matched <span className="font-mono font-semibold text-slate-800">{qrCode}</span>. Make sure this QR tag was generated from Showroom → Stock.
            </p>
            <button
              type="button"
              onClick={handleExitExternal}
              className="px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg cursor-pointer"
            >
              {isOverlay ? 'Back to Scanner' : 'Go to Storefront'}
            </button>
          </div>
        ) : (
          <>
            {/* Status Verification Strip */}
            <div
              className={`rounded-xl border px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 ${
                unit?.status === 'sold'
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : isVerifiedThisWeek
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div className="flex items-center gap-2.5 text-sm font-semibold">
                {unit?.status === 'sold' ? (
                  <Tag className="w-4 h-4 text-rose-700 shrink-0" />
                ) : isVerifiedThisWeek ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                ) : (
                  <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                )}
                <span>
                  {verifyBanner ||
                    (unit?.status === 'sold'
                      ? `Confirmed Sold${unit.billNo ? ` · Bill ${unit.billNo}` : ''}`
                      : isVerifiedThisWeek
                      ? `Verified Available in Showroom (${targetWeek}) — 0 Quantity Added`
                      : `Not Yet Scanned for ${targetWeek}`)}
                </span>
              </div>
              <div className="text-xs font-mono tabular-nums opacity-80">
                {weekRangeLabel}
              </div>
            </div>

            {/* 2-Column Editorial Product Details Split */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* LEFT: Product Image Gallery */}
              <div className="lg:col-span-6 space-y-3">
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden aspect-[4/3] flex items-center justify-center p-6">
                  {galleryImages.length > 0 ? (
                    <img
                      src={galleryImages[activeImageIdx] || galleryImages[0]}
                      alt={productName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="text-center space-y-2 text-slate-400">
                      <Package className="w-12 h-12 mx-auto text-slate-300" />
                      <p className="text-xs">No product photo uploaded</p>
                    </div>
                  )}
                </div>

                {galleryImages.length > 1 && (
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {galleryImages.map((src, idx) => (
                      <button
                        key={`${idx}-${src.slice(0, 24)}`}
                        type="button"
                        onClick={() => setActiveImageIdx(idx)}
                        className={`w-16 h-16 rounded-lg border bg-white p-1 shrink-0 overflow-hidden transition-colors cursor-pointer ${
                          activeImageIdx === idx
                            ? 'border-indigo-600 ring-2 ring-indigo-100'
                            : 'border-slate-200 hover:border-slate-400'
                        }`}
                      >
                        <img
                          src={src}
                          alt={`${productName} view ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* RIGHT: Contiguous Product Identity, Pricing, Stock & Actions */}
              <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-indigo-700">{productCategory}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      {floorZone}
                    </span>
                    {unit && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono font-semibold text-slate-700">
                          Unit #{unit.unitNumber}
                        </span>
                      </>
                    )}
                  </div>

                  <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight leading-tight text-balance">
                    {productName}
                  </h1>
                </div>

                {/* Price Baseline */}
                <div className="pt-4 border-t border-slate-200 flex flex-wrap items-baseline justify-between gap-3">
                  <div>
                    <div className="text-xs text-slate-500">Showroom Price</div>
                    <div className="text-3xl font-mono font-bold text-slate-900 tabular-nums mt-0.5">
                      {resolvedPrice > 0
                        ? `₹${resolvedPrice.toLocaleString('en-IN')}`
                        : 'Custom Pricing'}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-slate-500">Unit Status</div>
                    <div
                      className={`text-sm font-bold mt-0.5 ${
                        unit?.status === 'sold'
                          ? 'text-rose-700'
                          : isVerifiedThisWeek
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {unit?.status === 'sold'
                        ? 'Confirmed Sold'
                        : isVerifiedThisWeek
                        ? 'Available (Verified)'
                        : 'Available (Not Scanned)'}
                    </div>
                  </div>
                </div>

                {/* Flat 3-Column Unit & Stock Metrics */}
                <div className="grid grid-cols-3 border border-slate-200 rounded-lg divide-x divide-slate-200 text-center">
                  <div className="p-3">
                    <div className="text-[11px] text-slate-500">Showroom Stock</div>
                    <div className="text-lg font-mono font-bold text-slate-900 tabular-nums mt-0.5">
                      {stockItem ? stockItem.quantity : '-'}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-[11px] text-slate-500">Unit Serial</div>
                    <div className="text-sm font-mono font-bold text-indigo-700 tabular-nums mt-1">
                      {unit ? `Unit #${unit.unitNumber}` : '-'}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-[11px] text-slate-500">Qty Added on Scan</div>
                    <div className="text-lg font-mono font-bold text-emerald-700 tabular-nums mt-0.5">
                      +0
                    </div>
                  </div>
                </div>

                {/* Codes Metadata */}
                <div className="space-y-1.5 text-xs text-slate-600 pt-1">
                  <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                    <span className="text-slate-500">Unit QR Code</span>
                    <span className="font-mono font-bold text-slate-900">{unit?.qrCode || qrCode}</span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                    <span className="text-slate-500">Product SKU</span>
                    <span className="font-mono font-semibold text-slate-800">
                      {stockItem?.sku || unit?.productSku || '-'}
                    </span>
                  </div>
                  {unit?.generatedAt && (
                    <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                      <span className="text-slate-500">QR Tag Generated</span>
                      <span className="font-mono tabular-nums text-slate-700">
                        {formatDateTime(unit.generatedAt)}
                        {unit.generatedBy ? ` · ${unit.generatedBy}` : ''}
                      </span>
                    </div>
                  )}
                  {unit?.lastScannedAt && (
                    <div className="flex items-center justify-between py-1.5">
                      <span className="text-slate-500">Last Weekly Scan</span>
                      <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                        {formatDateTime(unit.lastScannedAt)}
                        {unit.lastScannedBy ? ` · ${unit.lastScannedBy}` : ''}
                      </span>
                    </div>
                  )}
                </div>

                {/* Salesperson Verification Note Form & Actions */}
                {unit && (
                  <div className="pt-4 border-t border-slate-200 space-y-3">
                    {unit.status === 'available' ? (
                      <form onSubmit={handleManualVerifyWithNote} className="space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={staffNameInput}
                            onChange={(e) => setStaffNameInput(e.target.value)}
                            placeholder="Salesperson name"
                            className="px-3 py-2 text-xs border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500"
                          />
                          <input
                            type="text"
                            value={scanNoteInput}
                            onChange={(e) => setScanNoteInput(e.target.value)}
                            placeholder="Optional floor remark..."
                            className="px-3 py-2 text-xs border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500"
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="submit"
                            disabled={actionBusy}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            {actionBusy ? 'Saving...' : 'Save Weekly Verification (+0 Qty)'}
                          </button>
                          {canManage && onBillProduct && stockItem && (
                            <button
                              type="button"
                              onClick={() => onBillProduct(stockItem)}
                              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg whitespace-nowrap cursor-pointer"
                            >
                              <Receipt className="w-4 h-4" />
                              Bill Product
                            </button>
                          )}
                          {canManage && (
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={handleMarkSoldFromPage}
                              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer"
                            >
                              <Tag className="w-3.5 h-3.5" />
                              Mark Sold (-1)
                            </button>
                          )}
                        </div>
                      </form>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="text-xs text-rose-800">
                          Sold on <span className="font-mono">{formatDateTime(unit.soldAt)}</span>
                          {unit.soldBy ? ` by ${unit.soldBy}` : ''}
                        </div>
                        {canManage && (
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={handleRestoreFromPage}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Restore to Available (+1 Qty)
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Full Specifications, Description & Variants */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-8 space-y-6">
                {/* Specifications Grid */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
                    <Layers className="w-4 h-4 text-slate-500" />
                    <h2 className="text-sm font-bold text-slate-900">
                      Complete Product Specifications
                    </h2>
                  </div>

                  {specificationsList.length === 0 && !descriptionText ? (
                    <div className="p-6 text-xs text-slate-500">
                      No additional technical specifications recorded for this product yet.
                    </div>
                  ) : (
                    <div className="p-5 space-y-5">
                      {specificationsList.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3">
                          {specificationsList.map((spec) => (
                            <div
                              key={spec.label}
                              className="flex items-baseline justify-between gap-3 py-2 border-b border-slate-100 text-xs"
                            >
                              <span className="text-slate-500 flex items-center gap-1.5 shrink-0">
                                {spec.label.toLowerCase().includes('dimension') ? (
                                  <Ruler className="w-3.5 h-3.5 text-slate-400" />
                                ) : spec.label.toLowerCase().includes('color') ||
                                  spec.label.toLowerCase().includes('finish') ? (
                                  <Palette className="w-3.5 h-3.5 text-slate-400" />
                                ) : null}
                                {spec.label}
                              </span>
                              <span className="font-semibold text-slate-900 text-right">
                                {spec.value}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {descriptionText && (
                        <div className="pt-2 space-y-1.5">
                          <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                            <Info className="w-3.5 h-3.5 text-slate-400" />
                            Product Description & Showroom Notes
                          </div>
                          <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                            {descriptionText}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Variants & Sizes Table (if available on catalog product) */}
                {variants.length > 0 && (
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-200">
                      <h2 className="text-sm font-bold text-slate-900">
                        Available Sizes, Colors & Variants ({variants.length})
                      </h2>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                            <th className="py-2.5 px-4">Variant</th>
                            <th className="py-2.5 px-4">Size / Option</th>
                            <th className="py-2.5 px-4">Color / Finish</th>
                            <th className="py-2.5 px-4 text-right">Price</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 text-xs">
                          {variants.map((v, idx) => {
                            const vPrice = parsePriceNumber(v.price);
                            return (
                              <tr key={v.id || idx} className="hover:bg-slate-50/70">
                                <td className="py-2.5 px-4 font-semibold text-slate-900">
                                  {v.name || v.groupName || `Option ${idx + 1}`}
                                </td>
                                <td className="py-2.5 px-4 text-slate-600">
                                  {v.size || v.sideStorage || v.electricOption || '-'}
                                </td>
                                <td className="py-2.5 px-4 text-slate-600">
                                  {v.color ? (
                                    <span className="inline-flex items-center gap-1.5">
                                      {v.colorCode && (
                                        <span
                                          className="w-3 h-3 rounded-sm border border-slate-300 inline-block"
                                          style={{ backgroundColor: v.colorCode }}
                                        />
                                      )}
                                      {v.color}
                                    </span>
                                  ) : (
                                    '-'
                                  )}
                                </td>
                                <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                                  {vPrice > 0 ? `₹${vPrice.toLocaleString('en-IN')}` : '-'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>

              {/* Right Column: Unit QR Card + Unit Scan History */}
              <div className="lg:col-span-4 space-y-6">
                {unit && (
                  <div className="bg-white border border-slate-200 rounded-xl p-5 text-center space-y-3">
                    <div className="text-xs font-bold text-slate-800">
                      Unit #{unit.unitNumber} Scannable QR
                    </div>
                    {qrDataUrl && (
                      <img
                        src={qrDataUrl}
                        alt={`QR tag for ${unit.qrCode}`}
                        className="w-40 h-40 mx-auto object-contain border border-slate-100 rounded-lg p-1"
                      />
                    )}
                    <div className="font-mono text-xs font-bold text-slate-900">
                      {unit.qrCode}
                    </div>
                    <div className="flex items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleDownloadQrPng}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download QR
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyScanUrl}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                      >
                        {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedLink ? 'Copied' : 'Copy Link'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200">
                    <h2 className="text-xs font-bold text-slate-900">
                      Unit Scan History ({unitScans.length})
                    </h2>
                  </div>
                  {unitScans.length === 0 ? (
                    <div className="p-5 text-center text-xs text-slate-500">
                      No scan logs recorded for this unit yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200 max-h-72 overflow-y-auto">
                      {unitScans.map((s) => (
                        <div key={s.docId || s.id} className="px-4 py-2.5 text-xs space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">
                              {s.action === 'qr_generated'
                                ? 'QR Generated (+1 Qty)'
                                : s.action === 'weekly_verify'
                                ? 'Weekly Verified (0 Qty)'
                                : s.action === 'marked_sold'
                                ? 'Marked Sold (-1 Qty)'
                                : s.action}
                            </span>
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {formatDateTime(s.createdAt)}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {s.scannedBy}
                            {s.auditWeek ? ` · ${s.auditWeek}` : ''}
                          </div>
                          {s.notes && (
                            <div className="text-[11px] text-slate-500 truncate">{s.notes}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
