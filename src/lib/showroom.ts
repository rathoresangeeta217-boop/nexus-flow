import {
  collection,
  addDoc,
  setDoc,
  getDoc,
  getDocs,
  where,
  orderBy,
  query,
  serverTimestamp,
  doc,
  onSnapshot,
  updateDoc,
  deleteDoc
} from 'firebase/firestore';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { db, auth } from './firebase';
import { Product } from './products';

export type ShowroomStockStatus = 'in_stock' | 'low_stock' | 'out_of_stock' | 'reserved';

export interface ShowroomStockItem {
  id: string;
  docId?: string;
  sku: string;
  productId?: string;
  productName: string;
  category: string;
  floorZone: string;
  dimensions?: string;
  finishColor?: string;
  quantity: number;
  minStockLevel: number;
  unitPrice: number;
  costPrice?: number;
  imageData?: string;
  status: ShowroomStockStatus;
  lastScannedAt?: string;
  notes?: string;
  createdBy?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface ShowroomBillItem {
  stockItemId?: string;
  sku: string;
  productName: string;
  category: string;
  quantity: number;
  unitPrice: number;
  discountPct: number;
  lineTotal: number;
}

export type ShowroomPaymentMode = 'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'Credit / Partial';
export type ShowroomPaymentStatus = 'paid' | 'partial' | 'pending';

export interface ShowroomBill {
  id: string;
  docId?: string;
  billNo: string;
  billDate: string;
  customerName: string;
  customerMobile: string;
  customerCompany?: string;
  customerGst?: string;
  customerAddress?: string;
  items: ShowroomBillItem[];
  subtotal: number;
  discountTotal: number;
  gstRate: number;
  gstAmount: number;
  grandTotal: number;
  paymentMode: ShowroomPaymentMode;
  paymentStatus: ShowroomPaymentStatus;
  paidAmount: number;
  notes?: string;
  createdBy?: string;
  createdAt?: any;
  updatedAt?: any;
}

export type ShowroomScanAction =
  | 'qr_generated'
  | 'weekly_verify'
  | 'marked_sold'
  | 'check_in'
  | 'stock_out'
  | 'stock_audit'
  | 'billing_scan'
  | 'customer_lookup';

export type ShowroomQrUnitStatus = 'available' | 'sold';

export interface ShowroomQrUnit {
  id: string;
  docId?: string;
  qrCode: string;
  unitNumber: number;
  stockDocId: string;
  productId?: string;
  productSku: string;
  productName: string;
  category: string;
  floorZone: string;
  unitPrice: number;
  imageData?: string;
  status: ShowroomQrUnitStatus;
  generatedAt?: string;
  generatedBy?: string;
  lastScannedAt?: string;
  lastScannedWeek?: string;
  lastScannedBy?: string;
  soldAt?: string;
  soldBy?: string;
  billNo?: string;
  notes?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface ShowroomScanLog {
  id: string;
  docId?: string;
  code: string;
  stockItemId?: string;
  qrUnitId?: string;
  productName: string;
  category?: string;
  floorZone?: string;
  action: ShowroomScanAction;
  quantityDelta: number;
  previousQty?: number;
  resultingQty?: number;
  auditWeek?: string;
  scannedBy: string;
  notes?: string;
  createdAt?: any;
}

export const SHOWROOM_CATEGORIES = [
  'Workstations',
  'Chairs',
  'Tables',
  'Storage',
  'Sofa & Lounge',
  'Reception & Lobby',
  'Custom Display',
  'Accessories'
] as const;

export const SHOWROOM_FLOOR_ZONES = [
  'Floor Display — Zone A',
  'Executive Bay',
  'Chair Gallery',
  'Workstation Studio',
  'Storage & Filing Zone',
  'Showroom Godown',
  'Dispatch Bay'
] as const;

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write'
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email
        })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

const STOCK_PATH = 'showroom_stock';
const BILLS_PATH = 'showroom_bills';
const SCANS_PATH = 'showroom_scans';

const sanitizePayload = (obj: Record<string, any>): Record<string, any> => {
  const clean: Record<string, any> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val === undefined) continue;
    clean[key] = val;
  }
  return clean;
};

export function computeStockStatus(
  quantity: number,
  minStockLevel: number,
  currentStatus?: ShowroomStockStatus
): ShowroomStockStatus {
  if (currentStatus === 'reserved' && quantity > 0) return 'reserved';
  if (quantity <= 0) return 'out_of_stock';
  if (quantity <= Math.max(1, minStockLevel)) return 'low_stock';
  return 'in_stock';
}

export function generateShowroomSku(category?: string): string {
  const prefix = (category || 'SH')
    .replace(/[^a-zA-Z]/g, '')
    .slice(0, 3)
    .toUpperCase() || 'SRK';
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return `SRK-${prefix}-${suffix}`;
}

export function buildReadyToShipSku(productId: string): string {
  const cleaned = (productId || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const shortCode = (cleaned.slice(-6) || '000001').padStart(6, '0');
  return `SRK-RTS-${shortCode}`;
}

export function generateShowroomBillNo(): string {
  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const rnd = Math.floor(1000 + Math.random() * 9000);
  return `SH-${ym}-${rnd}`;
}

// ---------- STOCK OPERATIONS ----------

export const subscribeToShowroomStock = (
  callback: (items: ShowroomStockItem[]) => void,
  onError?: (err: Error) => void
) => {
  const q = query(collection(db, STOCK_PATH), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        id: d.id,
        docId: d.id,
        ...d.data()
      })) as ShowroomStockItem[];
      callback(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, STOCK_PATH);
      } catch (wrappedErr) {
        if (onError && wrappedErr instanceof Error) onError(wrappedErr);
        callback([]);
      }
    }
  );
};

export const createShowroomStockItem = async (
  data: Omit<ShowroomStockItem, 'id' | 'docId' | 'status' | 'createdAt' | 'updatedAt'> & {
    status?: ShowroomStockStatus;
  }
): Promise<string> => {
  try {
    const qty = Math.max(0, Number(data.quantity) || 0);
    const minLevel = Math.max(0, Number(data.minStockLevel) || 2);
    const status = computeStockStatus(qty, minLevel, data.status);
    const clean = sanitizePayload({
      sku: (data.sku || generateShowroomSku(data.category)).trim().toUpperCase().slice(0, 64),
      productId: data.productId?.trim().slice(0, 128) || '',
      productName: data.productName.trim().slice(0, 200),
      category: (data.category || 'Workstations').trim().slice(0, 120),
      floorZone: (data.floorZone || SHOWROOM_FLOOR_ZONES[0]).trim().slice(0, 120),
      dimensions: data.dimensions?.trim().slice(0, 160) || '',
      finishColor: data.finishColor?.trim().slice(0, 120) || '',
      quantity: qty,
      minStockLevel: minLevel,
      unitPrice: Math.max(0, Number(data.unitPrice) || 0),
      costPrice: Math.max(0, Number(data.costPrice) || 0),
      imageData: data.imageData ? data.imageData.slice(0, 350000) : '',
      status,
      notes: data.notes?.trim().slice(0, 1000) || '',
      createdBy: data.createdBy || auth.currentUser?.email || 'staff'
    });
    const docRef = await addDoc(collection(db, STOCK_PATH), {
      ...clean,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, STOCK_PATH);
  }
};

export const upsertShowroomStockItem = async (
  docId: string,
  data: Omit<ShowroomStockItem, 'id' | 'docId' | 'status' | 'createdAt' | 'updatedAt'> & {
    status?: ShowroomStockStatus;
    hasExistingDoc?: boolean;
  }
): Promise<string> => {
  const docPath = `${STOCK_PATH}/${docId}`;
  try {
    const qty = Math.max(0, Number(data.quantity) || 0);
    const minLevel = Math.max(0, Number(data.minStockLevel) || 2);
    const status = computeStockStatus(qty, minLevel, data.status);
    const clean = sanitizePayload({
      sku: (data.sku || generateShowroomSku(data.category)).trim().toUpperCase().slice(0, 64),
      productId: data.productId?.trim().slice(0, 128) || '',
      productName: data.productName.trim().slice(0, 200),
      category: (data.category || 'Ready to Ship').trim().slice(0, 120),
      floorZone: (data.floorZone || SHOWROOM_FLOOR_ZONES[0]).trim().slice(0, 120),
      dimensions: data.dimensions?.trim().slice(0, 160) || '',
      finishColor: data.finishColor?.trim().slice(0, 120) || '',
      quantity: qty,
      minStockLevel: minLevel,
      unitPrice: Math.max(0, Number(data.unitPrice) || 0),
      costPrice: Math.max(0, Number(data.costPrice) || 0),
      imageData: data.imageData ? data.imageData.slice(0, 350000) : '',
      status,
      lastScannedAt: data.lastScannedAt,
      notes: data.notes?.trim().slice(0, 1000) || '',
      createdBy: data.createdBy || auth.currentUser?.email || 'staff'
    });
    await setDoc(
      doc(db, STOCK_PATH, docId),
      {
        ...clean,
        ...(data.hasExistingDoc ? {} : { createdAt: serverTimestamp() }),
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
    return docId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
};

export const updateShowroomStockItem = async (
  docId: string,
  updates: Partial<Omit<ShowroomStockItem, 'id' | 'docId' | 'createdAt'>>
): Promise<void> => {
  const docPath = `${STOCK_PATH}/${docId}`;
  try {
    const clean = sanitizePayload(updates);
    if (typeof clean.sku === 'string') {
      clean.sku = clean.sku.trim().toUpperCase().slice(0, 64);
    }
    if (typeof clean.productName === 'string') {
      clean.productName = clean.productName.trim().slice(0, 200);
    }
    if (typeof clean.imageData === 'string') {
      clean.imageData = clean.imageData.slice(0, 350000);
    }
    await updateDoc(doc(db, STOCK_PATH, docId), {
      ...clean,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
};

export const deleteShowroomStockItem = async (docId: string): Promise<void> => {
  const docPath = `${STOCK_PATH}/${docId}`;
  try {
    await deleteDoc(doc(db, STOCK_PATH, docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
};

// ---------- BILLING OPERATIONS ----------

export const subscribeToShowroomBills = (
  callback: (bills: ShowroomBill[]) => void,
  onError?: (err: Error) => void
) => {
  const q = query(collection(db, BILLS_PATH), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        id: d.id,
        docId: d.id,
        ...d.data()
      })) as ShowroomBill[];
      callback(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, BILLS_PATH);
      } catch (wrappedErr) {
        if (onError && wrappedErr instanceof Error) onError(wrappedErr);
        callback([]);
      }
    }
  );
};

export const createShowroomBill = async (
  data: Omit<ShowroomBill, 'id' | 'docId' | 'createdAt' | 'updatedAt'>
): Promise<string> => {
  try {
    const clean = sanitizePayload({
      billNo: (data.billNo || generateShowroomBillNo()).trim().slice(0, 64),
      billDate: data.billDate.trim().slice(0, 32),
      customerName: data.customerName.trim().slice(0, 150),
      customerMobile: data.customerMobile.trim().slice(0, 40),
      customerCompany: data.customerCompany?.trim().slice(0, 200) || '',
      customerGst: data.customerGst?.trim().toUpperCase().slice(0, 32) || '',
      customerAddress: data.customerAddress?.trim().slice(0, 500) || '',
      items: (data.items || []).slice(0, 100),
      subtotal: Math.max(0, Number(data.subtotal) || 0),
      discountTotal: Math.max(0, Number(data.discountTotal) || 0),
      gstRate: Math.max(0, Number(data.gstRate) || 0),
      gstAmount: Math.max(0, Number(data.gstAmount) || 0),
      grandTotal: Math.max(0, Number(data.grandTotal) || 0),
      paymentMode: data.paymentMode || 'UPI',
      paymentStatus: data.paymentStatus || 'paid',
      paidAmount: Math.max(0, Number(data.paidAmount) || 0),
      notes: data.notes?.trim().slice(0, 1000) || '',
      createdBy: data.createdBy || auth.currentUser?.email || 'staff'
    });
    const docRef = await addDoc(collection(db, BILLS_PATH), {
      ...clean,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, BILLS_PATH);
  }
};

export const updateShowroomBill = async (
  docId: string,
  updates: Partial<Omit<ShowroomBill, 'id' | 'docId' | 'createdAt'>>
): Promise<void> => {
  const docPath = `${BILLS_PATH}/${docId}`;
  try {
    const clean = sanitizePayload(updates);
    await updateDoc(doc(db, BILLS_PATH, docId), {
      ...clean,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
};

export const deleteShowroomBill = async (docId: string): Promise<void> => {
  const docPath = `${BILLS_PATH}/${docId}`;
  try {
    await deleteDoc(doc(db, BILLS_PATH, docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
};

// ---------- SCAN LOG OPERATIONS ----------

export const subscribeToShowroomScans = (
  callback: (scans: ShowroomScanLog[]) => void,
  onError?: (err: Error) => void
) => {
  const q = query(collection(db, SCANS_PATH), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        id: d.id,
        docId: d.id,
        ...d.data()
      })) as ShowroomScanLog[];
      callback(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, SCANS_PATH);
      } catch (wrappedErr) {
        if (onError && wrappedErr instanceof Error) onError(wrappedErr);
        callback([]);
      }
    }
  );
};

export const recordShowroomScan = async (
  data: Omit<ShowroomScanLog, 'id' | 'docId' | 'createdAt'>
): Promise<string> => {
  try {
    const clean = sanitizePayload({
      code: data.code.trim().toUpperCase().slice(0, 128),
      stockItemId: data.stockItemId?.trim().slice(0, 128) || '',
      qrUnitId: data.qrUnitId?.trim().slice(0, 128) || '',
      productName: data.productName.trim().slice(0, 200),
      category: data.category?.trim().slice(0, 120) || '',
      floorZone: data.floorZone?.trim().slice(0, 120) || '',
      action: data.action,
      quantityDelta: Number(data.quantityDelta) || 0,
      previousQty: typeof data.previousQty === 'number' ? data.previousQty : undefined,
      resultingQty: typeof data.resultingQty === 'number' ? data.resultingQty : undefined,
      auditWeek: data.auditWeek?.trim().slice(0, 24) || '',
      scannedBy: (data.scannedBy || auth.currentUser?.email || 'staff').slice(0, 160),
      notes: data.notes?.trim().slice(0, 500) || ''
    });
    const docRef = await addDoc(collection(db, SCANS_PATH), {
      ...clean,
      createdAt: serverTimestamp()
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, SCANS_PATH);
  }
};

export const deleteShowroomScan = async (docId: string): Promise<void> => {
  const docPath = `${SCANS_PATH}/${docId}`;
  try {
    await deleteDoc(doc(db, SCANS_PATH, docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
};

// ---------- SERIALIZED QR UNIT & WEEKLY AUDIT OPERATIONS ----------

const QR_UNITS_PATH = 'showroom_qr_units';

export function getIsoWeekKey(inputDate: Date = new Date()): string {
  const d = new Date(Date.UTC(inputDate.getFullYear(), inputDate.getMonth(), inputDate.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function getWeekDateRangeLabel(weekKey: string): string {
  const match = weekKey.match(/^(\d{4})-W(\d{2})$/);
  if (!match) return weekKey;
  const year = Number(match[1]);
  const week = Number(match[2]);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const week1Mon = new Date(jan4);
  week1Mon.setUTCDate(jan4.getUTCDate() - (jan4Day - 1));
  const start = new Date(week1Mon);
  start.setUTCDate(week1Mon.getUTCDate() + (week - 1) * 7);
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 6);
  const fmt = (dt: Date) =>
    dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });
  return `Week ${week} (${fmt(start)} – ${fmt(end)} ${end.getUTCFullYear()})`;
}

export function getRecentWeekOptions(count: number = 6): Array<{ key: string; label: string }> {
  const options: Array<{ key: string; label: string }> = [];
  const now = new Date();
  for (let i = 0; i < count; i++) {
    const dt = new Date(now);
    dt.setDate(now.getDate() - i * 7);
    const key = getIsoWeekKey(dt);
    if (!options.some((o) => o.key === key)) {
      const prefix = i === 0 ? 'This Week · ' : i === 1 ? 'Last Week · ' : '';
      options.push({ key, label: `${prefix}${getWeekDateRangeLabel(key)}` });
    }
  }
  return options;
}

export function buildUnitQrCode(productSku: string, unitNumber: number): string {
  const cleanSku = (productSku || 'SRK-RTS').trim().toUpperCase();
  return `${cleanSku}-U${String(Math.max(1, unitNumber)).padStart(3, '0')}`;
}

export function buildShowroomQrScanUrl(qrCode: string): string {
  const clean = (qrCode || '').trim().toUpperCase();
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://srkmodular.com';
  return `${origin}/?qr=${encodeURIComponent(clean)}`;
}

export function extractQrCodeFromScan(rawInput: string): string {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return '';
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const parsed = new URL(trimmed);
      const qrParam = parsed.searchParams.get('qr') || parsed.searchParams.get('code');
      if (qrParam) return qrParam.trim().toUpperCase();
    }
  } catch {
    // fall through to query/regex extraction
  }
  const match = trimmed.match(/[?&](?:qr|code)=([^&#]+)/i);
  if (match && match[1]) {
    try {
      return decodeURIComponent(match[1]).trim().toUpperCase();
    } catch {
      return match[1].trim().toUpperCase();
    }
  }
  return trimmed.toUpperCase();
}

export interface ShowroomQrFullDetails {
  unit: ShowroomQrUnit | null;
  stockItem: ShowroomStockItem | null;
  catalogProduct: Product | null;
  unitScans: ShowroomScanLog[];
}

export async function fetchShowroomQrFullDetails(
  rawCode: string
): Promise<ShowroomQrFullDetails> {
  const code = extractQrCodeFromScan(rawCode);
  if (!code) {
    return { unit: null, stockItem: null, catalogProduct: null, unitScans: [] };
  }

  let unit: ShowroomQrUnit | null = null;
  try {
    const unitSnap = await getDocs(
      query(collection(db, QR_UNITS_PATH), where('qrCode', '==', code))
    );
    if (!unitSnap.empty) {
      const d = unitSnap.docs[0];
      unit = { id: d.id, docId: d.id, ...d.data() } as ShowroomQrUnit;
    } else {
      // Fallback: check if user scanned a product SKU directly
      const skuSnap = await getDocs(
        query(collection(db, QR_UNITS_PATH), where('productSku', '==', code))
      );
      if (!skuSnap.empty) {
        const allForSku = skuSnap.docs.map((d) => ({
          id: d.id,
          docId: d.id,
          ...d.data()
        })) as ShowroomQrUnit[];
        const currentWk = getIsoWeekKey();
        unit =
          allForSku.find((u) => u.status === 'available' && u.lastScannedWeek !== currentWk) ||
          allForSku.find((u) => u.status === 'available') ||
          allForSku[0];
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, QR_UNITS_PATH);
  }

  let stockItem: ShowroomStockItem | null = null;
  if (unit?.stockDocId) {
    try {
      const stockDocSnap = await getDoc(doc(db, STOCK_PATH, unit.stockDocId));
      if (stockDocSnap.exists()) {
        stockItem = {
          id: stockDocSnap.id,
          docId: stockDocSnap.id,
          ...stockDocSnap.data()
        } as ShowroomStockItem;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `${STOCK_PATH}/${unit.stockDocId}`);
    }
  }

  if (!stockItem) {
    const lookupSku = unit?.productSku || code.replace(/-U\d+$/i, '');
    try {
      const stockQuerySnap = await getDocs(
        query(collection(db, STOCK_PATH), where('sku', '==', lookupSku))
      );
      if (!stockQuerySnap.empty) {
        const d = stockQuerySnap.docs[0];
        stockItem = { id: d.id, docId: d.id, ...d.data() } as ShowroomStockItem;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, STOCK_PATH);
    }
  }

  let catalogProduct: Product | null = null;
  const resolvedProductId = unit?.productId || stockItem?.productId;
  if (resolvedProductId) {
    try {
      const prodSnap = await getDoc(doc(db, 'products', resolvedProductId));
      if (prodSnap.exists()) {
        catalogProduct = {
          id: prodSnap.id,
          docId: prodSnap.id,
          ...prodSnap.data()
        } as Product;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `products/${resolvedProductId}`);
    }
  }

  let unitScans: ShowroomScanLog[] = [];
  const scanCode = unit?.qrCode || code;
  try {
    const scansSnap = await getDocs(
      query(collection(db, SCANS_PATH), where('code', '==', scanCode))
    );
    unitScans = scansSnap.docs
      .map((d) => ({ id: d.id, docId: d.id, ...d.data() }) as ShowroomScanLog)
      .sort((a, b) => {
        const ta = typeof a.createdAt?.toMillis === 'function' ? a.createdAt.toMillis() : 0;
        const tb = typeof b.createdAt?.toMillis === 'function' ? b.createdAt.toMillis() : 0;
        return tb - ta;
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, SCANS_PATH);
  }

  return { unit, stockItem, catalogProduct, unitScans };
}

export const subscribeToShowroomQrUnits = (
  callback: (units: ShowroomQrUnit[]) => void,
  onError?: (err: Error) => void
) => {
  const q = query(collection(db, QR_UNITS_PATH), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        id: d.id,
        docId: d.id,
        ...d.data()
      })) as ShowroomQrUnit[];
      callback(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, QR_UNITS_PATH);
      } catch (wrappedErr) {
        if (onError && wrappedErr instanceof Error) onError(wrappedErr);
        callback([]);
      }
    }
  );
};

export const createShowroomQrUnit = async (
  data: Omit<ShowroomQrUnit, 'id' | 'docId' | 'createdAt' | 'updatedAt'>
): Promise<string> => {
  try {
    const clean = sanitizePayload({
      qrCode: data.qrCode.trim().toUpperCase().slice(0, 128),
      unitNumber: Math.max(1, Number(data.unitNumber) || 1),
      stockDocId: data.stockDocId.trim().slice(0, 128),
      productId: data.productId?.trim().slice(0, 128) || '',
      productSku: data.productSku.trim().toUpperCase().slice(0, 64),
      productName: data.productName.trim().slice(0, 200),
      category: (data.category || 'Ready to Ship').trim().slice(0, 120),
      floorZone: (data.floorZone || SHOWROOM_FLOOR_ZONES[0]).trim().slice(0, 120),
      unitPrice: Math.max(0, Number(data.unitPrice) || 0),
      imageData: data.imageData ? data.imageData.slice(0, 350000) : '',
      status: data.status || 'available',
      generatedAt: data.generatedAt || new Date().toISOString(),
      generatedBy: (data.generatedBy || auth.currentUser?.email || 'staff').slice(0, 160),
      lastScannedAt: data.lastScannedAt || '',
      lastScannedWeek: data.lastScannedWeek || '',
      lastScannedBy: data.lastScannedBy || '',
      notes: data.notes?.trim().slice(0, 500) || ''
    });
    const docRef = await addDoc(collection(db, QR_UNITS_PATH), {
      ...clean,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, QR_UNITS_PATH);
  }
};

export const updateShowroomQrUnit = async (
  docId: string,
  updates: Partial<Omit<ShowroomQrUnit, 'id' | 'docId' | 'createdAt'>>
): Promise<void> => {
  const docPath = `${QR_UNITS_PATH}/${docId}`;
  try {
    const clean = sanitizePayload(updates);
    await updateDoc(doc(db, QR_UNITS_PATH, docId), {
      ...clean,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
};

export const deleteShowroomQrUnit = async (docId: string): Promise<void> => {
  const docPath = `${QR_UNITS_PATH}/${docId}`;
  try {
    await deleteDoc(doc(db, QR_UNITS_PATH, docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
};

export const generateUnscannedSoldReportPDF = (
  weekKey: string,
  unscannedUnits: ShowroomQrUnit[]
) => {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const weekLabel = getWeekDateRangeLabel(weekKey);
  const totalValue = unscannedUnits.reduce((s, u) => s + (Number(u.unitPrice) || 0), 0);

  doc.setFillColor(248, 250, 252);
  doc.rect(7, 7, 196, 26, 'F');

  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(139, 69, 19);
  doc.text('SRK MODULAR FURNITURE CO.', 105, 16, { align: 'center' });

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text('Weekly Showroom QR Audit — Unscanned Products (Presumed Sold)', 105, 22, {
    align: 'center'
  });
  doc.text(`Audit Period: ${weekLabel}  |  Generated: ${new Date().toLocaleDateString('en-IN')}`, 105, 27.5, {
    align: 'center'
  });

  doc.setFillColor(185, 28, 28);
  doc.roundedRect(12, 36, 186, 8, 1.5, 1.5, 'F');
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  doc.text(
    `UNSCANNED QR UNITS (PRESUMED SOLD): ${unscannedUnits.length} UNITS  |  VALUE: RS. ${totalValue.toLocaleString('en-IN')}`,
    105,
    41.4,
    { align: 'center' }
  );

  const body = unscannedUnits.map((u, idx) => [
    String(idx + 1),
    u.qrCode,
    u.productName,
    `Unit #${u.unitNumber}`,
    u.floorZone,
    u.lastScannedWeek ? `${u.lastScannedWeek}` : 'Never Scanned',
    `Rs. ${Number(u.unitPrice || 0).toLocaleString('en-IN')}`
  ]);

  autoTable(doc, {
    startY: 48,
    head: [['#', 'QR Code', 'Product Name', 'Unit', 'Floor Zone', 'Last Scan', 'Unit Price']],
    body: body.length > 0 ? body : [['-', '-', 'No unscanned units for this week', '-', '-', '-', '-']],
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold', fontSize: 8 },
    styles: { fontSize: 8, cellPadding: 2.8 },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 38 },
      2: { cellWidth: 52 },
      3: { cellWidth: 16, halign: 'center' },
      4: { cellWidth: 28 },
      5: { cellWidth: 20, halign: 'center' },
      6: { cellWidth: 22, halign: 'right' }
    }
  });

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.4);
  doc.rect(5, 5, 200, 287);

  const fileName = `Showroom-Unscanned-Sold-${weekKey}.pdf`;
  try {
    const blob = doc.output('blob');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      if (document.body.contains(a)) document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 2000);
  } catch {
    doc.save(fileName);
  }
};

// ---------- SHOWROOM INVOICE PDF ----------

export const generateShowroomBillPDF = (bill: ShowroomBill) => {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFillColor(248, 250, 252);
  doc.rect(7, 7, 196, 28, 'F');

  doc.setFontSize(17);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(139, 69, 19);
  doc.text('SRK MODULAR FURNITURE CO.', 105, 16, { align: 'center' });

  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text(
    '7 Km, Behind Halt Restaurant, Agra Road, Jaipur, Rajasthan - 302031, India',
    105,
    21.5,
    { align: 'center' }
  );
  doc.text(
    'Mobile: +91-7878590209  |  Email: Sales@srkmodular.com  |  GSTIN: 08AAIPM7265R1ZR',
    105,
    26.5,
    { align: 'center' }
  );

  doc.setFillColor(15, 23, 42);
  doc.roundedRect(12, 38, 186, 8.5, 1.5, 1.5, 'F');
  doc.setFontSize(10.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  doc.text('SHOWROOM TAX INVOICE / BILL', 105, 43.7, { align: 'center' });

  // Customer & Invoice details
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('Billed To:', 14, 54);
  doc.setFont('helvetica', 'normal');
  let leftY = 59;
  doc.text(bill.customerName || 'Walk-in Customer', 14, leftY);
  leftY += 4.5;
  if (bill.customerCompany) {
    doc.text(bill.customerCompany, 14, leftY);
    leftY += 4.5;
  }
  if (bill.customerMobile) {
    doc.text(`Mobile: ${bill.customerMobile}`, 14, leftY);
    leftY += 4.5;
  }
  if (bill.customerGst) {
    doc.text(`GSTIN: ${bill.customerGst}`, 14, leftY);
    leftY += 4.5;
  }
  if (bill.customerAddress) {
    const addrLines = doc.splitTextToSize(bill.customerAddress, 88);
    doc.text(addrLines, 14, leftY);
    leftY += addrLines.length * 4.5;
  }

  doc.setFont('helvetica', 'bold');
  doc.text(`Invoice No: ${bill.billNo}`, 196, 54, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.text(`Date: ${bill.billDate}`, 196, 59, { align: 'right' });
  doc.text(`Payment Mode: ${bill.paymentMode}`, 196, 63.5, { align: 'right' });
  doc.text(`Status: ${bill.paymentStatus.toUpperCase()}`, 196, 68, { align: 'right' });

  const startY = Math.max(76, leftY + 4);
  const body = bill.items.map((item, idx) => [
    String(idx + 1),
    item.sku || '-',
    `${item.productName}${item.category ? `\n(${item.category})` : ''}`,
    String(item.quantity),
    item.unitPrice.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    item.discountPct > 0 ? `${item.discountPct}%` : '-',
    item.lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  ]);

  autoTable(doc, {
    startY,
    head: [['#', 'SKU', 'Product', 'Qty', 'Rate (INR)', 'Disc', 'Amount (INR)']],
    body,
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
    styles: { fontSize: 8.5, cellPadding: 3 },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 28 },
      2: { cellWidth: 62 },
      3: { cellWidth: 14, halign: 'center' },
      4: { cellWidth: 26, halign: 'right' },
      5: { cellWidth: 16, halign: 'center' },
      6: { cellWidth: 30, halign: 'right' }
    }
  });

  const finalY = ((doc as any).lastAutoTable?.finalY || startY + 30) + 8;
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(126, finalY, 72, 34, 1.5, 1.5, 'F');

  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(51, 65, 85);
  doc.text('Subtotal:', 131, finalY + 7);
  doc.text(
    `Rs. ${bill.subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    194,
    finalY + 7,
    { align: 'right' }
  );

  doc.text(`GST (${bill.gstRate}%):`, 131, finalY + 13.5);
  doc.text(
    `Rs. ${bill.gstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    194,
    finalY + 13.5,
    { align: 'right' }
  );

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text('Grand Total:', 131, finalY + 21);
  doc.text(
    `Rs. ${bill.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    194,
    finalY + 21,
    { align: 'right' }
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('Amount Paid:', 131, finalY + 28.5);
  doc.text(
    `Rs. ${bill.paidAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    194,
    finalY + 28.5,
    { align: 'right' }
  );

  if (bill.notes) {
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Notes:', 14, finalY + 7);
    const noteLines = doc.splitTextToSize(bill.notes, 104);
    doc.text(noteLines, 14, finalY + 12);
  }

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.4);
  doc.rect(5, 5, 200, 287);

  const fileName = `Showroom-Bill-${bill.billNo}.pdf`;
  try {
    const blob = doc.output('blob');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      if (document.body.contains(a)) document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 2000);
  } catch {
    doc.save(fileName);
  }
};
