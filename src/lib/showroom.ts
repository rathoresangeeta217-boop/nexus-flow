import {
  collection,
  getDoc,
  limit,
  onSnapshot,
  query,
  setDoc,
  deleteDoc,
  doc
} from 'firebase/firestore';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import JSZip from 'jszip';
import { db, auth } from './firebase';
import { Product, parsePriceNumber, getCatalogProductsSnapshot, isLikelyValidImageSrc } from './products';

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

export interface ShowroomFootfallEntry {
  id: string;
  docId?: string;
  date: string; // YYYY-MM-DD
  walkIns: number;
  enquiries: number;
  conversions: number;
  notes?: string;
  updatedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type FootfallVisitOutcome = 'walk_in' | 'enquiry' | 'quotation' | 'converted';

export interface FootfallInterestedProduct {
  productId: string;
  productName: string;
  sku?: string;
  price?: number;
}

export interface ShowroomFootfallVisit {
  id: string;
  docId?: string;
  date: string; // YYYY-MM-DD
  visitTime?: string;
  customerName: string;
  customerPhone?: string;
  customerCompany?: string;
  visitorCount: number;
  interestedCategory?: string;
  interestedProducts?: FootfallInterestedProduct[];
  outcome: FootfallVisitOutcome;
  attendedBy?: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type ShowroomMovementType = 'arrival' | 'dispatch';

export interface ShowroomMovementEntry {
  id: string;
  docId?: string;
  type: ShowroomMovementType;
  date: string; // YYYY-MM-DD
  productName: string;
  sku?: string;
  category?: string;
  quantity: number;
  partyOrSource?: string;
  referenceNo?: string;
  notes?: string;
  loggedBy?: string;
  createdAt?: string;
}

export interface ShowroomWeeklyStockingStatus {
  weekKey: string;
  status: 'done' | 'pending';
  completedAt?: string;
  completedBy?: string;
  notes?: string;
  updatedAt?: string;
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
  'GR-1',
  'GR-2',
  'GR-3',
  'UF-1',
  'UF-2',
  'UF-3',
  'Floor Display — Zone A',
  'Executive Bay',
  'Chair Gallery',
  'Workstation Studio',
  'Storage & Filing Zone',
  'Showroom Godown',
  'Dispatch Bay'
] as const;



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

// ---------- SERVER-BACKED + LOCAL CACHE REACTIVE SHOWROOM STORE ----------
// Persists via Express /api/showroom/* (shared across desktop & mobile phone QR scans)
// with instant browser localStorage fallback — zero Firestore daily quota usage.

const LOCAL_STORE_KEY = 'srk_showroom_store_v1';

interface LocalShowroomState {
  stock: ShowroomStockItem[];
  qrUnits: ShowroomQrUnit[];
  scans: ShowroomScanLog[];
  bills: ShowroomBill[];
  footfall: ShowroomFootfallEntry[];
  footfallVisits: ShowroomFootfallVisit[];
  movements: ShowroomMovementEntry[];
  weeklyStockingStatus: Record<string, ShowroomWeeklyStockingStatus>;
}

type ShowroomListeners = {
  stock: Set<(items: ShowroomStockItem[]) => void>;
  qrUnits: Set<(units: ShowroomQrUnit[]) => void>;
  scans: Set<(scans: ShowroomScanLog[]) => void>;
  bills: Set<(bills: ShowroomBill[]) => void>;
  footfall: Set<(entries: ShowroomFootfallEntry[]) => void>;
  footfallVisits: Set<(visits: ShowroomFootfallVisit[]) => void>;
  movements: Set<(entries: ShowroomMovementEntry[]) => void>;
  weeklyStockingStatus: Set<(map: Record<string, ShowroomWeeklyStockingStatus>) => void>;
};

const listeners: ShowroomListeners = {
  stock: new Set(),
  qrUnits: new Set(),
  scans: new Set(),
  bills: new Set(),
  footfall: new Set(),
  footfallVisits: new Set(),
  movements: new Set(),
  weeklyStockingStatus: new Set()
};

function readLocalCache(): LocalShowroomState {
  if (typeof window === 'undefined') {
    return {
      stock: [],
      qrUnits: [],
      scans: [],
      bills: [],
      footfall: [],
      footfallVisits: [],
      movements: [],
      weeklyStockingStatus: {}
    };
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_STORE_KEY);
    if (!raw) {
      return {
        stock: [],
        qrUnits: [],
        scans: [],
        bills: [],
        footfall: [],
        footfallVisits: [],
        movements: [],
        weeklyStockingStatus: {}
      };
    }
    const parsed = JSON.parse(raw);
    return {
      stock: Array.isArray(parsed.stock) ? parsed.stock : [],
      qrUnits: Array.isArray(parsed.qrUnits) ? parsed.qrUnits : [],
      scans: Array.isArray(parsed.scans) ? parsed.scans : [],
      bills: Array.isArray(parsed.bills) ? parsed.bills : [],
      footfall: Array.isArray(parsed.footfall) ? parsed.footfall : [],
      footfallVisits: Array.isArray(parsed.footfallVisits) ? parsed.footfallVisits : [],
      movements: Array.isArray(parsed.movements) ? parsed.movements : [],
      weeklyStockingStatus:
        parsed.weeklyStockingStatus && typeof parsed.weeklyStockingStatus === 'object'
          ? parsed.weeklyStockingStatus
          : {}
    };
  } catch {
    return {
      stock: [],
      qrUnits: [],
      scans: [],
      bills: [],
      footfall: [],
      footfallVisits: [],
      movements: [],
      weeklyStockingStatus: {}
    };
  }
}

function writeLocalCache(state: LocalShowroomState): void {
  if (typeof window === 'undefined') return;
  try {
    // Strip heavy base64 images from localStorage fallback if quota is tight
    window.localStorage.setItem(LOCAL_STORE_KEY, JSON.stringify(state));
  } catch {
    try {
      const compact: LocalShowroomState = {
        ...state,
        stock: state.stock.map((s) => ({
          ...s,
          imageData: s.imageData && s.imageData.length > 40000 ? '' : s.imageData
        })),
        qrUnits: state.qrUnits.map((u) => ({
          ...u,
          imageData: u.imageData && u.imageData.length > 40000 ? '' : u.imageData
        }))
      };
      window.localStorage.setItem(LOCAL_STORE_KEY, JSON.stringify(compact));
    } catch {
      // Ignore storage quota error
    }
  }
}

let storeState: LocalShowroomState = readLocalCache();
let syncTimer: ReturnType<typeof setInterval> | null = null;
let inflightSync: Promise<void> | null = null;
let apiServerUnavailable = false;
let firestoreQuotaCooldownUntil = 0;
let footfallFirestoreUnsub: (() => void) | null = null;
let footfallVisitsFirestoreUnsub: (() => void) | null = null;
let footfallSyncedFromFirestore = false;
let footfallVisitsSyncedFromFirestore = false;

function isFirestoreInCooldown(): boolean {
  return Date.now() < firestoreQuotaCooldownUntil;
}

function handleFirestoreSyncError(err: any) {
  const msg = String(err?.message || err?.code || '').toLowerCase();
  if (
    msg.includes('resource-exhausted') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('429')
  ) {
    firestoreQuotaCooldownUntil = Date.now() + 5 * 60 * 1000;
  }
}

function mirrorDocToFirestore(collectionName: string, docId: string, data: Record<string, any>) {
  if (!docId || isFirestoreInCooldown()) return;
  const payload = sanitizePayload({ ...data });
  if (typeof payload.imageData === 'string' && payload.imageData.length > 200000) {
    payload.imageData = '';
  }
  void setDoc(doc(db, collectionName, docId), payload, { merge: true }).catch((err) => {
    handleFirestoreSyncError(err);
  });
}

async function mirrorDocToFirestoreAsync(
  collectionName: string,
  docId: string,
  data: Record<string, any>
): Promise<void> {
  if (!docId || isFirestoreInCooldown()) return;
  const payload = sanitizePayload({ ...data });
  if (typeof payload.imageData === 'string' && payload.imageData.length > 200000) {
    payload.imageData = '';
  }
  try {
    await setDoc(doc(db, collectionName, docId), payload, { merge: true });
  } catch (err) {
    handleFirestoreSyncError(err);
  }
}

function deleteDocFromFirestore(collectionName: string, docId: string) {
  if (!docId || isFirestoreInCooldown()) return;
  void deleteDoc(doc(db, collectionName, docId)).catch((err) => {
    handleFirestoreSyncError(err);
  });
}

async function deleteDocFromFirestoreAsync(collectionName: string, docId: string): Promise<void> {
  if (!docId || isFirestoreInCooldown()) return;
  try {
    await deleteDoc(doc(db, collectionName, docId));
  } catch (err) {
    handleFirestoreSyncError(err);
  }
}

function sortFootfallEntries(entries: ShowroomFootfallEntry[]): ShowroomFootfallEntry[] {
  return entries
    .slice()
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}

function sortFootfallVisits(visits: ShowroomFootfallVisit[]): ShowroomFootfallVisit[] {
  return visits.slice().sort((a, b) => {
    const cmp = String(b.date || '').localeCompare(String(a.date || ''));
    if (cmp !== 0) return cmp;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
}

function ensureFootfallFirestoreSync(): void {
  if (typeof window === 'undefined' || footfallFirestoreUnsub || isFirestoreInCooldown()) return;
  try {
    const q = query(collection(db, 'showroom_footfall'), limit(400));
    footfallFirestoreUnsub = onSnapshot(
      q,
      (snapshot) => {
        if (snapshot.empty && snapshot.metadata.fromCache) return;
        const docs: ShowroomFootfallEntry[] = snapshot.docs.map((d) => {
          const raw = (d.data() || {}) as Record<string, any>;
          return {
            id: String(raw.id || d.id),
            docId: d.id,
            date: String(raw.date || '').slice(0, 10),
            walkIns: Math.max(0, Number(raw.walkIns) || 0),
            enquiries: Math.max(0, Number(raw.enquiries) || 0),
            conversions: Math.max(0, Number(raw.conversions) || 0),
            notes: typeof raw.notes === 'string' ? raw.notes : '',
            updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : '',
            createdAt: raw.createdAt || '',
            updatedAt: raw.updatedAt || ''
          };
        });
        footfallSyncedFromFirestore = true;
        storeState.footfall = sortFootfallEntries(docs);
        writeLocalCache(storeState);
        notifyChannel('footfall');
      },
      (err) => {
        handleFirestoreSyncError(err);
        if (footfallFirestoreUnsub) {
          footfallFirestoreUnsub();
          footfallFirestoreUnsub = null;
        }
      }
    );
  } catch (err) {
    handleFirestoreSyncError(err);
  }
}

function stopFootfallFirestoreSyncIfIdle(): void {
  if (listeners.footfall.size === 0 && footfallFirestoreUnsub) {
    footfallFirestoreUnsub();
    footfallFirestoreUnsub = null;
  }
}

function ensureFootfallVisitsFirestoreSync(): void {
  if (typeof window === 'undefined' || footfallVisitsFirestoreUnsub || isFirestoreInCooldown()) return;
  try {
    const q = query(collection(db, 'showroom_footfall_visits'), limit(1000));
    footfallVisitsFirestoreUnsub = onSnapshot(
      q,
      (snapshot) => {
        if (snapshot.empty && snapshot.metadata.fromCache) return;
        const docs: ShowroomFootfallVisit[] = snapshot.docs.map((d) => {
          const raw = (d.data() || {}) as Record<string, any>;
          return {
            id: String(raw.id || d.id),
            docId: d.id,
            date: String(raw.date || '').slice(0, 10),
            visitTime: typeof raw.visitTime === 'string' ? raw.visitTime : '',
            customerName: String(raw.customerName || 'Walk-in Customer'),
            customerPhone: typeof raw.customerPhone === 'string' ? raw.customerPhone : '',
            customerCompany: typeof raw.customerCompany === 'string' ? raw.customerCompany : '',
            visitorCount: Math.max(1, Number(raw.visitorCount) || 1),
            interestedCategory:
              typeof raw.interestedCategory === 'string' && raw.interestedCategory.trim()
                ? raw.interestedCategory
                : 'General Visit',
            interestedProducts: Array.isArray(raw.interestedProducts)
              ? raw.interestedProducts
                  .filter((p: any) => p && typeof p.productName === 'string' && p.productName.trim())
                  .map((p: any) => ({
                    productId: String(p.productId || '').slice(0, 128),
                    productName: String(p.productName || '').trim().slice(0, 200),
                    sku: typeof p.sku === 'string' ? p.sku.trim().slice(0, 64) : '',
                    price: Number.isFinite(Number(p.price)) ? Math.max(0, Number(p.price)) : 0
                  }))
              : [],
            outcome: (raw.outcome || 'walk_in') as FootfallVisitOutcome,
            attendedBy: typeof raw.attendedBy === 'string' ? raw.attendedBy : '',
            notes: typeof raw.notes === 'string' ? raw.notes : '',
            createdAt: raw.createdAt || '',
            updatedAt: raw.updatedAt || ''
          };
        });
        footfallVisitsSyncedFromFirestore = true;
        storeState.footfallVisits = sortFootfallVisits(docs);
        writeLocalCache(storeState);
        notifyChannel('footfallVisits');
      },
      (err) => {
        handleFirestoreSyncError(err);
        if (footfallVisitsFirestoreUnsub) {
          footfallVisitsFirestoreUnsub();
          footfallVisitsFirestoreUnsub = null;
        }
      }
    );
  } catch (err) {
    handleFirestoreSyncError(err);
  }
}

function stopFootfallVisitsFirestoreSyncIfIdle(): void {
  if (listeners.footfallVisits.size === 0 && footfallVisitsFirestoreUnsub) {
    footfallVisitsFirestoreUnsub();
    footfallVisitsFirestoreUnsub = null;
  }
}

function notifyAll() {
  listeners.stock.forEach((cb) => cb([...storeState.stock]));
  listeners.qrUnits.forEach((cb) => cb([...storeState.qrUnits]));
  listeners.scans.forEach((cb) => cb([...storeState.scans]));
  listeners.bills.forEach((cb) => cb([...storeState.bills]));
  listeners.footfall.forEach((cb) => cb([...storeState.footfall]));
  listeners.footfallVisits.forEach((cb) => cb([...storeState.footfallVisits]));
  listeners.movements.forEach((cb) => cb([...storeState.movements]));
  listeners.weeklyStockingStatus.forEach((cb) => cb({ ...storeState.weeklyStockingStatus }));
}

function notifyChannel<K extends keyof ShowroomListeners>(channel: K) {
  if (channel === 'stock') listeners.stock.forEach((cb) => cb([...storeState.stock]));
  else if (channel === 'qrUnits') listeners.qrUnits.forEach((cb) => cb([...storeState.qrUnits]));
  else if (channel === 'scans') listeners.scans.forEach((cb) => cb([...storeState.scans]));
  else if (channel === 'bills') listeners.bills.forEach((cb) => cb([...storeState.bills]));
  else if (channel === 'footfall') listeners.footfall.forEach((cb) => cb([...storeState.footfall]));
  else if (channel === 'footfallVisits')
    listeners.footfallVisits.forEach((cb) => cb([...storeState.footfallVisits]));
  else if (channel === 'movements')
    listeners.movements.forEach((cb) => cb([...storeState.movements]));
  else if (channel === 'weeklyStockingStatus')
    listeners.weeklyStockingStatus.forEach((cb) => cb({ ...storeState.weeklyStockingStatus }));
}

function hasAnyListener(): boolean {
  return (
    listeners.stock.size > 0 ||
    listeners.qrUnits.size > 0 ||
    listeners.scans.size > 0 ||
    listeners.bills.size > 0 ||
    listeners.footfall.size > 0 ||
    listeners.footfallVisits.size > 0 ||
    listeners.movements.size > 0 ||
    listeners.weeklyStockingStatus.size > 0
  );
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const token = await auth.currentUser?.getIdToken?.();
    if (token) headers['Authorization'] = `Bearer ${token}`;
  } catch {
    // Allow unauthenticated phone QR scan requests
  }
  return headers;
}

async function showroomApiFetch<T>(
  endpoint: string,
  options?: { method?: string; body?: any }
): Promise<T> {
  if (apiServerUnavailable) {
    throw new Error('Showroom server API unavailable');
  }
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/showroom${endpoint}`, {
    method: options?.method || 'GET',
    headers,
    ...(options?.body !== undefined ? { body: JSON.stringify(options.body) } : {})
  });
  if (!res.ok) {
    let msg = `Showroom API error (${res.status})`;
    let hasJsonApiError = false;
    try {
      const data = await res.json();
      if (data?.error) {
        msg = data.error;
        hasJsonApiError = true;
      }
    } catch {
      // ignore json parse failure
    }
    if (
      res.status === 405 ||
      (res.status === 404 && (endpoint === '/state' || !hasJsonApiError))
    ) {
      apiServerUnavailable = true;
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

function mergeById<T extends { id?: string; docId?: string }>(
  serverList: T[],
  localList: T[]
): T[] {
  const map = new Map<string, T>();
  for (const item of localList) {
    const k = item.docId || item.id;
    if (k) map.set(k, item);
  }
  for (const item of serverList) {
    const k = item.docId || item.id;
    if (k) map.set(k, item);
  }
  return Array.from(map.values());
}

export async function syncShowroomFromServer(): Promise<void> {
  if (inflightSync) return inflightSync;
  inflightSync = (async () => {
    try {
      const serverData = await showroomApiFetch<LocalShowroomState>('/state');
      storeState = {
        stock: Array.isArray(serverData.stock)
          ? serverData.stock.length > 0
            ? serverData.stock
            : storeState.stock
          : storeState.stock,
        qrUnits: Array.isArray(serverData.qrUnits)
          ? serverData.qrUnits.length > 0
            ? serverData.qrUnits
            : storeState.qrUnits
          : storeState.qrUnits,
        scans: Array.isArray(serverData.scans)
          ? serverData.scans.length > 0
            ? serverData.scans
            : storeState.scans
          : storeState.scans,
        bills: Array.isArray(serverData.bills)
          ? serverData.bills.length > 0
            ? serverData.bills
            : storeState.bills
          : storeState.bills,
        footfall: footfallSyncedFromFirestore
          ? storeState.footfall
          : Array.isArray(serverData.footfall) && serverData.footfall.length > 0
          ? mergeById(serverData.footfall, storeState.footfall)
          : storeState.footfall,
        footfallVisits: footfallVisitsSyncedFromFirestore
          ? storeState.footfallVisits
          : Array.isArray(serverData.footfallVisits) && serverData.footfallVisits.length > 0
          ? mergeById(serverData.footfallVisits, storeState.footfallVisits)
          : storeState.footfallVisits,
        movements: Array.isArray(serverData.movements)
          ? serverData.movements.length > 0
            ? serverData.movements
            : storeState.movements
          : storeState.movements,
        weeklyStockingStatus:
          serverData.weeklyStockingStatus &&
          typeof serverData.weeklyStockingStatus === 'object' &&
          Object.keys(serverData.weeklyStockingStatus).length > 0
            ? { ...storeState.weeklyStockingStatus, ...serverData.weeklyStockingStatus }
            : storeState.weeklyStockingStatus
      };
      writeLocalCache(storeState);
      notifyAll();
    } catch {
      // Static deployments without Express server use shared Firestore listeners for walk-ins
    } finally {
      if (listeners.footfall.size > 0 && !footfallFirestoreUnsub) {
        ensureFootfallFirestoreSync();
      }
      if (listeners.footfallVisits.size > 0 && !footfallVisitsFirestoreUnsub) {
        ensureFootfallVisitsFirestoreSync();
      }
      inflightSync = null;
    }
  })();
  return inflightSync;
}

function ensurePollingStarted() {
  void syncShowroomFromServer();
  if (!syncTimer && typeof window !== 'undefined') {
    syncTimer = setInterval(() => {
      if (hasAnyListener()) {
        void syncShowroomFromServer();
      }
    }, 12000);
  }
}

function stopPollingIfIdle() {
  if (!hasAnyListener() && syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
}

function makeClientFallbackId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

// ---------- STOCK OPERATIONS ----------

export const subscribeToShowroomStock = (
  callback: (items: ShowroomStockItem[]) => void,
  _onError?: (err: Error) => void
) => {
  listeners.stock.add(callback);
  callback([...storeState.stock]);
  ensurePollingStarted();
  return () => {
    listeners.stock.delete(callback);
    stopPollingIfIdle();
  };
};

export const createShowroomStockItem = async (
  data: Omit<ShowroomStockItem, 'id' | 'docId' | 'status' | 'createdAt' | 'updatedAt'> & {
    status?: ShowroomStockStatus;
  }
): Promise<string> => {
  const qty = Math.max(0, Number(data.quantity) || 0);
  const minLevel = Math.max(0, Number(data.minStockLevel) || 2);
  const status = computeStockStatus(qty, minLevel, data.status);
  const payload = sanitizePayload({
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
    imageData: sanitizeShowroomImageData(data.imageData),
    status,
    notes: data.notes?.trim().slice(0, 1000) || '',
    createdBy: data.createdBy || auth.currentUser?.email || 'staff'
  });

  try {
    const res = await showroomApiFetch<{ id: string; item: ShowroomStockItem }>('/stock', {
      method: 'POST',
      body: payload
    });
    storeState.stock = mergeById([res.item], storeState.stock);
    writeLocalCache(storeState);
    notifyChannel('stock');
    return res.id;
  } catch {
    const localId = makeClientFallbackId('stk');
    const nowIso = new Date().toISOString();
    const localItem: ShowroomStockItem = {
      id: localId,
      docId: localId,
      ...(payload as any),
      createdAt: nowIso,
      updatedAt: nowIso
    };
    storeState.stock = [localItem, ...storeState.stock];
    writeLocalCache(storeState);
    notifyChannel('stock');
    mirrorDocToFirestore('showroom_stock', localId, localItem);
    return localId;
  }
};

export const upsertShowroomStockItem = async (
  docId: string,
  data: Omit<ShowroomStockItem, 'id' | 'docId' | 'status' | 'createdAt' | 'updatedAt'> & {
    status?: ShowroomStockStatus;
    hasExistingDoc?: boolean;
  }
): Promise<string> => {
  const safeDocId = (docId || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128) || makeClientFallbackId('stk');
  const qty = Math.max(0, Number(data.quantity) || 0);
  const minLevel = Math.max(0, Number(data.minStockLevel) || 2);
  const status = computeStockStatus(qty, minLevel, data.status);
  const payload = sanitizePayload({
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
    imageData: sanitizeShowroomImageData(data.imageData),
    status,
    lastScannedAt: data.lastScannedAt || '',
    notes: data.notes?.trim().slice(0, 1000) || '',
    createdBy: data.createdBy || auth.currentUser?.email || 'staff'
  });

  try {
    const res = await showroomApiFetch<{ id: string; item: ShowroomStockItem }>(
      `/stock/${encodeURIComponent(safeDocId)}`,
      {
        method: 'PUT',
        body: payload
      }
    );
    storeState.stock = mergeById([res.item], storeState.stock);
    writeLocalCache(storeState);
    notifyChannel('stock');
    return res.id;
  } catch {
    const nowIso = new Date().toISOString();
    const localItem: ShowroomStockItem = {
      id: safeDocId,
      docId: safeDocId,
      ...(payload as any),
      createdAt: nowIso,
      updatedAt: nowIso
    };
    storeState.stock = mergeById([localItem], storeState.stock);
    writeLocalCache(storeState);
    notifyChannel('stock');
    mirrorDocToFirestore('showroom_stock', safeDocId, localItem);
    return safeDocId;
  }
};

export const updateShowroomStockItem = async (
  docId: string,
  updates: Partial<Omit<ShowroomStockItem, 'id' | 'docId' | 'createdAt'>>
): Promise<void> => {
  const safeDocId = (docId || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  const clean = sanitizePayload(updates);
  if (typeof clean.sku === 'string') clean.sku = clean.sku.trim().toUpperCase().slice(0, 64);
  if (typeof clean.productName === 'string') clean.productName = clean.productName.trim().slice(0, 200);
  if (typeof clean.imageData === 'string') clean.imageData = sanitizeShowroomImageData(clean.imageData);

  try {
    const res = await showroomApiFetch<{ id: string; item: ShowroomStockItem }>(
      `/stock/${encodeURIComponent(safeDocId)}`,
      {
        method: 'PATCH',
        body: clean
      }
    );
    storeState.stock = mergeById([res.item], storeState.stock);
  } catch {
    const nowIso = new Date().toISOString();
    storeState.stock = storeState.stock.map((s) =>
      (s.docId || s.id) === safeDocId
        ? { ...s, ...clean, updatedAt: nowIso }
        : s
    );
    mirrorDocToFirestore('showroom_stock', safeDocId, { ...clean, updatedAt: nowIso });
  }
  writeLocalCache(storeState);
  notifyChannel('stock');
};

export const deleteShowroomStockItem = async (docId: string): Promise<void> => {
  const safeDocId = (docId || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  try {
    await showroomApiFetch(`/stock/${encodeURIComponent(safeDocId)}`, { method: 'DELETE' });
  } catch {
    deleteDocFromFirestore('showroom_stock', safeDocId);
  }
  storeState.stock = storeState.stock.filter((s) => (s.docId || s.id) !== safeDocId);
  writeLocalCache(storeState);
  notifyChannel('stock');
};

// ---------- BILLING OPERATIONS ----------

export const subscribeToShowroomBills = (
  callback: (bills: ShowroomBill[]) => void,
  _onError?: (err: Error) => void
) => {
  listeners.bills.add(callback);
  callback([...storeState.bills]);
  ensurePollingStarted();
  return () => {
    listeners.bills.delete(callback);
    stopPollingIfIdle();
  };
};

export const createShowroomBill = async (
  data: Omit<ShowroomBill, 'id' | 'docId' | 'createdAt' | 'updatedAt'>
): Promise<string> => {
  const payload = sanitizePayload({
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

  try {
    const res = await showroomApiFetch<{ id: string; bill: ShowroomBill }>('/bills', {
      method: 'POST',
      body: payload
    });
    storeState.bills = [res.bill, ...storeState.bills.filter((b) => (b.docId || b.id) !== res.id)];
    writeLocalCache(storeState);
    notifyChannel('bills');
    return res.id;
  } catch {
    const localId = makeClientFallbackId('bil');
    const nowIso = new Date().toISOString();
    const localBill: ShowroomBill = {
      id: localId,
      docId: localId,
      ...(payload as any),
      createdAt: nowIso,
      updatedAt: nowIso
    };
    storeState.bills = [localBill, ...storeState.bills];
    writeLocalCache(storeState);
    notifyChannel('bills');
    mirrorDocToFirestore('showroom_bills', localId, localBill);
    return localId;
  }
};

export const updateShowroomBill = async (
  docId: string,
  updates: Partial<Omit<ShowroomBill, 'id' | 'docId' | 'createdAt'>>
): Promise<void> => {
  const safeDocId = (docId || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  const clean = sanitizePayload(updates);
  try {
    const res = await showroomApiFetch<{ id: string; bill: ShowroomBill }>(
      `/bills/${encodeURIComponent(safeDocId)}`,
      { method: 'PATCH', body: clean }
    );
    storeState.bills = mergeById([res.bill], storeState.bills);
  } catch {
    const nowIso = new Date().toISOString();
    storeState.bills = storeState.bills.map((b) =>
      (b.docId || b.id) === safeDocId
        ? { ...b, ...clean, updatedAt: nowIso }
        : b
    );
    mirrorDocToFirestore('showroom_bills', safeDocId, { ...clean, updatedAt: nowIso });
  }
  writeLocalCache(storeState);
  notifyChannel('bills');
};

export const deleteShowroomBill = async (docId: string): Promise<void> => {
  const safeDocId = (docId || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  try {
    await showroomApiFetch(`/bills/${encodeURIComponent(safeDocId)}`, { method: 'DELETE' });
  } catch {
    deleteDocFromFirestore('showroom_bills', safeDocId);
  }
  storeState.bills = storeState.bills.filter((b) => (b.docId || b.id) !== safeDocId);
  writeLocalCache(storeState);
  notifyChannel('bills');
};

// ---------- SCAN LOG OPERATIONS ----------

export const subscribeToShowroomScans = (
  callback: (scans: ShowroomScanLog[]) => void,
  _onError?: (err: Error) => void
) => {
  listeners.scans.add(callback);
  callback([...storeState.scans]);
  ensurePollingStarted();
  return () => {
    listeners.scans.delete(callback);
    stopPollingIfIdle();
  };
};

export const recordShowroomScan = async (
  data: Omit<ShowroomScanLog, 'id' | 'docId' | 'createdAt'>
): Promise<string> => {
  const payload = sanitizePayload({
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

  try {
    const res = await showroomApiFetch<{ id: string; scan: ShowroomScanLog }>('/scans', {
      method: 'POST',
      body: payload
    });
    storeState.scans = [res.scan, ...storeState.scans.filter((s) => (s.docId || s.id) !== res.id)];
    writeLocalCache(storeState);
    notifyChannel('scans');
    return res.id;
  } catch {
    const localId = makeClientFallbackId('scn');
    const localScan: ShowroomScanLog = {
      id: localId,
      docId: localId,
      ...(payload as any),
      createdAt: new Date().toISOString()
    };
    storeState.scans = [localScan, ...storeState.scans];
    writeLocalCache(storeState);
    notifyChannel('scans');
    mirrorDocToFirestore('showroom_scans', localId, localScan);
    return localId;
  }
};

export const deleteShowroomScan = async (docId: string): Promise<void> => {
  const safeDocId = (docId || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  try {
    await showroomApiFetch(`/scans/${encodeURIComponent(safeDocId)}`, { method: 'DELETE' });
  } catch {
    deleteDocFromFirestore('showroom_scans', safeDocId);
  }
  storeState.scans = storeState.scans.filter((s) => (s.docId || s.id) !== safeDocId);
  writeLocalCache(storeState);
  notifyChannel('scans');
};

// ---------- SERIALIZED QR UNIT & WEEKLY AUDIT OPERATIONS ----------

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

export interface QrUrlMetadata {
  productId?: string;
  productName?: string;
  category?: string;
  floorZone?: string;
  unitPrice?: number;
}

export interface ParsedUnitQr {
  qrCode: string;
  baseSku: string;
  unitNumber: number;
  hasUnitSuffix: boolean;
  productIdSuffix?: string;
}

export function buildUnitQrCode(productSku: string, unitNumber: number): string {
  const cleanSku = (productSku || 'SRK-RTS').trim().toUpperCase();
  return `${cleanSku}-U${String(Math.max(1, unitNumber)).padStart(3, '0')}`;
}

export function parseUnitQrCode(rawInput: string): ParsedUnitQr | null {
  const code = extractQrCodeFromScan(rawInput);
  if (!code) return null;
  const unitMatch = code.match(/^(.*)-U(\d+)$/i);
  const hasUnitSuffix = Boolean(unitMatch);
  const baseSku = (unitMatch ? unitMatch[1] : code).trim().toUpperCase();
  const unitNumber = unitMatch ? Math.max(1, Number(unitMatch[2]) || 1) : 1;
  const rtsMatch = baseSku.match(/^SRK-RTS-([A-Z0-9]{4,})$/i);
  return {
    qrCode: hasUnitSuffix ? `${baseSku}-U${String(unitNumber).padStart(3, '0')}` : baseSku,
    baseSku,
    unitNumber,
    hasUnitSuffix,
    productIdSuffix: rtsMatch ? rtsMatch[1].toUpperCase() : undefined
  };
}

const PUBLIC_LIVE_QR_ORIGIN = 'https://nexus-flow.srkwork.workers.dev';

export function buildShowroomQrScanUrl(qrCode: string, meta?: QrUrlMetadata): string {
  const clean = (qrCode || '').trim().toUpperCase();
  let origin = PUBLIC_LIVE_QR_ORIGIN;
  if (typeof window !== 'undefined' && window.location?.origin) {
    const host = (window.location.hostname || '').toLowerCase();
    const isLocalOrigin =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('192.168.') ||
      host.startsWith('10.') ||
      host.endsWith('.local');
    origin = isLocalOrigin ? PUBLIC_LIVE_QR_ORIGIN : window.location.origin;
  }
  const params = new URLSearchParams();
  params.set('qr', clean);
  if (meta?.productId) params.set('pid', meta.productId.slice(0, 64));
  if (meta?.productName) params.set('n', meta.productName.trim().slice(0, 72));
  if (typeof meta?.unitPrice === 'number' && meta.unitPrice > 0) {
    params.set('p', String(Math.round(meta.unitPrice)));
  }
  if (meta?.floorZone) params.set('z', meta.floorZone.trim().slice(0, 40));
  if (meta?.category) params.set('c', meta.category.trim().slice(0, 32));
  return `${origin}/?${params.toString()}`;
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

export function extractQrMetaFromScan(rawInput: string): QrUrlMetadata {
  const meta: QrUrlMetadata = {};
  const readFromParams = (params: URLSearchParams) => {
    const pid = params.get('pid')?.trim();
    const n = params.get('n')?.trim();
    const p = params.get('p')?.trim();
    const z = params.get('z')?.trim();
    const c = params.get('c')?.trim();
    if (pid) meta.productId = pid;
    if (n) meta.productName = n;
    if (p && Number.isFinite(Number(p)) && Number(p) > 0) meta.unitPrice = Number(p);
    if (z) meta.floorZone = z;
    if (c) meta.category = c;
  };

  const trimmed = (rawInput || '').trim();
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      readFromParams(new URL(trimmed).searchParams);
    } else if (trimmed.includes('?')) {
      readFromParams(new URLSearchParams(trimmed.slice(trimmed.indexOf('?') + 1)));
    }
  } catch {
    // ignore malformed URL
  }

  // Also check current browser URL query params when opened directly via /?qr=...
  if (typeof window !== 'undefined' && window.location?.search) {
    try {
      const pageParams = new URLSearchParams(window.location.search);
      const pageQr = (pageParams.get('qr') || '').trim().toUpperCase();
      const targetQr = extractQrCodeFromScan(trimmed);
      if (pageQr && (!targetQr || pageQr === targetQr)) {
        if (!meta.productId && pageParams.get('pid')) meta.productId = pageParams.get('pid')!.trim();
        if (!meta.productName && pageParams.get('n')) meta.productName = pageParams.get('n')!.trim();
        const pVal = Number(pageParams.get('p'));
        if (!meta.unitPrice && Number.isFinite(pVal) && pVal > 0) meta.unitPrice = pVal;
        if (!meta.floorZone && pageParams.get('z')) meta.floorZone = pageParams.get('z')!.trim();
        if (!meta.category && pageParams.get('c')) meta.category = pageParams.get('c')!.trim();
      }
    } catch {
      // ignore
    }
  }

  return meta;
}

function resolveCatalogProductPrice(p: Product): number {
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

export function sanitizeShowroomImageData(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!isLikelyValidImageSrc(trimmed)) return '';
  // Never slice a base64 image string (slicing corrupts the image binary); drop oversized inline blobs so callers fall back to product media
  if (trimmed.startsWith('data:image/') && trimmed.length > 340_000) return '';
  return trimmed;
}

export function extractProductIdFromShowroomRecord(
  unit?: ShowroomQrUnit | null,
  stockItem?: ShowroomStockItem | null,
  catalogProduct?: Product | null
): string {
  const direct =
    catalogProduct?.docId ||
    catalogProduct?.id ||
    unit?.productId ||
    stockItem?.productId ||
    '';
  if (direct && !direct.startsWith('rts_')) return direct;
  const rtsCandidates = [stockItem?.docId, stockItem?.id, unit?.stockDocId, direct];
  for (const cand of rtsCandidates) {
    if (typeof cand === 'string' && cand.startsWith('rts_') && cand.length > 4) {
      return cand.slice(4);
    }
  }
  return direct;
}

export function resolveCatalogProductThumb(p: Product): string {
  const candidates: Array<string | undefined> = [
    p.thumbnailData,
    p.productImageData,
    p.details?.productImageData,
    p.images?.[0],
    p.details?.images?.[0],
    ...(Array.isArray(p.variants) ? p.variants.map((v) => v?.imageData) : [])
  ];
  for (const cand of candidates) {
    if (isLikelyValidImageSrc(cand)) return cand!.trim();
  }
  return '';
}

function matchesProductIdSuffix(id: string | undefined, suffix: string | undefined): boolean {
  if (!id || !suffix) return false;
  const cleaned = id.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const tail = cleaned.slice(-6).padStart(6, '0');
  return tail === suffix || cleaned.endsWith(suffix);
}

export function findMatchingStockOrCatalogForQr(
  rawInput: string,
  stockItems: ShowroomStockItem[],
  catalogProducts: Product[] = [],
  fallbackMeta?: QrUrlMetadata
): {
  parsed: ParsedUnitQr;
  stockItem: ShowroomStockItem | null;
  catalogProduct: Product | null;
  meta: QrUrlMetadata;
} | null {
  const parsed = parseUnitQrCode(rawInput);
  if (!parsed) return null;

  const meta: QrUrlMetadata = {
    ...extractQrMetaFromScan(rawInput),
    ...(fallbackMeta || {})
  };

  let stockItem: ShowroomStockItem | null =
    stockItems.find((s) => (s.sku || '').toUpperCase() === parsed.baseSku) ||
    stockItems.find((s) => (s.sku || '').toUpperCase() === parsed.qrCode) ||
    (meta.productId
      ? stockItems.find((s) => s.productId === meta.productId || (s.docId || s.id) === `rts_${meta.productId}`)
      : null) ||
    stockItems.find((s) => s.productId && buildReadyToShipSku(s.productId) === parsed.baseSku) ||
    (parsed.productIdSuffix
      ? stockItems.find(
          (s) =>
            matchesProductIdSuffix(s.productId, parsed.productIdSuffix) ||
            matchesProductIdSuffix(s.docId || s.id, parsed.productIdSuffix)
        )
      : null) ||
    null;

  let catalogProduct: Product | null =
    (stockItem?.productId
      ? catalogProducts.find((p) => (p.docId || p.id) === stockItem!.productId)
      : null) ||
    (meta.productId
      ? catalogProducts.find((p) => (p.docId || p.id) === meta.productId)
      : null) ||
    catalogProducts.find((p) => buildReadyToShipSku(p.docId || p.id) === parsed.baseSku) ||
    (parsed.productIdSuffix
      ? catalogProducts.find((p) => matchesProductIdSuffix(p.docId || p.id, parsed.productIdSuffix))
      : null) ||
    null;

  if (!stockItem && catalogProduct) {
    const prodId = catalogProduct.docId || catalogProduct.id;
    const deterministicDocId = `rts_${prodId}`;
    stockItem = {
      id: deterministicDocId,
      docId: deterministicDocId,
      sku: buildReadyToShipSku(prodId),
      productId: prodId,
      productName: catalogProduct.name || catalogProduct.productName || meta.productName || 'Showroom Product',
      category: catalogProduct.category || catalogProduct.details?.category || meta.category || 'Ready to Ship',
      floorZone: meta.floorZone || SHOWROOM_FLOOR_ZONES[0],
      dimensions:
        catalogProduct.specification ||
        (catalogProduct.details as any)?.size ||
        (catalogProduct.details as any)?.dimensions ||
        '',
      finishColor: '',
      quantity: 1,
      minStockLevel: 2,
      unitPrice: resolveCatalogProductPrice(catalogProduct) || meta.unitPrice || 0,
      costPrice: 0,
      imageData: resolveCatalogProductThumb(catalogProduct),
      status: 'in_stock'
    };
  }

  return { parsed, stockItem, catalogProduct, meta };
}

export interface ShowroomQrFullDetails {
  unit: ShowroomQrUnit | null;
  stockItem: ShowroomStockItem | null;
  catalogProduct: Product | null;
  unitScans: ShowroomScanLog[];
}

export interface FetchQrDetailsOptions {
  stockItems?: ShowroomStockItem[];
  catalogProducts?: Product[];
  fallbackMeta?: QrUrlMetadata;
}

export async function fetchShowroomQrFullDetails(
  rawCode: string,
  options?: FetchQrDetailsOptions
): Promise<ShowroomQrFullDetails> {
  const code = extractQrCodeFromScan(rawCode);
  if (!code) {
    return { unit: null, stockItem: null, catalogProduct: null, unitScans: [] };
  }

  const parsed = parseUnitQrCode(rawCode);
  const urlMeta: QrUrlMetadata = {
    ...extractQrMetaFromScan(rawCode),
    ...(options?.fallbackMeta || {})
  };

  let unit: ShowroomQrUnit | null = null;
  let stockItem: ShowroomStockItem | null = null;
  let catalogProduct: Product | null = null;
  let unitScans: ShowroomScanLog[] = [];

  // 1. Primary lookup from Express server (works across mobile phones & desktops, zero Firestore quota)
  if (!apiServerUnavailable) {
    try {
      const serverRes = await showroomApiFetch<{
        unit: ShowroomQrUnit | null;
        stockItem: ShowroomStockItem | null;
        unitScans: ShowroomScanLog[];
      }>(`/qr-lookup?code=${encodeURIComponent(code)}`);
      unit = serverRes.unit || null;
      stockItem = serverRes.stockItem || null;
      unitScans = Array.isArray(serverRes.unitScans) ? serverRes.unitScans : [];
    } catch {
      // Fall back to local cache & catalog resolution
    }
  }

  // 2. Local cache lookup
  if (!unit) {
    unit =
      storeState.qrUnits.find((u) => (u.qrCode || '').toUpperCase() === code) ||
      (parsed
        ? storeState.qrUnits.find((u) => (u.qrCode || '').toUpperCase() === parsed.qrCode)
        : null) ||
      storeState.qrUnits.find((u) => (u.productSku || '').toUpperCase() === code) ||
      null;
  }

  // 3. Match against provided stockItems / catalogProducts / local stock store (zero extra Firestore reads)
  const combinedStock = [...(options?.stockItems || []), ...storeState.stock];
  const providedCatalog = options?.catalogProducts || [];
  const localMatch = findMatchingStockOrCatalogForQr(
    rawCode,
    combinedStock,
    providedCatalog,
    urlMeta
  );

  if (!stockItem) {
    const lookupSku = unit?.productSku || parsed?.baseSku || code.replace(/-U\d+$/i, '');
    stockItem =
      (unit?.stockDocId
        ? combinedStock.find((s) => (s.docId || s.id) === unit!.stockDocId)
        : null) ||
      combinedStock.find((s) => (s.sku || '').toUpperCase() === lookupSku) ||
      localMatch?.stockItem ||
      null;
  }

  if (!catalogProduct) {
    const prodId =
      extractProductIdFromShowroomRecord(unit, stockItem, null) || urlMeta.productId;
    if (prodId && providedCatalog.length > 0) {
      catalogProduct = providedCatalog.find((p) => (p.docId || p.id) === prodId) || null;
    }
    if (!catalogProduct && localMatch?.catalogProduct) {
      catalogProduct = localMatch.catalogProduct;
    }
  }

  // 4. Single-document product lookup when exact productId is known and not already in memory
  if (!catalogProduct && !isFirestoreInCooldown()) {
    const resolvedProductId =
      extractProductIdFromShowroomRecord(unit, stockItem, null) || urlMeta.productId;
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
      } catch (err) {
        handleFirestoreSyncError(err);
      }
    }
  }

  // 5. Fallback to cached/CDN catalog snapshot (IndexedDB -> /api/catalog -> Firestore)
  // Critical for direct phone camera scans (/?qr=SRK-RTS-XXXXXX) where catalogProducts wasn't passed in!
  if (!catalogProduct) {
    try {
      const snapshotCatalog = await getCatalogProductsSnapshot();
      if (snapshotCatalog.length > 0) {
        const snapshotMatch = findMatchingStockOrCatalogForQr(
          rawCode,
          combinedStock,
          snapshotCatalog,
          urlMeta
        );
        const resolvedProductId =
          extractProductIdFromShowroomRecord(unit, stockItem, null) || urlMeta.productId;
        const unitNameNorm = String(unit?.productName || stockItem?.productName || urlMeta.productName || '')
          .trim()
          .toLowerCase();
        catalogProduct =
          snapshotMatch?.catalogProduct ||
          (resolvedProductId
            ? snapshotCatalog.find((p) => (p.docId || p.id) === resolvedProductId) || null
            : null) ||
          (unitNameNorm && !unitNameNorm.startsWith('showroom product')
            ? snapshotCatalog.find(
                (p) => String(p.name || p.productName || '').trim().toLowerCase() === unitNameNorm
              ) || null
            : null);

        if (!stockItem && snapshotMatch?.stockItem) {
          stockItem = snapshotMatch.stockItem;
        }
      }
    } catch {
      // ignore catalog snapshot miss
    }
  }

  // Re-derive stockItem from catalogProduct if we just resolved it
  if (!stockItem && catalogProduct) {
    const prodId = catalogProduct.docId || catalogProduct.id;
    const deterministicDocId = `rts_${prodId}`;
    stockItem = {
      id: deterministicDocId,
      docId: deterministicDocId,
      sku: buildReadyToShipSku(prodId),
      productId: prodId,
      productName: catalogProduct.name || catalogProduct.productName || urlMeta.productName || 'Showroom Product',
      category: catalogProduct.category || catalogProduct.details?.category || urlMeta.category || 'Ready to Ship',
      floorZone: urlMeta.floorZone || SHOWROOM_FLOOR_ZONES[0],
      dimensions:
        catalogProduct.specification ||
        (catalogProduct.details as any)?.size ||
        (catalogProduct.details as any)?.dimensions ||
        '',
      finishColor: '',
      quantity: 1,
      minStockLevel: 2,
      unitPrice: resolveCatalogProductPrice(catalogProduct) || urlMeta.unitPrice || 0,
      costPrice: 0,
      imageData: resolveCatalogProductThumb(catalogProduct),
      status: 'in_stock'
    };
  }

  // Heal missing/corrupted imageData & missing productId on resolved stockItem and unit
  if (catalogProduct) {
    const resolvedCatalogId = catalogProduct.docId || catalogProduct.id;
    const catalogThumb = resolveCatalogProductThumb(catalogProduct);
    if (stockItem) {
      const safeStockImg = sanitizeShowroomImageData(stockItem.imageData);
      stockItem = {
        ...stockItem,
        productId: stockItem.productId || resolvedCatalogId,
        imageData: safeStockImg || catalogThumb || ''
      };
    }
    if (unit) {
      const safeUnitImg = sanitizeShowroomImageData(unit.imageData);
      unit = {
        ...unit,
        productId: unit.productId || resolvedCatalogId,
        imageData: safeUnitImg || stockItem?.imageData || catalogThumb || ''
      };
    }
  } else {
    if (stockItem && stockItem.imageData && !isLikelyValidImageSrc(stockItem.imageData)) {
      stockItem = { ...stockItem, imageData: '' };
    }
    if (unit && unit.imageData && !isLikelyValidImageSrc(unit.imageData)) {
      unit = { ...unit, imageData: '' };
    }
  }

  // 6. Self-healing cross-device unit registration:
  // If a valid SRK unit QR code (e.g. SRK-RTS-IZGPYE-U001) was generated on desktop and scanned on mobile,
  // auto-register it cleanly on this device using the matched Ready-to-Ship product or embedded QR metadata!
  if (!unit && parsed && (stockItem || catalogProduct || (parsed.baseSku.startsWith('SRK-') && urlMeta.productName))) {
    const targetQrCode = parsed.hasUnitSuffix
      ? parsed.qrCode
      : buildUnitQrCode(stockItem?.sku || parsed.baseSku, 1);
    const deterministicUnitId = `qru_${targetQrCode.replace(/[^A-Z0-9_-]/gi, '_')}`;
    const existingByCode = storeState.qrUnits.find(
      (u) => (u.qrCode || '').toUpperCase() === targetQrCode || (u.docId || u.id) === deterministicUnitId
    );
    if (existingByCode) {
      unit = existingByCode;
    } else {
      const nowIso = new Date().toISOString();
      const autoUnit: ShowroomQrUnit = {
        id: deterministicUnitId,
        docId: deterministicUnitId,
        qrCode: targetQrCode,
        unitNumber: parsed.unitNumber,
        stockDocId: stockItem?.docId || stockItem?.id || (catalogProduct ? `rts_${catalogProduct.docId || catalogProduct.id}` : `stk_${parsed.baseSku}`),
        productId: stockItem?.productId || catalogProduct?.docId || catalogProduct?.id || urlMeta.productId || '',
        productSku: stockItem?.sku || parsed.baseSku,
        productName:
          String(catalogProduct?.name || catalogProduct?.productName || '').trim() ||
          stockItem?.productName ||
          urlMeta.productName ||
          `Showroom Product (${parsed.baseSku})`,
        category:
          stockItem?.category ||
          catalogProduct?.category ||
          catalogProduct?.details?.category ||
          urlMeta.category ||
          'Ready to Ship',
        floorZone: stockItem?.floorZone || urlMeta.floorZone || SHOWROOM_FLOOR_ZONES[0],
        unitPrice:
          Number(stockItem?.unitPrice) ||
          (catalogProduct ? resolveCatalogProductPrice(catalogProduct) : 0) ||
          Number(urlMeta.unitPrice) ||
          0,
        imageData:
          stockItem?.imageData ||
          (catalogProduct ? resolveCatalogProductThumb(catalogProduct) : '') ||
          '',
        status: 'available',
        generatedAt: nowIso,
        generatedBy: 'Synced via QR Scan',
        createdAt: nowIso,
        updatedAt: nowIso
      };
      unit = autoUnit;
      storeState.qrUnits = mergeById([autoUnit], storeState.qrUnits);
      writeLocalCache(storeState);
      notifyChannel('qrUnits');
      mirrorDocToFirestore('showroom_qr_units', deterministicUnitId, autoUnit);
    }
  }

  if (unitScans.length === 0) {
    const scanCode = (unit?.qrCode || code).toUpperCase();
    unitScans = storeState.scans.filter((s) => (s.code || '').toUpperCase() === scanCode);
  }

  return { unit, stockItem, catalogProduct, unitScans };
}

export const subscribeToShowroomQrUnits = (
  callback: (units: ShowroomQrUnit[]) => void,
  _onError?: (err: Error) => void
) => {
  listeners.qrUnits.add(callback);
  callback([...storeState.qrUnits]);
  ensurePollingStarted();
  return () => {
    listeners.qrUnits.delete(callback);
    stopPollingIfIdle();
  };
};

export const createShowroomQrUnit = async (
  data: Omit<ShowroomQrUnit, 'id' | 'docId' | 'createdAt' | 'updatedAt'>
): Promise<string> => {
  const normalizedQr = data.qrCode.trim().toUpperCase().slice(0, 128);
  const payload = sanitizePayload({
    qrCode: normalizedQr,
    unitNumber: Math.max(1, Number(data.unitNumber) || 1),
    stockDocId: data.stockDocId.trim().slice(0, 128),
    productId: data.productId?.trim().slice(0, 128) || '',
    productSku: data.productSku.trim().toUpperCase().slice(0, 64),
    productName: data.productName.trim().slice(0, 200),
    category: (data.category || 'Ready to Ship').trim().slice(0, 120),
    floorZone: (data.floorZone || SHOWROOM_FLOOR_ZONES[0]).trim().slice(0, 120),
    unitPrice: Math.max(0, Number(data.unitPrice) || 0),
    imageData: sanitizeShowroomImageData(data.imageData),
    status: data.status || 'available',
    generatedAt: data.generatedAt || new Date().toISOString(),
    generatedBy: (data.generatedBy || auth.currentUser?.email || 'staff').slice(0, 160),
    lastScannedAt: data.lastScannedAt || '',
    lastScannedWeek: data.lastScannedWeek || '',
    lastScannedBy: data.lastScannedBy || '',
    notes: data.notes?.trim().slice(0, 500) || ''
  });

  try {
    const res = await showroomApiFetch<{ id: string; unit: ShowroomQrUnit }>('/qr-units', {
      method: 'POST',
      body: payload
    });
    storeState.qrUnits = [
      res.unit,
      ...storeState.qrUnits.filter((u) => (u.docId || u.id) !== res.id)
    ];
    writeLocalCache(storeState);
    notifyChannel('qrUnits');
    return res.id;
  } catch {
    const deterministicId = `qru_${normalizedQr.replace(/[^A-Z0-9_-]/gi, '_')}`;
    const nowIso = new Date().toISOString();
    const localUnit: ShowroomQrUnit = {
      id: deterministicId,
      docId: deterministicId,
      ...(payload as any),
      createdAt: nowIso,
      updatedAt: nowIso
    };
    storeState.qrUnits = mergeById([localUnit], storeState.qrUnits);
    writeLocalCache(storeState);
    notifyChannel('qrUnits');
    mirrorDocToFirestore('showroom_qr_units', deterministicId, localUnit);
    return deterministicId;
  }
};

export const updateShowroomQrUnit = async (
  docId: string,
  updates: Partial<Omit<ShowroomQrUnit, 'id' | 'docId' | 'createdAt'>>
): Promise<void> => {
  const safeDocId = (docId || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  const clean = sanitizePayload(updates);
  try {
    const res = await showroomApiFetch<{ id: string; unit: ShowroomQrUnit }>(
      `/qr-units/${encodeURIComponent(safeDocId)}`,
      { method: 'PATCH', body: clean }
    );
    storeState.qrUnits = mergeById([res.unit], storeState.qrUnits);
  } catch {
    const nowIso = new Date().toISOString();
    storeState.qrUnits = storeState.qrUnits.map((u) =>
      (u.docId || u.id) === safeDocId
        ? { ...u, ...clean, updatedAt: nowIso }
        : u
    );
    mirrorDocToFirestore('showroom_qr_units', safeDocId, { ...clean, updatedAt: nowIso });
  }
  writeLocalCache(storeState);
  notifyChannel('qrUnits');
};

export const deleteShowroomQrUnit = async (docId: string): Promise<void> => {
  const safeDocId = (docId || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  try {
    await showroomApiFetch(`/qr-units/${encodeURIComponent(safeDocId)}`, { method: 'DELETE' });
  } catch {
    deleteDocFromFirestore('showroom_qr_units', safeDocId);
  }
  storeState.qrUnits = storeState.qrUnits.filter((u) => (u.docId || u.id) !== safeDocId);
  writeLocalCache(storeState);
  notifyChannel('qrUnits');
};

export const generateUnscannedSoldReportPDF = (
  weekKey: string,
  unscannedUnits: ShowroomQrUnit[]
) => {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const weekLabel = getWeekDateRangeLabel(weekKey);
  const totalValue = unscannedUnits.reduce((s, u) => s + (Number(u.unitPrice) || 0), 0);

  doc.setFillColor(248, 250, 252);
  doc.rect(7, 7, 196, 28, 'F');

  doc.setFontSize(15.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(139, 69, 19);
  doc.text('SRK MODULAR FURNITURE CO.', 105, 14.2, { align: 'center' });

  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text('Khasra No. 503/651, Balti Factory Compound, Near Prem Nagar Puliya', 105, 18.8, {
    align: 'center'
  });
  doc.text('Agra Road Highway, Jaipur, Rajasthan, PIN 302031', 105, 22.4, {
    align: 'center'
  });

  doc.setFontSize(8.2);
  doc.text('Weekly Showroom QR Audit — Unscanned Products (Presumed Sold)', 105, 27, {
    align: 'center'
  });
  doc.setFontSize(7.8);
  doc.text(`Audit Period: ${weekLabel}  |  Generated: ${new Date().toLocaleDateString('en-IN')}`, 105, 31.5, {
    align: 'center'
  });

  doc.setFillColor(185, 28, 28);
  doc.roundedRect(12, 36.5, 186, 8, 1.5, 1.5, 'F');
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
  doc.rect(7, 7, 196, 29, 'F');

  doc.setFontSize(16.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(139, 69, 19);
  doc.text('SRK MODULAR FURNITURE CO.', 105, 14.8, { align: 'center' });

  doc.setFontSize(7.8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Khasra No. 503/651, Balti Factory Compound, Near Prem Nagar Puliya',
    105,
    19.8,
    { align: 'center' }
  );
  doc.text(
    'Agra Road Highway, Jaipur, Rajasthan, PIN 302031',
    105,
    23.6,
    { align: 'center' }
  );
  doc.text(
    'Mobile: +91-7878590209  |  Email: Sales@srkmodular.com  |  GSTIN: 08AAIPM7265R1ZR',
    105,
    28.8,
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

/**
 * Renders a crisp printable QR tag PNG containing ONLY:
 * 1. Scannable QR Code
 * 2. Code Number
 */
export const renderQrLabelPngDataUrl = (
  qrDataUrl: string,
  qrCode: string
): Promise<string> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const width = 480;
      const qrSize = 360;
      const topPad = 40;
      const qrY = topPad;
      const codeY = qrY + qrSize + 36;
      const height = codeY + 42;
      const cleanCode = String(qrCode || '').trim();

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(qrDataUrl);
        return;
      }

      // Solid white background
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);

      // Subtle hairline outer border
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 3;
      ctx.strokeRect(14, 14, width - 28, height - 28);

      // 1. Scannable QR Code
      const qrX = (width - qrSize) / 2;
      ctx.drawImage(img, qrX, qrY, qrSize, qrSize);

      // 2. Code Number
      ctx.fillStyle = '#0f172a';
      let codeFontSize = 26;
      ctx.font = `700 ${codeFontSize}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
      while (codeFontSize > 16 && ctx.measureText(cleanCode).width > width - 64) {
        codeFontSize -= 2;
        ctx.font = `700 ${codeFontSize}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cleanCode, width / 2, codeY);

      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('Could not render QR image'));
    img.src = qrDataUrl;
  });
};

export interface BulkQrDownloadEntry {
  qrCode: string;
  scanUrl: string;
  productName?: string;
}

const triggerBlobDownload = (blob: Blob, fileName: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    if (document.body.contains(a)) document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 2500);
};

/**
 * Generates a single ready-to-print A4 PDF sheet containing a 3x4 grid of
 * scannable QR tags (QR code + Code Number only, no product name).
 */
export const downloadBulkQrLabelsPdf = async (
  entries: BulkQrDownloadEntry[],
  options?: {
    fileName?: string;
    onProgress?: (completed: number, total: number) => void;
  }
): Promise<void> => {
  if (!entries || entries.length === 0) return;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const pageHeight = 297;
  const marginX = 12;
  const marginY = 12;
  const gapX = 6;
  const gapY = 6;
  const cols = 3;
  const rows = 4;
  const perPage = cols * rows;
  const cardW = (pageWidth - marginX * 2 - gapX * (cols - 1)) / cols; // 58mm
  const cardH = (pageHeight - marginY * 2 - gapY * (rows - 1)) / rows; // 63.75mm
  const qrSize = 46;

  const total = entries.length;
  for (let i = 0; i < total; i++) {
    const entry = entries[i];
    const indexOnPage = i % perPage;
    if (i > 0 && indexOnPage === 0) {
      doc.addPage();
    }

    const col = indexOnPage % cols;
    const row = Math.floor(indexOnPage / cols);
    const x = marginX + col * (cardW + gapX);
    const y = marginY + row * (cardH + gapY);

    // Card background & hairline border
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.rect(x, y, cardW, cardH, 'FD');

    // Scannable QR image
    const qrDataUrl = await QRCode.toDataURL(entry.scanUrl, {
      width: 320,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' }
    });
    const qrX = x + (cardW - qrSize) / 2;
    const qrY = y + 4.5;
    doc.addImage(qrDataUrl, 'PNG', qrX, qrY, qrSize, qrSize);

    // Code number only (bold monospace, centered below QR)
    const cleanCode = String(entry.qrCode || '').trim();
    doc.setTextColor(15, 23, 42);
    doc.setFont('courier', 'bold');
    let fontSize = 9.5;
    doc.setFontSize(fontSize);
    while (fontSize > 6.5 && doc.getTextWidth(cleanCode) > cardW - 6) {
      fontSize -= 0.5;
      doc.setFontSize(fontSize);
    }
    doc.text(cleanCode, x + cardW / 2, qrY + qrSize + 7.5, { align: 'center' });

    if (i % 6 === 0 || i === total - 1) {
      options?.onProgress?.(i + 1, total);
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  const fileName = options?.fileName || 'Ready-to-Ship-Unit1-QRs.pdf';
  try {
    const blob = doc.output('blob');
    triggerBlobDownload(blob, fileName);
  } catch {
    doc.save(fileName);
  }
};

/**
 * Generates a single ZIP archive containing individual PNG QR tags
 * (QR code + Code Number only, no product name) for every entry.
 */
export const downloadBulkQrLabelsZip = async (
  entries: BulkQrDownloadEntry[],
  options?: {
    fileName?: string;
    onProgress?: (completed: number, total: number) => void;
  }
): Promise<void> => {
  if (!entries || entries.length === 0) return;

  const zip = new JSZip();
  const total = entries.length;

  for (let i = 0; i < total; i++) {
    const entry = entries[i];
    const qrDataUrl = await QRCode.toDataURL(entry.scanUrl, {
      width: 360,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' }
    });
    const labeledPng = await renderQrLabelPngDataUrl(qrDataUrl, entry.qrCode);
    const base64 = labeledPng.replace(/^data:image\/png;base64,/, '');
    const safeCode = String(entry.qrCode || `QR-${i + 1}`).replace(/[^A-Za-z0-9_-]/g, '_');
    zip.file(`QR-${safeCode}.png`, base64, { base64: true });

    if (i % 5 === 0 || i === total - 1) {
      options?.onProgress?.(i + 1, total);
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const fileName = options?.fileName || 'Ready-to-Ship-Unit1-QRs.zip';
  triggerBlobDownload(blob, fileName);
};

// ---------- CUSTOMER FOOTFALL OPERATIONS ----------

export const subscribeToShowroomFootfall = (
  callback: (entries: ShowroomFootfallEntry[]) => void
) => {
  listeners.footfall.add(callback);
  callback([...storeState.footfall]);
  ensureFootfallFirestoreSync();
  ensurePollingStarted();
  return () => {
    listeners.footfall.delete(callback);
    stopFootfallFirestoreSyncIfIdle();
    stopPollingIfIdle();
  };
};

export const saveShowroomFootfall = async (data: {
  date?: string;
  walkIns?: number;
  deltaWalkIns?: number;
  enquiries?: number;
  conversions?: number;
  notes?: string;
  updatedBy?: string;
}): Promise<ShowroomFootfallEntry> => {
  const nowIso = new Date().toISOString();
  const dateStr = (data.date || nowIso.slice(0, 10)).slice(0, 10);
  const docId = `ff_${dateStr.replace(/-/g, '')}`;
  const updatedBy = data.updatedBy || auth.currentUser?.email || 'staff';

  try {
    const res = await showroomApiFetch<{ id: string; entry: ShowroomFootfallEntry }>('/footfall', {
      method: 'POST',
      body: { ...data, date: dateStr, updatedBy }
    });
    const entry = res.entry;
    const idx = storeState.footfall.findIndex(
      (f) => f.date === entry.date || (f.docId || f.id) === entry.id
    );
    if (idx >= 0) {
      storeState.footfall = storeState.footfall.map((f, i) => (i === idx ? entry : f));
    } else {
      storeState.footfall = [entry, ...storeState.footfall];
    }
    storeState.footfall.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    writeLocalCache(storeState);
    notifyChannel('footfall');
    await mirrorDocToFirestoreAsync('showroom_footfall', entry.id, entry);
    return entry;
  } catch {
    const existing = storeState.footfall.find(
      (f) => f.date === dateStr || (f.docId || f.id) === docId
    );
    const walkIns =
      typeof data.deltaWalkIns === 'number' && Number.isFinite(data.deltaWalkIns)
        ? Math.max(0, Math.floor((Number(existing?.walkIns) || 0) + data.deltaWalkIns))
        : Math.max(0, Math.floor(Number(data.walkIns ?? existing?.walkIns ?? 0)));
    const entry: ShowroomFootfallEntry = {
      id: docId,
      docId,
      date: dateStr,
      walkIns,
      enquiries: Math.max(0, Math.floor(Number(data.enquiries ?? existing?.enquiries ?? 0))),
      conversions: Math.max(0, Math.floor(Number(data.conversions ?? existing?.conversions ?? 0))),
      notes: data.notes !== undefined ? data.notes.trim().slice(0, 500) : existing?.notes || '',
      updatedBy,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso
    };
    const idx = storeState.footfall.findIndex(
      (f) => f.date === dateStr || (f.docId || f.id) === docId
    );
    if (idx >= 0) {
      storeState.footfall = storeState.footfall.map((f, i) => (i === idx ? entry : f));
    } else {
      storeState.footfall = [entry, ...storeState.footfall];
    }
    storeState.footfall.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    writeLocalCache(storeState);
    notifyChannel('footfall');
    await mirrorDocToFirestoreAsync('showroom_footfall', docId, entry);
    return entry;
  }
};

export const deleteShowroomFootfall = async (docId: string): Promise<void> => {
  try {
    await showroomApiFetch(`/footfall/${encodeURIComponent(docId)}`, { method: 'DELETE' });
  } catch {
    // local fallback
  }
  storeState.footfall = storeState.footfall.filter((f) => (f.docId || f.id) !== docId);
  writeLocalCache(storeState);
  notifyChannel('footfall');
  await deleteDocFromFirestoreAsync('showroom_footfall', docId);
};

// ---------- INDIVIDUAL CUSTOMER FOOTFALL VISITS ----------

export const subscribeToShowroomFootfallVisits = (
  callback: (visits: ShowroomFootfallVisit[]) => void
) => {
  listeners.footfallVisits.add(callback);
  callback([...storeState.footfallVisits]);
  ensureFootfallVisitsFirestoreSync();
  ensurePollingStarted();
  return () => {
    listeners.footfallVisits.delete(callback);
    stopFootfallVisitsFirestoreSyncIfIdle();
    stopPollingIfIdle();
  };
};

export const createShowroomFootfallVisit = async (data: {
  date?: string;
  visitTime?: string;
  customerName: string;
  customerPhone?: string;
  customerCompany?: string;
  visitorCount?: number;
  interestedCategory?: string;
  interestedProducts?: FootfallInterestedProduct[];
  outcome?: FootfallVisitOutcome;
  attendedBy?: string;
  notes?: string;
}): Promise<ShowroomFootfallVisit> => {
  const nowIso = new Date().toISOString();
  const cleanInterestedProducts: FootfallInterestedProduct[] = Array.isArray(data.interestedProducts)
    ? data.interestedProducts
        .filter((p) => p && typeof p.productName === 'string' && p.productName.trim())
        .slice(0, 20)
        .map((p) => ({
          productId: String(p.productId || '').trim().slice(0, 128),
          productName: p.productName.trim().slice(0, 200),
          sku: (p.sku || '').trim().slice(0, 64),
          price: Number.isFinite(Number(p.price)) ? Math.max(0, Number(p.price)) : 0
        }))
    : [];
  const payload = {
    date: (data.date || nowIso.slice(0, 10)).slice(0, 10),
    visitTime:
      data.visitTime ||
      new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
    customerName: data.customerName.trim().slice(0, 160),
    customerPhone: (data.customerPhone || '').trim().slice(0, 40),
    customerCompany: (data.customerCompany || '').trim().slice(0, 160),
    visitorCount: Math.max(1, Math.min(50, Math.floor(Number(data.visitorCount) || 1))),
    interestedCategory: (data.interestedCategory || (cleanInterestedProducts.length > 0 ? 'Ready to Ship' : 'General Visit')).trim().slice(0, 120),
    interestedProducts: cleanInterestedProducts,
    outcome: (data.outcome || 'walk_in') as FootfallVisitOutcome,
    attendedBy: (data.attendedBy || auth.currentUser?.email || 'staff').trim().slice(0, 160),
    notes: (data.notes || '').trim().slice(0, 500)
  };

  try {
    const res = await showroomApiFetch<{ id: string; visit: ShowroomFootfallVisit }>(
      '/footfall-visits',
      { method: 'POST', body: payload }
    );
    const visit = res.visit;
    storeState.footfallVisits = [visit, ...storeState.footfallVisits].slice(0, 1000);
    writeLocalCache(storeState);
    notifyChannel('footfallVisits');
    await mirrorDocToFirestoreAsync('showroom_footfall_visits', visit.id, visit);
    return visit;
  } catch {
    const docId = makeClientFallbackId('fv');
    const visit: ShowroomFootfallVisit = {
      id: docId,
      docId,
      ...payload,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    storeState.footfallVisits = [visit, ...storeState.footfallVisits].slice(0, 1000);
    writeLocalCache(storeState);
    notifyChannel('footfallVisits');
    await mirrorDocToFirestoreAsync('showroom_footfall_visits', docId, visit);
    return visit;
  }
};

export const updateShowroomFootfallVisit = async (
  docId: string,
  updates: Partial<Pick<ShowroomFootfallVisit, 'outcome' | 'notes' | 'attendedBy'>>
): Promise<void> => {
  const nowIso = new Date().toISOString();
  try {
    const res = await showroomApiFetch<{ id: string; visit: ShowroomFootfallVisit }>(
      `/footfall-visits/${encodeURIComponent(docId)}`,
      { method: 'PATCH', body: updates }
    );
    storeState.footfallVisits = storeState.footfallVisits.map((v) =>
      (v.docId || v.id) === docId ? res.visit : v
    );
    writeLocalCache(storeState);
    notifyChannel('footfallVisits');
    await mirrorDocToFirestoreAsync('showroom_footfall_visits', docId, res.visit);
  } catch {
    let updatedRec: ShowroomFootfallVisit | null = null;
    storeState.footfallVisits = storeState.footfallVisits.map((v) => {
      if ((v.docId || v.id) !== docId) return v;
      updatedRec = { ...v, ...updates, updatedAt: nowIso };
      return updatedRec;
    });
    writeLocalCache(storeState);
    notifyChannel('footfallVisits');
    if (updatedRec) {
      await mirrorDocToFirestoreAsync('showroom_footfall_visits', docId, updatedRec);
    }
  }
};

export const deleteShowroomFootfallVisit = async (docId: string): Promise<void> => {
  try {
    await showroomApiFetch(`/footfall-visits/${encodeURIComponent(docId)}`, { method: 'DELETE' });
  } catch {
    // local fallback
  }
  storeState.footfallVisits = storeState.footfallVisits.filter(
    (v) => (v.docId || v.id) !== docId
  );
  writeLocalCache(storeState);
  notifyChannel('footfallVisits');
  await deleteDocFromFirestoreAsync('showroom_footfall_visits', docId);
};

// ---------- SHOWROOM ARRIVALS & DISPATCHES (MOVEMENTS) ----------

export const subscribeToShowroomMovements = (
  callback: (entries: ShowroomMovementEntry[]) => void
) => {
  listeners.movements.add(callback);
  callback([...storeState.movements]);
  ensurePollingStarted();
  return () => {
    listeners.movements.delete(callback);
    stopPollingIfIdle();
  };
};

export const createShowroomMovement = async (data: {
  type: ShowroomMovementType;
  date?: string;
  productName: string;
  sku?: string;
  category?: string;
  quantity: number;
  partyOrSource?: string;
  referenceNo?: string;
  notes?: string;
  loggedBy?: string;
}): Promise<ShowroomMovementEntry> => {
  const nowIso = new Date().toISOString();
  const payload = {
    type: data.type,
    date: (data.date || nowIso.slice(0, 10)).slice(0, 10),
    productName: data.productName.trim().slice(0, 200),
    sku: (data.sku || '').trim().toUpperCase().slice(0, 64),
    category: (data.category || 'Showroom').trim().slice(0, 120),
    quantity: Math.max(1, Math.floor(Number(data.quantity) || 1)),
    partyOrSource: (data.partyOrSource || '').trim().slice(0, 200),
    referenceNo: (data.referenceNo || '').trim().slice(0, 100),
    notes: (data.notes || '').trim().slice(0, 500),
    loggedBy: data.loggedBy || auth.currentUser?.email || 'staff'
  };

  try {
    const res = await showroomApiFetch<{ id: string; movement: ShowroomMovementEntry }>('/movements', {
      method: 'POST',
      body: payload
    });
    const movement = res.movement;
    storeState.movements = [movement, ...storeState.movements].slice(0, 500);
    writeLocalCache(storeState);
    notifyChannel('movements');
    mirrorDocToFirestore('showroom_movements', movement.id, movement);
    return movement;
  } catch {
    const docId = makeClientFallbackId('mov');
    const movement: ShowroomMovementEntry = {
      id: docId,
      docId,
      ...payload,
      createdAt: nowIso
    };
    storeState.movements = [movement, ...storeState.movements].slice(0, 500);
    writeLocalCache(storeState);
    notifyChannel('movements');
    mirrorDocToFirestore('showroom_movements', docId, movement);
    return movement;
  }
};

export const deleteShowroomMovement = async (docId: string): Promise<void> => {
  try {
    await showroomApiFetch(`/movements/${encodeURIComponent(docId)}`, { method: 'DELETE' });
  } catch {
    // local fallback
  }
  storeState.movements = storeState.movements.filter((m) => (m.docId || m.id) !== docId);
  writeLocalCache(storeState);
  notifyChannel('movements');
  deleteDocFromFirestore('showroom_movements', docId);
};

// ---------- WEEKLY STOCKING STATUS SIGN-OFF ----------

export const subscribeToShowroomWeeklyStockingStatus = (
  callback: (map: Record<string, ShowroomWeeklyStockingStatus>) => void
) => {
  listeners.weeklyStockingStatus.add(callback);
  callback({ ...storeState.weeklyStockingStatus });
  ensurePollingStarted();
  return () => {
    listeners.weeklyStockingStatus.delete(callback);
    stopPollingIfIdle();
  };
};

export const saveShowroomWeeklyStockingStatus = async (data: {
  weekKey: string;
  status: 'done' | 'pending';
  completedBy?: string;
  notes?: string;
}): Promise<ShowroomWeeklyStockingStatus> => {
  const nowIso = new Date().toISOString();
  const completedBy = data.completedBy || auth.currentUser?.email || 'staff';
  const payload = {
    weekKey: data.weekKey,
    status: data.status,
    completedBy,
    notes: (data.notes || '').trim().slice(0, 500)
  };

  try {
    const res = await showroomApiFetch<{ weekKey: string; record: ShowroomWeeklyStockingStatus }>(
      '/stocking-status',
      { method: 'POST', body: payload }
    );
    const record = res.record;
    storeState.weeklyStockingStatus = {
      ...storeState.weeklyStockingStatus,
      [record.weekKey]: record
    };
    writeLocalCache(storeState);
    notifyChannel('weeklyStockingStatus');
    mirrorDocToFirestore('showroom_weekly_status', record.weekKey, record);
    return record;
  } catch {
    const record: ShowroomWeeklyStockingStatus = {
      weekKey: data.weekKey,
      status: data.status,
      completedAt: data.status === 'done' ? nowIso : '',
      completedBy: data.status === 'done' ? completedBy : '',
      notes: payload.notes,
      updatedAt: nowIso
    };
    storeState.weeklyStockingStatus = {
      ...storeState.weeklyStockingStatus,
      [record.weekKey]: record
    };
    writeLocalCache(storeState);
    notifyChannel('weeklyStockingStatus');
    mirrorDocToFirestore('showroom_weekly_status', record.weekKey, record);
    return record;
  }
};

// ---------- CUSTOMER WALK-IN / FOOTFALL EXPORTS (CSV / EXCEL & PDF) ----------

const FOOTFALL_OUTCOME_LABELS: Record<FootfallVisitOutcome, string> = {
  walk_in: 'Walk-in',
  enquiry: 'Enquiry',
  quotation: 'Quotation Given',
  converted: 'Converted'
};

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '').replace(/\r?\n/g, ' ').trim();
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportCustomerFootfallCsv(
  visits: ShowroomFootfallVisit[],
  dailyCounts: ShowroomFootfallEntry[],
  options: {
    rangeLabel: string;
    totalWalkIns: number;
    totalEnquiries: number;
    totalConversions: number;
    fileSlug?: string;
  }
): void {
  const rows: string[] = [];
  rows.push(
    [
      'Date',
      'Time',
      'Customer Name',
      'Phone',
      'Company / Firm',
      'Visitors',
      'Interested Category',
      'Ready to Ship Products',
      'Stage / Outcome',
      'Attended By',
      'Notes'
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  for (const v of visits) {
    const phoneCell = v.customerPhone ? `="${v.customerPhone.replace(/"/g, '')}"` : '';
    const rtsNames = Array.isArray(v.interestedProducts)
      ? v.interestedProducts
          .map((p) => (p.sku ? `${p.productName} (${p.sku})` : p.productName))
          .filter(Boolean)
          .join('; ')
      : '';
    rows.push(
      [
        v.date || '',
        v.visitTime || '',
        v.customerName || '',
        phoneCell,
        v.customerCompany || '',
        Math.max(1, Number(v.visitorCount) || 1),
        v.interestedCategory || 'General Visit',
        rtsNames,
        FOOTFALL_OUTCOME_LABELS[v.outcome] || v.outcome || 'Walk-in',
        v.attendedBy || '',
        v.notes || ''
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  const nonZeroDaily = dailyCounts.filter(
    (d) => (Number(d.walkIns) || 0) > 0 || (Number(d.enquiries) || 0) > 0 || (Number(d.conversions) || 0) > 0
  );
  if (nonZeroDaily.length > 0) {
    rows.push('');
    rows.push(['Quick Daily Counts (Unnamed Walk-ins)', '', '', '', '', '', '', '', '', ''].map(escapeCsvCell).join(','));
    rows.push(['Date', 'Walk-ins', 'Enquiries', 'Converted', 'Updated By', 'Notes'].map(escapeCsvCell).join(','));
    for (const d of nonZeroDaily) {
      rows.push(
        [
          d.date || '',
          Number(d.walkIns) || 0,
          Number(d.enquiries) || 0,
          Number(d.conversions) || 0,
          d.updatedBy || '',
          d.notes || ''
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
  }

  const conversionPct =
    options.totalWalkIns > 0
      ? Math.round((options.totalConversions / options.totalWalkIns) * 100)
      : 0;
  rows.push('');
  rows.push(
    [
      'Summary',
      options.rangeLabel,
      `Logged Visits: ${visits.length}`,
      `Total Walk-ins: ${options.totalWalkIns}`,
      `Enquiries: ${options.totalEnquiries}`,
      `Converted: ${options.totalConversions} (${conversionPct}%)`
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const csvContent = '\uFEFF' + rows.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const slug = (options.fileSlug || new Date().toISOString().slice(0, 10)).replace(/[^a-zA-Z0-9_-]+/g, '-');
  triggerBlobDownload(blob, `SRK-Customer-Walkin-${slug}.csv`);
}

export function exportCustomerFootfallPdf(
  visits: ShowroomFootfallVisit[],
  dailyCounts: ShowroomFootfallEntry[],
  options: {
    rangeLabel: string;
    totalWalkIns: number;
    totalEnquiries: number;
    totalConversions: number;
    fileSlug?: string;
  }
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = 297;

  doc.setFillColor(248, 250, 252);
  doc.rect(7, 7, pageW - 14, 25, 'F');

  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text('SRK MODULAR FURNITURE CO. — SHOWROOM CUSTOMER WALK-IN REPORT', pageW / 2, 15, {
    align: 'center'
  });

  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Khasra No. 503/651, Balti Factory Compound, Near Prem Nagar Puliya, Agra Road Highway, Jaipur, Rajasthan, PIN 302031',
    pageW / 2,
    20.5,
    { align: 'center' }
  );

  doc.setFontSize(8.2);
  doc.text(
    `Date Range: ${options.rangeLabel}  |  Generated: ${new Date().toLocaleDateString('en-IN')} ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`,
    pageW / 2,
    26.5,
    { align: 'center' }
  );

  const conversionPct =
    options.totalWalkIns > 0
      ? Math.round((options.totalConversions / options.totalWalkIns) * 100)
      : 0;
  doc.setFillColor(79, 70, 229);
  doc.roundedRect(10, 34, pageW - 20, 8.5, 1.5, 1.5, 'F');
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  doc.text(
    `LOGGED VISITS: ${visits.length}   |   TOTAL WALK-IN VISITORS: ${options.totalWalkIns}   |   ENQUIRIES: ${options.totalEnquiries}   |   CONVERTED: ${options.totalConversions} (${conversionPct}%)`,
    pageW / 2,
    39.6,
    { align: 'center' }
  );

  const body = visits.map((v, idx) => [
    String(idx + 1),
    `${v.date || ''}${v.visitTime ? `\n${v.visitTime}` : ''}`,
    `${v.customerName || '-'}${v.customerCompany ? `\n${v.customerCompany}` : ''}`,
    v.customerPhone || '-',
    String(Math.max(1, Number(v.visitorCount) || 1)),
    (() => {
      const cat = v.interestedCategory || 'General Visit';
      const prods = Array.isArray(v.interestedProducts)
        ? v.interestedProducts.map((p) => p.productName).filter(Boolean)
        : [];
      return prods.length > 0 ? `${cat}\n• ${prods.join('\n• ')}` : cat;
    })(),
    FOOTFALL_OUTCOME_LABELS[v.outcome] || v.outcome || 'Walk-in',
    v.attendedBy || '-',
    v.notes || '-'
  ]);

  autoTable(doc, {
    startY: 46,
    head: [
      ['#', 'Date & Time', 'Customer & Firm', 'Phone', 'Visitors', 'Interested In', 'Stage', 'Attended By', 'Notes']
    ],
    body:
      body.length > 0
        ? body
        : [['-', '-', `No individual customer visits recorded in ${options.rangeLabel}`, '-', '-', '-', '-', '-', '-']],
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold', fontSize: 8 },
    styles: { fontSize: 8, cellPadding: 2.5, overflow: 'linebreak' },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 26 },
      2: { cellWidth: 46 },
      3: { cellWidth: 28 },
      4: { cellWidth: 16, halign: 'center' },
      5: { cellWidth: 32 },
      6: { cellWidth: 26 },
      7: { cellWidth: 30 },
      8: { cellWidth: 63 }
    },
    margin: { left: 10, right: 10 }
  });

  const nonZeroDaily = dailyCounts.filter(
    (d) => (Number(d.walkIns) || 0) > 0 || (Number(d.enquiries) || 0) > 0 || (Number(d.conversions) || 0) > 0
  );
  if (nonZeroDaily.length > 0) {
    const nextY = ((doc as any).lastAutoTable?.finalY || 70) + 8;
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text('Additional Quick Daily Walk-in Counts', 10, nextY);

    autoTable(doc, {
      startY: nextY + 2.5,
      head: [['Date', 'Walk-ins', 'Enquiries', 'Converted', 'Updated By', 'Notes']],
      body: nonZeroDaily.map((d) => [
        d.date || '-',
        String(Number(d.walkIns) || 0),
        String(Number(d.enquiries) || 0),
        String(Number(d.conversions) || 0),
        d.updatedBy || '-',
        d.notes || '-'
      ]),
      headStyles: { fillColor: [51, 65, 85], textColor: 255, fontStyle: 'bold', fontSize: 8 },
      styles: { fontSize: 8, cellPadding: 2.3 },
      margin: { left: 10, right: 10 }
    });
  }

  const slug = (options.fileSlug || new Date().toISOString().slice(0, 10)).replace(/[^a-zA-Z0-9_-]+/g, '-');
  const fileName = `SRK-Customer-Walkin-${slug}.pdf`;
  try {
    const blob = doc.output('blob');
    triggerBlobDownload(blob, fileName);
  } catch {
    doc.save(fileName);
  }
}




