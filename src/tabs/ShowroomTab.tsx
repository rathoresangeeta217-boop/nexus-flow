import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  LayoutDashboard,
  Boxes,
  Receipt,
  QrCode,
  Plus,
  Minus,
  Search,
  Download,
  Trash2,
  Edit3,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  ScanLine,
  Camera,
  CameraOff,
  ArrowUpRight,
  ArrowDownLeft,
  ClipboardCheck,
  Package,
  Store,
  Check,
  X,
  Calendar,
  ShieldAlert,
  RotateCcw,
  Tag,
  Clock
} from 'lucide-react';
import { ShowroomSubTab, TabName } from '../types';
import { useAuth } from '../contexts/AuthContext';
import {
  ShowroomStockItem,
  ShowroomBill,
  ShowroomScanLog,
  ShowroomScanAction,
  ShowroomQrUnit,
  SHOWROOM_FLOOR_ZONES,
  computeStockStatus,
  buildReadyToShipSku,
  buildUnitQrCode,
  extractQrCodeFromScan,
  parseUnitQrCode,
  findMatchingStockOrCatalogForQr,
  fetchShowroomQrFullDetails,
  getIsoWeekKey,
  getWeekDateRangeLabel,
  getRecentWeekOptions,
  subscribeToShowroomStock,
  createShowroomStockItem,
  upsertShowroomStockItem,
  deleteShowroomStockItem,
  subscribeToShowroomBills,
  createShowroomBill,
  updateShowroomBill,
  deleteShowroomBill,
  subscribeToShowroomScans,
  recordShowroomScan,
  deleteShowroomScan,
  subscribeToShowroomQrUnits,
  createShowroomQrUnit,
  updateShowroomQrUnit,
  deleteShowroomQrUnit,
  generateShowroomBillPDF,
  generateUnscannedSoldReportPDF
} from '../lib/showroom';
import {
  Product,
  subscribeToProducts,
  isReadyToShipProduct,
  parsePriceNumber,
  updateProductData
} from '../lib/products';
import { getProductFile } from '../lib/fileStorage';
import {
  ShowroomStockModal,
  ShowroomStockFormPayload,
  ShowroomBillModal,
  CreateShowroomBillPayload,
  ShowroomTagModal
} from '../components/ShowroomModals';
import { ShowroomQrDetailPage } from '../components/ShowroomQrDetailPage';

interface ShowroomTabProps {
  searchQuery?: string;
  activeSubTab: ShowroomSubTab;
  onSubTabChange: (sub: ShowroomSubTab) => void;
  setActiveTab?: (tab: TabName) => void;
}

type MergedShowroomStockItem = ShowroomStockItem & {
  isReadyToShipCatalog?: boolean;
  hasSavedStockDoc?: boolean;
};

const SUB_TABS: Array<{ id: ShowroomSubTab; label: string; icon: React.ComponentType<any> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'stock', label: 'Stock', icon: Boxes },
  { id: 'billing', label: 'Billing', icon: Receipt },
  { id: 'scans', label: 'Scans', icon: QrCode }
];

function resolveCatalogPrice(p: Product): number {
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

function resolveCatalogThumb(p: Product): string {
  return (
    p.thumbnailData ||
    p.productImageData ||
    p.details?.productImageData ||
    p.images?.[0] ||
    p.details?.images?.[0] ||
    ''
  );
}

function ShowroomProductThumb({
  imageData,
  productId,
  alt
}: {
  imageData?: string;
  productId?: string;
  alt: string;
}) {
  const [src, setSrc] = useState<string>(imageData || '');

  useEffect(() => {
    setSrc(imageData || '');
    if (imageData || !productId) return;
    let cancelled = false;
    (async () => {
      try {
        const local = await getProductFile(productId);
        if (!cancelled && local) {
          setSrc(local);
        }
      } catch {
        // ignore missing local media
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [imageData, productId]);

  return (
    <div className="w-11 h-11 rounded-md border border-slate-200 bg-white flex items-center justify-center overflow-hidden shrink-0">
      {src ? (
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          className="w-full h-full object-contain p-0.5"
        />
      ) : (
        <Package className="w-4 h-4 text-slate-300" />
      )}
    </div>
  );
}

function InlineStockQtyControl({
  quantity,
  canManage,
  onCommit
}: {
  quantity: number;
  canManage: boolean;
  onCommit: (nextQty: number) => Promise<void>;
}) {
  const [draft, setDraft] = useState<string>(String(quantity));
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    setDraft(String(quantity));
  }, [quantity]);

  const commitValue = async (targetQty: number) => {
    const clean = Math.max(0, Math.floor(Number(targetQty) || 0));
    setDraft(String(clean));
    if (clean === quantity) return;
    setSaving(true);
    try {
      await onCommit(clean);
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 1200);
    } finally {
      setSaving(false);
    }
  };

  if (!canManage) {
    return (
      <span className="font-mono font-bold text-slate-900 tabular-nums">{quantity}</span>
    );
  }

  return (
    <div className="inline-flex items-center gap-1">
      <button
        type="button"
        disabled={saving || quantity <= 0}
        onClick={() => commitValue(quantity - 1)}
        className="w-7 h-7 flex items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
        title="Decrease quantity by 1"
      >
        <Minus className="w-3.5 h-3.5" />
      </button>
      <input
        type="number"
        min={0}
        disabled={saving}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => commitValue(Number(draft))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.currentTarget.blur();
          }
        }}
        aria-label="Stock quantity"
        className="w-16 h-7 px-1.5 text-center text-sm font-mono font-bold text-slate-900 tabular-nums border border-slate-300 rounded-md focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none bg-white"
      />
      <button
        type="button"
        disabled={saving}
        onClick={() => commitValue(quantity + 1)}
        className="w-7 h-7 flex items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
        title="Increase quantity by 1"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
      <span className="w-4 flex items-center justify-center">
        {justSaved && <Check className="w-3.5 h-3.5 text-emerald-600" />}
      </span>
    </div>
  );
}

function formatDateTime(ts: any): string {
  if (!ts) return 'Just now';
  try {
    const d = typeof ts?.toDate === 'function' ? ts.toDate() : new Date(ts);
    if (Number.isNaN(d.getTime())) return 'Just now';
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return 'Just now';
  }
}

function isSameDay(ts: any): boolean {
  if (!ts) return false;
  try {
    const d = typeof ts?.toDate === 'function' ? ts.toDate() : new Date(ts);
    const now = new Date();
    return (
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate()
    );
  } catch {
    return false;
  }
}

export function ShowroomTab({
  searchQuery = '',
  activeSubTab,
  onSubTabChange
}: ShowroomTabProps) {
  const { profile } = useAuth();
  const canManage =
    profile?.role === 'super_admin' ||
    profile?.role === 'admin' ||
    profile?.role === 'sales_executive';

  const [savedStockDocs, setSavedStockDocs] = useState<ShowroomStockItem[]>([]);
  const [bills, setBills] = useState<ShowroomBill[]>([]);
  const [copiedScannerLink, setCopiedScannerLink] = useState(false);
  const [scans, setScans] = useState<ShowroomScanLog[]>([]);
  const [rawQrUnits, setRawQrUnits] = useState<ShowroomQrUnit[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  // Weekly audit state
  const currentWeekKey = useMemo(() => getIsoWeekKey(), []);
  const weekOptions = useMemo(() => getRecentWeekOptions(6), []);
  const [selectedAuditWeek, setSelectedAuditWeek] = useState<string>(() => getIsoWeekKey());
  const [scansSubView, setScansSubView] = useState<'unscanned' | 'scanned' | 'sold' | 'log'>('unscanned');
  const [unscannedSearch, setUnscannedSearch] = useState('');
  const [confirmingAllSold, setConfirmingAllSold] = useState(false);
  const [processingBulkSold, setProcessingBulkSold] = useState(false);
  const [generatingQrForDocId, setGeneratingQrForDocId] = useState<string | null>(null);

  // Stock filters & modals
  const [localStockSearch, setLocalStockSearch] = useState('');
  const [stockZoneFilter, setStockZoneFilter] = useState('ALL');
  const [stockStatusFilter, setStockStatusFilter] = useState<'ALL' | 'in_stock' | 'low_stock' | 'out_of_stock'>('ALL');
  const [visibleStockCount, setVisibleStockCount] = useState(60);
  const [isStockModalOpen, setIsStockModalOpen] = useState(false);
  const [editingStockItem, setEditingStockItem] = useState<MergedShowroomStockItem | null>(null);
  const [tagPreviewDocId, setTagPreviewDocId] = useState<string | null>(null);
  const [tagActiveUnitId, setTagActiveUnitId] = useState<string | null>(null);
  const [openedQrDetailCode, setOpenedQrDetailCode] = useState<string | null>(null);

  // Billing filters & modal
  const [localBillSearch, setLocalBillSearch] = useState('');
  const [billStatusFilter, setBillStatusFilter] = useState<'ALL' | 'paid' | 'partial' | 'pending'>('ALL');
  const [isBillModalOpen, setIsBillModalOpen] = useState(false);
  const [billPreselectedItem, setBillPreselectedItem] = useState<MergedShowroomStockItem | null>(null);

  // Weekly Scanner state
  const [scanInput, setScanInput] = useState('');
  const [scanNotes, setScanNotes] = useState('');
  const [scanHistoryFilter, setScanHistoryFilter] = useState<'ALL' | ShowroomScanAction>('ALL');
  const [lastScanResult, setLastScanResult] = useState<{
    status: 'verified' | 'already_verified' | 'sold_unit' | 'unmatched';
    code: string;
    unit?: ShowroomQrUnit;
    item?: MergedShowroomStockItem;
    message: string;
    timestamp: string;
  } | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanLoopRef = useRef<number | null>(null);
  const scanInputRef = useRef<HTMLInputElement | null>(null);
  const executeScanRef = useRef<(rawCode: string, openDetailsPage?: boolean) => Promise<void>>(
    async () => {}
  );

  useEffect(() => {
    let stockReady = false;
    let billsReady = false;
    let scansReady = false;
    let qrReady = false;
    let productsReady = false;
    const markReady = () => {
      if (stockReady && billsReady && scansReady && qrReady && productsReady) setLoading(false);
    };

    const unsubStock = subscribeToShowroomStock((list) => {
      setSavedStockDocs(list);
      stockReady = true;
      markReady();
    });
    const unsubBills = subscribeToShowroomBills((list) => {
      setBills(list);
      billsReady = true;
      markReady();
    });
    const unsubScans = subscribeToShowroomScans((list) => {
      setScans(list);
      scansReady = true;
      markReady();
    });
    const unsubQrUnits = subscribeToShowroomQrUnits((list) => {
      setRawQrUnits(list);
      qrReady = true;
      markReady();
    });
    const unsubCatalog = subscribeToProducts((list) => {
      setCatalogProducts(list);
      productsReady = true;
      markReady();
    });

    return () => {
      unsubStock();
      unsubBills();
      unsubScans();
      unsubQrUnits();
      unsubCatalog();
    };
  }, []);

  // Fast catalog lookup so Showroom Stock & QR units always display the exact same title as Ready to Ship products
  const { catalogById, catalogBySku } = useMemo(() => {
    const byId = new Map<string, Product>();
    const bySku = new Map<string, Product>();
    catalogProducts.forEach((p) => {
      if (!p) return;
      if (p.docId) {
        byId.set(p.docId, p);
        bySku.set(buildReadyToShipSku(p.docId).toUpperCase(), p);
      }
      if (p.id) {
        byId.set(p.id, p);
        bySku.set(buildReadyToShipSku(p.id).toUpperCase(), p);
      }
    });
    return { catalogById: byId, catalogBySku: bySku };
  }, [catalogProducts]);

  // Keep every QR unit's displayed title synced with its linked Ready to Ship product title
  const qrUnits: ShowroomQrUnit[] = useMemo(() => {
    return rawQrUnits.map((unit) => {
      const linkedCatalog =
        (unit.productId ? catalogById.get(unit.productId) : undefined) ||
        (unit.productSku ? catalogBySku.get(unit.productSku.toUpperCase()) : undefined);
      const liveTitle = String(linkedCatalog?.name || linkedCatalog?.productName || '').trim();
      if (liveTitle && liveTitle !== unit.productName) {
        return { ...unit, productName: liveTitle };
      }
      return unit;
    });
  }, [rawQrUnits, catalogById, catalogBySku]);

  // Merge all Ready to Ship products automatically with saved showroom_stock docs
  const stockItems: MergedShowroomStockItem[] = useMemo(() => {
    const savedByProductId = new Map<string, ShowroomStockItem>();
    const savedByDocId = new Map<string, ShowroomStockItem>();

    savedStockDocs.forEach((docItem) => {
      if (docItem.docId) savedByDocId.set(docItem.docId, docItem);
      if (docItem.productId) savedByProductId.set(docItem.productId, docItem);
    });

    const consumedDocIds = new Set<string>();
    const readyToShipProducts = catalogProducts.filter(
      (p) => Boolean(p.docId || p.id) && isReadyToShipProduct(p)
    );

    const mergedRts: MergedShowroomStockItem[] = readyToShipProducts.map((prod) => {
      const prodId = prod.docId || prod.id;
      const deterministicDocId = `rts_${prodId}`;
      const existing =
        savedByProductId.get(prodId) || savedByDocId.get(deterministicDocId);

      if (existing?.docId) {
        consumedDocIds.add(existing.docId);
      }

      const qty = existing ? Math.max(0, Number(existing.quantity) || 0) : 0;
      const minLevel = existing ? Math.max(0, Number(existing.minStockLevel) || 2) : 2;
      const resolvedPrice =
        existing && Number(existing.unitPrice) > 0
          ? Number(existing.unitPrice)
          : resolveCatalogPrice(prod);
      const liveCatalogTitle = String(prod.name || prod.productName || '').trim();
      const resolvedName = liveCatalogTitle || existing?.productName || 'Untitled Product';
      const resolvedThumb = existing?.imageData || resolveCatalogThumb(prod);

      return {
        id: existing?.docId || deterministicDocId,
        docId: existing?.docId || deterministicDocId,
        sku: existing?.sku || buildReadyToShipSku(prodId),
        productId: prodId,
        productName: resolvedName,
        category: existing?.category || 'Ready to Ship',
        floorZone: existing?.floorZone || SHOWROOM_FLOOR_ZONES[0],
        dimensions:
          existing?.dimensions ||
          prod.specification ||
          (prod.details as any)?.size ||
          (prod.details as any)?.dimensions ||
          '',
        finishColor: existing?.finishColor || '',
        quantity: qty,
        minStockLevel: minLevel,
        unitPrice: resolvedPrice,
        costPrice: existing?.costPrice || 0,
        imageData: resolvedThumb,
        status: computeStockStatus(qty, minLevel, existing?.status),
        lastScannedAt: existing?.lastScannedAt,
        notes: existing?.notes || '',
        createdBy: existing?.createdBy,
        createdAt: existing?.createdAt || prod.createdAt,
        updatedAt: existing?.updatedAt,
        isReadyToShipCatalog: true,
        hasSavedStockDoc: Boolean(existing?.docId)
      };
    });

    // Also retain any additional manually created non-RTS showroom stock items
    const extraManualItems: MergedShowroomStockItem[] = savedStockDocs
      .filter((docItem) => !docItem.docId || !consumedDocIds.has(docItem.docId))
      .map((docItem) => {
        const linkedCatalog = docItem.productId ? catalogById.get(docItem.productId) : undefined;
        const liveCatalogTitle = String(linkedCatalog?.name || linkedCatalog?.productName || '').trim();
        return {
          ...docItem,
          productName: liveCatalogTitle || docItem.productName,
          isReadyToShipCatalog: false,
          hasSavedStockDoc: true
        };
      });

    // Put items with quantity > 0 first so updated stock is immediately easy to review, then alphabetical
    return [...extraManualItems, ...mergedRts].sort((a, b) => {
      if (a.quantity > 0 && b.quantity === 0) return -1;
      if (a.quantity === 0 && b.quantity > 0) return 1;
      return (a.productName || '').localeCompare(b.productName || '');
    });
  }, [catalogProducts, savedStockDocs, catalogById]);

  const readyToShipTotalCount = useMemo(
    () => stockItems.filter((i) => i.isReadyToShipCatalog).length,
    [stockItems]
  );

  // Stop camera cleanly on unmount or sub-tab change
  const stopCamera = () => {
    if (scanLoopRef.current) {
      cancelAnimationFrame(scanLoopRef.current);
      scanLoopRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (activeSubTab !== 'scans') {
      stopCamera();
    }
    return () => stopCamera();
  }, [activeSubTab]);

  // Reset pagination when search or filter changes
  useEffect(() => {
    setVisibleStockCount(60);
  }, [localStockSearch, searchQuery, stockZoneFilter, stockStatusFilter]);

  // ---------- COMPUTED METRICS ----------

  const metrics = useMemo(() => {
    const totalUnits = stockItems.reduce((sum, i) => sum + Math.max(0, Number(i.quantity) || 0), 0);
    const stockedSkus = stockItems.filter((i) => i.quantity > 0).length;
    const totalStockValue = stockItems.reduce(
      (sum, i) => sum + Math.max(0, Number(i.quantity) || 0) * Math.max(0, Number(i.unitPrice) || 0),
      0
    );
    const lowStockItems = stockItems.filter((i) => i.quantity > 0 && i.quantity <= (i.minStockLevel || 2));
    const outOfStockItems = stockItems.filter((i) => i.quantity <= 0);
    const totalRevenue = bills.reduce((sum, b) => sum + (Number(b.grandTotal) || 0), 0);
    const collectedRevenue = bills.reduce((sum, b) => sum + (Number(b.paidAmount) || 0), 0);
    const pendingDues = Math.max(0, totalRevenue - collectedRevenue);
    const todayScansCount = scans.filter((s) => isSameDay(s.createdAt)).length;

    const zoneTotals: Record<string, { units: number; value: number; skus: number }> = {};
    stockItems.forEach((item) => {
      if (item.quantity <= 0) return;
      const z = item.floorZone || 'Unassigned';
      if (!zoneTotals[z]) zoneTotals[z] = { units: 0, value: 0, skus: 0 };
      zoneTotals[z].units += Math.max(0, Number(item.quantity) || 0);
      zoneTotals[z].value += Math.max(0, Number(item.quantity) || 0) * Math.max(0, Number(item.unitPrice) || 0);
      zoneTotals[z].skus += 1;
    });

    const zonesBreakdown = Object.entries(zoneTotals)
      .map(([zone, info]) => ({ zone, ...info }))
      .sort((a, b) => b.value - a.value);

    return {
      totalUnits,
      stockedSkus,
      totalStockValue,
      lowStockItems,
      outOfStockItems,
      totalRevenue,
      collectedRevenue,
      pendingDues,
      todayScansCount,
      zonesBreakdown
    };
  }, [stockItems, bills, scans]);

  // ---------- WEEKLY QR AUDIT COMPUTATIONS ----------

  const qrUnitsByStockKey = useMemo(() => {
    const map = new Map<string, ShowroomQrUnit[]>();
    qrUnits.forEach((u) => {
      const keys = [u.stockDocId, u.productSku].filter(Boolean);
      keys.forEach((k) => {
        const list = map.get(k) || [];
        if (!list.some((x) => (x.docId || x.id) === (u.docId || u.id))) {
          list.push(u);
          map.set(k, list);
        }
      });
    });
    return map;
  }, [qrUnits]);

  const getUnitsForStockItem = (item: ShowroomStockItem): ShowroomQrUnit[] => {
    const docKey = item.docId || item.id;
    const byDoc = qrUnitsByStockKey.get(docKey) || [];
    const bySku = qrUnitsByStockKey.get(item.sku) || [];
    if (bySku.length === 0) return byDoc;
    const merged = new Map<string, ShowroomQrUnit>();
    byDoc.forEach((u) => merged.set(u.docId || u.id, u));
    bySku.forEach((u) => merged.set(u.docId || u.id, u));
    return Array.from(merged.values());
  };

  const weeklyAudit = useMemo(() => {
    const activeUnits = qrUnits.filter((u) => u.status === 'available');
    const soldUnits = qrUnits.filter((u) => u.status === 'sold');
    const scannedThisWeek = activeUnits.filter((u) => u.lastScannedWeek === selectedAuditWeek);
    const unscannedPresumedSold = activeUnits.filter((u) => u.lastScannedWeek !== selectedAuditWeek);
    const unscannedValue = unscannedPresumedSold.reduce(
      (sum, u) => sum + (Number(u.unitPrice) || 0),
      0
    );
    const progressPct =
      activeUnits.length > 0
        ? Math.round((scannedThisWeek.length / activeUnits.length) * 100)
        : 0;

    return {
      activeUnits,
      soldUnits,
      scannedThisWeek,
      unscannedPresumedSold,
      unscannedValue,
      progressPct
    };
  }, [qrUnits, selectedAuditWeek]);

  const tagPreviewItem = useMemo(() => {
    if (!tagPreviewDocId) return null;
    return stockItems.find((s) => (s.docId || s.id) === tagPreviewDocId) || null;
  }, [stockItems, tagPreviewDocId]);

  const filteredUnscannedUnits = useMemo(() => {
    const q = (unscannedSearch || searchQuery).trim().toLowerCase();
    if (!q) return weeklyAudit.unscannedPresumedSold;
    return weeklyAudit.unscannedPresumedSold.filter(
      (u) =>
        u.qrCode.toLowerCase().includes(q) ||
        u.productName.toLowerCase().includes(q) ||
        u.productSku.toLowerCase().includes(q) ||
        u.floorZone.toLowerCase().includes(q)
    );
  }, [weeklyAudit.unscannedPresumedSold, unscannedSearch, searchQuery]);

  const filteredScannedUnits = useMemo(() => {
    const q = (unscannedSearch || searchQuery).trim().toLowerCase();
    if (!q) return weeklyAudit.scannedThisWeek;
    return weeklyAudit.scannedThisWeek.filter(
      (u) =>
        u.qrCode.toLowerCase().includes(q) ||
        u.productName.toLowerCase().includes(q) ||
        u.floorZone.toLowerCase().includes(q) ||
        (u.lastScannedBy || '').toLowerCase().includes(q)
    );
  }, [weeklyAudit.scannedThisWeek, unscannedSearch, searchQuery]);

  const filteredSoldUnits = useMemo(() => {
    const q = (unscannedSearch || searchQuery).trim().toLowerCase();
    if (!q) return weeklyAudit.soldUnits;
    return weeklyAudit.soldUnits.filter(
      (u) =>
        u.qrCode.toLowerCase().includes(q) ||
        u.productName.toLowerCase().includes(q) ||
        (u.billNo || '').toLowerCase().includes(q) ||
        (u.soldBy || '').toLowerCase().includes(q)
    );
  }, [weeklyAudit.soldUnits, unscannedSearch, searchQuery]);

  // ---------- FILTERED LISTS ----------

  const combinedStockQuery = (localStockSearch || searchQuery).trim().toLowerCase();
  const filteredStock = useMemo(() => {
    return stockItems.filter((item) => {
      if (stockZoneFilter !== 'ALL' && item.floorZone !== stockZoneFilter) return false;
      const derivedStatus = computeStockStatus(item.quantity, item.minStockLevel || 2, item.status);
      if (stockStatusFilter !== 'ALL' && derivedStatus !== stockStatusFilter) return false;
      if (!combinedStockQuery) return true;
      return (
        item.productName.toLowerCase().includes(combinedStockQuery) ||
        item.sku.toLowerCase().includes(combinedStockQuery) ||
        item.category.toLowerCase().includes(combinedStockQuery) ||
        item.floorZone.toLowerCase().includes(combinedStockQuery) ||
        (item.dimensions || '').toLowerCase().includes(combinedStockQuery) ||
        (item.finishColor || '').toLowerCase().includes(combinedStockQuery)
      );
    });
  }, [stockItems, stockZoneFilter, stockStatusFilter, combinedStockQuery]);

  const combinedBillQuery = (localBillSearch || searchQuery).trim().toLowerCase();
  const filteredBills = useMemo(() => {
    return bills.filter((b) => {
      if (billStatusFilter !== 'ALL' && b.paymentStatus !== billStatusFilter) return false;
      if (!combinedBillQuery) return true;
      return (
        b.billNo.toLowerCase().includes(combinedBillQuery) ||
        b.customerName.toLowerCase().includes(combinedBillQuery) ||
        (b.customerMobile || '').toLowerCase().includes(combinedBillQuery) ||
        (b.customerCompany || '').toLowerCase().includes(combinedBillQuery) ||
        b.items.some(
          (i) =>
            i.productName.toLowerCase().includes(combinedBillQuery) ||
            i.sku.toLowerCase().includes(combinedBillQuery)
        )
      );
    });
  }, [bills, billStatusFilter, combinedBillQuery]);

  const filteredScans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scans.filter((s) => {
      if (scanHistoryFilter !== 'ALL' && s.action !== scanHistoryFilter) return false;
      if (!q) return true;
      return (
        s.code.toLowerCase().includes(q) ||
        s.productName.toLowerCase().includes(q) ||
        (s.floorZone || '').toLowerCase().includes(q) ||
        (s.scannedBy || '').toLowerCase().includes(q)
      );
    });
  }, [scans, scanHistoryFilter, searchQuery]);

  // ---------- PERSISTENCE HELPERS ----------

  const persistStockQuantity = async (
    item: MergedShowroomStockItem,
    nextQtyRaw: number,
    options?: {
      actionOverride?: ShowroomScanAction;
      reason?: string;
      floorZoneOverride?: string;
    }
  ) => {
    const actor = profile?.displayName || profile?.email || 'Staff';
    const prevQty = Math.max(0, Number(item.quantity) || 0);
    const nextQty = Math.max(0, Math.floor(Number(nextQtyRaw) || 0));
    const delta = nextQty - prevQty;
    const nowIso = new Date().toISOString();
    const targetDocId = item.docId || item.id;
    const nextZone = options?.floorZoneOverride || item.floorZone || SHOWROOM_FLOOR_ZONES[0];

    await upsertShowroomStockItem(targetDocId, {
      sku: item.sku,
      productId: item.productId || '',
      productName: item.productName,
      category: item.category || 'Ready to Ship',
      floorZone: nextZone,
      dimensions: item.dimensions || '',
      finishColor: item.finishColor || '',
      quantity: nextQty,
      minStockLevel: item.minStockLevel || 2,
      unitPrice: Number(item.unitPrice) || 0,
      costPrice: Number(item.costPrice) || 0,
      imageData: item.imageData || '',
      lastScannedAt: nowIso,
      notes: item.notes || '',
      createdBy: item.createdBy || actor,
      hasExistingDoc: Boolean(item.hasSavedStockDoc)
    });

    if (delta !== 0 || options?.actionOverride) {
      await recordShowroomScan({
        code: item.sku,
        stockItemId: targetDocId,
        productName: item.productName,
        category: item.category,
        floorZone: nextZone,
        action: options?.actionOverride || (delta >= 0 ? 'check_in' : 'stock_out'),
        quantityDelta: delta,
        previousQty: prevQty,
        resultingQty: nextQty,
        scannedBy: actor,
        notes:
          options?.reason ||
          (delta > 0
            ? `Updated showroom stock (${prevQty} → ${nextQty})`
            : `Reduced showroom stock (${prevQty} → ${nextQty})`)
      });
    }
  };

  const handleSaveStockItem = async (payload: ShowroomStockFormPayload) => {
    const actor = profile?.displayName || profile?.email || 'Staff';
    if (editingStockItem) {
      const targetDocId = editingStockItem.docId || editingStockItem.id;
      const prevQty = Number(editingStockItem.quantity) || 0;
      await upsertShowroomStockItem(targetDocId, {
        ...payload,
        createdBy: editingStockItem.createdBy || actor,
        hasExistingDoc: Boolean(editingStockItem.hasSavedStockDoc)
      });
      // Keep the linked Ready to Ship catalog product title in sync if renamed from Showroom Stock
      const trimmedName = (payload.productName || '').trim();
      const linkedProductId = payload.productId || editingStockItem.productId;
      if (linkedProductId && trimmedName) {
        const linkedCatalog = catalogById.get(linkedProductId);
        const currentCatalogName = String(linkedCatalog?.name || linkedCatalog?.productName || '').trim();
        const catalogDocId = linkedCatalog?.docId || linkedProductId;
        if (linkedCatalog && trimmedName !== currentCatalogName) {
          try {
            await updateProductData(catalogDocId, {
              name: trimmedName,
              productName: trimmedName
            });
          } catch (err) {
            console.warn('Could not sync renamed title to catalog product:', err);
          }
        }
      }
      if (payload.quantity !== prevQty) {
        await recordShowroomScan({
          code: payload.sku,
          stockItemId: targetDocId,
          productName: payload.productName,
          category: payload.category,
          floorZone: payload.floorZone,
          action: payload.quantity >= prevQty ? 'check_in' : 'stock_out',
          quantityDelta: payload.quantity - prevQty,
          previousQty: prevQty,
          resultingQty: payload.quantity,
          scannedBy: actor,
          notes: `Edited showroom stock (${prevQty} → ${payload.quantity})`
        });
      }
    } else {
      const newId = await createShowroomStockItem({
        ...payload,
        createdBy: actor
      });
      await recordShowroomScan({
        code: payload.sku,
        stockItemId: newId,
        productName: payload.productName,
        category: payload.category,
        floorZone: payload.floorZone,
        action: 'check_in',
        quantityDelta: payload.quantity,
        previousQty: 0,
        resultingQty: payload.quantity,
        scannedBy: actor,
        notes: 'Added showroom stock item'
      });
    }
    setEditingStockItem(null);
  };

  // Generate a serialized QR tag for a product -> adds +1 quantity (1st QR = Qty 1, 2nd QR = Qty 2)
  const handleGenerateQrForProduct = async (
    rawItem: ShowroomStockItem
  ): Promise<ShowroomQrUnit | null> => {
    if (!canManage) return null;
    const item =
      stockItems.find((s) => (s.docId || s.id) === (rawItem.docId || rawItem.id)) ||
      (rawItem as MergedShowroomStockItem);
    const targetDocId = item.docId || item.id;
    const actor = profile?.displayName || profile?.email || 'Staff';
    const nowIso = new Date().toISOString();

    setGeneratingQrForDocId(targetDocId);
    try {
      const existingUnits = getUnitsForStockItem(item);
      const nextUnitNumber =
        existingUnits.reduce((max, u) => Math.max(max, Number(u.unitNumber) || 0), 0) + 1;
      const qrCode = buildUnitQrCode(item.sku, nextUnitNumber);

      const prevQty = Math.max(0, Number(item.quantity) || 0);
      const nextQty = prevQty + 1;

      const unitDocId = await createShowroomQrUnit({
        qrCode,
        unitNumber: nextUnitNumber,
        stockDocId: targetDocId,
        productId: item.productId || '',
        productSku: item.sku,
        productName: item.productName,
        category: item.category || 'Ready to Ship',
        floorZone: item.floorZone || SHOWROOM_FLOOR_ZONES[0],
        unitPrice: Number(item.unitPrice) || 0,
        imageData: item.imageData || '',
        status: 'available',
        generatedAt: nowIso,
        generatedBy: actor,
        lastScannedWeek: '',
        lastScannedAt: '',
        lastScannedBy: ''
      });

      await upsertShowroomStockItem(targetDocId, {
        sku: item.sku,
        productId: item.productId || '',
        productName: item.productName,
        category: item.category || 'Ready to Ship',
        floorZone: item.floorZone || SHOWROOM_FLOOR_ZONES[0],
        dimensions: item.dimensions || '',
        finishColor: item.finishColor || '',
        quantity: nextQty,
        minStockLevel: item.minStockLevel || 2,
        unitPrice: Number(item.unitPrice) || 0,
        costPrice: Number(item.costPrice) || 0,
        imageData: item.imageData || '',
        lastScannedAt: nowIso,
        notes: item.notes || '',
        createdBy: item.createdBy || actor,
        hasExistingDoc: Boolean((item as MergedShowroomStockItem).hasSavedStockDoc)
      });

      await recordShowroomScan({
        code: qrCode,
        stockItemId: targetDocId,
        qrUnitId: unitDocId,
        productName: item.productName,
        category: item.category,
        floorZone: item.floorZone,
        action: 'qr_generated',
        quantityDelta: 1,
        previousQty: prevQty,
        resultingQty: nextQty,
        auditWeek: currentWeekKey,
        scannedBy: actor,
        notes: `Generated QR #${nextUnitNumber} (+1 qty: ${prevQty} → ${nextQty})`
      });

      const createdUnit: ShowroomQrUnit = {
        id: unitDocId,
        docId: unitDocId,
        qrCode,
        unitNumber: nextUnitNumber,
        stockDocId: targetDocId,
        productId: item.productId || '',
        productSku: item.sku,
        productName: item.productName,
        category: item.category || 'Ready to Ship',
        floorZone: item.floorZone || SHOWROOM_FLOOR_ZONES[0],
        unitPrice: Number(item.unitPrice) || 0,
        imageData: item.imageData || '',
        status: 'available',
        generatedAt: nowIso,
        generatedBy: actor,
        lastScannedWeek: '',
        lastScannedAt: '',
        lastScannedBy: ''
      };

      setTagPreviewDocId(targetDocId);
      setTagActiveUnitId(unitDocId);
      return createdUnit;
    } finally {
      setGeneratingQrForDocId(null);
    }
  };

  const handleDeleteQrUnit = async (unit: ShowroomQrUnit, rawItem: ShowroomStockItem) => {
    if (!canManage) return;
    const unitDocId = unit.docId || unit.id;
    if (!unitDocId) return;

    await deleteShowroomQrUnit(unitDocId);

    if (tagActiveUnitId === unitDocId) {
      setTagActiveUnitId(null);
    }

    // If an active (non-sold) QR unit is deleted, reduce stock quantity by 1 to stay in sync
    if (unit.status === 'available') {
      const item =
        stockItems.find((s) => (s.docId || s.id) === (rawItem.docId || rawItem.id)) ||
        (rawItem as MergedShowroomStockItem);
      const targetDocId = item.docId || item.id;
      const prevQty = Math.max(0, Number(item.quantity) || 0);
      if (prevQty > 0) {
        const nextQty = Math.max(0, prevQty - 1);
        const actor = profile?.displayName || profile?.email || 'Staff';
        await upsertShowroomStockItem(targetDocId, {
          sku: item.sku,
          productId: item.productId || '',
          productName: item.productName,
          category: item.category || 'Ready to Ship',
          floorZone: item.floorZone || SHOWROOM_FLOOR_ZONES[0],
          dimensions: item.dimensions || '',
          finishColor: item.finishColor || '',
          quantity: nextQty,
          minStockLevel: item.minStockLevel || 2,
          unitPrice: Number(item.unitPrice) || 0,
          costPrice: Number(item.costPrice) || 0,
          imageData: item.imageData || '',
          notes: item.notes || '',
          createdBy: item.createdBy || actor,
          hasExistingDoc: Boolean((item as MergedShowroomStockItem).hasSavedStockDoc)
        });
      }
    }
  };

  // Mark an unscanned QR unit as Confirmed Sold (-1 qty from Showroom Stock)
  const handleConfirmUnitSold = async (unit: ShowroomQrUnit, billNo?: string) => {
    if (!canManage || !unit.docId) return;
    const actor = profile?.displayName || profile?.email || 'Staff';
    const nowIso = new Date().toISOString();

    await updateShowroomQrUnit(unit.docId, {
      status: 'sold',
      soldAt: nowIso,
      soldBy: actor,
      billNo: billNo || ''
    });

    const linkedStock = stockItems.find(
      (s) => (s.docId || s.id) === unit.stockDocId || s.sku === unit.productSku
    );
    if (linkedStock) {
      const prevQty = Math.max(0, Number(linkedStock.quantity) || 0);
      const nextQty = Math.max(0, prevQty - 1);
      await upsertShowroomStockItem(linkedStock.docId || linkedStock.id, {
        sku: linkedStock.sku,
        productId: linkedStock.productId || '',
        productName: linkedStock.productName,
        category: linkedStock.category || 'Ready to Ship',
        floorZone: linkedStock.floorZone || SHOWROOM_FLOOR_ZONES[0],
        dimensions: linkedStock.dimensions || '',
        finishColor: linkedStock.finishColor || '',
        quantity: nextQty,
        minStockLevel: linkedStock.minStockLevel || 2,
        unitPrice: Number(linkedStock.unitPrice) || 0,
        costPrice: Number(linkedStock.costPrice) || 0,
        imageData: linkedStock.imageData || '',
        notes: linkedStock.notes || '',
        createdBy: linkedStock.createdBy || actor,
        hasExistingDoc: Boolean(linkedStock.hasSavedStockDoc)
      });

      await recordShowroomScan({
        code: unit.qrCode,
        stockItemId: linkedStock.docId || linkedStock.id,
        qrUnitId: unit.docId,
        productName: unit.productName,
        category: unit.category,
        floorZone: unit.floorZone,
        action: 'marked_sold',
        quantityDelta: -1,
        previousQty: prevQty,
        resultingQty: nextQty,
        auditWeek: selectedAuditWeek,
        scannedBy: actor,
        notes: billNo
          ? `Marked sold via Bill ${billNo}`
          : `Unscanned in ${selectedAuditWeek} — confirmed sold (-1 qty)`
      });
    } else {
      await recordShowroomScan({
        code: unit.qrCode,
        qrUnitId: unit.docId,
        productName: unit.productName,
        category: unit.category,
        floorZone: unit.floorZone,
        action: 'marked_sold',
        quantityDelta: -1,
        auditWeek: selectedAuditWeek,
        scannedBy: actor,
        notes: `Unscanned in ${selectedAuditWeek} — confirmed sold`
      });
    }
  };

  const handleConfirmAllUnscannedSold = async () => {
    if (!canManage || processingBulkSold || weeklyAudit.unscannedPresumedSold.length === 0) return;
    setProcessingBulkSold(true);
    try {
      // Group by stock item so stock decrements don't race against stale snapshots
      const actor = profile?.displayName || profile?.email || 'Staff';
      const nowIso = new Date().toISOString();
      const decrementByStockId = new Map<string, number>();

      for (const unit of weeklyAudit.unscannedPresumedSold) {
        if (!unit.docId) continue;
        await updateShowroomQrUnit(unit.docId, {
          status: 'sold',
          soldAt: nowIso,
          soldBy: actor
        });
        const linked = stockItems.find(
          (s) => (s.docId || s.id) === unit.stockDocId || s.sku === unit.productSku
        );
        if (linked) {
          const sid = linked.docId || linked.id;
          decrementByStockId.set(sid, (decrementByStockId.get(sid) || 0) + 1);
        }
        await recordShowroomScan({
          code: unit.qrCode,
          stockItemId: linked ? linked.docId || linked.id : unit.stockDocId,
          qrUnitId: unit.docId,
          productName: unit.productName,
          category: unit.category,
          floorZone: unit.floorZone,
          action: 'marked_sold',
          quantityDelta: -1,
          auditWeek: selectedAuditWeek,
          scannedBy: actor,
          notes: `Bulk confirmed sold (not scanned in ${selectedAuditWeek})`
        });
      }

      for (const [sid, count] of decrementByStockId.entries()) {
        const linked = stockItems.find((s) => (s.docId || s.id) === sid);
        if (!linked) continue;
        const prevQty = Math.max(0, Number(linked.quantity) || 0);
        const nextQty = Math.max(0, prevQty - count);
        await upsertShowroomStockItem(sid, {
          sku: linked.sku,
          productId: linked.productId || '',
          productName: linked.productName,
          category: linked.category || 'Ready to Ship',
          floorZone: linked.floorZone || SHOWROOM_FLOOR_ZONES[0],
          dimensions: linked.dimensions || '',
          finishColor: linked.finishColor || '',
          quantity: nextQty,
          minStockLevel: linked.minStockLevel || 2,
          unitPrice: Number(linked.unitPrice) || 0,
          costPrice: Number(linked.costPrice) || 0,
          imageData: linked.imageData || '',
          notes: linked.notes || '',
          createdBy: linked.createdBy || actor,
          hasExistingDoc: Boolean(linked.hasSavedStockDoc)
        });
      }
      setConfirmingAllSold(false);
    } finally {
      setProcessingBulkSold(false);
    }
  };

  const handleRestoreSoldUnit = async (unit: ShowroomQrUnit) => {
    if (!canManage || !unit.docId) return;
    const actor = profile?.displayName || profile?.email || 'Staff';
    const nowIso = new Date().toISOString();

    await updateShowroomQrUnit(unit.docId, {
      status: 'available',
      lastScannedWeek: selectedAuditWeek,
      lastScannedAt: nowIso,
      lastScannedBy: actor,
      soldAt: '',
      soldBy: '',
      billNo: ''
    });

    const linked = stockItems.find(
      (s) => (s.docId || s.id) === unit.stockDocId || s.sku === unit.productSku
    );
    if (linked) {
      await persistStockQuantity(linked, (Number(linked.quantity) || 0) + 1, {
        actionOverride: 'check_in',
        reason: `Restored QR unit ${unit.qrCode} from Sold to Available`
      });
    }
  };

  const handleCreateBill = async (payload: CreateShowroomBillPayload) => {
    const actor = profile?.displayName || profile?.email || 'Staff';
    const nowIso = new Date().toISOString();
    const { downloadPdf, ...billData } = payload;
    const billId = await createShowroomBill({
      ...billData,
      createdBy: actor
    });

    // Deduct stock, mark matching available QR units as sold, and record billing scan logs
    for (const line of payload.items) {
      if (!line.stockItemId) continue;
      const matched = stockItems.find((s) => (s.docId || s.id) === line.stockItemId);
      if (!matched) continue;
      const prevQty = Number(matched.quantity) || 0;
      const nextQty = Math.max(0, prevQty - line.quantity);
      await persistStockQuantity(matched, nextQty, {
        actionOverride: 'billing_scan',
        reason: `Billed on ${payload.billNo} (${payload.customerName})`
      });

      // Mark up to line.quantity available QR units as sold (prefer unscanned units first)
      const availUnits = getUnitsForStockItem(matched)
        .filter((u) => u.status === 'available' && u.docId)
        .sort((a, b) => {
          const aUnscanned = a.lastScannedWeek !== currentWeekKey ? 0 : 1;
          const bUnscanned = b.lastScannedWeek !== currentWeekKey ? 0 : 1;
          return aUnscanned - bUnscanned || a.unitNumber - b.unitNumber;
        });

      for (const u of availUnits.slice(0, line.quantity)) {
        if (!u.docId) continue;
        await updateShowroomQrUnit(u.docId, {
          status: 'sold',
          soldAt: nowIso,
          soldBy: actor,
          billNo: payload.billNo
        });
      }
    }

    if (downloadPdf) {
      generateShowroomBillPDF({
        id: billId,
        docId: billId,
        ...billData,
        createdBy: actor
      });
    }
    setBillPreselectedItem(null);
  };

  const handleMarkBillPaid = async (bill: ShowroomBill) => {
    if (!bill.docId) return;
    await updateShowroomBill(bill.docId, {
      paymentStatus: 'paid',
      paidAmount: bill.grandTotal
    });
  };

  // Direct 1-click Complete Stocking from table rows (0 qty added)
  const handleQuickCompleteStocking = async (rawCode: string) => {
    const code = extractQrCodeFromScan(rawCode);
    if (!code) return;
    const actor = profile?.displayName || profile?.email || 'Staff';
    const nowIso = new Date().toISOString();

    const matchedUnit = qrUnits.find((u) => u.qrCode.toUpperCase() === code);
    if (!matchedUnit || matchedUnit.status !== 'available') return;

    const linkedStock = stockItems.find(
      (s) => (s.docId || s.id) === matchedUnit.stockDocId || s.sku === matchedUnit.productSku
    );
    const alreadyScanned = matchedUnit.lastScannedWeek === selectedAuditWeek;

    if (!alreadyScanned && matchedUnit.docId) {
      await updateShowroomQrUnit(matchedUnit.docId, {
        lastScannedWeek: selectedAuditWeek,
        lastScannedAt: nowIso,
        lastScannedBy: actor
      });
    }

    await recordShowroomScan({
      code: matchedUnit.qrCode,
      stockItemId: linkedStock ? linkedStock.docId || linkedStock.id : matchedUnit.stockDocId,
      qrUnitId: matchedUnit.docId || matchedUnit.id,
      productName: matchedUnit.productName,
      category: matchedUnit.category,
      floorZone: matchedUnit.floorZone,
      action: 'weekly_verify',
      quantityDelta: 0,
      previousQty: linkedStock ? linkedStock.quantity : undefined,
      resultingQty: linkedStock ? linkedStock.quantity : undefined,
      auditWeek: selectedAuditWeek,
      scannedBy: actor,
      notes:
        scanNotes.trim() ||
        `Stocking completed for ${selectedAuditWeek} (0 qty added)`
    });

    setLastScanResult({
      status: alreadyScanned ? 'already_verified' : 'verified',
      code: matchedUnit.qrCode,
      unit: {
        ...matchedUnit,
        lastScannedWeek: selectedAuditWeek,
        lastScannedAt: nowIso,
        lastScannedBy: actor
      },
      item: linkedStock,
      message: `Stocking completed for ${selectedAuditWeek} — no quantity added (+0).`,
      timestamp: nowIso
    });
  };

  // Scanning a QR opens the full Product Details Page with the "Complete Stocking" button below (0 qty added)
  const executeWeeklyVerifyScan = async (rawCode: string, openDetailsPage: boolean = true) => {
    const code = extractQrCodeFromScan(rawCode);
    if (!code) return;
    const parsed = parseUnitQrCode(rawCode);
    const actor = profile?.displayName || profile?.email || 'Staff';
    const nowIso = new Date().toISOString();

    // 1. Exact QR unit code match
    let matchedUnit =
      qrUnits.find((u) => u.qrCode.toUpperCase() === code) ||
      (parsed ? qrUnits.find((u) => u.qrCode.toUpperCase() === parsed.qrCode) : undefined);

    // 2. Fallback: if salesperson scans a base product SKU (without -U###), pick first unscanned active unit
    if (!matchedUnit && (!parsed || !parsed.hasUnitSuffix)) {
      const baseUnits = qrUnits.filter(
        (u) => u.productSku.toUpperCase() === code && u.status === 'available'
      );
      if (baseUnits.length > 0) {
        matchedUnit =
          baseUnits.find((u) => u.lastScannedWeek !== selectedAuditWeek) || baseUnits[0];
      }
    }

    // 3. Cross-device auto-match against Ready-to-Ship Stock / Catalog / QR URL metadata
    // (Handles scanning a QR generated on another device, e.g. Desktop -> Mobile Phone on Vercel)
    let matchedStockFromCatalog: MergedShowroomStockItem | undefined;
    if (!matchedUnit && parsed) {
      const match = findMatchingStockOrCatalogForQr(rawCode, stockItems, catalogProducts);
      if (match && (match.stockItem || match.catalogProduct || (parsed.baseSku.startsWith('SRK-') && match.meta.productName))) {
        const stockMatch =
          (match.stockItem
            ? stockItems.find(
                (s) =>
                  (s.docId || s.id) === (match.stockItem!.docId || match.stockItem!.id) ||
                  s.sku.toUpperCase() === match.stockItem!.sku.toUpperCase()
              )
            : undefined) ||
          (match.stockItem as MergedShowroomStockItem | undefined);

        matchedStockFromCatalog = stockMatch;
        const unitQrCode = parsed.hasUnitSuffix
          ? parsed.qrCode
          : buildUnitQrCode(stockMatch?.sku || parsed.baseSku, 1);
        const unitPayload = {
          qrCode: unitQrCode,
          unitNumber: parsed.unitNumber,
          stockDocId:
            stockMatch?.docId ||
            stockMatch?.id ||
            (match.catalogProduct ? `rts_${match.catalogProduct.docId || match.catalogProduct.id}` : `stk_${parsed.baseSku}`),
          productId:
            stockMatch?.productId ||
            match.catalogProduct?.docId ||
            match.catalogProduct?.id ||
            match.meta.productId ||
            '',
          productSku: stockMatch?.sku || parsed.baseSku,
          productName:
            stockMatch?.productName ||
            match.catalogProduct?.name ||
            match.catalogProduct?.productName ||
            match.meta.productName ||
            `Showroom Product (${parsed.baseSku})`,
          category:
            stockMatch?.category ||
            match.catalogProduct?.category ||
            match.catalogProduct?.details?.category ||
            match.meta.category ||
            'Ready to Ship',
          floorZone: stockMatch?.floorZone || match.meta.floorZone || SHOWROOM_FLOOR_ZONES[0],
          unitPrice: Number(stockMatch?.unitPrice) || Number(match.meta.unitPrice) || 0,
          imageData: stockMatch?.imageData || '',
          status: 'available' as const,
          generatedAt: nowIso,
          generatedBy: actor
        };
        const createdId = await createShowroomQrUnit(unitPayload);
        matchedUnit = {
          id: createdId,
          docId: createdId,
          ...unitPayload
        };
      }
    }

    // 4. Final lookup via server / Firestore fallback if still not matched locally
    if (!matchedUnit) {
      try {
        const remote = await fetchShowroomQrFullDetails(rawCode, {
          stockItems,
          catalogProducts
        });
        if (remote.unit) {
          matchedUnit = remote.unit;
        }
      } catch {
        // ignore lookup error
      }
    }

    if (!matchedUnit) {
      setLastScanResult({
        status: 'unmatched',
        code,
        message: 'QR code not found. Please scan a valid product QR tag.',
        timestamp: nowIso
      });
      setScanInput('');
      return;
    }

    const linkedStock =
      matchedStockFromCatalog ||
      stockItems.find(
        (s) =>
          (s.docId || s.id) === matchedUnit!.stockDocId ||
          s.sku.toUpperCase() === matchedUnit!.productSku.toUpperCase() ||
          (matchedUnit!.productId && s.productId === matchedUnit!.productId)
      );

    const alreadyScanned = matchedUnit.lastScannedWeek === selectedAuditWeek;

    setLastScanResult({
      status:
        matchedUnit.status === 'sold'
          ? 'sold_unit'
          : alreadyScanned
          ? 'already_verified'
          : 'verified',
      code: matchedUnit.qrCode,
      unit: matchedUnit,
      item: linkedStock,
      message:
        matchedUnit.status === 'sold'
          ? `Unit #${matchedUnit.unitNumber} (${matchedUnit.productName}) was previously marked Sold.`
          : alreadyScanned
          ? `Stocking already completed for ${selectedAuditWeek} (+0 qty).`
          : `Opened full product details — tap "Complete Stocking" below to verify availability for ${selectedAuditWeek}.`,
      timestamp: nowIso
    });
    setScanInput('');

    if (openDetailsPage) {
      stopCamera();
      setOpenedQrDetailCode(rawCode.includes('?') ? rawCode : matchedUnit.qrCode);
    }
  };

  executeScanRef.current = executeWeeklyVerifyScan;

  const startCameraScanner = async () => {
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not supported in this browser. Use USB/Bluetooth QR scanner or enter code below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' }
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);

      const BarcodeDetectorCtor = (window as any).BarcodeDetector;
      if (BarcodeDetectorCtor) {
        const detector = new BarcodeDetectorCtor({
          formats: ['qr_code', 'code_128', 'code_39']
        });
        let lastCode = '';
        let lastTime = 0;

        const tick = async () => {
          if (!streamRef.current) return;
          try {
            if (videoRef.current && videoRef.current.readyState === 4) {
              const detected = await detector.detect(videoRef.current);
              if (detected?.length > 0) {
                const raw = String(detected[0].rawValue || '').trim();
                const now = Date.now();
                if (raw && (raw !== lastCode || now - lastTime > 2500)) {
                  lastCode = raw;
                  lastTime = now;
                  await executeScanRef.current(raw);
                }
              }
            }
          } catch {
            // ignore transient frame errors
          }
          if (streamRef.current) {
            scanLoopRef.current = requestAnimationFrame(tick);
          }
        };
        scanLoopRef.current = requestAnimationFrame(tick);
      } else {
        setCameraError('Camera preview is live, but automatic QR decoding is unavailable in this browser. Use a USB/Bluetooth QR scanner or enter the QR code below.');
      }
    } catch {
      setCameraError('Camera permission denied or no camera available. Use USB/Bluetooth QR scanner or enter the QR code below.');
      stopCamera();
    }
  };

  const renderStockStatus = (item: ShowroomStockItem) => {
    const status = computeStockStatus(item.quantity, item.minStockLevel || 2, item.status);
    if (status === 'out_of_stock') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700">
          <XCircle className="w-3.5 h-3.5 shrink-0" />
          Out of Stock
        </span>
      );
    }
    if (status === 'low_stock') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          Low Stock
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        In Stock
      </span>
    );
  };

  const renderScanActionLabel = (action: ShowroomScanAction) => {
    switch (action) {
      case 'qr_generated':
        return { label: 'QR Generated', color: 'text-indigo-700', icon: QrCode };
      case 'weekly_verify':
        return { label: 'Weekly Available', color: 'text-emerald-700', icon: CheckCircle2 };
      case 'marked_sold':
        return { label: 'Marked Sold', color: 'text-rose-700', icon: Tag };
      case 'check_in':
        return { label: 'Stock Added', color: 'text-emerald-700', icon: ArrowDownLeft };
      case 'stock_out':
        return { label: 'Stock Out', color: 'text-rose-700', icon: ArrowUpRight };
      case 'stock_audit':
        return { label: 'Floor Audit', color: 'text-indigo-700', icon: ClipboardCheck };
      case 'billing_scan':
        return { label: 'Billed', color: 'text-amber-700', icon: Receipt };
      default:
        return { label: 'Lookup', color: 'text-slate-700', icon: ScanLine };
    }
  };

  const visibleStockRows = filteredStock.slice(0, visibleStockCount);

  return (
    <div className="space-y-6 fade-in">
      {/* Top Workspace Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Store className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-2xl font-bold text-slate-900 tracking-tight truncate">Showroom</h2>
            <p className="text-sm text-slate-500">
              QR-based stock unit tracking (+1 qty per QR), showroom billing, and weekly availability scans
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {canManage && activeSubTab === 'billing' ? (
            <button
              type="button"
              onClick={() => {
                setBillPreselectedItem(null);
                setIsBillModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              New Showroom Bill
            </button>
          ) : canManage && activeSubTab === 'scans' ? (
            <button
              type="button"
              onClick={() => (cameraActive ? stopCamera() : startCameraScanner())}
              className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {cameraActive ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
              {cameraActive ? 'Stop Camera' : 'Start Camera Scanner'}
            </button>
          ) : (
            canManage && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setBillPreselectedItem(null);
                    setIsBillModalOpen(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Receipt className="w-4 h-4 text-slate-500" />
                  New Bill
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingStockItem(null);
                    setIsStockModalOpen(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add Extra Stock
                </button>
              </>
            )
          )}
        </div>
      </div>

      {/* Sub-Tab Bar (Overview | Stock | Billing | Scans) */}
      <div className="border-b border-slate-200 flex items-center justify-between gap-4 overflow-x-auto">
        <div className="flex items-center gap-1" role="tablist" aria-label="Showroom sub tabs">
          {SUB_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeSubTab === tab.id;
            const count =
              tab.id === 'stock'
                ? stockItems.length
                : tab.id === 'billing'
                ? bills.length
                : tab.id === 'scans'
                ? weeklyAudit.unscannedPresumedSold.length > 0
                  ? `${weeklyAudit.unscannedPresumedSold.length} unscanned`
                  : weeklyAudit.activeUnits.length
                : null;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                type="button"
                onClick={() => onSubTabChange(tab.id)}
                className={`relative px-4 py-3 text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 -mb-px ${
                  isActive
                    ? 'border-indigo-600 text-indigo-700'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.label}</span>
                {count !== null && (
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      tab.id === 'scans' && weeklyAudit.unscannedPresumedSold.length > 0
                        ? 'text-rose-600 font-bold'
                        : 'text-slate-400'
                    }`}
                  >
                    ({count})
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* LOADING SKELETON */}
      {loading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-24 rounded-lg border border-slate-200 bg-white animate-pulse p-4" />
          ))}
        </div>
      )}

      {/* ==================== 1. OVERVIEW SUB-TAB ==================== */}
      {!loading && activeSubTab === 'overview' && (
        <div className="space-y-6">
          {/* 4-Column Flat KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            <div className="p-5">
              <div className="text-xs font-medium text-slate-500">Showroom Stock Value</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                ₹{metrics.totalStockValue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                {metrics.stockedSkus} of {stockItems.length} SKUs in stock · {metrics.totalUnits} units
              </div>
            </div>

            <div className="p-5">
              <div className="text-xs font-medium text-slate-500">Showroom Revenue</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                ₹{metrics.totalRevenue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                {bills.length} bills · ₹{metrics.pendingDues.toLocaleString('en-IN', { maximumFractionDigits: 0 })} pending
              </div>
            </div>

            <div className="p-5">
              <div className="text-xs font-medium text-slate-500">Weekly QR Verified ({selectedAuditWeek})</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
                {weeklyAudit.scannedThisWeek.length} / {weeklyAudit.activeUnits.length}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                {weeklyAudit.progressPct}% active QR tags verified available
              </div>
            </div>

            <div className="p-5">
              <div className="text-xs font-medium text-slate-500">Not Scanned (Presumed Sold)</div>
              <div
                className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
                  weeklyAudit.unscannedPresumedSold.length > 0 ? 'text-rose-700' : 'text-slate-900'
                }`}
              >
                {weeklyAudit.unscannedPresumedSold.length}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                ₹{weeklyAudit.unscannedValue.toLocaleString('en-IN', { maximumFractionDigits: 0 })} est. value · {weeklyAudit.soldUnits.length} confirmed sold
              </div>
            </div>
          </div>

          {/* 2-Column Operational Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Recent Bills + Floor Zone Breakdown */}
            <div className="lg:col-span-7 space-y-6">
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Recent Showroom Bills</h3>
                    <p className="text-xs text-slate-500">Latest walk-in invoices and payment status</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSubTabChange('billing')}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 whitespace-nowrap cursor-pointer"
                  >
                    View all billing
                  </button>
                </div>

                {bills.length === 0 ? (
                  <div className="p-8 text-center">
                    <p className="text-sm font-semibold text-slate-800">No showroom bills yet</p>
                    <p className="text-xs text-slate-500 mt-1">
                      Generate a showroom bill to track walk-in sales and deduct floor stock automatically.
                    </p>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => {
                          setBillPreselectedItem(null);
                          setIsBillModalOpen(true);
                        }}
                        className="mt-3 px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg cursor-pointer"
                      >
                        Create First Bill
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                          <th className="py-2.5 px-4">Invoice</th>
                          <th className="py-2.5 px-4">Customer</th>
                          <th className="py-2.5 px-4">Status</th>
                          <th className="py-2.5 px-4 text-right">Amount</th>
                          <th className="py-2.5 px-4 text-right">PDF</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-xs">
                        {bills.slice(0, 6).map((b) => (
                          <tr key={b.docId || b.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                              {b.billNo}
                              <div className="text-[11px] font-normal text-slate-400">{b.billDate}</div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-semibold text-slate-900">{b.customerName}</div>
                              <div className="text-[11px] text-slate-500">
                                {b.paymentMode} · {b.items.length} item{b.items.length === 1 ? '' : 's'}
                              </div>
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span
                                className={`font-semibold ${
                                  b.paymentStatus === 'paid'
                                    ? 'text-emerald-700'
                                    : b.paymentStatus === 'partial'
                                    ? 'text-amber-700'
                                    : 'text-rose-700'
                                }`}
                              >
                                {b.paymentStatus === 'paid'
                                  ? 'Paid'
                                  : b.paymentStatus === 'partial'
                                  ? 'Partial'
                                  : 'Pending'}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                              ₹{Number(b.grandTotal || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                            </td>
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => generateShowroomBillPDF(b)}
                                className="p-1.5 text-slate-500 hover:text-indigo-700 hover:bg-indigo-50 rounded-md cursor-pointer"
                                title="Download Invoice PDF"
                              >
                                <Download className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Floor Zone Allocation */}
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Floor Zone Inventory Distribution</h3>
                    <p className="text-xs text-slate-500">Live valuation across showroom zones (stocked items)</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSubTabChange('stock')}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 whitespace-nowrap cursor-pointer"
                  >
                    Update stock quantities
                  </button>
                </div>

                {metrics.zonesBreakdown.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    Update quantities in the Stock tab to view inventory valuation by floor zone.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {metrics.zonesBreakdown.map((z) => {
                      const pct =
                        metrics.totalStockValue > 0
                          ? Math.max(4, Math.round((z.value / metrics.totalStockValue) * 100))
                          : 0;
                      return (
                        <div key={z.zone} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-800">
                              {z.zone}{' '}
                              <span className="font-normal text-slate-400">
                                · {z.units} units ({z.skus} SKUs)
                              </span>
                            </span>
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              ₹{z.value.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                            </span>
                          </div>
                          <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-indigo-600 rounded-full"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Right: Stock Alerts + Recent Scans */}
            <div className="lg:col-span-5 space-y-6">
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Low & Zero Stock Alerts</h3>
                    <p className="text-xs text-slate-500">Quick restock Ready to Ship showroom items</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSubTabChange('stock')}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 whitespace-nowrap cursor-pointer"
                  >
                    Open Stock
                  </button>
                </div>

                {metrics.lowStockItems.length + metrics.outOfStockItems.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    All showroom items are above minimum stock levels.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {[...metrics.lowStockItems, ...metrics.outOfStockItems].slice(0, 6).map((item) => (
                      <div key={item.docId || item.id} className="px-4 py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">{item.productName}</p>
                          <p className="text-[11px] text-slate-500 truncate">
                            <span className="font-mono">{item.sku}</span> · {item.floorZone} ·{' '}
                            <span className={item.quantity <= 0 ? 'text-rose-600 font-semibold' : 'text-amber-600 font-semibold'}>
                              {item.quantity} in stock
                            </span>
                          </p>
                        </div>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() =>
                              persistStockQuantity(item, item.quantity + 1, {
                                reason: 'Restocked from Overview alert'
                              })
                            }
                            className="px-2.5 py-1 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            +1 Restock
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Weekly Unscanned (Presumed Sold) Summary Card */}
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Unscanned This Week (Presumed Sold)
                    </h3>
                    <p className="text-xs text-slate-500">
                      {getWeekDateRangeLabel(selectedAuditWeek)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setScansSubView('unscanned');
                      onSubTabChange('scans');
                    }}
                    className="text-xs font-semibold text-rose-700 hover:text-rose-900 whitespace-nowrap cursor-pointer"
                  >
                    Open Unscanned List ({weeklyAudit.unscannedPresumedSold.length})
                  </button>
                </div>

                {weeklyAudit.unscannedPresumedSold.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    {weeklyAudit.activeUnits.length === 0
                      ? 'Generate QR tags in Stock to start weekly salesperson verification.'
                      : 'All active showroom QR units have been scanned and verified available this week.'}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {weeklyAudit.unscannedPresumedSold.slice(0, 5).map((u) => (
                      <div key={u.docId || u.id} className="px-4 py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">
                            {u.productName} <span className="text-slate-400">· Unit #{u.unitNumber}</span>
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            <span className="font-mono text-rose-700">{u.qrCode}</span> · {u.floorZone}
                          </p>
                        </div>
                        <span className="font-mono text-xs font-bold text-slate-900 tabular-nums shrink-0">
                          ₹{Number(u.unitPrice || 0).toLocaleString('en-IN')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Recent QR & Scan Activity</h3>
                    <p className="text-xs text-slate-500">QR generation (+1 qty), weekly scans (0 qty), and sales</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setScansSubView('log');
                      onSubTabChange('scans');
                    }}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 whitespace-nowrap cursor-pointer"
                  >
                    Open scanner
                  </button>
                </div>

                {scans.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No QR generation or weekly scan activity logged yet.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {scans.slice(0, 6).map((s) => {
                      const info = renderScanActionLabel(s.action);
                      const ActionIcon = info.icon;
                      return (
                        <div key={s.docId || s.id} className="px-4 py-3 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 truncate">{s.productName}</p>
                            <p className="text-[11px] text-slate-500 truncate">
                              <span className="font-mono">{s.code}</span> · {formatDateTime(s.createdAt)}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <span className={`inline-flex items-center gap-1 text-xs font-semibold ${info.color}`}>
                              <ActionIcon className="w-3.5 h-3.5" />
                              {info.label}
                            </span>
                            <div className="text-[11px] font-mono tabular-nums text-slate-500">
                              {s.quantityDelta > 0
                                ? `+${s.quantityDelta} qty`
                                : s.quantityDelta < 0
                                ? `${s.quantityDelta} qty`
                                : '0 qty (verified)'}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 2. STOCK SUB-TAB ==================== */}
      {!loading && activeSubTab === 'stock' && (
        <div className="space-y-4">
          {/* Compact Sync Info & Filter Toolbar */}
          <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <div>
                Showing <span className="font-mono font-bold text-slate-900 tabular-nums">{filteredStock.length}</span> of{' '}
                <span className="font-mono font-bold text-slate-900 tabular-nums">{stockItems.length}</span> Ready to Ship products
                {' · '}
                Click <span className="font-semibold text-indigo-700">Generate QR (+1)</span> to add +1 unit (1st QR = Qty 1, 2nd QR = Qty 2). Weekly QR scans verify availability without adding quantity.
              </div>
              <div className="font-mono tabular-nums text-slate-700">
                Total Units: <span className="font-bold text-slate-900">{metrics.totalUnits}</span>
                {' · '}
                Active QRs: <span className="font-bold text-indigo-700">{weeklyAudit.activeUnits.length}</span>
                {' · '}
                Value: <span className="font-bold text-slate-900">₹{metrics.totalStockValue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-slate-200">
              <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
                <div className="relative flex-1 min-w-[200px] max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={localStockSearch}
                    onChange={(e) => setLocalStockSearch(e.target.value)}
                    placeholder="Search Ready to Ship product name, SKU, spec, or zone..."
                    className="w-full pl-9 pr-8 py-1.5 text-sm border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  {localStockSearch && (
                    <button
                      type="button"
                      onClick={() => setLocalStockSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <select
                  value={stockZoneFilter}
                  onChange={(e) => setStockZoneFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-white text-slate-700 outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="ALL">All Floor Zones</option>
                  {Array.from(new Set([...SHOWROOM_FLOOR_ZONES, ...stockItems.map((s) => s.floorZone)])).map(
                    (z) => (
                      <option key={z} value={z}>
                        {z}
                      </option>
                    )
                  )}
                </select>
              </div>

              <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { id: 'ALL', label: `All (${stockItems.length})` },
                    { id: 'in_stock', label: `In Stock (${metrics.stockedSkus - metrics.lowStockItems.length})` },
                    { id: 'low_stock', label: `Low (${metrics.lowStockItems.length})` },
                    { id: 'out_of_stock', label: `Zero Qty (${metrics.outOfStockItems.length})` }
                  ] as const
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setStockStatusFilter(st.id)}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      stockStatusFilter === st.id
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* High-Density Stock Table */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            {filteredStock.length === 0 ? (
              <div className="p-12 text-center">
                <div className="w-11 h-11 rounded-lg bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-3">
                  <Boxes className="w-5 h-5" />
                </div>
                <h3 className="text-sm font-bold text-slate-900">
                  {stockItems.length === 0 ? 'No Ready to Ship Products Found' : 'No Matching Products'}
                </h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">
                  {stockItems.length === 0
                    ? 'Products uploaded under the Ready to Ship category automatically appear here so you can update showroom stock quantities.'
                    : 'Try clearing your search query or switching the stock status filter.'}
                </p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                        <th className="py-3 px-4">Product & SKU</th>
                        <th className="py-3 px-4">Floor Zone</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-center">Quantity</th>
                        <th className="py-3 px-4 text-center">QR Code (+1 Qty)</th>
                        <th className="py-3 px-4 text-right">Unit Price</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {visibleStockRows.map((item) => {
                        const docId = item.docId || item.id;
                        const itemUnits = getUnitsForStockItem(item);
                        const activeItemUnits = itemUnits.filter((u) => u.status === 'available');
                        const isGeneratingThis = generatingQrForDocId === docId;
                        return (
                          <tr key={docId} className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-3 min-w-[230px]">
                                <ShowroomProductThumb
                                  imageData={item.imageData}
                                  productId={item.productId}
                                  alt={item.productName}
                                />
                                <div className="min-w-0">
                                  <div
                                    title={item.productName}
                                    className="font-semibold text-slate-900 line-clamp-2 max-w-[280px]"
                                  >
                                    {item.productName}
                                  </div>
                                  <div className="text-xs text-slate-500 truncate max-w-[260px]">
                                    <span className="font-mono text-slate-700">{item.sku}</span>
                                    {' · '}
                                    <span>{item.category}</span>
                                    {item.dimensions ? ` · ${item.dimensions}` : ''}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                              {canManage ? (
                                <select
                                  value={item.floorZone}
                                  onChange={(e) =>
                                    persistStockQuantity(item, item.quantity, {
                                      floorZoneOverride: e.target.value
                                    })
                                  }
                                  aria-label={`Floor zone for ${item.productName}`}
                                  className="px-2 py-1 text-xs border border-slate-200 rounded-md bg-white text-slate-700 outline-none focus:ring-2 focus:ring-indigo-500"
                                >
                                  {SHOWROOM_FLOOR_ZONES.map((z) => (
                                    <option key={z} value={z}>
                                      {z}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span>{item.floorZone}</span>
                              )}
                            </td>
                            <td className="py-3 px-4 whitespace-nowrap">{renderStockStatus(item)}</td>
                            <td className="py-3 px-4 text-center whitespace-nowrap">
                              <InlineStockQtyControl
                                quantity={item.quantity}
                                canManage={canManage}
                                onCommit={(nextQty) => persistStockQuantity(item, nextQty)}
                              />
                            </td>
                            <td className="py-3 px-4 text-center whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {canManage && (
                                  <button
                                    type="button"
                                    disabled={isGeneratingThis}
                                    onClick={() => handleGenerateQrForProduct(item)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-md transition-colors cursor-pointer"
                                    title="Generate a new QR code and increment quantity by +1"
                                  >
                                    <QrCode className="w-3.5 h-3.5" />
                                    {isGeneratingThis ? 'Creating...' : 'Generate QR (+1)'}
                                  </button>
                                )}
                                {itemUnits.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setTagActiveUnitId(null);
                                      setTagPreviewDocId(docId);
                                    }}
                                    className="px-2 py-1.5 text-xs font-mono font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md tabular-nums cursor-pointer"
                                    title={`View ${activeItemUnits.length} active / ${itemUnits.length} total generated QR codes without adding quantity`}
                                  >
                                    QRs ({activeItemUnits.length})
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                              {item.unitPrice > 0
                                ? `₹${Number(item.unitPrice).toLocaleString('en-IN')}`
                                : '-'}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTagActiveUnitId(null);
                                    setTagPreviewDocId(docId);
                                  }}
                                  className="p-1.5 text-slate-500 hover:text-indigo-700 hover:bg-indigo-50 rounded-md cursor-pointer"
                                  title="Open QR Code Manager"
                                >
                                  <QrCode className="w-4 h-4" />
                                </button>
                                {canManage && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setBillPreselectedItem(item);
                                      setIsBillModalOpen(true);
                                    }}
                                    className="p-1.5 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-md cursor-pointer"
                                    title="Bill This Item"
                                  >
                                    <Receipt className="w-4 h-4" />
                                  </button>
                                )}
                                {canManage && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingStockItem(item);
                                      setIsStockModalOpen(true);
                                    }}
                                    className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
                                    title="Edit Showroom Details"
                                  >
                                    <Edit3 className="w-4 h-4" />
                                  </button>
                                )}
                                {canManage && !item.isReadyToShipCatalog && item.docId && (
                                  <button
                                    type="button"
                                    onClick={() => deleteShowroomStockItem(item.docId!)}
                                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md cursor-pointer"
                                    title="Delete Manual Stock Item"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {filteredStock.length > visibleStockCount && (
                  <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 text-xs">
                    <span className="text-slate-600 tabular-nums">
                      Showing {visibleStockRows.length} of {filteredStock.length} products
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setVisibleStockCount((c) => c + 60)}
                        className="px-3 py-1.5 font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
                      >
                        Load 60 More
                      </button>
                      <button
                        type="button"
                        onClick={() => setVisibleStockCount(filteredStock.length)}
                        className="px-3 py-1.5 font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-md cursor-pointer"
                      >
                        Show All ({filteredStock.length})
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ==================== 3. BILLING SUB-TAB ==================== */}
      {!loading && activeSubTab === 'billing' && (
        <div className="space-y-4">
          {/* Flat Billing Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            <div className="p-4">
              <div className="text-xs font-medium text-slate-500">Total Billed</div>
              <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                ₹{metrics.totalRevenue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs font-medium text-slate-500">Collected</div>
              <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
                ₹{metrics.collectedRevenue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs font-medium text-slate-500">Pending Dues</div>
              <div className="text-xl font-bold font-mono tabular-nums text-amber-700 mt-1">
                ₹{metrics.pendingDues.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </div>
            </div>
            <div className="p-4">
              <div className="text-xs font-medium text-slate-500">Bills Issued</div>
              <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {bills.length}
              </div>
            </div>
          </div>

          {/* Filter Toolbar */}
          <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={localBillSearch}
                onChange={(e) => setLocalBillSearch(e.target.value)}
                placeholder="Search invoice no, customer, mobile, or SKU..."
                className="w-full pl-9 pr-8 py-1.5 text-sm border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {localBillSearch && (
                <button
                  type="button"
                  onClick={() => setLocalBillSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'ALL', label: 'All Bills' },
                  { id: 'paid', label: 'Paid' },
                  { id: 'partial', label: 'Partial' },
                  { id: 'pending', label: 'Pending' }
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setBillStatusFilter(f.id)}
                  className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    billStatusFilter === f.id
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Bills Ledger Table */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            {filteredBills.length === 0 ? (
              <div className="p-12 text-center">
                <div className="w-11 h-11 rounded-lg bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-3">
                  <Receipt className="w-5 h-5" />
                </div>
                <h3 className="text-sm font-bold text-slate-900">
                  {bills.length === 0 ? 'No Showroom Bills Created Yet' : 'No Bills Match Filter'}
                </h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">
                  Create walk-in invoices with automatic GST calculation, PDF receipt export, and real-time Ready to Ship stock deduction.
                </p>
                {canManage && bills.length === 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setBillPreselectedItem(null);
                      setIsBillModalOpen(true);
                    }}
                    className="mt-4 inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    New Showroom Bill
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                      <th className="py-3 px-4">Invoice & Date</th>
                      <th className="py-3 px-4">Customer</th>
                      <th className="py-3 px-4">Items</th>
                      <th className="py-3 px-4">Payment</th>
                      <th className="py-3 px-4 text-right">Grand Total</th>
                      <th className="py-3 px-4 text-right">Paid</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {filteredBills.map((bill) => (
                      <tr key={bill.docId || bill.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono font-bold text-slate-900">{bill.billNo}</div>
                          <div className="text-slate-500 font-mono">{bill.billDate}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{bill.customerName}</div>
                          <div className="text-slate-500">
                            {bill.customerMobile || 'No phone'}
                            {bill.customerCompany ? ` · ${bill.customerCompany}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-4 max-w-[260px]">
                          <div className="text-slate-800 truncate">
                            {bill.items.map((i) => `${i.productName} ×${i.quantity}`).join(', ')}
                          </div>
                          <div className="text-slate-400">
                            GST {bill.gstRate}% · {bill.items.length} line{bill.items.length === 1 ? '' : 's'}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-medium text-slate-800">{bill.paymentMode}</div>
                          <div
                            className={`font-semibold ${
                              bill.paymentStatus === 'paid'
                                ? 'text-emerald-700'
                                : bill.paymentStatus === 'partial'
                                ? 'text-amber-700'
                                : 'text-rose-700'
                            }`}
                          >
                            {bill.paymentStatus === 'paid'
                              ? 'Paid in full'
                              : bill.paymentStatus === 'partial'
                              ? 'Partial paid'
                              : 'Payment pending'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          ₹{Number(bill.grandTotal || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                          ₹{Number(bill.paidAmount || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {canManage && bill.paymentStatus !== 'paid' && (
                              <button
                                type="button"
                                onClick={() => handleMarkBillPaid(bill)}
                                className="px-2.5 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md cursor-pointer"
                              >
                                Mark Paid
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => generateShowroomBillPDF(bill)}
                              className="p-1.5 text-slate-500 hover:text-indigo-700 hover:bg-indigo-50 rounded-md cursor-pointer"
                              title="Download Tax Invoice PDF"
                            >
                              <Download className="w-4 h-4" />
                            </button>
                            {canManage && (
                              <button
                                type="button"
                                onClick={() => bill.docId && deleteShowroomBill(bill.docId)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md cursor-pointer"
                                title="Delete Bill"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== 4. SCANS SUB-TAB (WEEKLY AUDIT & UNSCANNED PRESUMED SOLD) ==================== */}
      {!loading && activeSubTab === 'scans' && (
        <div className="space-y-6">
          {/* Weekly Audit Control Bar + 4-Column Flat KPI Strip */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Calendar className="w-4 h-4 text-indigo-600 shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Weekly Salesperson QR Availability Audit
                  </h3>
                  <p className="text-xs text-slate-500">
                    Scanning verifies a product is available on the showroom floor (no quantity added). Unscanned QR tags are listed below as presumed sold.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <select
                  value={selectedAuditWeek}
                  onChange={(e) => setSelectedAuditWeek(e.target.value)}
                  aria-label="Select audit week"
                  className="px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg bg-white text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {weekOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() =>
                    generateUnscannedSoldReportPDF(
                      selectedAuditWeek,
                      weeklyAudit.unscannedPresumedSold
                    )
                  }
                  disabled={weeklyAudit.unscannedPresumedSold.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 disabled:opacity-40 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unscanned / Sold PDF
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x divide-slate-200">
              <div className="p-4">
                <div className="text-xs font-medium text-slate-500">Active QR Units</div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {weeklyAudit.activeUnits.length}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">Generated tags in showroom</div>
              </div>
              <div className="p-4">
                <div className="text-xs font-medium text-slate-500">Scanned & Available</div>
                <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
                  {weeklyAudit.scannedThisWeek.length}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  {weeklyAudit.progressPct}% verified this week (+0 qty)
                </div>
              </div>
              <div className="p-4 bg-rose-50/40">
                <div className="text-xs font-semibold text-rose-700">Not Scanned (Presumed Sold)</div>
                <div className="text-xl font-bold font-mono tabular-nums text-rose-700 mt-1">
                  {weeklyAudit.unscannedPresumedSold.length}
                </div>
                <div className="text-[11px] text-rose-600 mt-0.5 tabular-nums">
                  ₹{weeklyAudit.unscannedValue.toLocaleString('en-IN', { maximumFractionDigits: 0 })} value pending review
                </div>
              </div>
              <div className="p-4">
                <div className="text-xs font-medium text-slate-500">Confirmed Sold Units</div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {weeklyAudit.soldUnits.length}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">Deducted from stock</div>
              </div>
            </div>

            {weeklyAudit.activeUnits.length > 0 && (
              <div className="px-5 py-2.5 border-t border-slate-200 bg-slate-50/50 flex items-center gap-3">
                <span className="text-[11px] font-semibold text-slate-600 whitespace-nowrap tabular-nums">
                  Audit Progress ({weeklyAudit.progressPct}%)
                </span>
                <div className="flex-1 h-2 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 rounded-full transition-all duration-300"
                    style={{ width: `${weeklyAudit.progressPct}%` }}
                  />
                </div>
                <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap tabular-nums">
                  {weeklyAudit.scannedThisWeek.length} scanned · {weeklyAudit.unscannedPresumedSold.length} unscanned
                </span>
              </div>
            )}
          </div>

          {/* Live Weekly Availability Scanner Console */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Scan Product QR — Verify Available Only (+0 Qty)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Use a USB/Bluetooth QR scanner, phone camera, or type the unit QR code (e.g. SRK-RTS-XXXXXX-U001)
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const url = `${window.location.origin}/scan`;
                      navigator.clipboard?.writeText(url).catch(() => {});
                      setCopiedScannerLink(true);
                      setTimeout(() => setCopiedScannerLink(false), 1800);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  >
                    {copiedScannerLink ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <ScanLine className="w-3.5 h-3.5 text-emerald-600" />
                    )}
                    {copiedScannerLink ? 'Scanner Link Copied' : 'Copy /scan Link'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      window.history.pushState({}, '', '/scan');
                      window.dispatchEvent(new PopStateEvent('popstate'));
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    Open Scanner App
                  </button>
                  <button
                    type="button"
                    onClick={() => (cameraActive ? stopCamera() : startCameraScanner())}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer whitespace-nowrap ${
                      cameraActive
                        ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {cameraActive ? <CameraOff className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
                    {cameraActive ? 'Close Camera' : 'Use Camera'}
                  </button>
                </div>
              </div>

              {cameraActive && (
                <div className="relative rounded-lg overflow-hidden bg-slate-950 border border-slate-200 aspect-video max-h-64 flex items-center justify-center">
                  <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
                  <div className="absolute inset-6 border-2 border-emerald-400/70 rounded-lg pointer-events-none" />
                </div>
              )}

              {cameraError && (
                <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-800">
                  {cameraError}
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  executeWeeklyVerifyScan(scanInput);
                }}
                className="space-y-2.5"
              >
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <ScanLine className="w-4 h-4 text-emerald-600 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      ref={scanInputRef}
                      type="text"
                      value={scanInput}
                      onChange={(e) => setScanInput(e.target.value)}
                      placeholder="Scan or enter QR code (e.g. SRK-RTS-XXXXXX-U001)..."
                      className="w-full pl-9 pr-3 py-2.5 text-sm font-mono uppercase border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-5 py-2.5 text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Scan &amp; Open Details
                  </button>
                </div>
                <input
                  type="text"
                  value={scanNotes}
                  onChange={(e) => setScanNotes(e.target.value)}
                  placeholder="Optional salesperson note (e.g. Checked in Executive Bay)..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </form>

              {weeklyAudit.unscannedPresumedSold.length > 0 && (
                <div className="pt-2 border-t border-slate-200">
                  <div className="text-xs font-medium text-slate-500 mb-2">
                    Quick-Verify Unscanned QR Tags ({selectedAuditWeek}):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {weeklyAudit.unscannedPresumedSold.slice(0, 8).map((u) => (
                      <button
                        key={u.docId || u.id}
                        type="button"
                        onClick={() => executeWeeklyVerifyScan(u.qrCode)}
                        className="px-2.5 py-1 text-xs font-mono text-slate-700 bg-slate-100 hover:bg-emerald-50 hover:text-emerald-700 rounded-md transition-colors cursor-pointer"
                        title={`Verify ${u.productName} (Unit #${u.unitNumber})`}
                      >
                        {u.qrCode}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Right: Instant Verification Result */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="text-sm font-bold text-slate-900 mb-3">Latest Weekly Scan Result</h3>

              {!lastScanResult ? (
                <div className="py-9 text-center space-y-1.5">
                  <QrCode className="w-8 h-8 text-slate-300 mx-auto mb-1" />
                  <p className="text-xs font-semibold text-slate-700">Ready for Weekly Floor Check</p>
                  <p className="text-xs text-slate-500 max-w-xs mx-auto">
                    Scan each unit&apos;s QR tag to mark it available for {selectedAuditWeek}. No stock quantity is added on scan.
                  </p>
                </div>
              ) : lastScanResult.status === 'unmatched' ? (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-800 space-y-1">
                    <div className="font-semibold text-sm text-rose-900">QR Code Not Found</div>
                    <p className="text-rose-700">
                      This QR code does not match any product. Please try scanning again.
                    </p>
                    <div className="font-mono text-[11px] text-rose-600 pt-0.5 truncate">
                      {lastScanResult.code}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setLastScanResult(null);
                        setScanInput('');
                        if (!cameraActive) {
                          scanInputRef.current?.focus();
                        }
                      }}
                      className="flex-1 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 cursor-pointer"
                    >
                      Try Again
                    </button>
                    <button
                      type="button"
                      onClick={() => onSubTabChange('stock')}
                      className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      Open Stock
                    </button>
                  </div>
                </div>
              ) : (
                lastScanResult.unit && (
                  <div className="space-y-4">
                    <div className="flex items-start gap-3">
                      <ShowroomProductThumb
                        imageData={lastScanResult.unit.imageData || lastScanResult.item?.imageData}
                        productId={lastScanResult.unit.productId}
                        alt={lastScanResult.unit.productName}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-mono text-xs font-bold text-indigo-700">
                          {lastScanResult.unit.qrCode} · Unit #{lastScanResult.unit.unitNumber}
                        </div>
                        <h4 className="text-base font-bold text-slate-900 truncate">
                          {lastScanResult.unit.productName}
                        </h4>
                        <p className="text-xs text-slate-500">
                          {lastScanResult.unit.floorZone} · ₹{Number(lastScanResult.unit.unitPrice || 0).toLocaleString('en-IN')}
                        </p>
                      </div>
                    </div>

                    <div
                      className={`p-3 rounded-lg border text-xs font-medium ${
                        lastScanResult.status === 'sold_unit'
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      }`}
                    >
                      {lastScanResult.message}
                    </div>

                    <div className="grid grid-cols-2 border border-slate-200 rounded-lg divide-x divide-slate-200 text-center">
                      <div className="p-3">
                        <div className="text-[11px] text-slate-500">Quantity Added on Scan</div>
                        <div className="text-lg font-mono font-bold text-emerald-700 tabular-nums">
                          +0
                        </div>
                      </div>
                      <div className="p-3">
                        <div className="text-[11px] text-slate-500">Current Stock Qty</div>
                        <div className="text-lg font-mono font-bold text-slate-900 tabular-nums">
                          {lastScanResult.item?.quantity ?? '-'}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setOpenedQrDetailCode(lastScanResult.unit!.qrCode)}
                      className="w-full py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                    >
                      Open Full Product Details Page
                    </button>

                    {lastScanResult.status === 'sold_unit' && canManage && (
                      <button
                        type="button"
                        onClick={() => handleRestoreSoldUnit(lastScanResult.unit!)}
                        className="w-full py-2 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg cursor-pointer"
                      >
                        Restore Unit to Available (+1 Qty)
                      </button>
                    )}
                  </div>
                )
              )}
            </div>
          </div>

          {/* Dedicated Separate Lists Section (Not Scanned Presumed Sold | Scanned Available | Confirmed Sold | Activity Log) */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    {
                      id: 'unscanned',
                      label: `Not Scanned — Presumed Sold (${weeklyAudit.unscannedPresumedSold.length})`,
                      alert: weeklyAudit.unscannedPresumedSold.length > 0
                    },
                    {
                      id: 'scanned',
                      label: `Scanned & Available (${weeklyAudit.scannedThisWeek.length})`,
                      alert: false
                    },
                    {
                      id: 'sold',
                      label: `Confirmed Sold (${weeklyAudit.soldUnits.length})`,
                      alert: false
                    },
                    {
                      id: 'log',
                      label: `Activity Log (${scans.length})`,
                      alert: false
                    }
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setScansSubView(t.id);
                      setConfirmingAllSold(false);
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      scansSubView === t.id
                        ? t.alert
                          ? 'bg-rose-700 text-white shadow-2xs'
                          : 'bg-white text-slate-900 shadow-2xs'
                        : t.alert
                        ? 'text-rose-700 hover:bg-rose-50'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {scansSubView !== 'log' && (
                <div className="relative min-w-[200px] max-w-xs flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={unscannedSearch}
                    onChange={(e) => setUnscannedSearch(e.target.value)}
                    placeholder="Filter QR code, product, or zone..."
                    className="w-full pl-8 pr-7 py-1.5 text-xs border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  {unscannedSearch && (
                    <button
                      type="button"
                      onClick={() => setUnscannedSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* SUB-VIEW 1: NOT SCANNED — PRESUMED SOLD (SEPARATE LIST) */}
            {scansSubView === 'unscanned' && (
              <div>
                <div className="px-5 py-3 border-b border-rose-200 bg-rose-50/70 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-rose-900">
                    <ShieldAlert className="w-4 h-4 text-rose-700 shrink-0" />
                    <span>
                      <span className="font-bold">Not Scanned in {selectedAuditWeek} (Presumed Sold):</span>{' '}
                      These QR units were not scanned during the weekly floor check. Confirm them as sold (-1 qty) or verify if still on display.
                    </span>
                  </div>
                  {canManage && weeklyAudit.unscannedPresumedSold.length > 0 && (
                    <div className="flex items-center gap-2 shrink-0">
                      {!confirmingAllSold ? (
                        <button
                          type="button"
                          onClick={() => setConfirmingAllSold(true)}
                          className="px-3 py-1.5 text-xs font-semibold text-rose-700 bg-white border border-rose-300 hover:bg-rose-100 rounded-md whitespace-nowrap cursor-pointer"
                        >
                          Confirm All as Sold ({weeklyAudit.unscannedPresumedSold.length})
                        </button>
                      ) : (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={processingBulkSold}
                            onClick={handleConfirmAllUnscannedSold}
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 disabled:opacity-50 rounded-md whitespace-nowrap cursor-pointer"
                          >
                            {processingBulkSold ? 'Updating...' : 'Yes, Mark All Sold (-Qty)'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmingAllSold(false)}
                            className="px-2.5 py-1.5 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-md cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {filteredUnscannedUnits.length === 0 ? (
                  <div className="p-10 text-center space-y-2">
                    <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
                    <p className="text-sm font-bold text-slate-900">
                      {weeklyAudit.activeUnits.length === 0
                        ? 'No QR Codes Generated Yet'
                        : 'No Unscanned Products Left for This Week'}
                    </p>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      {weeklyAudit.activeUnits.length === 0
                        ? 'Go to Showroom → Stock and click "Generate QR (+1)" on any product to create unit QR tags and increment quantity.'
                        : `Every active showroom QR unit has been scanned and verified available during ${selectedAuditWeek}.`}
                    </p>
                    {weeklyAudit.activeUnits.length === 0 && (
                      <button
                        type="button"
                        onClick={() => onSubTabChange('stock')}
                        className="mt-2 px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg cursor-pointer"
                      >
                        Go to Stock & Generate QR (+1)
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                          <th className="py-2.5 px-4">QR Code & Unit</th>
                          <th className="py-2.5 px-4">Product</th>
                          <th className="py-2.5 px-4">Floor Zone</th>
                          <th className="py-2.5 px-4">Last Scanned</th>
                          <th className="py-2.5 px-4 text-right">Price</th>
                          <th className="py-2.5 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-xs">
                        {filteredUnscannedUnits.map((unit) => {
                          const linkedStock = stockItems.find(
                            (s) => (s.docId || s.id) === unit.stockDocId || s.sku === unit.productSku
                          );
                          return (
                            <tr key={unit.docId || unit.id} className="hover:bg-rose-50/30">
                              <td className="py-3 px-4 whitespace-nowrap">
                                <div className="font-mono font-bold text-rose-800">{unit.qrCode}</div>
                                <div className="text-[11px] text-slate-500">Unit #{unit.unitNumber}</div>
                              </td>
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-2.5 min-w-[200px]">
                                  <ShowroomProductThumb
                                    imageData={unit.imageData || linkedStock?.imageData}
                                    productId={unit.productId}
                                    alt={unit.productName}
                                  />
                                  <div className="min-w-0">
                                    <div className="font-semibold text-slate-900 truncate max-w-[240px]">
                                      {unit.productName}
                                    </div>
                                    <div className="text-[11px] text-slate-500">{unit.category}</div>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{unit.floorZone}</td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                <span className="inline-flex items-center gap-1 text-rose-700 font-semibold">
                                  <Clock className="w-3.5 h-3.5" />
                                  {unit.lastScannedWeek ? unit.lastScannedWeek : 'Not scanned yet'}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                                ₹{Number(unit.unitPrice || 0).toLocaleString('en-IN')}
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setOpenedQrDetailCode(unit.qrCode)}
                                    className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                                    title="Open full product details page"
                                  >
                                    View Details
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleQuickCompleteStocking(unit.qrCode)}
                                    className="px-2.5 py-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md cursor-pointer"
                                    title="Complete weekly stocking (0 qty added)"
                                  >
                                    Complete Stocking
                                  </button>
                                  {canManage && linkedStock && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setBillPreselectedItem(linkedStock);
                                        setIsBillModalOpen(true);
                                      }}
                                      className="px-2.5 py-1 text-[11px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-md cursor-pointer"
                                    >
                                      Bill Unit
                                    </button>
                                  )}
                                  {canManage && (
                                    <button
                                      type="button"
                                      onClick={() => handleConfirmUnitSold(unit)}
                                      className="px-2.5 py-1 text-[11px] font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-md cursor-pointer"
                                      title="Confirm sold and deduct 1 from Showroom Stock"
                                    >
                                      Confirm Sold (-1)
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* SUB-VIEW 2: SCANNED & AVAILABLE THIS WEEK */}
            {scansSubView === 'scanned' && (
              <div>
                {filteredScannedUnits.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500">
                    No QR units have been verified available for {selectedAuditWeek} yet. Scan a QR code above to verify availability.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                          <th className="py-2.5 px-4">QR Code & Unit</th>
                          <th className="py-2.5 px-4">Product</th>
                          <th className="py-2.5 px-4">Floor Zone</th>
                          <th className="py-2.5 px-4">Verified Status</th>
                          <th className="py-2.5 px-4">Verified By & Time</th>
                          <th className="py-2.5 px-4 text-right">Price</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-xs">
                        {filteredScannedUnits.map((unit) => (
                          <tr key={unit.docId || unit.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-4 whitespace-nowrap">
                              <div className="font-mono font-bold text-slate-900">{unit.qrCode}</div>
                              <div className="text-[11px] text-slate-500">Unit #{unit.unitNumber}</div>
                            </td>
                            <td className="py-3 px-4 font-semibold text-slate-900">{unit.productName}</td>
                            <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{unit.floorZone}</td>
                            <td className="py-3 px-4 whitespace-nowrap">
                              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Available ({selectedAuditWeek})
                              </span>
                            </td>
                            <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                              {unit.lastScannedBy || 'Staff'} ·{' '}
                              <span className="font-mono text-slate-500 tabular-nums">
                                {formatDateTime(unit.lastScannedAt)}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                              ₹{Number(unit.unitPrice || 0).toLocaleString('en-IN')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* SUB-VIEW 3: CONFIRMED SOLD UNITS */}
            {scansSubView === 'sold' && (
              <div>
                {filteredSoldUnits.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500">
                    No QR units have been confirmed sold yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                          <th className="py-2.5 px-4">QR Code & Unit</th>
                          <th className="py-2.5 px-4">Product</th>
                          <th className="py-2.5 px-4">Sold By / Bill</th>
                          <th className="py-2.5 px-4">Sold Time</th>
                          <th className="py-2.5 px-4 text-right">Price</th>
                          <th className="py-2.5 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-xs">
                        {filteredSoldUnits.map((unit) => (
                          <tr key={unit.docId || unit.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-4 whitespace-nowrap">
                              <div className="font-mono font-bold text-slate-900">{unit.qrCode}</div>
                              <div className="text-[11px] text-slate-500">Unit #{unit.unitNumber}</div>
                            </td>
                            <td className="py-3 px-4 font-semibold text-slate-900">{unit.productName}</td>
                            <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                              {unit.soldBy || 'Staff'}
                              {unit.billNo ? ` · Bill ${unit.billNo}` : ''}
                            </td>
                            <td className="py-3 px-4 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                              {formatDateTime(unit.soldAt)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                              ₹{Number(unit.unitPrice || 0).toLocaleString('en-IN')}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              {canManage && (
                                <button
                                  type="button"
                                  onClick={() => handleRestoreSoldUnit(unit)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  Restore (+1)
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* SUB-VIEW 4: COMPLETE ACTIVITY LOG */}
            {scansSubView === 'log' && (
              <div>
                <div className="px-5 py-3 border-b border-slate-200 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600">
                    Filter Log Events
                  </span>
                  <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    {(
                      [
                        { id: 'ALL', label: 'All' },
                        { id: 'qr_generated', label: 'QR Generated (+1)' },
                        { id: 'weekly_verify', label: 'Weekly Verified (0)' },
                        { id: 'marked_sold', label: 'Marked Sold (-1)' },
                        { id: 'billing_scan', label: 'Billed' }
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setScanHistoryFilter(f.id)}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer ${
                          scanHistoryFilter === f.id
                            ? 'bg-white text-slate-900 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredScans.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500">
                    No scan activity logs found for this filter.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                          <th className="py-2.5 px-4">Time</th>
                          <th className="py-2.5 px-4">QR / SKU</th>
                          <th className="py-2.5 px-4">Product & Zone</th>
                          <th className="py-2.5 px-4">Event</th>
                          <th className="py-2.5 px-4 text-right">Qty Change</th>
                          <th className="py-2.5 px-4">Staff</th>
                          <th className="py-2.5 px-4">Notes</th>
                          <th className="py-2.5 px-4 text-right">Delete</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-xs">
                        {filteredScans.map((scan) => {
                          const info = renderScanActionLabel(scan.action);
                          const ActionIcon = info.icon;
                          return (
                            <tr key={scan.docId || scan.id} className="hover:bg-slate-50/70">
                              <td className="py-2.5 px-4 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                                {formatDateTime(scan.createdAt)}
                              </td>
                              <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                                {scan.code}
                              </td>
                              <td className="py-2.5 px-4">
                                <div className="font-semibold text-slate-900">{scan.productName}</div>
                                {scan.floorZone && (
                                  <div className="text-[11px] text-slate-500">{scan.floorZone}</div>
                                )}
                              </td>
                              <td className="py-2.5 px-4 whitespace-nowrap">
                                <span className={`inline-flex items-center gap-1 font-semibold ${info.color}`}>
                                  <ActionIcon className="w-3.5 h-3.5" />
                                  {info.label}
                                </span>
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                                <span
                                  className={
                                    scan.quantityDelta > 0
                                      ? 'text-emerald-700 font-bold'
                                      : scan.quantityDelta < 0
                                      ? 'text-rose-700 font-bold'
                                      : 'text-slate-400'
                                  }
                                >
                                  {scan.quantityDelta > 0
                                    ? `+${scan.quantityDelta}`
                                    : scan.quantityDelta === 0
                                    ? '0'
                                    : scan.quantityDelta}
                                </span>
                                {typeof scan.resultingQty === 'number' && (
                                  <span className="text-slate-400 ml-1.5">({scan.resultingQty})</span>
                                )}
                              </td>
                              <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">{scan.scannedBy}</td>
                              <td className="py-2.5 px-4 text-slate-500 max-w-[240px] truncate">
                                {scan.notes || '-'}
                              </td>
                              <td className="py-2.5 px-4 text-right">
                                {canManage && (
                                  <button
                                    type="button"
                                    onClick={() => scan.docId && deleteShowroomScan(scan.docId)}
                                    className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                                    title="Delete Log Entry"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODALS */}
      <ShowroomStockModal
        isOpen={isStockModalOpen}
        onClose={() => {
          setIsStockModalOpen(false);
          setEditingStockItem(null);
        }}
        onSave={handleSaveStockItem}
        editingItem={editingStockItem}
        catalogProducts={catalogProducts}
      />

      <ShowroomBillModal
        isOpen={isBillModalOpen}
        onClose={() => {
          setIsBillModalOpen(false);
          setBillPreselectedItem(null);
        }}
        onCreateBill={handleCreateBill}
        stockItems={stockItems}
        initialPreselectedItem={billPreselectedItem}
      />

      <ShowroomTagModal
        item={tagPreviewItem}
        units={tagPreviewItem ? getUnitsForStockItem(tagPreviewItem) : []}
        activeUnitId={tagActiveUnitId}
        currentWeekKey={selectedAuditWeek}
        canManage={canManage}
        onGenerateNextQr={handleGenerateQrForProduct}
        onDeleteQrUnit={handleDeleteQrUnit}
        onScanVerifyUnit={(qrCode) => {
          setScansSubView('unscanned');
          onSubTabChange('scans');
          executeWeeklyVerifyScan(qrCode, true);
        }}
        onClose={() => {
          setTagPreviewDocId(null);
          setTagActiveUnitId(null);
        }}
      />

      {openedQrDetailCode && (
        <ShowroomQrDetailPage
          qrCode={openedQrDetailCode}
          auditWeek={selectedAuditWeek}
          autoVerifyOnOpen={false}
          isOverlay={true}
          stockItems={stockItems}
          catalogProducts={catalogProducts}
          onClose={() => setOpenedQrDetailCode(null)}
          onBillProduct={(stock) => {
            const merged = stockItems.find((s) => (s.docId || s.id) === (stock.docId || stock.id));
            setOpenedQrDetailCode(null);
            setBillPreselectedItem(merged || stock);
            onSubTabChange('billing');
            setIsBillModalOpen(true);
          }}
        />
      )}
    </div>
  );
}
