import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  IndianRupee,
  CheckCircle2,
  Loader2,
  AlertTriangle,
  Save,
  Search,
  ChevronLeft,
  ChevronRight,
  Copy,
  Trash2,
  ArrowRight,
  Image as ImageIcon,
  Shuffle,
} from 'lucide-react';
import {
  Product,
  EXECUTIVE_TABLE_STANDARD_SIZES,
  EXECUTIVE_TABLE_STANDARD_MATERIALS,
  ExecutiveTablePriceMatrix,
  ProductPriceMatrixMap,
  createEmptyExecutivePriceMatrix,
  cloneExecutivePriceMatrix,
  countPricedExecutiveCells,
  computeLowestMatrixPrice,
  getProductEffectivePriceMatrix,
  generateRandomExecutivePriceMatrix,
  randomizeAllExecutiveTablePrices,
  normalizeExecutiveSizeKey,
  normalizeExecutiveMaterialKey,
  getExecutiveTableReturnStorageSize,
  saveProductSizeMaterialPrices,
} from '../lib/products';

interface ExecutiveTablePriceMatrixModalProps {
  isOpen: boolean;
  onClose: () => void;
  executiveTables: Product[];
  initialProductDocId?: string | null;
  priceOverrides: ProductPriceMatrixMap;
  onTablePricesSaved?: (
    docId: string,
    matrix: ExecutiveTablePriceMatrix,
    lowestPrice: number
  ) => void;
}

const getTableThumb = (p: Product): string | null =>
  p.productImageData ||
  p.images?.[0] ||
  p.thumbnailData ||
  p.variants?.find((v) => v?.imageData)?.imageData ||
  null;

export function ExecutiveTablePriceMatrixModal({
  isOpen,
  onClose,
  executiveTables,
  initialProductDocId,
  priceOverrides,
  onTablePricesSaved,
}: ExecutiveTablePriceMatrixModalProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [draft, setDraft] = useState<ExecutiveTablePriceMatrix>(() =>
    createEmptyExecutivePriceMatrix()
  );
  const [isDirty, setIsDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    type: 'success' | 'warning';
    text: string;
  } | null>(null);

  const filteredTables = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return executiveTables;
    return executiveTables.filter((t) =>
      (t.name || '').toLowerCase().includes(q)
    );
  }, [executiveTables, searchTerm]);

  const selectedProduct = useMemo(() => {
    if (!executiveTables.length) return null;
    return (
      executiveTables.find((t) => (t.docId || t.id) === selectedDocId) ||
      executiveTables[0]
    );
  }, [executiveTables, selectedDocId]);

  const selectedIndex = useMemo(() => {
    if (!selectedProduct) return -1;
    const id = selectedProduct.docId || selectedProduct.id;
    return filteredTables.findIndex((t) => (t.docId || t.id) === id);
  }, [filteredTables, selectedProduct]);

  const pricedTablesForCopy = useMemo(() => {
    const activeId = selectedProduct ? selectedProduct.docId || selectedProduct.id : '';
    return executiveTables.filter((t) => {
      const tid = t.docId || t.id;
      if (!tid || tid === activeId) return false;
      const mat = getProductEffectivePriceMatrix(t, priceOverrides);
      return countPricedExecutiveCells(mat) > 0;
    });
  }, [executiveTables, priceOverrides, selectedProduct]);

  const totalPricedTables = useMemo(() => {
    return executiveTables.filter((t) => {
      const mat = getProductEffectivePriceMatrix(t, priceOverrides);
      return countPricedExecutiveCells(mat) > 0;
    }).length;
  }, [executiveTables, priceOverrides]);

  // Initialize selected table when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setSearchTerm('');
    setStatusMsg(null);
    const target =
      (initialProductDocId &&
        executiveTables.find((t) => (t.docId || t.id) === initialProductDocId)) ||
      executiveTables[0];
    if (target) {
      const tid = target.docId || target.id;
      setSelectedDocId(tid);
      setDraft(getProductEffectivePriceMatrix(target, priceOverrides));
      setIsDirty(false);
    }
  }, [isOpen, initialProductDocId]);

  const selectTable = (product: Product) => {
    const tid = product.docId || product.id;
    setSelectedDocId(tid);
    setDraft(getProductEffectivePriceMatrix(product, priceOverrides));
    setIsDirty(false);
    setStatusMsg(null);
  };

  if (!isOpen) return null;

  const handleCellChange = (sizeLabel: string, material: string, raw: string) => {
    const sKey = normalizeExecutiveSizeKey(sizeLabel);
    const mKey = normalizeExecutiveMaterialKey(material);
    const numeric =
      raw === '' ? 0 : Math.max(0, Math.round(Number(raw.replace(/[^0-9.]/g, '')) || 0));
    setDraft((prev) => ({
      ...prev,
      [sKey]: {
        ...(prev[sKey] || {}),
        [mKey]: numeric,
      },
    }));
    setIsDirty(true);
    setStatusMsg(null);
  };

  const handleClearTablePrices = () => {
    setDraft(createEmptyExecutivePriceMatrix());
    setIsDirty(true);
    setStatusMsg(null);
  };

  const handleRandomizeCurrentTable = () => {
    setDraft(generateRandomExecutivePriceMatrix());
    setIsDirty(true);
    setStatusMsg({
      type: 'success',
      text: `Generated fresh unique prices for "${selectedProduct?.name || 'this table'}". Click Save This Table to keep them.`,
    });
  };

  const handleRandomizeAllTables = async () => {
    if (executiveTables.length === 0) return;
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await randomizeAllExecutiveTablePrices(executiveTables);
      if (selectedProduct) {
        const sid = selectedProduct.docId || selectedProduct.id;
        if (sid && res.updatedMap[sid]) {
          setDraft(cloneExecutivePriceMatrix(res.updatedMap[sid]));
          setIsDirty(false);
        }
      }
      setStatusMsg({
        type: res.cloudSyncedCount === res.totalCount ? 'success' : 'warning',
        text:
          res.cloudSyncedCount === res.totalCount
            ? `Generated and saved unique random Size × Material prices for all ${res.totalCount} Executive Tables.`
            : `Generated unique random Size × Material prices for all ${res.totalCount} Executive Tables immediately on this device (${res.cloudSyncedCount}/${res.totalCount} synced to cloud due to Firestore daily quota).`,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCopyFromTable = (sourceDocId: string) => {
    if (!sourceDocId) return;
    const sourceProd = executiveTables.find((t) => (t.docId || t.id) === sourceDocId);
    if (!sourceProd) return;
    const sourceMatrix = getProductEffectivePriceMatrix(sourceProd, priceOverrides);
    setDraft(cloneExecutivePriceMatrix(sourceMatrix));
    setIsDirty(true);
    setStatusMsg({
      type: 'success',
      text: `Copied prices from "${sourceProd.name}". Adjust any cell and click Save This Table.`,
    });
  };

  const handleSave = async (moveToNext = false) => {
    if (!selectedProduct) return;
    const docId = selectedProduct.docId || selectedProduct.id;
    if (!docId) return;
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await saveProductSizeMaterialPrices(docId, draft);
      onTablePricesSaved?.(docId, res.matrix, res.lowestPrice);
      setIsDirty(false);

      if (moveToNext && selectedIndex >= 0 && selectedIndex < filteredTables.length - 1) {
        const nextTable = filteredTables[selectedIndex + 1];
        const nextId = nextTable.docId || nextTable.id;
        setSelectedDocId(nextId);
        setDraft(getProductEffectivePriceMatrix(nextTable, {
          ...priceOverrides,
          [docId]: res.matrix,
        }));
        setStatusMsg({
          type: res.cloudSynced ? 'success' : 'warning',
          text: res.cloudSynced
            ? `Saved "${selectedProduct.name}" — now editing "${nextTable.name}".`
            : `Saved "${selectedProduct.name}" locally (Firestore daily quota exceeded) — now editing "${nextTable.name}".`,
        });
      } else {
        setStatusMsg({
          type: res.cloudSynced ? 'success' : 'warning',
          text: res.cloudSynced
            ? `Saved Size × Material prices for "${selectedProduct.name}".`
            : `Saved prices for "${selectedProduct.name}" on this device immediately (Firestore daily quota exceeded — syncs once quota resets).`,
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const draftPricedCount = countPricedExecutiveCells(draft);
  const draftLowest = computeLowestMatrixPrice(draft);
  const hasPrev = selectedIndex > 0;
  const hasNext = selectedIndex >= 0 && selectedIndex < filteredTables.length - 1;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-slate-50/80">
          <div>
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <IndianRupee className="w-5 h-5 text-emerald-600" />
              <span>Executive Tables — Per-Table Size × Material Pricing</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Every Executive Table has its own individual price for each Size and Material ({totalPricedTables} of {executiveTables.length} tables priced).
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {executiveTables.length > 0 && (
              <button
                type="button"
                onClick={() => void handleRandomizeAllTables()}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
                title="Generate different random Size × Material prices for every Executive Table"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>Randomize All Tables</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Main Split Body */}
        {executiveTables.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            No Executive Table products found in your catalog yet.
          </div>
        ) : (
          <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden">
            {/* Left Sidebar: Table Selector */}
            <div className="w-full md:w-72 lg:w-80 border-b md:border-b-0 md:border-r border-slate-200 bg-slate-50/60 flex flex-col max-h-56 md:max-h-none shrink-0">
              <div className="p-3 border-b border-slate-200 bg-white">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search executive tables..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-slate-50 focus:bg-white"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-slate-200/70">
                {filteredTables.map((table) => {
                  const tid = table.docId || table.id;
                  const isActive = selectedProduct && (selectedProduct.docId || selectedProduct.id) === tid;
                  const mat = getProductEffectivePriceMatrix(table, priceOverrides);
                  const count = countPricedExecutiveCells(mat);
                  const low = computeLowestMatrixPrice(mat);
                  const thumb = getTableThumb(table);
                  return (
                    <button
                      key={tid}
                      type="button"
                      onClick={() => selectTable(table)}
                      className={`w-full px-3 py-2.5 flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-emerald-50/90 border-l-4 border-l-emerald-600'
                          : 'hover:bg-white border-l-4 border-l-transparent'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-lg border border-slate-200 bg-white overflow-hidden shrink-0 flex items-center justify-center p-0.5">
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={table.name}
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <ImageIcon className="w-4 h-4 text-slate-300" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {table.name}
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <span
                            className={`text-[10px] font-bold ${
                              count === 20
                                ? 'text-emerald-700'
                                : count > 0
                                ? 'text-amber-700'
                                : 'text-slate-400'
                            }`}
                          >
                            {count === 20
                              ? '20/20 priced'
                              : count > 0
                              ? `${count}/20 priced`
                              : 'Not priced'}
                          </span>
                          {low > 0 && (
                            <span className="text-[10px] font-semibold text-slate-600 tabular-nums">
                              From ₹{low.toLocaleString()}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
                {filteredTables.length === 0 && (
                  <div className="p-6 text-center text-xs text-slate-400">
                    No matching Executive Tables
                  </div>
                )}
              </div>
            </div>

            {/* Right Editor Pane */}
            <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-white">
              {selectedProduct && (
                <>
                  {/* Selected Table Bar */}
                  <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-white">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-12 h-12 rounded-xl border border-slate-200 bg-slate-50 overflow-hidden shrink-0 flex items-center justify-center p-1">
                        {getTableThumb(selectedProduct) ? (
                          <img
                            src={getTableThumb(selectedProduct)!}
                            alt={selectedProduct.name}
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <ImageIcon className="w-5 h-5 text-slate-300" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm font-extrabold text-slate-900 truncate">
                            {selectedProduct.name}
                          </h4>
                          {isDirty && (
                            <span className="text-[10px] font-bold uppercase tracking-wide text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                              Unsaved
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                          <span>
                            {selectedIndex >= 0
                              ? `Table ${selectedIndex + 1} of ${filteredTables.length}`
                              : `${executiveTables.length} tables`}
                          </span>
                          <span>•</span>
                          <span className="font-semibold text-slate-700">
                            {draftPricedCount}/20 prices filled
                          </span>
                          {draftLowest > 0 && (
                            <>
                              <span>•</span>
                              <span className="font-semibold text-emerald-700 tabular-nums">
                                Starting ₹{draftLowest.toLocaleString()}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={handleRandomizeCurrentTable}
                        disabled={saving}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                        title="Generate random realistic prices for this table"
                      >
                        <Shuffle className="w-3.5 h-3.5" />
                        <span>Randomize</span>
                      </button>

                      {pricedTablesForCopy.length > 0 && (
                        <div className="flex items-center gap-1.5">
                          <Copy className="w-3.5 h-3.5 text-slate-400" />
                          <select
                            value=""
                            onChange={(e) => handleCopyFromTable(e.target.value)}
                            className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 bg-slate-50 text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500 max-w-[190px]"
                          >
                            <option value="">Copy prices from...</option>
                            {pricedTablesForCopy.map((t) => (
                              <option key={t.docId || t.id} value={t.docId || t.id}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div className="inline-flex items-center rounded-lg border border-slate-200 overflow-hidden">
                        <button
                          type="button"
                          disabled={!hasPrev || saving}
                          onClick={() => hasPrev && selectTable(filteredTables[selectedIndex - 1])}
                          title="Previous table"
                          className="p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={!hasNext || saving}
                          onClick={() => hasNext && selectTable(filteredTables[selectedIndex + 1])}
                          title="Next table"
                          className="p-1.5 text-slate-600 hover:bg-slate-100 border-l border-slate-200 disabled:opacity-35 cursor-pointer"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Status Banner */}
                  {statusMsg && (
                    <div
                      className={`mx-5 mt-3.5 p-2.5 rounded-xl border text-xs flex items-start gap-2 ${
                        statusMsg.type === 'success'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-amber-50 border-amber-200 text-amber-900'
                      }`}
                    >
                      {statusMsg.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      )}
                      <span>{statusMsg.text}</span>
                    </div>
                  )}

                  {/* Matrix Grid */}
                  <div className="flex-1 overflow-auto p-5">
                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                      <div className="overflow-x-auto">
                        {(() => {
                          const suppressedMats = new Set(
                            (selectedProduct?.suppressedStandardVariants || [])
                              .filter((k) => typeof k === 'string' && k.startsWith('material:'))
                              .map((k) => normalizeExecutiveMaterialKey(k.slice('material:'.length)))
                          );
                          const activeMaterials = EXECUTIVE_TABLE_STANDARD_MATERIALS.filter(
                            (mat) => !suppressedMats.has(normalizeExecutiveMaterialKey(mat))
                          );
                          const productSizes = Array.from(
                            new Set(
                              (selectedProduct?.variants || [])
                                .filter((v) => v && (v.variantType === 'size' || Boolean(v.size)))
                                .map((v) => (v.size || v.name || '').trim())
                                .filter(Boolean)
                            )
                          );
                          const sizesToRender = productSizes.length > 0 ? productSizes : EXECUTIVE_TABLE_STANDARD_SIZES;

                          return (
                            <table className="w-full text-left border-collapse min-w-[540px]">
                              <thead>
                                <tr className="bg-slate-900 text-white text-xs">
                                  <th className="py-3 px-4 font-bold uppercase tracking-wider w-52">
                                    Table Size &amp; Return Storage
                                  </th>
                                  {activeMaterials.map((mat) => (
                                    <th
                                      key={mat}
                                      className="py-3 px-2.5 font-bold uppercase tracking-wider text-center"
                                    >
                                      {mat}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200 bg-white">
                                {sizesToRender.map((sizeLabel) => {
                                  const sKey = normalizeExecutiveSizeKey(sizeLabel);
                                  const returnSize = getExecutiveTableReturnStorageSize(sizeLabel);
                                  return (
                                    <tr
                                      key={sizeLabel}
                                      className="hover:bg-slate-50/70 transition-colors"
                                    >
                                      <td className="py-3.5 px-4 align-middle">
                                        <div className="text-xs font-extrabold text-slate-900 tabular-nums">
                                          {sizeLabel}
                                        </div>
                                        {returnSize && (
                                          <div className="text-[11px] font-medium text-slate-500 mt-0.5 tabular-nums">
                                            Return: {returnSize}
                                          </div>
                                        )}
                                      </td>
                                      {activeMaterials.map((mat) => {
                                        const mKey = normalizeExecutiveMaterialKey(mat);
                                        const val = draft?.[sKey]?.[mKey] ?? 0;
                                        return (
                                          <td key={mat} className="py-3 px-2 align-middle">
                                            <div className="relative">
                                              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                                                ₹
                                              </span>
                                              <input
                                                type="number"
                                                min={0}
                                                step={100}
                                                value={val > 0 ? val : ''}
                                                onChange={(e) =>
                                                  handleCellChange(sizeLabel, mat, e.target.value)
                                                }
                                                placeholder="0"
                                                className="w-full pl-6 pr-2 py-2 border border-slate-300 rounded-lg text-xs font-bold text-slate-900 text-right tabular-nums focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 focus:outline-none bg-white"
                                              />
                                            </div>
                                          </td>
                                        );
                                      })}
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          );
                        })()}
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-500 mt-3">
                      Prices saved here apply <strong>only</strong> to <strong>{selectedProduct.name}</strong>. Use <strong>Save &amp; Next Table</strong> to quickly set different prices for every Executive Table.
                    </p>
                  </div>

                  {/* Footer */}
                  <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={handleClearTablePrices}
                      disabled={saving || draftPricedCount === 0}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 cursor-pointer disabled:opacity-45"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear Table Prices
                    </button>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={onClose}
                        disabled={saving}
                        className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        Close
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSave(false)}
                        disabled={saving}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold shadow-xs cursor-pointer disabled:opacity-60"
                      >
                        {saving ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Save className="w-4 h-4" />
                        )}
                        <span>{saving ? 'Saving...' : 'Save This Table'}</span>
                      </button>
                      {hasNext && (
                        <button
                          type="button"
                          onClick={() => void handleSave(true)}
                          disabled={saving}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold shadow-xs cursor-pointer disabled:opacity-60"
                        >
                          <span>Save &amp; Next Table</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
