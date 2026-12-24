import React, { useEffect, useMemo, useState } from 'react';
import {
  TrendingUp,
  PackagePlus,
  Truck,
  CheckCircle2,
  Clock,
  Users,
  ShoppingBag,
  Calendar,
  Plus,
  Trash2,
  X,
  ArrowUpRight,
  ArrowDownLeft,
  QrCode,
  UserPlus,
  BarChart3,
  Phone,
  Building2,
  Search,
  Download,
  FileText,
  Maximize2,
  ExternalLink
} from 'lucide-react';
import type { Order } from '../lib/orders';
import { isLikelyValidImageSrc, parsePriceNumber, type Product } from '../lib/products';
import {
  FootfallInterestedProduct,
  FootfallVisitOutcome,
  SHOWROOM_CATEGORIES,
  ShowroomBill,
  ShowroomFootfallEntry,
  ShowroomFootfallVisit,
  ShowroomMovementEntry,
  ShowroomMovementType,
  ShowroomQrUnit,
  ShowroomScanLog,
  ShowroomStockItem,
  ShowroomWeeklyStockingStatus,
  buildReadyToShipSku,
  exportCustomerFootfallCsv,
  exportCustomerFootfallPdf,
  getWeekDateRangeLabel
} from '../lib/showroom';
import type { ShowroomSubTab } from '../types';

export type OverviewPeriodFilter =
  | 'today'
  | '7d'
  | 'month'
  | 'quarter'
  | 'year'
  | 'all'
  | 'custom';

interface ShowroomOverviewDashboardProps {
  orders: Order[];
  bills: ShowroomBill[];
  stockItems: ShowroomStockItem[];
  readyToShipProducts: Product[];
  scans: ShowroomScanLog[];
  qrUnits: ShowroomQrUnit[];
  footfall: ShowroomFootfallEntry[];
  footfallVisits: ShowroomFootfallVisit[];
  movements: ShowroomMovementEntry[];
  weeklyStockingMap: Record<string, ShowroomWeeklyStockingStatus>;
  selectedAuditWeek: string;
  weekOptions: Array<{ key: string; label: string }>;
  onAuditWeekChange: (week: string) => void;
  weeklyAudit: {
    activeUnits: ShowroomQrUnit[];
    scannedThisWeek: ShowroomQrUnit[];
    unscannedPresumedSold: ShowroomQrUnit[];
    soldUnits: ShowroomQrUnit[];
    progressPct: number;
    unscannedValue: number;
  };
  stockMetrics: {
    totalStockValue: number;
    stockedSkus: number;
    totalUnits: number;
    zonesBreakdown: Array<{ zone: string; units: number; skus: number; value: number }>;
    lowStockItems: ShowroomStockItem[];
    outOfStockItems: ShowroomStockItem[];
  };
  canManage: boolean;
  defaultAttendedBy?: string;
  externalOpenFootfallSignal?: number;
  onExternalFootfallHandled?: () => void;
  onSaveFootfall: (data: {
    date?: string;
    walkIns?: number;
    deltaWalkIns?: number;
    enquiries?: number;
    conversions?: number;
    notes?: string;
  }) => Promise<void>;
  onAddFootfallVisit: (data: {
    date?: string;
    customerName: string;
    customerPhone?: string;
    customerCompany?: string;
    visitorCount?: number;
    interestedCategory?: string;
    interestedProducts?: FootfallInterestedProduct[];
    outcome?: FootfallVisitOutcome;
    attendedBy?: string;
    notes?: string;
  }) => Promise<void>;
  onUpdateFootfallVisit: (
    docId: string,
    updates: Partial<Pick<ShowroomFootfallVisit, 'outcome' | 'notes' | 'attendedBy'>>
  ) => Promise<void>;
  onDeleteFootfallVisit: (docId: string) => Promise<void>;
  onAddMovement: (data: {
    type: ShowroomMovementType;
    date?: string;
    productName: string;
    sku?: string;
    category?: string;
    quantity: number;
    partyOrSource?: string;
    referenceNo?: string;
    notes?: string;
  }) => Promise<void>;
  onDeleteMovement: (docId: string) => Promise<void>;
  onToggleWeeklyStockingDone: (weekKey: string, nextStatus: 'done' | 'pending') => Promise<void>;
  onQuickRestock: (item: ShowroomStockItem) => Promise<void>;
  onSubTabChange: (sub: ShowroomSubTab) => void;
  onOpenUnscannedTab: () => void;
}

const FOOTFALL_OUTCOME_OPTIONS: Array<{ value: FootfallVisitOutcome; label: string; colorClass: string }> = [
  { value: 'walk_in', label: 'Walk-in', colorClass: 'text-slate-700' },
  { value: 'enquiry', label: 'Enquiry', colorClass: 'text-amber-700' },
  { value: 'quotation', label: 'Quotation Given', colorClass: 'text-indigo-700' },
  { value: 'converted', label: 'Converted', colorClass: 'text-emerald-700' }
];

const PERIOD_OPTIONS: Array<{ id: OverviewPeriodFilter; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 Days' },
  { id: 'month', label: 'This Month' },
  { id: 'quarter', label: 'Quarter' },
  { id: 'year', label: 'This Year' },
  { id: 'all', label: 'All Time' },
  { id: 'custom', label: 'Custom' }
];

function parseAmount(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  const cleaned = String(val)
    .replace(/^(Rs\.?|INR|₹|Rupees\.?)\s*/i, '')
    .replace(/,/g, '')
    .replace(/^[^\d.-]+/, '')
    .trim();
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function parseDateSafe(input: any): Date | null {
  if (!input) return null;
  if (input instanceof Date) return Number.isNaN(input.getTime()) ? null : input;
  if (typeof input?.toDate === 'function') {
    const d = input.toDate();
    return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
  }
  if (typeof input?.seconds === 'number') {
    return new Date(input.seconds * 1000);
  }
  const str = String(input).trim();
  if (!str) return null;
  // Handle DD/MM/YYYY or DD-MM-YYYY
  const dmy = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const d = new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatShortDate(iso: string): string {
  const d = parseDateSafe(iso);
  if (!d) return iso;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

function formatCompactInr(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 10000000) return `₹${(val / 10000000).toFixed(2)}Cr`;
  if (abs >= 100000) return `₹${(val / 100000).toFixed(2)}L`;
  if (abs >= 1000) return `₹${(val / 1000).toFixed(1)}K`;
  return `₹${Math.round(val).toLocaleString('en-IN')}`;
}

function getOrderUnitsCount(order: Order): number {
  const prods = order.details?.products;
  if (Array.isArray(prods) && prods.length > 0) {
    const sum = prods.reduce((acc, p) => acc + Math.max(1, Number(p?.quantity) || 1), 0);
    if (sum > 0) return sum;
  }
  return Math.max(1, Number(order.items) || 1);
}

export function ShowroomOverviewDashboard({
  orders,
  bills,
  stockItems,
  readyToShipProducts,
  scans,
  qrUnits,
  footfall,
  footfallVisits,
  weeklyStockingMap,
  selectedAuditWeek,
  weekOptions,
  onAuditWeekChange,
  weeklyAudit,
  stockMetrics,
  canManage,
  defaultAttendedBy = '',
  externalOpenFootfallSignal = 0,
  onExternalFootfallHandled,
  onSaveFootfall,
  onAddFootfallVisit,
  onUpdateFootfallVisit,
  onDeleteFootfallVisit,
  onToggleWeeklyStockingDone,
  onQuickRestock,
  onSubTabChange,
  onOpenUnscannedTab
}: ShowroomOverviewDashboardProps) {
  const todayIso = useMemo(() => toIsoDate(new Date()), []);
  const [period, setPeriod] = useState<OverviewPeriodFilter>('month');
  const [customStart, setCustomStart] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return toIsoDate(d);
  });
  const [customEnd, setCustomEnd] = useState<string>(() => toIsoDate(new Date()));

  const [movementTab, setMovementTab] = useState<'arrival' | 'dispatch'>('arrival');
  const [hoveredFootfallIdx, setHoveredFootfallIdx] = useState<number | null>(null);
  const [hoveredRevIdx, setHoveredRevIdx] = useState<number | null>(null);

  // Footfall register search, stage filter & dedicated date range (supports custom range + export)
  const [visitSearch, setVisitSearch] = useState('');
  const [visitOutcomeFilter, setVisitOutcomeFilter] = useState<'all' | FootfallVisitOutcome>('all');
  const [visitRangeMode, setVisitRangeMode] = useState<
    'overview' | 'today' | '7d' | 'month' | 'all' | 'custom'
  >('overview');
  const [visitCustomStart, setVisitCustomStart] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return toIsoDate(d);
  });
  const [visitCustomEnd, setVisitCustomEnd] = useState<string>(() => toIsoDate(new Date()));
  const [showAllVisits, setShowAllVisits] = useState(false);

  // Footfall modal (supports Customer Visit + Quick Daily Count)
  const [footfallModalOpen, setFootfallModalOpen] = useState(false);
  const [footfallModalTab, setFootfallModalTab] = useState<'customer' | 'daily'>('customer');
  const [ffDate, setFfDate] = useState(todayIso);
  const [ffWalkIns, setFfWalkIns] = useState('0');
  const [ffEnquiries, setFfEnquiries] = useState('0');
  const [ffConversions, setFfConversions] = useState('0');
  const [ffNotes, setFfNotes] = useState('');
  const [savingFootfall, setSavingFootfall] = useState(false);

  // Customer visit form fields
  const [visitDate, setVisitDate] = useState(todayIso);
  const [visitName, setVisitName] = useState('');
  const [visitPhone, setVisitPhone] = useState('');
  const [visitCompany, setVisitCompany] = useState('');
  const [visitCount, setVisitCount] = useState('1');
  const [visitCategory, setVisitCategory] = useState<string>('Workstations');
  const [visitOutcome, setVisitOutcome] = useState<FootfallVisitOutcome>('walk_in');
  const [visitAttendedBy, setVisitAttendedBy] = useState(defaultAttendedBy);
  const [visitNotes, setVisitNotes] = useState('');
  const [visitSelectedRtsProducts, setVisitSelectedRtsProducts] = useState<FootfallInterestedProduct[]>([]);
  const [visitRtsSearch, setVisitRtsSearch] = useState('');
  const [rtsPickerModalOpen, setRtsPickerModalOpen] = useState(false);
  const [rtsPickerVisibleCount, setRtsPickerVisibleCount] = useState(60);
  const [togglingWeekStatus, setTogglingWeekStatus] = useState(false);

  const readyToShipOptions = useMemo(() => {
    const stockByProdId = new Map<string, ShowroomStockItem>();
    for (const s of stockItems) {
      if (s.productId) stockByProdId.set(s.productId, s);
      if (s.docId) stockByProdId.set(s.docId, s);
    }
    const seen = new Set<string>();
    const list: Array<FootfallInterestedProduct & { thumb: string; stockQty?: number }> = [];

    for (const prod of readyToShipProducts) {
      const pid = prod.docId || prod.id;
      if (!pid || seen.has(pid)) continue;
      seen.add(pid);
      const name = String(prod.name || (prod as any).productName || '').trim();
      if (!name) continue;
      const linkedStock = stockByProdId.get(pid) || stockByProdId.get(`rts_${pid}`);
      const sku = linkedStock?.sku || buildReadyToShipSku(pid);
      const price =
        (typeof linkedStock?.unitPrice === 'number' && linkedStock.unitPrice > 0 ? linkedStock.unitPrice : 0) ||
        (typeof prod.salesRate === 'number' && prod.salesRate > 0 ? prod.salesRate : 0) ||
        parsePriceNumber(prod.price) ||
        parsePriceNumber(prod.details?.price) ||
        parsePriceNumber(prod.details?.totalUnitPrice) ||
        0;
      const thumbCandidates = [
        linkedStock?.imageData,
        prod.thumbnailData,
        prod.productImageData,
        prod.details?.productImageData,
        prod.images?.[0],
        prod.details?.images?.[0]
      ];
      const thumb = thumbCandidates.find((c) => isLikelyValidImageSrc(c))?.trim() || '';
      list.push({
        productId: pid,
        productName: name,
        sku,
        price,
        thumb,
        stockQty: typeof linkedStock?.quantity === 'number' ? linkedStock.quantity : undefined
      });
    }

    return list.sort((a, b) => a.productName.localeCompare(b.productName));
  }, [readyToShipProducts, stockItems]);

  const filteredRtsOptions = useMemo(() => {
    const q = visitRtsSearch.trim().toLowerCase();
    if (!q) return readyToShipOptions;
    return readyToShipOptions.filter(
      (item) =>
        item.productName.toLowerCase().includes(q) ||
        (item.sku || '').toLowerCase().includes(q)
    );
  }, [readyToShipOptions, visitRtsSearch]);

  const toggleVisitRtsProduct = (item: FootfallInterestedProduct) => {
    setVisitSelectedRtsProducts((prev) => {
      const exists = prev.some((p) => p.productId === item.productId);
      if (exists) {
        return prev.filter((p) => p.productId !== item.productId);
      }
      if (prev.length === 0 && visitCategory === 'Workstations') {
        setVisitCategory('Ready to Ship');
      }
      return [
        ...prev,
        {
          productId: item.productId,
          productName: item.productName,
          sku: item.sku,
          price: item.price
        }
      ];
    });
  };

  useEffect(() => {
    if (externalOpenFootfallSignal > 0) {
      setFootfallModalTab('customer');
      setVisitDate(todayIso);
      setVisitAttendedBy((prev) => prev || defaultAttendedBy);
      setFootfallModalOpen(true);
      onExternalFootfallHandled?.();
    }
  }, [externalOpenFootfallSignal, todayIso, defaultAttendedBy, onExternalFootfallHandled]);

  // Date Range Bounds
  const { rangeStart, rangeEnd, rangeLabel } = useMemo(() => {
    const now = new Date();
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    if (period === 'today') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      return { rangeStart: start, rangeEnd: endOfToday, rangeLabel: 'Today' };
    }
    if (period === '7d') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0);
      return { rangeStart: start, rangeEnd: endOfToday, rangeLabel: 'Last 7 Days' };
    }
    if (period === 'month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      return {
        rangeStart: start,
        rangeEnd: endOfToday,
        rangeLabel: now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
      };
    }
    if (period === 'quarter') {
      const qMonth = Math.floor(now.getMonth() / 3) * 3;
      const start = new Date(now.getFullYear(), qMonth, 1, 0, 0, 0, 0);
      return {
        rangeStart: start,
        rangeEnd: endOfToday,
        rangeLabel: `Q${Math.floor(now.getMonth() / 3) + 1} ${now.getFullYear()}`
      };
    }
    if (period === 'year') {
      const start = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      return { rangeStart: start, rangeEnd: endOfToday, rangeLabel: `Year ${now.getFullYear()}` };
    }
    if (period === 'custom') {
      const s = parseDateSafe(customStart) || new Date(now.getFullYear(), now.getMonth(), 1);
      const e = parseDateSafe(customEnd) || endOfToday;
      const start = new Date(s.getFullYear(), s.getMonth(), s.getDate(), 0, 0, 0, 0);
      const end = new Date(e.getFullYear(), e.getMonth(), e.getDate(), 23, 59, 59, 999);
      return {
        rangeStart: start,
        rangeEnd: end,
        rangeLabel: `${formatShortDate(toIsoDate(start))} – ${formatShortDate(toIsoDate(end))}`
      };
    }
    return { rangeStart: null, rangeEnd: null, rangeLabel: 'All Time' };
  }, [period, customStart, customEnd]);

  const isInRange = (d: Date | null): boolean => {
    if (!rangeStart || !rangeEnd) return true;
    if (!d) return false;
    return d.getTime() >= rangeStart.getTime() && d.getTime() <= rangeEnd.getTime();
  };

  // 1. Unified Sales Metrics: Total Revenue, Order Count, AOV, Bucket Size & Revenue Trend
  const salesAnalytics = useMemo(() => {
    type SaleRecord = {
      id: string;
      date: Date;
      amount: number;
      units: number;
      source: 'order' | 'showroom';
    };

    const records: SaleRecord[] = [];

    for (const o of orders) {
      const statusLower = String(o.status || '').toLowerCase();
      if (statusLower === 'cancelled' || statusLower === 'canceled' || statusLower === 'rejected') {
        continue;
      }
      const d = parseDateSafe(o.date) || parseDateSafe(o.createdAt);
      if (!isInRange(d)) continue;
      const amt = parseAmount(o.details?.totalAmount || o.amount);
      records.push({
        id: o.docId || o.id,
        date: d || new Date(),
        amount: amt,
        units: getOrderUnitsCount(o),
        source: 'order'
      });
    }

    for (const b of bills) {
      const d = parseDateSafe(b.billDate) || parseDateSafe(b.createdAt);
      if (!isInRange(d)) continue;
      const units = (b.items || []).reduce((acc, it) => acc + Math.max(1, Number(it.quantity) || 1), 0);
      records.push({
        id: b.docId || b.id,
        date: d || new Date(),
        amount: Number(b.grandTotal) || 0,
        units: Math.max(1, units),
        source: 'showroom'
      });
    }

    const totalRevenue = records.reduce((sum, r) => sum + r.amount, 0);
    const totalSalesCount = records.length;
    const totalUnitsSold = records.reduce((sum, r) => sum + r.units, 0);
    const aov = totalSalesCount > 0 ? totalRevenue / totalSalesCount : 0;
    const bucketSize = totalSalesCount > 0 ? totalUnitsSold / totalSalesCount : 0;

    // Basket size distribution tiers
    const tiers = [
      { label: '1–2 units', count: 0 },
      { label: '3–5 units', count: 0 },
      { label: '6–10 units', count: 0 },
      { label: '11+ units', count: 0 }
    ];
    for (const r of records) {
      if (r.units <= 2) tiers[0].count += 1;
      else if (r.units <= 5) tiers[1].count += 1;
      else if (r.units <= 10) tiers[2].count += 1;
      else tiers[3].count += 1;
    }

    // Revenue chart buckets (daily for today/7d/month/short-custom, monthly for quarter/year/all)
    const useMonthly =
      period === 'year' ||
      period === 'all' ||
      period === 'quarter' ||
      (period === 'custom' &&
        rangeStart &&
        rangeEnd &&
        (rangeEnd.getTime() - rangeStart.getTime()) / 86400000 > 45);

    const bucketMap = new Map<string, { key: string; label: string; revenue: number; count: number }>();

    if (!useMonthly) {
      const end = rangeEnd || new Date();
      const daysCount =
        period === 'today'
          ? 7
          : period === '7d'
          ? 7
          : period === 'month'
          ? Math.min(31, end.getDate())
          : rangeStart
          ? Math.min(45, Math.max(7, Math.ceil((end.getTime() - rangeStart.getTime()) / 86400000)))
          : 14;
      for (let i = daysCount - 1; i >= 0; i--) {
        const d = new Date(end.getFullYear(), end.getMonth(), end.getDate() - i);
        const key = toIsoDate(d);
        bucketMap.set(key, {
          key,
          label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
          revenue: 0,
          count: 0
        });
      }
      for (const r of records) {
        const key = toIsoDate(r.date);
        const existing = bucketMap.get(key);
        if (existing) {
          existing.revenue += r.amount;
          existing.count += 1;
        }
      }
    } else {
      const now = new Date();
      const monthsToBuild = period === 'quarter' ? 3 : period === 'year' ? 12 : 8;
      if (period === 'year') {
        for (let m = 0; m < 12; m++) {
          const d = new Date(now.getFullYear(), m, 1);
          const key = `${d.getFullYear()}-${String(m + 1).padStart(2, '0')}`;
          bucketMap.set(key, {
            key,
            label: d.toLocaleDateString('en-IN', { month: 'short' }),
            revenue: 0,
            count: 0
          });
        }
      } else if (period === 'quarter') {
        const qStart = Math.floor(now.getMonth() / 3) * 3;
        for (let m = qStart; m < qStart + 3; m++) {
          const d = new Date(now.getFullYear(), m, 1);
          const key = `${d.getFullYear()}-${String(m + 1).padStart(2, '0')}`;
          bucketMap.set(key, {
            key,
            label: d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }),
            revenue: 0,
            count: 0
          });
        }
      } else {
        for (let i = monthsToBuild - 1; i >= 0; i--) {
          const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
          const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
          bucketMap.set(key, {
            key,
            label: d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }),
            revenue: 0,
            count: 0
          });
        }
      }
      for (const r of records) {
        const key = `${r.date.getFullYear()}-${String(r.date.getMonth() + 1).padStart(2, '0')}`;
        const existing = bucketMap.get(key);
        if (existing) {
          existing.revenue += r.amount;
          existing.count += 1;
        } else if (period === 'all') {
          bucketMap.set(key, {
            key,
            label: r.date.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }),
            revenue: r.amount,
            count: 1
          });
        }
      }
    }

    const trend = Array.from(bucketMap.values()).sort((a, b) => a.key.localeCompare(b.key));
    const maxTrendRev = Math.max(1, ...trend.map((t) => t.revenue));

    return {
      totalRevenue,
      totalSalesCount,
      totalUnitsSold,
      aov,
      bucketSize,
      tiers,
      trend,
      maxTrendRev
    };
  }, [orders, bills, period, rangeStart, rangeEnd]);

  // 2. Original Showroom Arrivals & Dispatches Feed
  // Driven 100% by: (a) New products added to Ready to Ship, and (b) Existing Showroom product quantity increases/decreases
  const movementFeed = useMemo(() => {
    type UnifiedMovementRow = {
      id: string;
      type: 'arrival' | 'dispatch';
      dateIso: string;
      sortTime: number;
      productName: string;
      skuOrRef: string;
      quantity: number;
      changeDetail: string;
      sourceOrParty: string;
      originLabel: string;
      matchKeys?: string[];
    };

    const arrivals: UnifiedMovementRow[] = [];
    const dispatches: UnifiedMovementRow[] = [];

    const stockByKey = new Map<string, ShowroomStockItem>();
    for (const s of stockItems) {
      if (s.productId) stockByKey.set(s.productId, s);
      if (s.docId) stockByKey.set(s.docId, s);
      if (s.sku) stockByKey.set(s.sku.toUpperCase(), s);
    }

    // Track which Ready-to-Ship SKUs/productIds already have positive stock-in scans in this range
    const arrivedProductKeysInRange = new Set<string>();
    let qtyIncreaseCount = 0;

    // A. Real Showroom Stock quantity increases (Arrivals) & decreases (Dispatches)
    for (const s of scans) {
      const d = parseDateSafe(s.createdAt);
      if (!isInRange(d)) continue;
      const delta = Number(s.quantityDelta) || 0;
      const isIncrease = delta > 0 || s.action === 'qr_generated' || (s.action === 'check_in' && delta >= 0);
      const isDecrease =
        delta < 0 ||
        s.action === 'stock_out' ||
        s.action === 'marked_sold' ||
        s.action === 'billing_scan';

      const baseSku = (s.code || '').replace(/-U\d+$/i, '').toUpperCase();
      const hasPrevAndResult =
        typeof s.previousQty === 'number' && typeof s.resultingQty === 'number';
      const qtyChangeText = hasPrevAndResult
        ? `Qty ${s.previousQty} → ${s.resultingQty}`
        : s.notes || (isIncrease ? 'Quantity Increased' : 'Quantity Decreased');

      if (isIncrease && !isDecrease) {
        qtyIncreaseCount += 1;
        if (s.stockItemId) arrivedProductKeysInRange.add(s.stockItemId);
        if (baseSku) arrivedProductKeysInRange.add(baseSku);
        arrivals.push({
          id: `scan_arr_${s.docId || s.id}`,
          type: 'arrival',
          dateIso: d ? toIsoDate(d) : todayIso,
          sortTime: d ? d.getTime() : 0,
          productName: s.productName,
          skuOrRef: s.code,
          quantity: Math.max(1, Math.abs(delta || 1)),
          changeDetail: qtyChangeText,
          sourceOrParty: [s.floorZone || 'Showroom Floor', s.scannedBy].filter(Boolean).join(' · '),
          originLabel: s.action === 'qr_generated' ? 'QR Generated (+1 Qty)' : 'Stock Qty Increased',
          matchKeys: [s.stockItemId || '', baseSku].filter(Boolean)
        });
      } else if (isDecrease) {
        dispatches.push({
          id: `scan_disp_${s.docId || s.id}`,
          type: 'dispatch',
          dateIso: d ? toIsoDate(d) : todayIso,
          sortTime: d ? d.getTime() : 0,
          productName: s.productName,
          skuOrRef: s.code,
          quantity: Math.max(1, Math.abs(delta || 1)),
          changeDetail: qtyChangeText,
          sourceOrParty: [s.floorZone || 'Showroom Floor', s.scannedBy].filter(Boolean).join(' · '),
          originLabel:
            s.action === 'marked_sold'
              ? 'Confirmed Sold (QR)'
              : s.action === 'billing_scan'
              ? 'Showroom Billed'
              : 'Stock Qty Decreased'
        });
      }
    }

    // B. New products added under "Ready to Ship" in the selected date range
    let newRtsCount = 0;
    for (const prod of readyToShipProducts) {
      const d = parseDateSafe(prod.createdAt);
      if (!isInRange(d)) continue;
      newRtsCount += 1;
      const prodId = prod.docId || prod.id;
      const rtsSku = buildReadyToShipSku(prodId).toUpperCase();
      const deterministicDocId = `rts_${prodId}`;
      const linkedStock =
        stockByKey.get(prodId) || stockByKey.get(deterministicDocId) || stockByKey.get(rtsSku);

      const alreadyLoggedViaScan =
        arrivedProductKeysInRange.has(deterministicDocId) ||
        arrivedProductKeysInRange.has(rtsSku) ||
        (linkedStock?.docId ? arrivedProductKeysInRange.has(linkedStock.docId) : false);

      if (alreadyLoggedViaScan) {
        // Annotate matching stock-in entry so units are never double-counted
        const matched = arrivals.find(
          (row) =>
            row.matchKeys?.includes(deterministicDocId) ||
            row.matchKeys?.includes(rtsSku) ||
            (linkedStock?.docId ? row.matchKeys?.includes(linkedStock.docId) : false)
        );
        if (matched) {
          matched.originLabel = 'New in Ready to Ship · Qty Added';
        }
      } else {
        const qtyVal = Math.max(1, Number(linkedStock?.quantity) || 0);
        arrivals.push({
          id: `rts_new_${prodId}`,
          type: 'arrival',
          dateIso: d ? toIsoDate(d) : todayIso,
          sortTime: d ? d.getTime() : 0,
          productName: prod.name || prod.productName || 'Untitled Ready to Ship Product',
          skuOrRef: linkedStock?.sku || rtsSku,
          quantity: qtyVal,
          changeDetail:
            linkedStock && linkedStock.quantity > 0
              ? `Initial Stock: ${linkedStock.quantity}`
              : 'Added to Ready to Ship',
          sourceOrParty: linkedStock?.floorZone || prod.vendorName || 'Ready to Ship Catalog',
          originLabel: 'New in Ready to Ship'
        });
      }
    }

    arrivals.sort((a, b) => b.sortTime - a.sortTime);
    dispatches.sort((a, b) => b.sortTime - a.sortTime);

    return {
      arrivals,
      dispatches,
      newRtsCount,
      qtyIncreaseCount,
      arrivalsTotalUnits: arrivals.reduce((s, r) => s + r.quantity, 0),
      dispatchesTotalUnits: dispatches.reduce((s, r) => s + r.quantity, 0)
    };
  }, [readyToShipProducts, stockItems, scans, rangeStart, rangeEnd, todayIso]);

  // 3. Customer Footfall Analytics & Daily Chart Series (Combines individual customer visits + quick daily counts)
  const footfallAnalytics = useMemo(() => {
    const manualByDate = new Map<string, ShowroomFootfallEntry>();
    for (const f of footfall) {
      if (f.date) manualByDate.set(f.date, f);
    }

    const visitsByDate = new Map<
      string,
      { walkIns: number; enquiries: number; conversions: number; entries: number }
    >();
    for (const v of footfallVisits) {
      const iso = v.date || todayIso;
      const cur = visitsByDate.get(iso) || { walkIns: 0, enquiries: 0, conversions: 0, entries: 0 };
      cur.walkIns += Math.max(1, Number(v.visitorCount) || 1);
      if (v.outcome === 'enquiry' || v.outcome === 'quotation' || v.outcome === 'converted') {
        cur.enquiries += 1;
      }
      if (v.outcome === 'converted') {
        cur.conversions += 1;
      }
      cur.entries += 1;
      visitsByDate.set(iso, cur);
    }

    const allDates = new Set<string>([...manualByDate.keys(), ...visitsByDate.keys()]);
    const combinedByDate = new Map<
      string,
      { walkIns: number; enquiries: number; conversions: number }
    >();
    allDates.forEach((iso) => {
      const m = manualByDate.get(iso);
      const v = visitsByDate.get(iso);
      combinedByDate.set(iso, {
        walkIns: (Number(m?.walkIns) || 0) + (v?.walkIns || 0),
        enquiries: (Number(m?.enquiries) || 0) + (v?.enquiries || 0),
        conversions: (Number(m?.conversions) || 0) + (v?.conversions || 0)
      });
    });

    let totalWalkIns = 0;
    let totalEnquiries = 0;
    let totalConversions = 0;
    let activeDaysCount = 0;
    combinedByDate.forEach((vals, iso) => {
      if (!isInRange(parseDateSafe(iso))) return;
      totalWalkIns += vals.walkIns;
      totalEnquiries += vals.enquiries;
      totalConversions += vals.conversions;
      if (vals.walkIns > 0) activeDaysCount += 1;
    });

    const conversionPct = totalWalkIns > 0 ? Math.round((totalConversions / totalWalkIns) * 100) : 0;
    const enquiryPct = totalWalkIns > 0 ? Math.round((totalEnquiries / totalWalkIns) * 100) : 0;
    const todayCombined = combinedByDate.get(todayIso) || { walkIns: 0, enquiries: 0, conversions: 0 };

    // Build daily series for the chart (14 days default, 7 days for 7d, up to 30 days for month/custom)
    const endDate = rangeEnd || new Date();
    const chartDays =
      period === '7d'
        ? 7
        : period === 'month'
        ? Math.min(30, Math.max(14, endDate.getDate()))
        : period === 'custom' && rangeStart
        ? Math.min(30, Math.max(7, Math.ceil((endDate.getTime() - rangeStart.getTime()) / 86400000)))
        : 14;

    const series: Array<{
      date: string;
      label: string;
      walkIns: number;
      enquiries: number;
      conversions: number;
    }> = [];

    for (let i = chartDays - 1; i >= 0; i--) {
      const d = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate() - i);
      const iso = toIsoDate(d);
      const entry = combinedByDate.get(iso);
      series.push({
        date: iso,
        label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
        walkIns: Number(entry?.walkIns) || 0,
        enquiries: Number(entry?.enquiries) || 0,
        conversions: Number(entry?.conversions) || 0
      });
    }

    const maxWalkIns = Math.max(5, ...series.map((s) => s.walkIns));
    const avgDailyWalkIns = activeDaysCount > 0 ? totalWalkIns / activeDaysCount : 0;

    // Dedicated range calculation for Customer Footfall Register (can follow Overview or use its own Custom Range)
    const now = new Date();
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    let regStart: Date | null = rangeStart;
    let regEnd: Date | null = rangeEnd;
    let regLabel = rangeLabel;

    if (visitRangeMode === 'today') {
      regStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      regEnd = endOfToday;
      regLabel = 'Today';
    } else if (visitRangeMode === '7d') {
      regStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0);
      regEnd = endOfToday;
      regLabel = 'Last 7 Days';
    } else if (visitRangeMode === 'month') {
      regStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      regEnd = endOfToday;
      regLabel = now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    } else if (visitRangeMode === 'all') {
      regStart = null;
      regEnd = null;
      regLabel = 'All Time';
    } else if (visitRangeMode === 'custom') {
      const s = parseDateSafe(visitCustomStart) || new Date(now.getFullYear(), now.getMonth(), 1);
      const e = parseDateSafe(visitCustomEnd) || endOfToday;
      const startBound = new Date(s.getFullYear(), s.getMonth(), s.getDate(), 0, 0, 0, 0);
      const endBound = new Date(e.getFullYear(), e.getMonth(), e.getDate(), 23, 59, 59, 999);
      regStart = startBound.getTime() <= endBound.getTime() ? startBound : endBound;
      regEnd = startBound.getTime() <= endBound.getTime() ? endBound : startBound;
      regLabel = `${formatShortDate(toIsoDate(regStart))} – ${formatShortDate(toIsoDate(regEnd))}`;
    }

    const isInRegRange = (d: Date | null): boolean => {
      if (!regStart || !regEnd) return true;
      if (!d) return false;
      return d.getTime() >= regStart.getTime() && d.getTime() <= regEnd.getTime();
    };

    const rangeVisits = footfallVisits
      .filter((v) => isInRegRange(parseDateSafe(v.date || v.createdAt)))
      .slice()
      .sort((a, b) => {
        const cmp = String(b.date || '').localeCompare(String(a.date || ''));
        if (cmp !== 0) return cmp;
        return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      });

    const q = visitSearch.trim().toLowerCase();
    const visibleVisits = rangeVisits.filter((v) => {
      if (visitOutcomeFilter !== 'all' && v.outcome !== visitOutcomeFilter) return false;
      if (!q) return true;
      return (
        (v.customerName || '').toLowerCase().includes(q) ||
        (v.customerPhone || '').toLowerCase().includes(q) ||
        (v.customerCompany || '').toLowerCase().includes(q) ||
        (v.interestedCategory || '').toLowerCase().includes(q) ||
        (v.interestedProducts || []).some(
          (p) =>
            (p.productName || '').toLowerCase().includes(q) ||
            (p.sku || '').toLowerCase().includes(q)
        ) ||
        (v.attendedBy || '').toLowerCase().includes(q) ||
        (v.notes || '').toLowerCase().includes(q)
      );
    });

    const registerDailyCounts = footfall
      .filter((f) => isInRegRange(parseDateSafe(f.date)))
      .slice()
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

    const regVisitWalkIns = visibleVisits.reduce((s, v) => s + Math.max(1, Number(v.visitorCount) || 1), 0);
    const regVisitEnquiries = visibleVisits.filter(
      (v) => v.outcome === 'enquiry' || v.outcome === 'quotation' || v.outcome === 'converted'
    ).length;
    const regVisitConversions = visibleVisits.filter((v) => v.outcome === 'converted').length;
    const includeManualInRegisterTotals = !q && visitOutcomeFilter === 'all';
    const regManualWalkIns = includeManualInRegisterTotals
      ? registerDailyCounts.reduce((s, f) => s + (Number(f.walkIns) || 0), 0)
      : 0;
    const regManualEnquiries = includeManualInRegisterTotals
      ? registerDailyCounts.reduce((s, f) => s + (Number(f.enquiries) || 0), 0)
      : 0;
    const regManualConversions = includeManualInRegisterTotals
      ? registerDailyCounts.reduce((s, f) => s + (Number(f.conversions) || 0), 0)
      : 0;

    const regTotalWalkIns = regVisitWalkIns + regManualWalkIns;
    const regTotalEnquiries = regVisitEnquiries + regManualEnquiries;
    const regTotalConversions = regVisitConversions + regManualConversions;
    const regConversionPct =
      regTotalWalkIns > 0 ? Math.round((regTotalConversions / regTotalWalkIns) * 100) : 0;

    const regFileSlug =
      visitRangeMode === 'custom'
        ? `${visitCustomStart}_to_${visitCustomEnd}`
        : regLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-');

    const hasAnyData =
      footfall.some((f) => (f.walkIns || 0) > 0) || footfallVisits.length > 0;

    return {
      totalWalkIns,
      totalEnquiries,
      totalConversions,
      conversionPct,
      enquiryPct,
      avgDailyWalkIns,
      todayWalkIns: todayCombined.walkIns,
      series,
      maxWalkIns,
      hasAnyData,
      rangeVisitsCount: rangeVisits.length,
      visibleVisits,
      registerRangeLabel: regLabel,
      registerDailyCounts: includeManualInRegisterTotals ? registerDailyCounts : [],
      regTotalWalkIns,
      regTotalEnquiries,
      regTotalConversions,
      regConversionPct,
      regFileSlug
    };
  }, [
    footfall,
    footfallVisits,
    period,
    rangeStart,
    rangeEnd,
    rangeLabel,
    todayIso,
    visitSearch,
    visitOutcomeFilter,
    visitRangeMode,
    visitCustomStart,
    visitCustomEnd
  ]);

  // 4. Weekly Stocking Status (Combined QR audit + manual sign-off)
  const weeklySignOff = weeklyStockingMap[selectedAuditWeek];
  const isAllUnitsVerified =
    weeklyAudit.activeUnits.length > 0 &&
    weeklyAudit.unscannedPresumedSold.length === 0;
  const isWeekStockingDone =
    weeklySignOff?.status === 'done' ||
    (weeklySignOff?.status !== 'pending' && isAllUnitsVerified);

  const openFootfallModal = (mode: 'customer' | 'daily' = 'customer', targetDate = todayIso) => {
    setFootfallModalTab(mode);
    setVisitDate(targetDate);
    setVisitAttendedBy((prev) => prev || defaultAttendedBy);
    const existing = footfall.find((f) => f.date === targetDate);
    setFfDate(targetDate);
    setFfWalkIns(String(existing?.walkIns ?? 0));
    setFfEnquiries(String(existing?.enquiries ?? 0));
    setFfConversions(String(existing?.conversions ?? 0));
    setFfNotes(existing?.notes || '');
    setFootfallModalOpen(true);
  };

  const handleSubmitCustomerVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!visitName.trim()) return;
    setSavingFootfall(true);
    try {
      await onAddFootfallVisit({
        date: visitDate || todayIso,
        customerName: visitName.trim(),
        customerPhone: visitPhone.trim(),
        customerCompany: visitCompany.trim(),
        visitorCount: Math.max(1, Number(visitCount) || 1),
        interestedCategory: visitCategory || (visitSelectedRtsProducts.length > 0 ? 'Ready to Ship' : 'General Visit'),
        interestedProducts: visitSelectedRtsProducts,
        outcome: visitOutcome,
        attendedBy: visitAttendedBy.trim() || defaultAttendedBy,
        notes: visitNotes.trim()
      });
      setVisitName('');
      setVisitPhone('');
      setVisitCompany('');
      setVisitCount('1');
      setVisitOutcome('walk_in');
      setVisitNotes('');
      setVisitSelectedRtsProducts([]);
      setVisitRtsSearch('');
      setFootfallModalOpen(false);
    } finally {
      setSavingFootfall(false);
    }
  };

  const handleSubmitDailyFootfall = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingFootfall(true);
    try {
      await onSaveFootfall({
        date: ffDate,
        walkIns: Math.max(0, Number(ffWalkIns) || 0),
        enquiries: Math.max(0, Number(ffEnquiries) || 0),
        conversions: Math.max(0, Number(ffConversions) || 0),
        notes: ffNotes
      });
      setFootfallModalOpen(false);
    } finally {
      setSavingFootfall(false);
    }
  };

  const activeMovements =
    movementTab === 'arrival' ? movementFeed.arrivals : movementFeed.dispatches;

  return (
    <div className="space-y-6">
      {/* Filter & Quick Actions Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  period === opt.id
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {period === 'custom' && (
            <div className="flex items-center gap-1.5 text-xs">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                aria-label="Filter start date"
                className="px-2.5 py-1.5 border border-slate-200 rounded-md text-xs font-mono text-slate-700 bg-white"
              />
              <span className="text-slate-400">to</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                aria-label="Filter end date"
                className="px-2.5 py-1.5 border border-slate-200 rounded-md text-xs font-mono text-slate-700 bg-white"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openFootfallModal('customer', todayIso)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Add Customer Footfall</span>
          </button>
          <button
            type="button"
            onClick={() => onSaveFootfall({ date: todayIso, deltaWalkIns: 1 })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Quickly increment today's showroom visitor count by 1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>+1 Walk-in ({footfallAnalytics.todayWalkIns})</span>
          </button>
        </div>
      </div>

      {/* Primary 4-Column Commercial & Stocking KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Total Sales / Revenue</span>
            <TrendingUp className="w-4 h-4 text-indigo-600 shrink-0" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
            ₹{salesAnalytics.totalRevenue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {salesAnalytics.totalSalesCount} orders · {rangeLabel}
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Average Order Value</span>
            <BarChart3 className="w-4 h-4 text-emerald-600 shrink-0" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
            ₹{Math.round(salesAnalytics.aov).toLocaleString('en-IN')}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            Per order avg · {salesAnalytics.totalSalesCount > 0 ? rangeLabel : 'No orders in range'}
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Bucket Size (Avg. Basket)</span>
            <ShoppingBag className="w-4 h-4 text-amber-600 shrink-0" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
            {salesAnalytics.bucketSize.toFixed(1)}{' '}
            <span className="text-sm font-sans font-semibold text-slate-500">units/order</span>
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {salesAnalytics.totalUnitsSold.toLocaleString('en-IN')} total units sold
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">
              Weekly Stocking ({selectedAuditWeek})
            </span>
            {isWeekStockingDone ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            )}
          </div>
          <div
            className={`text-2xl font-bold tracking-tight mt-1.5 ${
              isWeekStockingDone ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {isWeekStockingDone ? 'Done' : 'Not Done'}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {weeklyAudit.scannedThisWeek.length} / {weeklyAudit.activeUnits.length} QR verified ({weeklyAudit.progressPct}%)
          </div>
        </div>
      </div>

      {/* Secondary 4-Column Showroom Operations Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">New Products Arrived</div>
          <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
            +{movementFeed.arrivalsTotalUnits} units
          </div>
          <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {movementFeed.newRtsCount} new Ready to Ship · {movementFeed.qtyIncreaseCount} qty increases
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Products Dispatched</div>
          <div className="text-xl font-bold font-mono tabular-nums text-indigo-700 mt-1">
            {movementFeed.dispatchesTotalUnits} units
          </div>
          <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {movementFeed.dispatches.length} showroom qty decreases · {rangeLabel}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Customer Footfall</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {footfallAnalytics.totalWalkIns.toLocaleString('en-IN')} walk-ins
          </div>
          <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {footfallAnalytics.totalEnquiries} enquiries · {footfallAnalytics.conversionPct}% conversion
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">Showroom Floor Stock Value</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            ₹{stockMetrics.totalStockValue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
          <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {stockMetrics.stockedSkus} of {stockItems.length} SKUs · {stockMetrics.totalUnits} units
          </div>
        </div>
      </div>

      {/* Charts Row: Customer Footfall Chart (Left 7) + Revenue & Basket Size Chart (Right 5) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Customer Footfall Chart */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Customer Footfall &amp; Conversions</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Daily showroom walk-ins, enquiries, and conversions · Avg{' '}
                <span className="font-mono font-semibold text-slate-700 tabular-nums">
                  {footfallAnalytics.avgDailyWalkIns.toFixed(1)}
                </span>{' '}
                visitors/day
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-medium text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-indigo-600 inline-block" />
                Walk-ins
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" />
                Enquiries
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
                Converted
              </span>
            </div>
          </div>

          {!footfallAnalytics.hasAnyData ? (
            <div className="py-10 text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/50">
              <Users className="w-7 h-7 text-slate-400 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-800">No customer footfall recorded yet</p>
              <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                Add walk-in customer visits with contact details &amp; interest, or tap +1 Walk-in to track daily showroom footfall and conversion rates.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => openFootfallModal('customer', todayIso)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Add Customer Footfall</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSaveFootfall({ date: todayIso, deltaWalkIns: 1 })}
                  className="px-3.5 py-2 text-xs font-semibold bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg cursor-pointer"
                >
                  +1 Quick Walk-in
                </button>
              </div>
            </div>
          ) : (
            <div className="relative">
              {/* Hover Callout */}
              {hoveredFootfallIdx !== null && footfallAnalytics.series[hoveredFootfallIdx] && (
                <div className="mb-2 px-3 py-1.5 rounded-md bg-slate-900 text-white text-xs flex flex-wrap items-center justify-between gap-3">
                  <span className="font-semibold">
                    {footfallAnalytics.series[hoveredFootfallIdx].label}
                  </span>
                  <div className="flex items-center gap-3 font-mono tabular-nums">
                    <span>Walk-ins: {footfallAnalytics.series[hoveredFootfallIdx].walkIns}</span>
                    <span>Enquiries: {footfallAnalytics.series[hoveredFootfallIdx].enquiries}</span>
                    <span className="text-emerald-300">
                      Converted: {footfallAnalytics.series[hoveredFootfallIdx].conversions}
                    </span>
                  </div>
                </div>
              )}

              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${Math.max(460, footfallAnalytics.series.length * 42)} 210`}
                  className="w-full h-52 min-w-[420px]"
                  role="img"
                  aria-label="Daily customer footfall chart"
                >
                  {/* Horizontal Gridlines */}
                  {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                    const y = 172 - frac * 144;
                    const labelVal = Math.round(footfallAnalytics.maxWalkIns * frac);
                    return (
                      <g key={frac}>
                        <line
                          x1={34}
                          x2={Math.max(460, footfallAnalytics.series.length * 42) - 8}
                          y1={y}
                          y2={y}
                          stroke="#e2e8f0"
                          strokeWidth="1"
                          strokeDasharray={frac === 0 ? undefined : '3 3'}
                        />
                        <text
                          x={28}
                          y={y + 3.5}
                          textAnchor="end"
                          className="fill-slate-400 text-[10px] font-mono"
                        >
                          {labelVal}
                        </text>
                      </g>
                    );
                  })}

                  {/* Bars per Day */}
                  {footfallAnalytics.series.map((pt, idx) => {
                    const totalW = Math.max(460, footfallAnalytics.series.length * 42) - 46;
                    const slotW = totalW / footfallAnalytics.series.length;
                    const baseX = 38 + idx * slotW;
                    const barW = Math.min(11, Math.max(5, slotW * 0.24));
                    const maxVal = footfallAnalytics.maxWalkIns;
                    const hWalk = (pt.walkIns / maxVal) * 144;
                    const hEnq = (pt.enquiries / maxVal) * 144;
                    const hConv = (pt.conversions / maxVal) * 144;
                    const groupStart = baseX + (slotW - barW * 3 - 4) / 2;
                    const isHovered = hoveredFootfallIdx === idx;
                    const showLabel =
                      footfallAnalytics.series.length <= 14 ||
                      idx % 2 === 0 ||
                      idx === footfallAnalytics.series.length - 1;

                    return (
                      <g
                        key={pt.date}
                        onMouseEnter={() => setHoveredFootfallIdx(idx)}
                        onMouseLeave={() => setHoveredFootfallIdx(null)}
                        onClick={() => openFootfallModal('daily', pt.date)}
                        className="cursor-pointer"
                      >
                        <rect
                          x={baseX}
                          y={20}
                          width={slotW}
                          height={152}
                          fill={isHovered ? '#f1f5f9' : 'transparent'}
                          rx={4}
                        />
                        <rect
                          x={groupStart}
                          y={172 - hWalk}
                          width={barW}
                          height={Math.max(pt.walkIns > 0 ? 2 : 0, hWalk)}
                          fill="#4f46e5"
                          rx={2}
                        />
                        <rect
                          x={groupStart + barW + 2}
                          y={172 - hEnq}
                          width={barW}
                          height={Math.max(pt.enquiries > 0 ? 2 : 0, hEnq)}
                          fill="#f59e0b"
                          rx={2}
                        />
                        <rect
                          x={groupStart + (barW + 2) * 2}
                          y={172 - hConv}
                          width={barW}
                          height={Math.max(pt.conversions > 0 ? 2 : 0, hConv)}
                          fill="#059669"
                          rx={2}
                        />
                        {showLabel && (
                          <text
                            x={baseX + slotW / 2}
                            y={192}
                            textAnchor="middle"
                            className="fill-slate-500 text-[9.5px] font-mono"
                          >
                            {pt.label}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>
          )}

          {/* Footfall Footer Ratios */}
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-3 tabular-nums">
              <span>
                Enquiry Rate:{' '}
                <strong className="font-mono text-slate-900">{footfallAnalytics.enquiryPct}%</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Conversion Rate:{' '}
                <strong className="font-mono text-emerald-700">
                  {footfallAnalytics.conversionPct}%
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Today:{' '}
                <strong className="font-mono text-slate-900">
                  {footfallAnalytics.todayWalkIns} walk-ins
                </strong>
              </span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => openFootfallModal('customer', todayIso)}
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 cursor-pointer"
              >
                + Add customer
              </button>
              <button
                type="button"
                onClick={() => openFootfallModal('daily', todayIso)}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Edit daily count
              </button>
            </div>
          </div>
        </div>

        {/* Right 5 Cols: Revenue Trend + Bucket Size Breakdown */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Sales Revenue Trend</h3>
                <p className="text-xs text-slate-500 mt-0.5">{rangeLabel} · Hover bar for details</p>
              </div>
              <span className="text-xs font-mono font-bold text-indigo-700 tabular-nums">
                {formatCompactInr(salesAnalytics.totalRevenue)}
              </span>
            </div>

            {hoveredRevIdx !== null && salesAnalytics.trend[hoveredRevIdx] && (
              <div className="px-2.5 py-1 rounded bg-slate-900 text-white text-[11px] flex items-center justify-between font-mono tabular-nums">
                <span>{salesAnalytics.trend[hoveredRevIdx].label}</span>
                <span>
                  ₹{Math.round(salesAnalytics.trend[hoveredRevIdx].revenue).toLocaleString('en-IN')} (
                  {salesAnalytics.trend[hoveredRevIdx].count} orders)
                </span>
              </div>
            )}

            <svg
              viewBox="0 0 360 135"
              className="w-full h-36"
              role="img"
              aria-label="Sales revenue trend chart"
            >
              <line x1={6} x2={354} y1={110} y2={110} stroke="#e2e8f0" strokeWidth="1" />
              {salesAnalytics.trend.map((pt, idx) => {
                const count = Math.max(1, salesAnalytics.trend.length);
                const slot = 348 / count;
                const barW = Math.min(24, Math.max(6, slot * 0.62));
                const x = 6 + idx * slot + (slot - barW) / 2;
                const h = (pt.revenue / salesAnalytics.maxTrendRev) * 96;
                const showTick =
                  count <= 8 || idx === 0 || idx === count - 1 || idx % Math.ceil(count / 5) === 0;
                return (
                  <g
                    key={pt.key}
                    onMouseEnter={() => setHoveredRevIdx(idx)}
                    onMouseLeave={() => setHoveredRevIdx(null)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={6 + idx * slot}
                      y={8}
                      width={slot}
                      height={102}
                      fill={hoveredRevIdx === idx ? '#f8fafc' : 'transparent'}
                    />
                    <rect
                      x={x}
                      y={110 - h}
                      width={barW}
                      height={Math.max(pt.revenue > 0 ? 3 : 1, h)}
                      fill={pt.revenue > 0 ? '#0f172a' : '#e2e8f0'}
                      rx={2}
                    />
                    {showTick && (
                      <text
                        x={6 + idx * slot + slot / 2}
                        y={126}
                        textAnchor="middle"
                        className="fill-slate-400 text-[9px] font-mono"
                      >
                        {pt.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Bucket Size Distribution */}
          <div className="pt-4 border-t border-slate-100 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-800">Order Bucket Size Spread</span>
              <span className="font-mono text-slate-500 tabular-nums">
                Avg {salesAnalytics.bucketSize.toFixed(1)} units
              </span>
            </div>
            <div className="space-y-2">
              {salesAnalytics.tiers.map((t) => {
                const pct =
                  salesAnalytics.totalSalesCount > 0
                    ? Math.round((t.count / salesAnalytics.totalSalesCount) * 100)
                    : 0;
                return (
                  <div key={t.label} className="flex items-center gap-2.5 text-xs">
                    <span className="w-20 text-slate-600 shrink-0">{t.label}</span>
                    <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-indigo-600 rounded-full"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-16 text-right font-mono tabular-nums text-slate-700 shrink-0">
                      {t.count} ({pct}%)
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Customer Footfall Register (Individual Walk-in Customers with Custom Range & Export) */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Customer Footfall Register</h3>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                Showing <strong className="text-slate-700">{footfallAnalytics.registerRangeLabel}</strong> ·{' '}
                {footfallAnalytics.visibleVisits.length} customer visits ·{' '}
                {footfallAnalytics.regTotalWalkIns} total walk-ins ·{' '}
                {footfallAnalytics.regTotalEnquiries} enquiries ·{' '}
                {footfallAnalytics.regTotalConversions} converted ({footfallAnalytics.regConversionPct}%)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={
                  footfallAnalytics.visibleVisits.length === 0 &&
                  footfallAnalytics.registerDailyCounts.length === 0
                }
                onClick={() =>
                  exportCustomerFootfallCsv(
                    footfallAnalytics.visibleVisits,
                    footfallAnalytics.registerDailyCounts,
                    {
                      rangeLabel: footfallAnalytics.registerRangeLabel,
                      totalWalkIns: footfallAnalytics.regTotalWalkIns,
                      totalEnquiries: footfallAnalytics.regTotalEnquiries,
                      totalConversions: footfallAnalytics.regTotalConversions,
                      fileSlug: footfallAnalytics.regFileSlug
                    }
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                title="Download walk-in customer data for the selected range as Excel CSV"
              >
                <Download className="w-3.5 h-3.5 text-emerald-600" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                disabled={
                  footfallAnalytics.visibleVisits.length === 0 &&
                  footfallAnalytics.registerDailyCounts.length === 0
                }
                onClick={() =>
                  exportCustomerFootfallPdf(
                    footfallAnalytics.visibleVisits,
                    footfallAnalytics.registerDailyCounts,
                    {
                      rangeLabel: footfallAnalytics.registerRangeLabel,
                      totalWalkIns: footfallAnalytics.regTotalWalkIns,
                      totalEnquiries: footfallAnalytics.regTotalEnquiries,
                      totalConversions: footfallAnalytics.regTotalConversions,
                      fileSlug: footfallAnalytics.regFileSlug
                    }
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                title="Download walk-in customer report for the selected range as PDF"
              >
                <FileText className="w-3.5 h-3.5 text-indigo-600" />
                <span>Export PDF</span>
              </button>
              <button
                type="button"
                onClick={() => openFootfallModal('customer', todayIso)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Add Customer Footfall</span>
              </button>
            </div>
          </div>

          {/* Dedicated Date Range (including Custom Range) + Search + Stage Filter */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
                {(
                  [
                    { id: 'overview', label: 'Overview' },
                    { id: 'today', label: 'Today' },
                    { id: '7d', label: '7D' },
                    { id: 'month', label: 'Month' },
                    { id: 'all', label: 'All' },
                    { id: 'custom', label: 'Custom Range' }
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setVisitRangeMode(opt.id);
                      setShowAllVisits(false);
                    }}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      visitRangeMode === opt.id
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0 hidden sm:block" />
                <input
                  type="date"
                  value={visitCustomStart}
                  onChange={(e) => {
                    setVisitCustomStart(e.target.value);
                    setVisitRangeMode('custom');
                    setShowAllVisits(false);
                  }}
                  aria-label="Walk-in filter start date"
                  className={`px-2 py-1 border rounded-md text-xs font-mono bg-white ${
                    visitRangeMode === 'custom'
                      ? 'border-indigo-400 text-slate-900 ring-1 ring-indigo-200'
                      : 'border-slate-200 text-slate-600'
                  }`}
                />
                <span className="text-slate-400">to</span>
                <input
                  type="date"
                  value={visitCustomEnd}
                  onChange={(e) => {
                    setVisitCustomEnd(e.target.value);
                    setVisitRangeMode('custom');
                    setShowAllVisits(false);
                  }}
                  aria-label="Walk-in filter end date"
                  className={`px-2 py-1 border rounded-md text-xs font-mono bg-white ${
                    visitRangeMode === 'custom'
                      ? 'border-indigo-400 text-slate-900 ring-1 ring-indigo-200'
                      : 'border-slate-200 text-slate-600'
                  }`}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={visitSearch}
                  onChange={(e) => setVisitSearch(e.target.value)}
                  placeholder="Search customer or phone..."
                  className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 outline-none focus:ring-2 focus:ring-indigo-500 w-44 sm:w-48"
                />
              </div>
              <select
                value={visitOutcomeFilter}
                onChange={(e) => setVisitOutcomeFilter(e.target.value as 'all' | FootfallVisitOutcome)}
                aria-label="Filter visits by stage"
                className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-white text-slate-700 cursor-pointer"
              >
                <option value="all">All Stages</option>
                {FOOTFALL_OUTCOME_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {footfallAnalytics.visibleVisits.length === 0 ? (
          <div className="p-8 text-center">
            <UserPlus className="w-6 h-6 text-slate-400 mx-auto mb-2" />
            <p className="text-sm font-semibold text-slate-800">
              {footfallAnalytics.rangeVisitsCount === 0
                ? `No customer visits logged in ${footfallAnalytics.registerRangeLabel}`
                : 'No customer visits match your filter'}
            </p>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              Record each walk-in customer&apos;s name, phone, interested category, and conversion stage — or adjust the custom date range above to view past walk-ins.
            </p>
            {footfallAnalytics.rangeVisitsCount === 0 && (
              <button
                type="button"
                onClick={() => openFootfallModal('customer', todayIso)}
                className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Customer Visit</span>
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                    <th className="py-2.5 px-4">Customer</th>
                    <th className="py-2.5 px-4">Phone</th>
                    <th className="py-2.5 px-4">Interested In</th>
                    <th className="py-2.5 px-4 text-center">Visitors</th>
                    <th className="py-2.5 px-4">Attended By</th>
                    <th className="py-2.5 px-4">Stage</th>
                    <th className="py-2.5 px-4 text-right">Date</th>
                    <th className="py-2.5 px-3 text-right"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {(showAllVisits
                    ? footfallAnalytics.visibleVisits
                    : footfallAnalytics.visibleVisits.slice(0, 25)
                  ).map((visit) => {
                    const vid = visit.docId || visit.id;
                    const stageStyle =
                      FOOTFALL_OUTCOME_OPTIONS.find((o) => o.value === visit.outcome)?.colorClass ||
                      'text-slate-700';
                    return (
                      <tr key={vid} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-slate-900">{visit.customerName}</div>
                          {visit.customerCompany && (
                            <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                              <Building2 className="w-3 h-3 text-slate-400 shrink-0" />
                              <span>{visit.customerCompany}</span>
                            </div>
                          )}
                          {visit.notes && (
                            <div className="text-[11px] text-slate-400 mt-0.5 truncate max-w-[220px]">
                              {visit.notes}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                          {visit.customerPhone ? (
                            <a
                              href={`tel:${visit.customerPhone}`}
                              className="inline-flex items-center gap-1 hover:text-indigo-700"
                            >
                              <Phone className="w-3 h-3 text-slate-400" />
                              <span>{visit.customerPhone}</span>
                            </a>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700">
                          <div className="whitespace-nowrap font-medium">
                            {visit.interestedCategory || 'General Visit'}
                          </div>
                          {Array.isArray(visit.interestedProducts) && visit.interestedProducts.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1 max-w-[240px]">
                              {visit.interestedProducts.map((prod, prodIdx) => {
                                const targetToken = (prod.productId || prod.productName || '').trim();
                                const productHref = targetToken
                                  ? `/product/${encodeURIComponent(targetToken)}`
                                  : undefined;
                                const tooltip = [
                                  `Open ${prod.productName}`,
                                  prod.sku ? `SKU: ${prod.sku}` : '',
                                  prod.price ? `₹${prod.price.toLocaleString('en-IN')}` : ''
                                ]
                                  .filter(Boolean)
                                  .join(' · ');
                                return productHref ? (
                                  <a
                                    key={`${prod.productId || prodIdx}_${prod.productName}`}
                                    href={productHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={tooltip}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 hover:text-indigo-900 border border-indigo-200 hover:border-indigo-400 text-[10px] font-semibold max-w-full transition-colors cursor-pointer"
                                  >
                                    <span className="truncate max-w-[175px]">{prod.productName}</span>
                                    <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-75" />
                                  </a>
                                ) : (
                                  <span
                                    key={`${prod.productId || prodIdx}_${prod.productName}`}
                                    title={tooltip}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-semibold max-w-full"
                                  >
                                    <span className="truncate max-w-[180px]">{prod.productName}</span>
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-center font-mono font-bold text-slate-900 tabular-nums">
                          {visit.visitorCount || 1}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                          {visit.attendedBy || '—'}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <select
                            value={visit.outcome}
                            onChange={(e) =>
                              onUpdateFootfallVisit(vid, {
                                outcome: e.target.value as FootfallVisitOutcome
                              })
                            }
                            aria-label={`Update stage for ${visit.customerName}`}
                            className={`text-xs font-semibold border border-slate-200 rounded-md px-2 py-1 bg-white cursor-pointer ${stageStyle}`}
                          >
                            {FOOTFALL_OUTCOME_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-slate-500 whitespace-nowrap">
                          <div>{formatShortDate(visit.date)}</div>
                          {visit.visitTime && (
                            <div className="text-[10px] text-slate-400">{visit.visitTime}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteFootfallVisit(vid)}
                            className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                            title="Delete customer visit"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {footfallAnalytics.visibleVisits.length > 25 && (
              <div className="px-5 py-2.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs text-slate-600">
                <span className="tabular-nums">
                  Showing{' '}
                  {showAllVisits ? footfallAnalytics.visibleVisits.length : 25} of{' '}
                  {footfallAnalytics.visibleVisits.length} visits
                </span>
                <button
                  type="button"
                  onClick={() => setShowAllVisits((prev) => !prev)}
                  className="font-semibold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                >
                  {showAllVisits
                    ? 'Show recent 25'
                    : `Show all ${footfallAnalytics.visibleVisits.length} visits`}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom Operational Split: Arrivals & Dispatches (Left 7) + Weekly Stocking & Floor Zones (Right 5) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7: New Products Arrived & Products Dispatched (Auto-synced from Ready to Ship & Stock Qty) */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Showroom Arrivals &amp; Dispatches
              </h3>
              <p className="text-xs text-slate-500">
                Auto-tracked when Ready to Ship products are added or stock quantity increases / decreases ({rangeLabel})
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setMovementTab('arrival')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    movementTab === 'arrival'
                      ? 'bg-white text-emerald-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ArrowDownLeft className="w-3.5 h-3.5" />
                  <span>Arrived ({movementFeed.arrivals.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMovementTab('dispatch')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    movementTab === 'dispatch'
                      ? 'bg-white text-indigo-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  <span>Dispatched ({movementFeed.dispatches.length})</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => onSubTabChange('stock')}
                className="px-2.5 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-md whitespace-nowrap cursor-pointer"
              >
                Update Stock Qty
              </button>
            </div>
          </div>

          {activeMovements.length === 0 ? (
            <div className="p-8 text-center">
              {movementTab === 'arrival' ? (
                <PackagePlus className="w-6 h-6 text-slate-400 mx-auto mb-2" />
              ) : (
                <Truck className="w-6 h-6 text-slate-400 mx-auto mb-2" />
              )}
              <p className="text-sm font-semibold text-slate-800">
                No {movementTab === 'arrival' ? 'showroom arrivals' : 'showroom dispatches'} in {rangeLabel}
              </p>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                {movementTab === 'arrival'
                  ? 'Whenever a new product is added to Ready to Ship or an existing showroom product quantity increases, it appears here automatically.'
                  : 'Whenever an existing showroom product quantity decreases (stock out, QR marked sold, or showroom billing), it appears here automatically.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                    <th className="py-2.5 px-4">Product</th>
                    <th className="py-2.5 px-4">SKU / QR</th>
                    <th className="py-2.5 px-4">Stock Change</th>
                    <th className="py-2.5 px-4">Zone / Staff</th>
                    <th className="py-2.5 px-4 text-right">Units</th>
                    <th className="py-2.5 px-4 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-xs">
                  {activeMovements.slice(0, 15).map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{row.productName}</div>
                        <div className="text-[11px] text-slate-400">{row.originLabel}</div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                        {row.skuOrRef}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                        {row.changeDetail}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{row.sourceOrParty}</td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                          row.type === 'arrival' ? 'text-emerald-700' : 'text-indigo-700'
                        }`}
                      >
                        {row.type === 'arrival' ? '+' : '-'}
                        {row.quantity}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-slate-500 whitespace-nowrap">
                        {formatShortDate(row.dateIso)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right 5: Weekly Stocking Status Panel + Floor Zone Valuation + Low Stock Alerts */}
        <div className="lg:col-span-5 space-y-6">
          {/* Weekly Stocking Done / Not Done Control Card */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Weekly Stocking Audit Status</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {getWeekDateRangeLabel(selectedAuditWeek)}
                </p>
              </div>
              <select
                value={selectedAuditWeek}
                onChange={(e) => onAuditWeekChange(e.target.value)}
                aria-label="Select audit week"
                className="text-xs font-mono border border-slate-200 rounded-md px-2 py-1 bg-white text-slate-700 cursor-pointer"
              >
                {weekOptions.map((wk) => (
                  <option key={wk.key} value={wk.key}>
                    {wk.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between gap-3 py-2 border-y border-slate-100">
              <div>
                <div
                  className={`text-base font-bold flex items-center gap-1.5 ${
                    isWeekStockingDone ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {isWeekStockingDone ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <Clock className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {isWeekStockingDone ? 'Weekly Stocking Done' : 'Weekly Stocking Pending'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {weeklyAudit.scannedThisWeek.length} verified ·{' '}
                  {weeklyAudit.unscannedPresumedSold.length} unscanned of{' '}
                  {weeklyAudit.activeUnits.length} active QR units
                </p>
              </div>
              {canManage && (
                <button
                  type="button"
                  disabled={togglingWeekStatus}
                  onClick={async () => {
                    setTogglingWeekStatus(true);
                    try {
                      await onToggleWeeklyStockingDone(
                        selectedAuditWeek,
                        isWeekStockingDone ? 'pending' : 'done'
                      );
                    } finally {
                      setTogglingWeekStatus(false);
                    }
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    isWeekStockingDone
                      ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  }`}
                >
                  {isWeekStockingDone ? 'Mark Pending' : 'Mark Week Done'}
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500">QR Audit Coverage</span>
                <span className="font-mono font-bold text-slate-900 tabular-nums">
                  {weeklyAudit.progressPct}%
                </span>
              </div>
              <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    isWeekStockingDone ? 'bg-emerald-600' : 'bg-amber-500'
                  }`}
                  style={{ width: `${Math.min(100, weeklyAudit.progressPct)}%` }}
                />
              </div>
            </div>

            <div className="flex items-center justify-between text-xs pt-1">
              <button
                type="button"
                onClick={onOpenUnscannedTab}
                className="font-semibold text-rose-700 hover:text-rose-900 cursor-pointer"
              >
                Unscanned ({weeklyAudit.unscannedPresumedSold.length})
              </button>
              <button
                type="button"
                onClick={() => onSubTabChange('scans')}
                className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:text-indigo-800 cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>Open Weekly Scanner</span>
              </button>
            </div>
          </div>

          {/* Floor Zone Inventory Distribution */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Floor Zone Valuation</h3>
                <p className="text-xs text-slate-500">Stock distribution across showroom zones</p>
              </div>
              <button
                type="button"
                onClick={() => onSubTabChange('stock')}
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 whitespace-nowrap cursor-pointer"
              >
                Open Stock
              </button>
            </div>

            {stockMetrics.zonesBreakdown.length === 0 ? (
              <p className="text-xs text-slate-500 py-3 text-center">
                Update quantities in Stock to view inventory valuation by floor zone.
              </p>
            ) : (
              <div className="space-y-2.5">
                {stockMetrics.zonesBreakdown.slice(0, 6).map((z) => {
                  const pct =
                    stockMetrics.totalStockValue > 0
                      ? Math.max(4, Math.round((z.value / stockMetrics.totalStockValue) * 100))
                      : 0;
                  return (
                    <div key={z.zone} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800 truncate">
                          {z.zone}{' '}
                          <span className="font-normal text-slate-400">· {z.units} units</span>
                        </span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                          ₹{z.value.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                        </span>
                      </div>
                      <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-indigo-600 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Low & Zero Stock Alerts */}
          {stockMetrics.lowStockItems.length + stockMetrics.outOfStockItems.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Low &amp; Zero Stock Alerts</h3>
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {stockMetrics.lowStockItems.length + stockMetrics.outOfStockItems.length} SKUs
                </span>
              </div>
              <div className="divide-y divide-slate-200">
                {[...stockMetrics.lowStockItems, ...stockMetrics.outOfStockItems]
                  .slice(0, 4)
                  .map((item) => (
                    <div
                      key={item.docId || item.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate">
                          {item.productName}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          <span className="font-mono">{item.sku}</span> ·{' '}
                          <span
                            className={
                              item.quantity <= 0
                                ? 'text-rose-600 font-semibold'
                                : 'text-amber-600 font-semibold'
                            }
                          >
                            {item.quantity} in stock
                          </span>
                        </p>
                      </div>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => onQuickRestock(item)}
                          className="px-2.5 py-1 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          +1 Restock
                        </button>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Modal 1: Add Customer Footfall (Customer Visit + Quick Daily Count) */}
      {footfallModalOpen && (
        <div className="fixed inset-0 z-[90] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            className={`bg-white rounded-xl border border-slate-200 shadow-xl w-full overflow-hidden max-h-[92vh] flex flex-col transition-all ${
              footfallModalTab === 'customer' ? 'max-w-2xl' : 'max-w-lg'
            }`}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">Add Customer Footfall</h3>
              </div>
              <button
                type="button"
                onClick={() => setFootfallModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 pt-4 shrink-0">
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setFootfallModalTab('customer')}
                  className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    footfallModalTab === 'customer'
                      ? 'bg-white text-indigo-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Customer Visit Entry
                </button>
                <button
                  type="button"
                  onClick={() => setFootfallModalTab('daily')}
                  className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    footfallModalTab === 'daily'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Quick Daily Count
                </button>
              </div>
            </div>

            {footfallModalTab === 'customer' ? (
              <form
                onSubmit={handleSubmitCustomerVisit}
                className="p-5 space-y-3.5 overflow-y-auto"
              >
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Customer Name *
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    placeholder="e.g. Rajesh Sharma"
                    value={visitName}
                    onChange={(e) => setVisitName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Phone Number
                    </label>
                    <input
                      type="tel"
                      placeholder="e.g. 98290XXXXX"
                      value={visitPhone}
                      onChange={(e) => setVisitPhone(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      No. of Visitors
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      required
                      value={visitCount}
                      onChange={(e) => setVisitCount(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Company / Firm (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Apex Tech Pvt. Ltd."
                      value={visitCompany}
                      onChange={(e) => setVisitCompany(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Visit Date
                    </label>
                    <input
                      type="date"
                      required
                      value={visitDate}
                      onChange={(e) => setVisitDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Interested Category
                    </label>
                    <select
                      value={visitCategory}
                      onChange={(e) => setVisitCategory(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {SHOWROOM_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                      <option value="Ready to Ship">Ready to Ship</option>
                      <option value="Full Office Setup">Full Office Setup</option>
                      <option value="General Visit">General Visit</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Visit Stage / Outcome
                    </label>
                    <select
                      value={visitOutcome}
                      onChange={(e) => setVisitOutcome(e.target.value as FootfallVisitOutcome)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {FOOTFALL_OUTCOME_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Ready to Ship Interested Product Picker */}
                <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <label className="text-xs font-semibold text-slate-800">
                        Ready to Ship Product Interest (Optional)
                      </label>
                      <span className="ml-2 text-[11px] font-medium text-slate-500 tabular-nums">
                        {visitSelectedRtsProducts.length > 0
                          ? `${visitSelectedRtsProducts.length} selected`
                          : `${readyToShipOptions.length} available`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setRtsPickerVisibleCount(60);
                        setRtsPickerModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-md transition-colors cursor-pointer"
                    >
                      <Maximize2 className="w-3 h-3" />
                      <span>Big Photo View ({readyToShipOptions.length})</span>
                    </button>
                  </div>

                  {visitSelectedRtsProducts.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {visitSelectedRtsProducts.map((prod) => (
                        <span
                          key={prod.productId}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-indigo-600 text-white text-[11px] font-semibold"
                        >
                          <span className="truncate max-w-[240px]">{prod.productName}</span>
                          <button
                            type="button"
                            onClick={() => toggleVisitRtsProduct(prod)}
                            className="hover:text-indigo-200 cursor-pointer"
                            aria-label={`Remove ${prod.productName}`}
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={visitRtsSearch}
                      onChange={(e) => setVisitRtsSearch(e.target.value)}
                      placeholder="Search Ready to Ship product by name or SKU..."
                      className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  {readyToShipOptions.length === 0 ? (
                    <p className="text-[11px] text-slate-500 py-2 text-center">
                      No Ready to Ship products found yet.
                    </p>
                  ) : filteredRtsOptions.length === 0 ? (
                    <p className="text-[11px] text-slate-500 py-2 text-center">
                      No matching Ready to Ship product for &ldquo;{visitRtsSearch}&rdquo;.
                    </p>
                  ) : (
                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
                      {filteredRtsOptions.slice(0, 60).map((item) => {
                        const isSelected = visitSelectedRtsProducts.some(
                          (p) => p.productId === item.productId
                        );
                        return (
                          <button
                            key={item.productId}
                            type="button"
                            onClick={() => toggleVisitRtsProduct(item)}
                            className={`w-full px-3 py-2.5 flex items-center gap-3 text-left transition-colors cursor-pointer ${
                              isSelected ? 'bg-indigo-50/90' : 'hover:bg-slate-50'
                            }`}
                          >
                            <div className="w-12 h-12 rounded-md bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                              {item.thumb ? (
                                <img
                                  src={item.thumb}
                                  alt={item.productName}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <PackagePlus className="w-4 h-4 text-slate-400" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-slate-900 line-clamp-2 leading-snug">
                                {item.productName}
                              </div>
                              <div className="text-[11px] text-slate-500 flex items-center gap-2 font-mono mt-0.5">
                                {item.sku && <span>{item.sku}</span>}
                                {item.price ? (
                                  <span className="font-semibold text-slate-700">
                                    ₹{item.price.toLocaleString('en-IN')}
                                  </span>
                                ) : null}
                                {typeof item.stockQty === 'number' && (
                                  <span
                                    className={
                                      item.stockQty > 0 ? 'text-emerald-600' : 'text-rose-600'
                                    }
                                  >
                                    Qty: {item.stockQty}
                                  </span>
                                )}
                              </div>
                            </div>
                            <div
                              className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 ${
                                isSelected
                                  ? 'bg-indigo-600 border-indigo-600 text-white'
                                  : 'border-slate-300 bg-white'
                              }`}
                            >
                              {isSelected && <CheckCircle2 className="w-3.5 h-3.5" />}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Attended By
                    </label>
                    <input
                      type="text"
                      placeholder="Sales executive name"
                      value={visitAttendedBy}
                      onChange={(e) => setVisitAttendedBy(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Notes (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Needs 12 workstations next week"
                      value={visitNotes}
                      onChange={(e) => setVisitNotes(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setFootfallModalOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingFootfall || !visitName.trim()}
                    className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    {savingFootfall ? 'Saving...' : 'Save Customer Footfall'}
                  </button>
                </div>
              </form>
            ) : (
              <form
                onSubmit={handleSubmitDailyFootfall}
                className="p-5 space-y-3.5 overflow-y-auto"
              >
                <p className="text-xs text-slate-500">
                  Add extra unnamed walk-in counts for a specific date. These combine automatically with individual customer visits above.
                </p>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Date</label>
                  <div className="relative">
                    <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="date"
                      required
                      value={ffDate}
                      onChange={(e) => {
                        const nextDate = e.target.value;
                        setFfDate(nextDate);
                        const ex = footfall.find((f) => f.date === nextDate);
                        setFfWalkIns(String(ex?.walkIns ?? 0));
                        setFfEnquiries(String(ex?.enquiries ?? 0));
                        setFfConversions(String(ex?.conversions ?? 0));
                        setFfNotes(ex?.notes || '');
                      }}
                      className="w-full pl-9 pr-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Walk-ins
                    </label>
                    <input
                      type="number"
                      min={0}
                      required
                      value={ffWalkIns}
                      onChange={(e) => setFfWalkIns(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Enquiries
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={ffEnquiries}
                      onChange={(e) => setFfEnquiries(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Converted
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={ffConversions}
                      onChange={(e) => setFfConversions(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Notes (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Weekend rush, corporate office enquiry"
                    value={ffNotes}
                    onChange={(e) => setFfNotes(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setFootfallModalOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingFootfall}
                    className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    {savingFootfall ? 'Saving...' : 'Save Daily Count'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal 2: Big Visual Ready to Ship Product Picker */}
      {footfallModalOpen && rtsPickerModalOpen && (
        <div className="fixed inset-0 z-[110] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-5xl h-[88vh] flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0 bg-slate-50/70">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Select Ready to Ship Products
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  Showing {filteredRtsOptions.length} of {readyToShipOptions.length} Ready to Ship products ·{' '}
                  <strong className="text-indigo-700">
                    {visitSelectedRtsProducts.length} selected
                  </strong>
                </p>
              </div>
              <div className="flex items-center gap-2">
                {visitSelectedRtsProducts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setVisitSelectedRtsProducts([])}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-600 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setRtsPickerModalOpen(false)}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg cursor-pointer"
                >
                  Done ({visitSelectedRtsProducts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRtsPickerModalOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                  aria-label="Close product picker"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Search & Selected Chips Bar */}
            <div className="px-5 py-3 border-b border-slate-200 space-y-2.5 shrink-0 bg-white">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  autoFocus
                  value={visitRtsSearch}
                  onChange={(e) => {
                    setVisitRtsSearch(e.target.value);
                    setRtsPickerVisibleCount(60);
                  }}
                  placeholder="Search Ready to Ship products by name or SKU (e.g. bed, sofa, chair, table)..."
                  className="w-full pl-9 pr-9 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-xl outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500"
                />
                {visitRtsSearch && (
                  <button
                    type="button"
                    onClick={() => setVisitRtsSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label="Clear search"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {visitSelectedRtsProducts.length > 0 && (
                <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                  {visitSelectedRtsProducts.map((prod) => (
                    <span
                      key={prod.productId}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-indigo-600 text-white text-xs font-semibold"
                    >
                      <span className="truncate max-w-[260px]">{prod.productName}</span>
                      <button
                        type="button"
                        onClick={() => toggleVisitRtsProduct(prod)}
                        className="hover:text-indigo-200 cursor-pointer"
                        aria-label={`Remove ${prod.productName}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Big Visual Photo Card Grid */}
            <div className="flex-1 overflow-y-auto p-5 bg-slate-50/50">
              {filteredRtsOptions.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-12">
                  <PackagePlus className="w-8 h-8 text-slate-300 mb-2" />
                  <p className="text-sm font-semibold text-slate-700">
                    No matching Ready to Ship products
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Try searching a different keyword or SKU.
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                    {filteredRtsOptions.slice(0, rtsPickerVisibleCount).map((item) => {
                      const isSelected = visitSelectedRtsProducts.some(
                        (p) => p.productId === item.productId
                      );
                      return (
                        <button
                          key={item.productId}
                          type="button"
                          onClick={() => toggleVisitRtsProduct(item)}
                          className={`group rounded-xl border text-left overflow-hidden flex flex-col bg-white transition-all cursor-pointer ${
                            isSelected
                              ? 'border-indigo-600 ring-2 ring-indigo-500/30 shadow-md'
                              : 'border-slate-200 hover:border-indigo-300 hover:shadow-sm'
                          }`}
                        >
                          <div className="aspect-square w-full bg-slate-100 relative overflow-hidden flex items-center justify-center">
                            {item.thumb ? (
                              <img
                                src={item.thumb}
                                alt={item.productName}
                                loading="lazy"
                                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                              />
                            ) : (
                              <PackagePlus className="w-8 h-8 text-slate-300" />
                            )}
                            <div
                              className={`absolute top-2 right-2 w-6 h-6 rounded-full border flex items-center justify-center shadow-xs ${
                                isSelected
                                  ? 'bg-indigo-600 border-indigo-600 text-white'
                                  : 'bg-white/90 border-slate-300 text-transparent'
                              }`}
                            >
                              <CheckCircle2 className="w-4 h-4" />
                            </div>
                            {typeof item.stockQty === 'number' && (
                              <span
                                className={`absolute bottom-2 left-2 px-2 py-0.5 rounded text-[10px] font-bold font-mono shadow-xs ${
                                  item.stockQty > 0
                                    ? 'bg-emerald-600/90 text-white'
                                    : 'bg-rose-600/90 text-white'
                                }`}
                              >
                                Qty: {item.stockQty}
                              </span>
                            )}
                          </div>
                          <div className="p-2.5 flex-1 flex flex-col justify-between gap-1.5">
                            <div className="text-xs font-semibold text-slate-900 line-clamp-2 leading-snug">
                              {item.productName}
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                              <span className="text-[10px] font-mono text-slate-500 truncate">
                                {item.sku}
                              </span>
                              {item.price ? (
                                <span className="text-xs font-bold text-slate-900 tabular-nums shrink-0">
                                  ₹{item.price.toLocaleString('en-IN')}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {filteredRtsOptions.length > rtsPickerVisibleCount && (
                    <div className="mt-5 flex justify-center">
                      <button
                        type="button"
                        onClick={() => setRtsPickerVisibleCount((c) => c + 60)}
                        className="px-5 py-2 text-xs font-semibold text-indigo-700 bg-white hover:bg-indigo-50 border border-indigo-200 rounded-lg shadow-2xs cursor-pointer"
                      >
                        Load More Products ({filteredRtsOptions.length - rtsPickerVisibleCount} remaining)
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
