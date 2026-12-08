import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Search,
  Plus,
  Minus,
  Trash2,
  Package,
  Receipt,
  Check,
  Copy,
  Download,
  ScanLine,
  RefreshCw,
  ImageIcon,
  QrCode,
  CheckCircle2,
  Clock,
  Tag
} from 'lucide-react';
import QRCode from 'qrcode';
import {
  ShowroomStockItem,
  ShowroomQrUnit,
  ShowroomBillItem,
  ShowroomPaymentMode,
  ShowroomPaymentStatus,
  SHOWROOM_CATEGORIES,
  SHOWROOM_FLOOR_ZONES,
  generateShowroomSku,
  generateShowroomBillNo,
  getWeekDateRangeLabel,
  buildShowroomQrScanUrl,
  extractQrCodeFromScan
} from '../lib/showroom';
import { Product, parsePriceNumber } from '../lib/products';

function resolveProductPrice(p: Product): number {
  const direct =
    (typeof p.salesRate === 'number' && p.salesRate > 0 ? p.salesRate : 0) ||
    parsePriceNumber(p.price) ||
    parsePriceNumber(p.details?.totalUnitPrice) ||
    parsePriceNumber(p.details?.perUnitPrice);
  if (direct > 0) return direct;
  const variantPrices = (p.variants || [])
    .map((v) => Number(v?.price) || 0)
    .filter((n) => n > 0);
  return variantPrices.length > 0 ? Math.min(...variantPrices) : 0;
}

function resolveProductThumb(p: Product): string {
  return (
    p.thumbnailData ||
    p.productImageData ||
    p.details?.productImageData ||
    p.images?.[0] ||
    p.details?.images?.[0] ||
    ''
  );
}

// ---------- 1. ADD / EDIT SHOWROOM STOCK MODAL ----------

export interface ShowroomStockFormPayload {
  sku: string;
  productId?: string;
  productName: string;
  category: string;
  floorZone: string;
  dimensions: string;
  finishColor: string;
  quantity: number;
  minStockLevel: number;
  unitPrice: number;
  costPrice: number;
  imageData: string;
  notes: string;
}

export function ShowroomStockModal({
  isOpen,
  onClose,
  onSave,
  editingItem,
  catalogProducts
}: {
  isOpen: boolean;
  onClose: () => void;
  onSave: (payload: ShowroomStockFormPayload) => Promise<void>;
  editingItem: ShowroomStockItem | null;
  catalogProducts: Product[];
}) {
  const [entryMode, setEntryMode] = useState<'catalog' | 'manual'>('catalog');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [selectedCatalogId, setSelectedCatalogId] = useState<string>('');

  const [sku, setSku] = useState('');
  const [productName, setProductName] = useState('');
  const [category, setCategory] = useState<string>(SHOWROOM_CATEGORIES[0]);
  const [floorZone, setFloorZone] = useState<string>(SHOWROOM_FLOOR_ZONES[0]);
  const [dimensions, setDimensions] = useState('');
  const [finishColor, setFinishColor] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [minStockLevel, setMinStockLevel] = useState(2);
  const [unitPrice, setUnitPrice] = useState(0);
  const [costPrice, setCostPrice] = useState(0);
  const [imageData, setImageData] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    if (editingItem) {
      setEntryMode('manual');
      setSelectedCatalogId(editingItem.productId || '');
      setSku(editingItem.sku || generateShowroomSku(editingItem.category));
      setProductName(editingItem.productName || '');
      setCategory(editingItem.category || SHOWROOM_CATEGORIES[0]);
      setFloorZone(editingItem.floorZone || SHOWROOM_FLOOR_ZONES[0]);
      setDimensions(editingItem.dimensions || '');
      setFinishColor(editingItem.finishColor || '');
      setQuantity(Number(editingItem.quantity) || 0);
      setMinStockLevel(Number(editingItem.minStockLevel) || 2);
      setUnitPrice(Number(editingItem.unitPrice) || 0);
      setCostPrice(Number(editingItem.costPrice) || 0);
      setImageData(editingItem.imageData || '');
      setNotes(editingItem.notes || '');
    } else {
      setEntryMode(catalogProducts.length > 0 ? 'catalog' : 'manual');
      setCatalogSearch('');
      setSelectedCatalogId('');
      setSku(generateShowroomSku('WRK'));
      setProductName('');
      setCategory(SHOWROOM_CATEGORIES[0]);
      setFloorZone(SHOWROOM_FLOOR_ZONES[0]);
      setDimensions('');
      setFinishColor('');
      setQuantity(2);
      setMinStockLevel(2);
      setUnitPrice(0);
      setCostPrice(0);
      setImageData('');
      setNotes('');
    }
  }, [isOpen, editingItem, catalogProducts.length]);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    const list = catalogProducts.filter((p) => {
      if (!q) return true;
      return (
        (p.name || p.productName || '').toLowerCase().includes(q) ||
        (p.category || p.details?.category || '').toLowerCase().includes(q) ||
        (p.specification || '').toLowerCase().includes(q)
      );
    });
    return list.slice(0, 40);
  }, [catalogProducts, catalogSearch]);

  const handleSelectCatalogProduct = (p: Product) => {
    const pId = p.docId || p.id || '';
    const name = p.name || p.productName || 'Untitled Product';
    const cat = p.category || p.details?.category || SHOWROOM_CATEGORIES[0];
    const price = resolveProductPrice(p);
    const thumb = resolveProductThumb(p);

    setSelectedCatalogId(pId);
    setProductName(name);
    setCategory(cat);
    setUnitPrice(price);
    setImageData(thumb);
    setDimensions(p.specification || (p.details as any)?.size || (p.details as any)?.dimensions || '');
    setSku(generateShowroomSku(cat));
    setErrorMsg('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productName.trim()) {
      setErrorMsg('Please enter or select a product name.');
      return;
    }
    if (!sku.trim()) {
      setErrorMsg('Please enter or generate a showroom SKU code.');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      await onSave({
        sku: sku.trim().toUpperCase(),
        productId: selectedCatalogId || undefined,
        productName: productName.trim(),
        category: category.trim() || SHOWROOM_CATEGORIES[0],
        floorZone: floorZone.trim() || SHOWROOM_FLOOR_ZONES[0],
        dimensions: dimensions.trim(),
        finishColor: finishColor.trim(),
        quantity: Math.max(0, Number(quantity) || 0),
        minStockLevel: Math.max(0, Number(minStockLevel) || 0),
        unitPrice: Math.max(0, Number(unitPrice) || 0),
        costPrice: Math.max(0, Number(costPrice) || 0),
        imageData,
        notes: notes.trim()
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save showroom stock item.');
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {editingItem ? 'Edit Showroom Stock Item' : 'Add Showroom Stock'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Assign a scannable SKU, floor display zone, unit count, and showroom selling price
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!editingItem && catalogProducts.length > 0 && (
          <div className="px-6 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 flex-wrap">
            <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg">
              <button
                type="button"
                onClick={() => setEntryMode('catalog')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  entryMode === 'catalog'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Import from Catalog ({catalogProducts.length})
              </button>
              <button
                type="button"
                onClick={() => setEntryMode('manual')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  entryMode === 'manual'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Manual Entry
              </button>
            </div>
            {selectedCatalogId && (
              <span className="text-xs text-emerald-700 font-medium">
                Linked to catalog product
              </span>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {!editingItem && entryMode === 'catalog' && (
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <div className="p-3 border-b border-slate-200 bg-slate-50/70 flex items-center gap-2">
                <Search className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Search pre-uploaded catalog products to stock in showroom..."
                  className="w-full bg-transparent text-sm text-slate-800 placeholder:text-slate-400 outline-none"
                />
                {catalogSearch && (
                  <button
                    type="button"
                    onClick={() => setCatalogSearch('')}
                    className="text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <div className="max-h-48 overflow-y-auto divide-y divide-slate-200">
                {filteredCatalog.length === 0 ? (
                  <div className="p-5 text-center text-xs text-slate-500">
                    No catalog products match &ldquo;{catalogSearch}&rdquo;. Switch to Manual Entry to add a custom showroom item.
                  </div>
                ) : (
                  filteredCatalog.map((prod) => {
                    const pId = prod.docId || prod.id || '';
                    const isSelected = selectedCatalogId === pId;
                    const price = resolveProductPrice(prod);
                    const thumb = resolveProductThumb(prod);
                    return (
                      <button
                        key={pId}
                        type="button"
                        onClick={() => handleSelectCatalogProduct(prod)}
                        className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                          isSelected ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-md border border-slate-200 bg-white flex items-center justify-center overflow-hidden shrink-0">
                            {thumb ? (
                              <img
                                src={thumb}
                                alt={prod.name || prod.productName || 'Product'}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-contain p-0.5"
                              />
                            ) : (
                              <Package className="w-4 h-4 text-slate-300" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 truncate">
                              {prod.name || prod.productName}
                            </p>
                            <p className="text-xs text-slate-500 truncate">
                              {prod.category || prod.details?.category || 'General'}
                              {prod.specification ? ` · ${prod.specification}` : ''}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="text-xs font-mono font-semibold text-slate-800 tabular-nums">
                            {price > 0 ? `₹${price.toLocaleString('en-IN')}` : 'Custom'}
                          </span>
                          <span
                            className={`text-xs font-semibold px-2.5 py-1 rounded-md ${
                              isSelected
                                ? 'bg-indigo-600 text-white'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {isSelected ? 'Selected' : 'Select'}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs font-medium text-rose-700">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Product Name *
              </label>
              <input
                type="text"
                required
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                placeholder="e.g., Alfa 4-Seater Modular Workstation"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Showroom SKU / Barcode *
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  required
                  value={sku}
                  onChange={(e) => setSku(e.target.value.toUpperCase())}
                  placeholder="SRK-WRK-1042"
                  className="flex-1 px-3 py-2 text-sm font-mono uppercase border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
                />
                <button
                  type="button"
                  onClick={() => setSku(generateShowroomSku(category))}
                  className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1"
                  title="Generate new SKU"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Auto
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
              >
                {SHOWROOM_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                {!SHOWROOM_CATEGORIES.includes(category as any) && category && (
                  <option value={category}>{category}</option>
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Floor Display / Storage Zone
              </label>
              <select
                value={floorZone}
                onChange={(e) => setFloorZone(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
              >
                {SHOWROOM_FLOOR_ZONES.map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Dimensions / Spec
              </label>
              <input
                type="text"
                value={dimensions}
                onChange={(e) => setDimensions(e.target.value)}
                placeholder="e.g., 1200 x 600 x 750 mm"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Finish / Color
              </label>
              <input
                type="text"
                value={finishColor}
                onChange={(e) => setFinishColor(e.target.value)}
                placeholder="e.g., Classic Walnut / Matte Black"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Available Qty *
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Low Stock Alert At
                </label>
                <input
                  type="number"
                  min={0}
                  value={minStockLevel}
                  onChange={(e) => setMinStockLevel(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Selling Price (₹) *
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  value={unitPrice}
                  onChange={(e) => setUnitPrice(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Cost Price (₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={costPrice}
                  onChange={(e) => setCostPrice(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Showroom Notes
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Display condition, assembly status, or bay instructions..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {saving ? 'Saving...' : editingItem ? 'Save Changes' : 'Add to Showroom Stock'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ---------- 2. CREATE SHOWROOM BILL MODAL (2-COLUMN POS SPLIT) ----------

export interface CreateShowroomBillPayload {
  billNo: string;
  billDate: string;
  customerName: string;
  customerMobile: string;
  customerCompany: string;
  customerGst: string;
  customerAddress: string;
  items: ShowroomBillItem[];
  subtotal: number;
  discountTotal: number;
  gstRate: number;
  gstAmount: number;
  grandTotal: number;
  paymentMode: ShowroomPaymentMode;
  paymentStatus: ShowroomPaymentStatus;
  paidAmount: number;
  notes: string;
  downloadPdf: boolean;
}

export function ShowroomBillModal({
  isOpen,
  onClose,
  onCreateBill,
  stockItems,
  initialPreselectedItem
}: {
  isOpen: boolean;
  onClose: () => void;
  onCreateBill: (payload: CreateShowroomBillPayload) => Promise<void>;
  stockItems: ShowroomStockItem[];
  initialPreselectedItem?: ShowroomStockItem | null;
}) {
  const [billNo, setBillNo] = useState(generateShowroomBillNo());
  const [billDate, setBillDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [customerCompany, setCustomerCompany] = useState('');
  const [customerGst, setCustomerGst] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [paymentMode, setPaymentMode] = useState<ShowroomPaymentMode>('UPI');
  const [paymentStatus, setPaymentStatus] = useState<ShowroomPaymentStatus>('paid');
  const [paidAmountInput, setPaidAmountInput] = useState<string>('');
  const [gstRate, setGstRate] = useState<number>(18);
  const [notes, setNotes] = useState('');

  const [stockSearch, setStockSearch] = useState('');
  const [skuQuickScan, setSkuQuickScan] = useState('');
  const [items, setItems] = useState<ShowroomBillItem[]>([]);
  const [manualName, setManualName] = useState('');
  const [manualPrice, setManualPrice] = useState('');
  const [showManualRow, setShowManualRow] = useState(false);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setBillNo(generateShowroomBillNo());
    setBillDate(new Date().toISOString().slice(0, 10));
    setCustomerName('');
    setCustomerMobile('');
    setCustomerCompany('');
    setCustomerGst('');
    setCustomerAddress('');
    setPaymentMode('UPI');
    setPaymentStatus('paid');
    setPaidAmountInput('');
    setGstRate(18);
    setNotes('');
    setStockSearch('');
    setSkuQuickScan('');
    setShowManualRow(false);
    setManualName('');
    setManualPrice('');
    setErrorMsg('');

    if (initialPreselectedItem) {
      const price = Number(initialPreselectedItem.unitPrice) || 0;
      setItems([
        {
          stockItemId: initialPreselectedItem.docId || initialPreselectedItem.id,
          sku: initialPreselectedItem.sku,
          productName: initialPreselectedItem.productName,
          category: initialPreselectedItem.category,
          quantity: 1,
          unitPrice: price,
          discountPct: 0,
          lineTotal: price
        }
      ]);
    } else {
      setItems([]);
    }
  }, [isOpen, initialPreselectedItem]);

  const filteredStock = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return stockItems.filter((s) => {
      if (!q) return true;
      return (
        s.productName.toLowerCase().includes(q) ||
        s.sku.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        s.floorZone.toLowerCase().includes(q)
      );
    });
  }, [stockItems, stockSearch]);

  const recalcLine = (item: ShowroomBillItem): ShowroomBillItem => {
    const gross = item.quantity * item.unitPrice;
    const disc = gross * (Math.min(100, Math.max(0, item.discountPct)) / 100);
    return { ...item, lineTotal: Math.max(0, gross - disc) };
  };

  const addStockToBill = (stock: ShowroomStockItem) => {
    const stockId = stock.docId || stock.id;
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.stockItemId === stockId);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = recalcLine({ ...next[idx], quantity: next[idx].quantity + 1 });
        return next;
      }
      const price = Number(stock.unitPrice) || 0;
      return [
        ...prev,
        {
          stockItemId: stockId,
          sku: stock.sku,
          productName: stock.productName,
          category: stock.category,
          quantity: 1,
          unitPrice: price,
          discountPct: 0,
          lineTotal: price
        }
      ];
    });
    setErrorMsg('');
  };

  const decrementStockFromBill = (stockId: string) => {
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.stockItemId === stockId);
      if (idx < 0) return prev;
      if (prev[idx].quantity <= 1) {
        return prev.filter((_, i) => i !== idx);
      }
      const next = [...prev];
      next[idx] = recalcLine({ ...next[idx], quantity: next[idx].quantity - 1 });
      return next;
    });
  };

  const handleQuickScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = extractQrCodeFromScan(skuQuickScan);
    if (!code) return;
    const baseSku = code.replace(/-U\d+$/i, '');
    const match = stockItems.find(
      (s) => s.sku.toUpperCase() === code || s.sku.toUpperCase() === baseSku
    );
    if (match) {
      addStockToBill(match);
      setSkuQuickScan('');
      setErrorMsg('');
    } else {
      setErrorMsg(`No showroom stock item matched QR / SKU "${code}".`);
    }
  };

  const handleAddManualItem = () => {
    if (!manualName.trim()) return;
    const price = Math.max(0, Number(manualPrice) || 0);
    setItems((prev) => [
      ...prev,
      {
        sku: 'CUSTOM',
        productName: manualName.trim(),
        category: 'Showroom Custom',
        quantity: 1,
        unitPrice: price,
        discountPct: 0,
        lineTotal: price
      }
    ]);
    setManualName('');
    setManualPrice('');
    setShowManualRow(false);
    setErrorMsg('');
  };

  const totals = useMemo(() => {
    const gross = items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
    const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);
    const discountTotal = Math.max(0, gross - subtotal);
    const gstAmount = subtotal * (gstRate / 100);
    const grandTotal = subtotal + gstAmount;
    return { subtotal, discountTotal, gstAmount, grandTotal };
  }, [items, gstRate]);

  const resolvedPaidAmount =
    paymentStatus === 'paid'
      ? totals.grandTotal
      : paymentStatus === 'pending'
      ? 0
      : Math.min(totals.grandTotal, Math.max(0, Number(paidAmountInput) || 0));

  const submitBill = async (downloadPdf: boolean) => {
    if (!customerName.trim()) {
      setErrorMsg('Please enter the customer name.');
      return;
    }
    if (items.length === 0) {
      setErrorMsg('Add at least one product to generate a showroom bill.');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      await onCreateBill({
        billNo,
        billDate,
        customerName: customerName.trim(),
        customerMobile: customerMobile.trim(),
        customerCompany: customerCompany.trim(),
        customerGst: customerGst.trim().toUpperCase(),
        customerAddress: customerAddress.trim(),
        items,
        subtotal: totals.subtotal,
        discountTotal: totals.discountTotal,
        gstRate,
        gstAmount: totals.gstAmount,
        grandTotal: totals.grandTotal,
        paymentMode,
        paymentStatus,
        paidAmount: resolvedPaidAmount,
        notes: notes.trim(),
        downloadPdf
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save showroom bill.');
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Receipt className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 truncate">
                New Showroom Bill · <span className="font-mono text-indigo-700">{billNo}</span>
              </h3>
              <p className="text-xs text-slate-500">
                Scan or pick items from showroom stock on the left; billed quantities deduct from floor stock automatically
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
            aria-label="Close billing modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {errorMsg && (
            <div className="mb-4 p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs font-medium text-rose-700">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* LEFT: STOCK PICKER & BARCODE SCAN */}
            <div className="lg:col-span-6 border border-slate-200 rounded-lg overflow-hidden bg-white">
              <div className="p-3.5 border-b border-slate-200 bg-slate-50 space-y-2.5">
                <form onSubmit={handleQuickScanSubmit} className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <ScanLine className="w-4 h-4 text-indigo-600 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={skuQuickScan}
                      onChange={(e) => setSkuQuickScan(e.target.value)}
                      placeholder="Scan barcode or type SKU and press Enter..."
                      className="w-full pl-9 pr-3 py-2 text-xs font-mono uppercase bg-white border border-indigo-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-3 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Scan Add
                  </button>
                </form>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={stockSearch}
                      onChange={(e) => setStockSearch(e.target.value)}
                      placeholder="Search showroom stock by name, SKU, or zone..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowManualRow((v) => !v)}
                    className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    + Custom Item
                  </button>
                </div>

                {showManualRow && (
                  <div className="pt-2 border-t border-slate-200 flex items-center gap-2">
                    <input
                      type="text"
                      value={manualName}
                      onChange={(e) => setManualName(e.target.value)}
                      placeholder="Custom item name"
                      className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-md outline-none"
                    />
                    <input
                      type="number"
                      min={0}
                      value={manualPrice}
                      onChange={(e) => setManualPrice(e.target.value)}
                      placeholder="Price ₹"
                      className="w-24 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddManualItem}
                      className="px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-md whitespace-nowrap cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                )}
              </div>

              <div className="max-h-[430px] overflow-y-auto divide-y divide-slate-200">
                {filteredStock.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    {stockItems.length === 0
                      ? 'No items in Showroom Stock yet. Use "+ Custom Item" above or add stock in the Stock sub-tab.'
                      : 'No showroom stock matches your search.'}
                  </div>
                ) : (
                  filteredStock.map((s) => {
                    const sid = s.docId || s.id;
                    const inBill = items.find((i) => i.stockItemId === sid);
                    return (
                      <div
                        key={sid}
                        className="px-3.5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-11 h-11 rounded-md border border-slate-200 bg-white flex items-center justify-center overflow-hidden shrink-0">
                            {s.imageData ? (
                              <img
                                src={s.imageData}
                                alt={s.productName}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-contain p-0.5"
                              />
                            ) : (
                              <Package className="w-4 h-4 text-slate-300" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 truncate">
                              {s.productName}
                            </p>
                            <p className="text-xs text-slate-500 truncate">
                              <span className="font-mono text-slate-600">{s.sku}</span>
                              {' · '}
                              <span>{s.floorZone}</span>
                              {' · '}
                              <span
                                className={
                                  s.quantity <= 0
                                    ? 'text-rose-600 font-semibold'
                                    : s.quantity <= s.minStockLevel
                                    ? 'text-amber-600 font-semibold'
                                    : 'text-emerald-700 font-semibold'
                                }
                              >
                                {s.quantity} in stock
                              </span>
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <span className="text-sm font-mono font-bold text-slate-900 tabular-nums">
                            ₹{Number(s.unitPrice || 0).toLocaleString('en-IN')}
                          </span>
                          {inBill ? (
                            <div className="inline-flex items-center border border-indigo-200 bg-indigo-50 rounded-lg overflow-hidden">
                              <button
                                type="button"
                                onClick={() => decrementStockFromBill(sid)}
                                className="px-2 py-1.5 text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="px-2.5 text-xs font-mono font-bold text-indigo-900 tabular-nums">
                                {inBill.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => addStockToBill(s)}
                                className="px-2 py-1.5 text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => addStockToBill(s)}
                              className="px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg whitespace-nowrap cursor-pointer"
                            >
                              + Add
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* RIGHT: CUSTOMER + LIVE BILL SUMMARY */}
            <div className="lg:col-span-6 space-y-4">
              <div className="border border-slate-200 rounded-lg p-4 space-y-3 bg-slate-50/40">
                <div className="text-xs font-bold text-slate-800">Customer & Payment Details</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Customer Name *"
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <input
                    type="text"
                    value={customerMobile}
                    onChange={(e) => setCustomerMobile(e.target.value)}
                    placeholder="Mobile Number"
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <input
                    type="text"
                    value={customerCompany}
                    onChange={(e) => setCustomerCompany(e.target.value)}
                    placeholder="Company Name (Optional)"
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <input
                    type="text"
                    value={customerGst}
                    onChange={(e) => setCustomerGst(e.target.value.toUpperCase())}
                    placeholder="Customer GSTIN (Optional)"
                    className="px-3 py-2 text-xs font-mono uppercase bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <input
                    type="date"
                    value={billDate}
                    onChange={(e) => setBillDate(e.target.value)}
                    className="px-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value as ShowroomPaymentMode)}
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="UPI">UPI</option>
                    <option value="Cash">Cash</option>
                    <option value="Card">Card</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Credit / Partial">Credit / Partial</option>
                  </select>
                  <select
                    value={paymentStatus}
                    onChange={(e) => setPaymentStatus(e.target.value as ShowroomPaymentStatus)}
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="paid">Payment Status: Paid</option>
                    <option value="partial">Payment Status: Partial</option>
                    <option value="pending">Payment Status: Pending</option>
                  </select>
                  <select
                    value={gstRate}
                    onChange={(e) => setGstRate(Number(e.target.value))}
                    className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value={18}>GST 18%</option>
                    <option value={12}>GST 12%</option>
                    <option value={5}>GST 5%</option>
                    <option value={0}>No GST (0%)</option>
                  </select>
                </div>
                {paymentStatus === 'partial' && (
                  <input
                    type="number"
                    min={0}
                    max={totals.grandTotal}
                    value={paidAmountInput}
                    onChange={(e) => setPaidAmountInput(e.target.value)}
                    placeholder={`Amount Paid Now (Max ₹${Math.round(totals.grandTotal)})`}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white border border-amber-300 rounded-lg outline-none focus:ring-2 focus:ring-amber-500"
                  />
                )}
              </div>

              {/* LIVE BILL ITEMS */}
              <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
                <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    Bill Items ({items.length})
                  </span>
                  <span className="text-xs font-mono font-bold text-slate-900 tabular-nums">
                    Grand Total: ₹{totals.grandTotal.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                  </span>
                </div>

                {items.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    Select products from the showroom stock list on the left or scan a barcode to start billing.
                  </div>
                ) : (
                  <div className="max-h-52 overflow-y-auto divide-y divide-slate-200">
                    {items.map((item, idx) => (
                      <div key={`${item.sku}-${idx}`} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-slate-900 truncate">{item.productName}</p>
                          <p className="text-[11px] font-mono text-slate-500">{item.sku}</p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <input
                            type="number"
                            min={1}
                            value={item.quantity}
                            onChange={(e) => {
                              const q = Math.max(1, Number(e.target.value) || 1);
                              setItems((prev) =>
                                prev.map((it, i) => (i === idx ? recalcLine({ ...it, quantity: q }) : it))
                              );
                            }}
                            className="w-14 px-2 py-1 text-xs font-mono tabular-nums border border-slate-200 rounded-md text-center"
                            title="Quantity"
                          />
                          <input
                            type="number"
                            min={0}
                            value={item.unitPrice}
                            onChange={(e) => {
                              const p = Math.max(0, Number(e.target.value) || 0);
                              setItems((prev) =>
                                prev.map((it, i) => (i === idx ? recalcLine({ ...it, unitPrice: p }) : it))
                              );
                            }}
                            className="w-24 px-2 py-1 text-xs font-mono tabular-nums border border-slate-200 rounded-md text-right"
                            title="Unit Price ₹"
                          />
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={item.discountPct}
                            onChange={(e) => {
                              const d = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                              setItems((prev) =>
                                prev.map((it, i) => (i === idx ? recalcLine({ ...it, discountPct: d }) : it))
                              );
                            }}
                            className="w-14 px-1.5 py-1 text-xs font-mono tabular-nums border border-slate-200 rounded-md text-center"
                            title="Discount %"
                          />
                          <span className="w-24 text-right text-xs font-mono font-bold text-slate-900 tabular-nums">
                            ₹{item.lineTotal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                          </span>
                          <button
                            type="button"
                            onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            title="Remove item"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 space-y-1 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal</span>
                    <span className="font-mono tabular-nums">
                      ₹{totals.subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>GST ({gstRate}%)</span>
                    <span className="font-mono tabular-nums">
                      ₹{totals.gstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm font-bold text-slate-900 pt-1 border-t border-slate-200">
                    <span>Grand Total</span>
                    <span className="font-mono tabular-nums">
                      ₹{totals.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 flex-wrap">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-200/70 rounded-lg cursor-pointer"
          >
            Cancel
          </button>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={saving}
              onClick={() => submitBill(false)}
              className="px-4 py-2 text-sm font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              {saving ? 'Saving...' : 'Save Bill'}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => submitBill(true)}
              className="px-5 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap flex items-center gap-2"
            >
              <Download className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save & Download PDF'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- 3. SERIALIZED QR CODE GENERATOR & UNIT TAG MODAL ----------

export function ShowroomTagModal({
  item,
  units,
  activeUnitId,
  currentWeekKey,
  canManage,
  onGenerateNextQr,
  onDeleteQrUnit,
  onScanVerifyUnit,
  onClose
}: {
  item: ShowroomStockItem | null;
  units: ShowroomQrUnit[];
  activeUnitId?: string | null;
  currentWeekKey: string;
  canManage: boolean;
  onGenerateNextQr: (item: ShowroomStockItem) => Promise<ShowroomQrUnit | null>;
  onDeleteQrUnit?: (unit: ShowroomQrUnit, item: ShowroomStockItem) => Promise<void>;
  onScanVerifyUnit?: (qrCode: string) => void;
  onClose: () => void;
}) {
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(activeUnitId || null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [generating, setGenerating] = useState(false);
  const [deletingUnitId, setDeletingUnitId] = useState<string | null>(null);
  const [confirmDeleteUnitId, setConfirmDeleteUnitId] = useState<string | null>(null);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const sortedUnits = useMemo(() => {
    return [...units].sort((a, b) => (b.unitNumber || 0) - (a.unitNumber || 0));
  }, [units]);

  useEffect(() => {
    if (!item) return;
    if (activeUnitId && sortedUnits.some((u) => (u.docId || u.id) === activeUnitId)) {
      setSelectedUnitId(activeUnitId);
      return;
    }
    if (!selectedUnitId || !sortedUnits.some((u) => (u.docId || u.id) === selectedUnitId)) {
      const firstAvail = sortedUnits.find((u) => u.status === 'available') || sortedUnits[0];
      setSelectedUnitId(firstAvail ? firstAvail.docId || firstAvail.id : null);
    }
  }, [item, activeUnitId, sortedUnits, selectedUnitId]);

  const activeUnit = useMemo(() => {
    if (!selectedUnitId) return sortedUnits[0] || null;
    return sortedUnits.find((u) => (u.docId || u.id) === selectedUnitId) || sortedUnits[0] || null;
  }, [sortedUnits, selectedUnitId]);

  useEffect(() => {
    let cancelled = false;
    if (!activeUnit?.qrCode) {
      setQrDataUrl('');
      return;
    }
    const scanUrl = buildShowroomQrScanUrl(activeUnit.qrCode, {
      productId: item?.productId || activeUnit.productId,
      productName: item?.productName || activeUnit.productName,
      unitPrice: Number(item?.unitPrice ?? activeUnit.unitPrice) || 0,
      floorZone: item?.floorZone || activeUnit.floorZone,
      category: item?.category || activeUnit.category
    });
    QRCode.toDataURL(scanUrl, {
      width: 280,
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
  }, [activeUnit?.qrCode, item?.productId, item?.productName, item?.unitPrice, item?.floorZone, item?.category]);

  if (!item) return null;

  const availableUnitsCount = sortedUnits.filter((u) => u.status === 'available').length;
  const soldUnitsCount = sortedUnits.filter((u) => u.status === 'sold').length;
  const nextUnitNo =
    sortedUnits.reduce((max, u) => Math.max(max, Number(u.unitNumber) || 0), 0) + 1;

  const handleGenerateClick = async () => {
    if (!canManage || generating) return;
    setGenerating(true);
    setGenerateError(null);
    try {
      const created = await onGenerateNextQr(item);
      if (created) {
        setSelectedUnitId(created.docId || created.id);
      } else {
        setGenerateError('Unable to generate QR code right now. Please try again.');
      }
    } catch (err: any) {
      setGenerateError(err?.message || 'Failed to generate QR code. Please try again.');
    } finally {
      setGenerating(false);
    }
  };

  const handleConfirmDeleteUnit = async (unit: ShowroomQrUnit) => {
    if (!canManage || !onDeleteQrUnit || deletingUnitId) return;
    const uid = unit.docId || unit.id;
    setDeletingUnitId(uid);
    setGenerateError(null);
    try {
      await onDeleteQrUnit(unit, item);
      setConfirmDeleteUnitId(null);
      if (selectedUnitId === uid) {
        const remaining = sortedUnits.filter((u) => (u.docId || u.id) !== uid);
        setSelectedUnitId(remaining[0] ? remaining[0].docId || remaining[0].id : null);
      }
    } catch (err: any) {
      setGenerateError(err?.message || 'Failed to delete QR code. Please try again.');
    } finally {
      setDeletingUnitId(null);
    }
  };

  const handleCopy = async () => {
    if (!activeUnit?.qrCode) return;
    try {
      await navigator.clipboard.writeText(activeUnit.qrCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadTagPng = () => {
    if (!activeUnit || !qrDataUrl) return;
    const canvas = document.createElement('canvas');
    canvas.width = 520;
    canvas.height = 540;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Outer hairline border
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 3;
    ctx.strokeRect(14, 14, canvas.width - 28, canvas.height - 28);

    // Product Name (wrapped up to 2 clean lines)
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    const maxTitleWidth = canvas.width - 72;
    const rawName = (item.productName || '').trim();
    const words = rawName.split(/\s+/).filter(Boolean);
    const titleLines: string[] = [];
    let currentLine = '';
    let truncated = false;

    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxTitleWidth) {
        currentLine = candidate;
      } else if (titleLines.length === 0) {
        if (currentLine) {
          titleLines.push(currentLine);
          currentLine = word;
        } else {
          titleLines.push(word);
          currentLine = '';
        }
      } else {
        truncated = true;
        break;
      }
    }
    if (currentLine) {
      titleLines.push(currentLine);
    }

    for (let i = 0; i < titleLines.length; i++) {
      const needsEllipsis =
        (i === titleLines.length - 1 && truncated) ||
        ctx.measureText(titleLines[i]).width > maxTitleWidth;
      if (needsEllipsis) {
        let text = titleLines[i];
        while (text.length > 1 && ctx.measureText(`${text}…`).width > maxTitleWidth) {
          text = text.slice(0, -1);
        }
        titleLines[i] = `${text}…`;
      }
    }

    if (titleLines.length <= 1) {
      ctx.fillText(titleLines[0] || rawName, canvas.width / 2, 68);
    } else {
      ctx.fillText(titleLines[0], canvas.width / 2, 56);
      ctx.fillText(titleLines[1], canvas.width / 2, 86);
    }

    const img = new Image();
    img.onload = () => {
      const qrSize = 340;
      const qrX = (canvas.width - qrSize) / 2;
      const qrY = 106;
      ctx.drawImage(img, qrX, qrY, qrSize, qrSize);

      // Code Number
      ctx.fillStyle = '#0f172a';
      let codeFontSize = 24;
      ctx.font = `bold ${codeFontSize}px monospace`;
      while (codeFontSize > 16 && ctx.measureText(activeUnit.qrCode).width > canvas.width - 64) {
        codeFontSize -= 2;
        ctx.font = `bold ${codeFontSize}px monospace`;
      }
      ctx.fillText(activeUnit.qrCode, canvas.width / 2, 492);

      const link = document.createElement('a');
      link.download = `QR-${activeUnit.qrCode}.png`;
      link.href = canvas.toDataURL('image/png');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    };
    img.src = qrDataUrl;
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 truncate">
              Product QR Codes · {item.productName}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Each QR generated adds <span className="font-semibold text-slate-800">+1 quantity</span> (1st QR = Qty 1, 2nd QR = Qty 2). Weekly scans only verify availability.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
            aria-label="Close QR modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {generateError && (
            <div className="mb-4 px-4 py-3 rounded-lg border border-rose-200 bg-rose-50 text-xs font-medium text-rose-800 flex items-center justify-between gap-3">
              <span>{generateError}</span>
              <button
                type="button"
                onClick={() => setGenerateError(null)}
                className="text-rose-600 hover:text-rose-800 cursor-pointer"
                aria-label="Dismiss error"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
            {/* Left: Active QR Tag Preview */}
            <div className="md:col-span-7 space-y-4">
              {!activeUnit ? (
                <div className="border border-dashed border-slate-300 rounded-xl p-8 text-center space-y-3 bg-slate-50/50">
                  <div className="w-12 h-12 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
                    <QrCode className="w-6 h-6" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      No QR Code Generated Yet
                    </h4>
                    <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                      Generate the 1st QR code for this product to set its unit tag and add <span className="font-semibold text-slate-800">+1 quantity</span> to Showroom Stock.
                    </p>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      disabled={generating}
                      onClick={handleGenerateClick}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      {generating ? 'Generating...' : 'Generate 1st QR Code (+1 Qty)'}
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <div className="border border-slate-300 rounded-xl p-6 bg-white flex flex-col items-center text-center space-y-4">
                    <h4 className="text-base font-bold text-slate-900 leading-snug">
                      {item.productName}
                    </h4>

                    {qrDataUrl ? (
                      <img
                        src={qrDataUrl}
                        alt={`QR code for ${activeUnit.qrCode}`}
                        className="w-56 h-56 object-contain bg-white"
                      />
                    ) : (
                      <div className="w-56 h-56 bg-slate-50 rounded-lg flex items-center justify-center text-xs text-slate-400">
                        Rendering QR...
                      </div>
                    )}

                    <span className="text-base font-mono font-bold tracking-wider text-slate-900">
                      {activeUnit.qrCode}
                    </span>
                  </div>

                  {/* Action Buttons */}
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadTagPng}
                      disabled={!qrDataUrl}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download PNG
                    </button>
                    <button
                      type="button"
                      onClick={handleCopy}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      {copied ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copied ? 'Copied' : 'Copy Code'}
                    </button>
                    {onScanVerifyUnit && (
                      <button
                        type="button"
                        onClick={() => {
                          onScanVerifyUnit(activeUnit.qrCode);
                          onClose();
                        }}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        <ScanLine className="w-3.5 h-3.5" />
                        Scan &amp; Open
                      </button>
                    )}
                  </div>

                  {canManage && onDeleteQrUnit && (
                    confirmDeleteUnitId === (activeUnit.docId || activeUnit.id) ? (
                      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border border-rose-200 bg-rose-50 text-xs">
                        <span className="font-medium text-rose-800 truncate">
                          Delete Unit #{activeUnit.unitNumber} ({activeUnit.qrCode})?
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={deletingUnitId === (activeUnit.docId || activeUnit.id)}
                            onClick={() => handleConfirmDeleteUnit(activeUnit)}
                            className="px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-semibold cursor-pointer whitespace-nowrap"
                          >
                            {deletingUnitId === (activeUnit.docId || activeUnit.id) ? 'Deleting...' : 'Confirm Delete'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUnitId(null)}
                            className="px-2.5 py-1 rounded-md bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteUnitId(activeUnit.docId || activeUnit.id)}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete QR Code (Unit #{activeUnit.unitNumber})
                      </button>
                    )
                  )}
                </>
              )}
            </div>

            {/* Right: All Generated QR Units + Generate Next QR (+1 Qty) */}
            <div className="md:col-span-5 space-y-3">
              <div className="border border-slate-200 rounded-lg p-3.5 bg-slate-50 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">Current Stock Qty</span>
                  <span className="font-mono font-bold text-base text-slate-900 tabular-nums">
                    {item.quantity}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-slate-500 tabular-nums">
                  <span>Active QR Units: {availableUnitsCount}</span>
                  <span>Sold QR Units: {soldUnitsCount}</span>
                </div>
                {canManage && (
                  <button
                    type="button"
                    disabled={generating}
                    onClick={handleGenerateClick}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    {generating
                      ? 'Generating QR...'
                      : `Generate QR #${nextUnitNo} (+1 Qty)`}
                  </button>
                )}
              </div>

              <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
                <div className="px-3.5 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    Generated QR Units ({sortedUnits.length})
                  </span>
                  <span className="text-[11px] text-slate-500">Click to preview</span>
                </div>
                {sortedUnits.length === 0 ? (
                  <div className="p-5 text-center text-xs text-slate-500">
                    Click &ldquo;Generate QR #1 (+1 Qty)&rdquo; above to create the first unit tag.
                  </div>
                ) : (
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-200">
                    {sortedUnits.map((u) => {
                      const uid = u.docId || u.id;
                      const isSelected = activeUnit && (activeUnit.docId || activeUnit.id) === uid;
                      const isVerifiedThisWeek =
                        u.status === 'available' && u.lastScannedWeek === currentWeekKey;
                      const isConfirming = confirmDeleteUnitId === uid;
                      const isDeleting = deletingUnitId === uid;
                      return (
                        <div
                          key={uid}
                          className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors ${
                            isSelected ? 'bg-indigo-50/80' : 'hover:bg-slate-50'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedUnitId(uid);
                              setConfirmDeleteUnitId(null);
                            }}
                            className="min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <div className="text-xs font-mono font-bold text-slate-900 truncate">
                              Unit #{u.unitNumber} · {u.qrCode}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate mt-0.5">
                              {u.status === 'sold'
                                ? `Sold${u.soldAt ? ` · ${new Date(u.soldAt).toLocaleDateString('en-IN')}` : ''}`
                                : isVerifiedThisWeek
                                ? `Scanned by ${u.lastScannedBy || 'Staff'}`
                                : 'Not scanned this week'}
                            </div>
                          </button>

                          {isConfirming && canManage && onDeleteQrUnit ? (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => handleConfirmDeleteUnit(u)}
                                className="px-2 py-1 text-[11px] font-semibold rounded bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white cursor-pointer whitespace-nowrap"
                              >
                                {isDeleting ? '...' : 'Delete'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUnitId(null)}
                                className="px-2 py-1 text-[11px] font-semibold rounded bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer whitespace-nowrap"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`text-[11px] font-semibold whitespace-nowrap ${
                                  u.status === 'sold'
                                    ? 'text-rose-700'
                                    : isVerifiedThisWeek
                                    ? 'text-emerald-700'
                                    : 'text-amber-700'
                                }`}
                              >
                                {u.status === 'sold'
                                  ? 'Sold'
                                  : isVerifiedThisWeek
                                  ? 'Available'
                                  : 'Unscanned'}
                              </span>
                              {canManage && onDeleteQrUnit && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteUnitId(uid)}
                                  title={`Delete QR ${u.qrCode}`}
                                  aria-label={`Delete QR ${u.qrCode}`}
                                  className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
