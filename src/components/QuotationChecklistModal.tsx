import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  ClipboardCheck,
  Download,
  Loader2,
  Plus,
  Trash2,
  RotateCcw,
  CheckSquare,
  Square,
  Image as ImageIcon,
  Upload,
  Wrench,
  Save,
  ChevronDown,
  ChevronUp,
  User
} from 'lucide-react';
import {
  SavedQuotation,
  ChecklistTemplateType,
  ProductChecklistItemConfig,
  ProductChecklistRow,
  updateQuotation
} from '../lib/quotations';
import { Product } from '../lib/products';
import {
  CHECKLIST_TEMPLATE_LABELS,
  buildDefaultChecklistRows,
  buildInitialChecklistStateForQuotation,
  resolveQuotationItemImageSrc,
  generateQuotationChecklistPDF
} from '../lib/productChecklistPdf';

interface QuotationChecklistModalProps {
  quotation: SavedQuotation | null;
  products: Product[];
  onClose: () => void;
  signerName?: string;
}

export function QuotationChecklistModal({
  quotation,
  products,
  onClose,
  signerName
}: QuotationChecklistModalProps) {
  const [customerName, setCustomerName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [preparedBy, setPreparedBy] = useState('');
  const [supervisorName, setSupervisorName] = useState('');
  const [showCustomerEditor, setShowCustomerEditor] = useState(true);

  const [itemsByKey, setItemsByKey] = useState<Record<string, ProductChecklistItemConfig>>({});
  const [itemKeys, setItemKeys] = useState<string[]>([]);
  const [activeKey, setActiveKey] = useState<string>('');
  const [imageMap, setImageMap] = useState<Record<string, string | null>>({});
  const [isLoadingImages, setIsLoadingImages] = useState(false);

  const [isSaving, setIsSaving] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!quotation) return;
    let cancelled = false;

    const meta = quotation.checklistMeta || {};
    setCustomerName(meta.customerName || quotation.buyerName || '');
    setCompanyName(meta.companyName ?? quotation.companyName ?? '');
    setMobileNumber(meta.mobileNumber || quotation.mobileNumber || '');
    setEmail(meta.email ?? quotation.email ?? '');
    setAddress(meta.address ?? quotation.address ?? '');
    setDeliveryDate(meta.deliveryDate || '');
    setPreparedBy(meta.preparedBy || signerName || quotation.signedByName || '');
    setSupervisorName(meta.supervisorName || '');
    setStatusMessage(null);
    setShowCustomerEditor(true);

    const hydrated = buildInitialChecklistStateForQuotation(quotation, products);
    const keys = (quotation.items || []).map((it, idx) => it.id || `item-${idx}`);
    setItemsByKey(hydrated);
    setItemKeys(keys);
    setActiveKey(keys[0] || '');

    setIsLoadingImages(true);
    Promise.all(
      (quotation.items || []).map(async (it, idx) => {
        const key = it.id || `item-${idx}`;
        const customImg = hydrated[key]?.customImageData;
        const src = await resolveQuotationItemImageSrc(it, products, customImg);
        return [key, src] as const;
      })
    )
      .then((entries) => {
        if (cancelled) return;
        const map: Record<string, string | null> = {};
        entries.forEach(([k, v]) => {
          map[k] = v;
        });
        setImageMap(map);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingImages(false);
      });

    return () => {
      cancelled = true;
    };
  }, [quotation, products, signerName]);

  if (!quotation) return null;

  const activeConfig = activeKey ? itemsByKey[activeKey] : undefined;
  const activeImageSrc = activeKey ? imageMap[activeKey] : null;

  const updateActiveConfig = (
    updater: (prev: ProductChecklistItemConfig) => ProductChecklistItemConfig
  ) => {
    if (!activeKey) return;
    setItemsByKey((prev) => {
      const curr = prev[activeKey];
      if (!curr) return prev;
      return {
        ...prev,
        [activeKey]: updater(curr)
      };
    });
  };

  const handleToggleMetalBase = (nextHasMetalBase: boolean) => {
    updateActiveConfig((prev) => {
      const updated = { ...prev, hasMetalBase: nextHasMetalBase };
      let nextRows = [...prev.checklistItems];

      if (nextHasMetalBase) {
        const alreadyHasMetalRows = nextRows.some((r) => r.isMetalBaseItem);
        if (!alreadyHasMetalRows) {
          const defaultMetalRows = buildDefaultChecklistRows(updated).filter(
            (r) => r.isMetalBaseItem
          );
          const insertIdx = Math.min(5, nextRows.length);
          nextRows = [
            ...nextRows.slice(0, insertIdx),
            ...defaultMetalRows,
            ...nextRows.slice(insertIdx)
          ];
        }
      } else {
        nextRows = nextRows.filter((r) => !r.isMetalBaseItem);
      }

      return {
        ...updated,
        checklistItems: nextRows
      };
    });
  };

  const handleChangeTemplate = (nextTemplate: ChecklistTemplateType) => {
    updateActiveConfig((prev) => {
      const next = { ...prev, templateType: nextTemplate };
      return {
        ...next,
        checklistItems: buildDefaultChecklistRows(next)
      };
    });
  };

  const handleSyncChecklistFromSpecs = () => {
    updateActiveConfig((prev) => ({
      ...prev,
      checklistItems: buildDefaultChecklistRows(prev)
    }));
    setStatusMessage({
      type: 'success',
      text: 'Checklist points refreshed from current product specifications.'
    });
  };

  const handleUpdateRow = (rowId: string, patch: Partial<ProductChecklistRow>) => {
    updateActiveConfig((prev) => ({
      ...prev,
      checklistItems: prev.checklistItems.map((r) =>
        r.id === rowId ? { ...r, ...patch } : r
      )
    }));
  };

  const handleAddRow = () => {
    const newRow: ProductChecklistRow = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: 'Custom Check Point',
      detail: 'Specify exact inspection requirement',
      checked: false
    };
    updateActiveConfig((prev) => ({
      ...prev,
      checklistItems: [...prev.checklistItems, newRow]
    }));
  };

  const handleDeleteRow = (rowId: string) => {
    updateActiveConfig((prev) => ({
      ...prev,
      checklistItems: prev.checklistItems.filter((r) => r.id !== rowId)
    }));
  };

  const handleUploadCustomImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeKey) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const dataUrl = reader.result;
      setImageMap((prev) => ({ ...prev, [activeKey]: dataUrl }));
      updateActiveConfig((prev) => ({ ...prev, customImageData: dataUrl }));
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const persistChecklistToQuotation = async (markGenerated: boolean) => {
    const cleanItemsMap: Record<string, ProductChecklistItemConfig> = {};
    for (const k of itemKeys) {
      if (itemsByKey[k]) {
        const { customImageData, ...rest } = itemsByKey[k];
        // Avoid writing huge data URLs (>250KB) into Firestore quotation document
        const safeCustomImg =
          customImageData && customImageData.length < 250000 ? customImageData : undefined;
        cleanItemsMap[k] = safeCustomImg ? { ...rest, customImageData: safeCustomImg } : rest;
      }
    }

    const updates: Partial<SavedQuotation> = {
      checklistMeta: {
        customerName: customerName.trim(),
        companyName: companyName.trim(),
        mobileNumber: mobileNumber.trim(),
        email: email.trim(),
        address: address.trim(),
        deliveryDate: deliveryDate.trim(),
        preparedBy: preparedBy.trim(),
        supervisorName: supervisorName.trim(),
        itemsByKey: cleanItemsMap,
        updatedAt: new Date().toISOString()
      }
    };

    if (markGenerated) {
      updates.checklistGeneratedAt = new Date().toISOString();
    }

    await updateQuotation(quotation.docId || quotation.id, updates);
  };

  const handleSaveOnly = async () => {
    setIsSaving(true);
    setStatusMessage(null);
    try {
      await persistChecklistToQuotation(false);
      setStatusMessage({
        type: 'success',
        text: 'Checklist configuration saved to this quotation.'
      });
    } catch (err) {
      console.error('Failed to save checklist:', err);
      setStatusMessage({
        type: 'error',
        text: 'Could not save checklist changes. Please try again.'
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDownloadPdf = async (scope: 'all' | 'current') => {
    const keysToPrint = scope === 'current' && activeKey ? [activeKey] : itemKeys;
    const validItems = keysToPrint
      .map((k) => ({
        config: itemsByKey[k],
        resolvedImageSrc: imageMap[k] || null
      }))
      .filter((x) => Boolean(x.config));

    if (validItems.length === 0) {
      setStatusMessage({
        type: 'error',
        text: 'No products found in this quotation to generate a checklist.'
      });
      return;
    }

    setIsGenerating(true);
    setStatusMessage(null);
    try {
      await generateQuotationChecklistPDF({
        quotationNo: quotation.quotationNo,
        quotationDate: quotation.quotationDate || new Date().toISOString().split('T')[0],
        deliveryDate: deliveryDate.trim() || undefined,
        customerName: customerName.trim() || quotation.buyerName || 'Customer',
        companyName: companyName.trim() || undefined,
        mobileNumber: mobileNumber.trim() || undefined,
        email: email.trim() || undefined,
        address: address.trim() || undefined,
        gstNumber: quotation.gstNumber || undefined,
        preparedBy: preparedBy.trim() || undefined,
        supervisorName: supervisorName.trim() || undefined,
        items: validItems
      });

      try {
        await persistChecklistToQuotation(true);
      } catch (saveErr) {
        console.warn('PDF downloaded, but saving metadata failed:', saveErr);
      }

      setStatusMessage({
        type: 'success',
        text:
          validItems.length === 1
            ? 'A4 Portrait Product Checklist PDF downloaded (1 page).'
            : `A4 Portrait Product Checklist PDF downloaded (${validItems.length} pages — 1 product per page).`
      });
    } catch (err) {
      console.error('Failed to generate checklist PDF:', err);
      setStatusMessage({
        type: 'error',
        text: 'Failed to generate the Product Checklist PDF.'
      });
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[95] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Top Header */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 truncate">
                Product Production Checklist
              </h3>
              <p className="text-xs text-slate-500 flex items-center gap-2 flex-wrap">
                <span className="font-mono font-semibold text-indigo-700">
                  {quotation.quotationNo}
                </span>
                <span>·</span>
                <span>{customerName || quotation.buyerName}</span>
                <span>·</span>
                <span className="tabular-nums">
                  {itemKeys.length} {itemKeys.length === 1 ? 'A4 Portrait Page' : 'A4 Portrait Pages (1 per product)'}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-lg transition-colors cursor-pointer shrink-0"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {statusMessage && (
            <div
              className={`px-4 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
                statusMessage.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <span>{statusMessage.text}</span>
              <button
                type="button"
                onClick={() => setStatusMessage(null)}
                className="text-current opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Section 1: Customer Information (First Page) */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => setShowCustomerEditor((v) => !v)}
              className="w-full px-4 py-3 bg-slate-50 hover:bg-slate-100/80 transition-colors flex items-center justify-between gap-3 text-left cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <User className="w-4 h-4 text-slate-600" />
                <div>
                  <span className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                    Customer & Order Information
                  </span>
                  <span className="text-xs text-slate-500 ml-2">
                    (Printed on Page 1 header)
                  </span>
                </div>
              </div>
              {showCustomerEditor ? (
                <ChevronUp className="w-4 h-4 text-slate-500" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-500" />
              )}
            </button>

            {showCustomerEditor && (
              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 border-t border-slate-200">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Customer Name
                  </label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                    placeholder="Buyer Name"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Company / Firm
                  </label>
                  <input
                    type="text"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                    placeholder="Optional Company Name"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Mobile Number
                  </label>
                  <input
                    type="text"
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                    placeholder="Mobile Number"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Target Dispatch Date
                  </label>
                  <input
                    type="date"
                    value={deliveryDate}
                    onChange={(e) => setDeliveryDate(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Delivery / Site Address
                  </label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                    placeholder="Site or Billing Address"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Prepared By
                  </label>
                  <input
                    type="text"
                    value={preparedBy}
                    onChange={(e) => setPreparedBy(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                    placeholder="Sales / Designer Name"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Production Supervisor
                  </label>
                  <input
                    type="text"
                    value={supervisorName}
                    onChange={(e) => setSupervisorName(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                    placeholder="Factory Supervisor"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Product Switcher Tabs (if quotation has multiple items) */}
          {itemKeys.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {itemKeys.map((key, idx) => {
                const cfg = itemsByKey[key];
                const isActive = key === activeKey;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActiveKey(key)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:text-slate-900'
                    }`}
                  >
                    Page {idx + 1}: {cfg?.productName || `Item ${idx + 1}`} (×{cfg?.quantity || 1})
                  </button>
                );
              })}
            </div>
          )}

          {/* Active Product Editor */}
          {activeConfig && (
            <div className="space-y-5">
              {/* Split: Product Picture (Left) + Product Specifications (Right) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Left: Large Product Picture */}
                <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white flex flex-col overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                      Product Picture
                    </span>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Replace Photo</span>
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleUploadCustomImage}
                      className="hidden"
                    />
                  </div>
                  <div className="flex-1 min-h-[230px] p-4 flex items-center justify-center bg-white">
                    {isLoadingImages ? (
                      <div className="flex flex-col items-center gap-2 text-slate-400">
                        <Loader2 className="w-6 h-6 animate-spin" />
                        <span className="text-xs">Loading product image...</span>
                      </div>
                    ) : activeImageSrc ? (
                      <img
                        src={activeImageSrc}
                        alt={activeConfig.productName}
                        referrerPolicy="no-referrer"
                        className="max-h-60 w-full object-contain rounded-lg"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-2 text-slate-400 text-center px-4">
                        <ImageIcon className="w-10 h-10 text-slate-300" />
                        <p className="text-xs">No product photo found.</p>
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="mt-1 px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg cursor-pointer"
                        >
                          Upload Photo
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-900 truncate">
                      {activeConfig.productName}
                    </span>
                    <span className="font-mono font-bold text-amber-800 shrink-0 tabular-nums">
                      Qty: {activeConfig.quantity}
                    </span>
                  </div>
                </div>

                {/* Right: Product Specifications */}
                <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                      Product Specifications
                    </span>
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] font-semibold text-slate-500">
                        Checklist Type:
                      </label>
                      <select
                        value={activeConfig.templateType}
                        onChange={(e) =>
                          handleChangeTemplate(e.target.value as ChecklistTemplateType)
                        }
                        className="text-xs font-semibold bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-slate-800 cursor-pointer"
                      >
                        {(
                          Object.entries(CHECKLIST_TEMPLATE_LABELS) as Array<
                            [ChecklistTemplateType, string]
                          >
                        ).map(([val, lbl]) => (
                          <option key={val} value={val}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Size / Dimensions
                      </label>
                      <input
                        type="text"
                        value={activeConfig.size}
                        onChange={(e) =>
                          updateActiveConfig((p) => ({ ...p, size: e.target.value }))
                        }
                        className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                        placeholder="e.g., 1800 x 750 x 750 mm"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Side Return / Storage Size
                      </label>
                      <input
                        type="text"
                        value={activeConfig.returnSize}
                        onChange={(e) =>
                          updateActiveConfig((p) => ({ ...p, returnSize: e.target.value }))
                        }
                        className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                        placeholder="Optional (e.g., 1500 x 450 x 650 mm)"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Board / Core Material
                      </label>
                      <input
                        type="text"
                        value={activeConfig.material}
                        onChange={(e) =>
                          updateActiveConfig((p) => ({ ...p, material: e.target.value }))
                        }
                        className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                        placeholder="e.g., 25mm Top / 18mm Body PLPB"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Edge Banding
                      </label>
                      <input
                        type="text"
                        value={activeConfig.edgeBanding}
                        onChange={(e) =>
                          updateActiveConfig((p) => ({ ...p, edgeBanding: e.target.value }))
                        }
                        className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                        placeholder="e.g., 2mm PVC (Top) & 0.8mm PVC (Body)"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Top / Shutter Color
                      </label>
                      <input
                        type="text"
                        value={activeConfig.topColor}
                        onChange={(e) =>
                          updateActiveConfig((p) => ({ ...p, topColor: e.target.value }))
                        }
                        className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                        placeholder="e.g., Classic Walnut"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Body / Carcass Color
                      </label>
                      <input
                        type="text"
                        value={activeConfig.bodyColor}
                        onChange={(e) =>
                          updateActiveConfig((p) => ({ ...p, bodyColor: e.target.value }))
                        }
                        className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-amber-50/30"
                        placeholder="e.g., Charcoal Black / Frosty White"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        {activeConfig.templateType === 'storage'
                          ? 'Shelves / Compartments'
                          : 'Side Storage / Return Unit'}
                      </label>
                      <input
                        type="text"
                        value={activeConfig.sideStorage}
                        onChange={(e) =>
                          updateActiveConfig((p) => ({ ...p, sideStorage: e.target.value }))
                        }
                        className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                        placeholder="e.g., 2 Drawer, 1 Shutter & Open Shelf"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Electrical / Wire Management
                      </label>
                      <input
                        type="text"
                        value={activeConfig.electrical}
                        onChange={(e) =>
                          updateActiveConfig((p) => ({ ...p, electrical: e.target.value }))
                        }
                        className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                        placeholder="e.g., Flip-Top Power Box / Grommet"
                      />
                    </div>

                    {/* Conditional Metal Base Specification Panel */}
                    <div className="sm:col-span-2 pt-2 border-t border-slate-200">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                        <div className="flex items-center gap-2">
                          <Wrench className="w-4 h-4 text-blue-700" />
                          <span className="text-xs font-bold text-slate-900">
                            Metal Base / Frame Specification
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleMetalBase(!activeConfig.hasMetalBase)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                            activeConfig.hasMetalBase
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {activeConfig.hasMetalBase ? (
                            <CheckSquare className="w-3.5 h-3.5" />
                          ) : (
                            <Square className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {activeConfig.hasMetalBase
                              ? 'Has Metal Base (Included)'
                              : 'No Metal Base'}
                          </span>
                        </button>
                      </div>

                      {activeConfig.hasMetalBase && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-blue-50/70 border border-blue-200">
                          <div>
                            <label className="block text-[11px] font-semibold text-blue-900 mb-1">
                              Metal Frame / Pipe Specification
                            </label>
                            <input
                              type="text"
                              value={activeConfig.metalBaseSpec}
                              onChange={(e) =>
                                updateActiveConfig((p) => ({
                                  ...p,
                                  metalBaseSpec: e.target.value
                                }))
                              }
                              className="w-full px-3 py-1.5 text-xs bg-white border border-blue-200 rounded-lg"
                              placeholder="e.g., CRCA 40x40mm Tube (16 Gauge)"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-blue-900 mb-1">
                              Powder Coat Color & Finish
                            </label>
                            <input
                              type="text"
                              value={activeConfig.metalBaseFinish}
                              onChange={(e) =>
                                updateActiveConfig((p) => ({
                                  ...p,
                                  metalBaseFinish: e.target.value
                                }))
                              }
                              className="w-full px-3 py-1.5 text-xs bg-white border border-blue-200 rounded-lg"
                              placeholder="e.g., Matte Black Powder Coat + Levelers"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Special Factory / Site Notes (Optional)
                      </label>
                      <input
                        type="text"
                        value={activeConfig.specialNotes}
                        onChange={(e) =>
                          updateActiveConfig((p) => ({ ...p, specialNotes: e.target.value }))
                        }
                        className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                        placeholder="Any special instruction to highlight above the sign-off bar"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Product Checklist Table Editor */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                      Checklist Items — {CHECKLIST_TEMPLATE_LABELS[activeConfig.templateType]}
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      All {activeConfig.checklistItems.length} checkpoints are formatted to fit cleanly on 1 A4 Portrait page.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSyncChecklistFromSpecs}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors cursor-pointer"
                      title="Regenerate default checklist text from the specifications edited above"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Sync from Specs</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleAddRow}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Point</span>
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-slate-200">
                  {activeConfig.checklistItems.map((row, idx) => (
                    <div
                      key={row.id}
                      className={`px-4 py-2.5 grid grid-cols-12 gap-2.5 items-center ${
                        row.isMetalBaseItem ? 'bg-blue-50/40' : 'bg-white'
                      }`}
                    >
                      <div className="col-span-1 flex items-center gap-2">
                        <span className="text-xs font-mono font-bold text-slate-400 tabular-nums w-4">
                          {idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleUpdateRow(row.id, { checked: !row.checked })}
                          className="text-slate-600 hover:text-emerald-700 cursor-pointer"
                          title={row.checked ? 'Mark unchecked for print' : 'Pre-check in PDF'}
                        >
                          {row.checked ? (
                            <CheckSquare className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400" />
                          )}
                        </button>
                      </div>
                      <div className="col-span-11 sm:col-span-4">
                        <input
                          type="text"
                          value={row.label}
                          onChange={(e) => handleUpdateRow(row.id, { label: e.target.value })}
                          className={`w-full px-2.5 py-1.5 text-xs font-semibold border rounded-lg ${
                            row.isMetalBaseItem
                              ? 'border-blue-200 bg-white text-blue-900'
                              : 'border-slate-200 bg-white text-slate-900'
                          }`}
                          placeholder="Checkpoint Title"
                        />
                      </div>
                      <div className="col-span-10 sm:col-span-6">
                        <input
                          type="text"
                          value={row.detail}
                          onChange={(e) => handleUpdateRow(row.id, { detail: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg text-slate-700 bg-white"
                          placeholder="Specification / Inspection detail"
                        />
                      </div>
                      <div className="col-span-2 sm:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => handleDeleteRow(row.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                          title="Remove checkpoint"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-500">
            Format: <strong className="text-slate-800">A4 Portrait (1 Product / Page)</strong>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleSaveOnly}
              disabled={isSaving || isGenerating}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSaving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>Save Draft</span>
            </button>

            {itemKeys.length > 1 && (
              <button
                type="button"
                onClick={() => handleDownloadPdf('current')}
                disabled={isGenerating}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Current Item (1 Page)</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleDownloadPdf('all')}
              disabled={isGenerating}
              className="inline-flex items-center gap-2 px-5 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-sm transition-colors cursor-pointer disabled:opacity-50"
            >
              {isGenerating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>
                {itemKeys.length > 1
                  ? `Download All Checklists (${itemKeys.length} A4 Pages)`
                  : 'Download A4 Checklist PDF'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
