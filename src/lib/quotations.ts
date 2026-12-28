import {
  collection,
  addDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  doc,
  updateDoc,
  deleteDoc,
  limit
} from 'firebase/firestore';
import { db, auth } from './firebase';
import { fetchServerCachedCollection, invalidateServerCollectionCache } from './cachedCollectionApi';

export const QUOTATION_CATEGORIES = [
  'Workstation',
  'Workstation chair',
  'Almera storage',
  'Table'
] as const;

export type QuotationCategory = (typeof QUOTATION_CATEGORIES)[number];

export interface SavedQuotationItem {
  id: string;
  category: QuotationCategory;
  productName: string;
  productId?: string;
  variantId?: string;
  variantIds?: string[];
  variantLabel?: string;
  hsnCode?: string;
  defaultSpecs: string;
  optionalSpecs?: Record<string, string>;
  remarks?: string;
  imageSrc?: string;
  hasCustomImage?: boolean;
  imageRemoved?: boolean;
  unitPrice: number;
  quantity: number;
  discountPct: number;
  amount: number;
}

export type QuotationStatus = 'draft' | 'sent' | 'approved' | 'converted' | 'customized';

export type GstTaxType = 'cgst_sgst' | 'igst';

export interface QuotationInvoiceMeta {
  taxType?: GstTaxType;
  placeOfSupply?: string;
  buyerStateCode?: string;
  buyerStateName?: string;
  consigneeSameAsBuyer?: boolean;
  consigneeName?: string;
  consigneeCompany?: string;
  consigneeAddress?: string;
  consigneeGstin?: string;
  consigneeStateCode?: string;
  consigneeStateName?: string;
  buyerOrderNo?: string;
  buyerOrderDate?: string;
  deliveryNote?: string;
  deliveryNoteDate?: string;
  dispatchDocNo?: string;
  dispatchedThrough?: string;
  destination?: string;
  otherReferences?: string;
  termsOfDelivery?: string;
  paymentMode?: string;
  invoiceCopyLabel?: string;
  roundOffEnabled?: boolean;
  itemHsnMap?: Record<string, string>;
  bankAccountName?: string;
  bankName?: string;
  bankAccountNo?: string;
  bankIfsc?: string;
  bankBranch?: string;
}

export type ChecklistTemplateType =
  | 'executive_table'
  | 'storage'
  | 'workstation'
  | 'chair';

export interface ProductChecklistRow {
  id: string;
  label: string;
  detail: string;
  checked?: boolean;
  isMetalBaseItem?: boolean;
}

export interface ProductChecklistItemConfig {
  itemKey: string;
  templateType: ChecklistTemplateType;
  productName: string;
  category: string;
  quantity: number;
  size: string;
  returnSize: string;
  material: string;
  topColor: string;
  bodyColor: string;
  edgeBanding: string;
  hasMetalBase: boolean;
  metalBaseSpec: string;
  metalBaseFinish: string;
  sideStorage: string;
  sideUnitPosition: string;
  electrical: string;
  hardwareSpec: string;
  specialNotes: string;
  customImageData?: string;
  checklistItems: ProductChecklistRow[];
}

export interface QuotationChecklistMeta {
  customerName?: string;
  companyName?: string;
  mobileNumber?: string;
  email?: string;
  address?: string;
  deliveryDate?: string;
  preparedBy?: string;
  supervisorName?: string;
  itemsByKey?: Record<string, ProductChecklistItemConfig>;
  updatedAt?: string;
}

/**
 * Frozen copy of a previous version of a quotation. Every time an existing
 * quotation is edited (rates, items, terms...), the version that was replaced
 * is pushed into `SavedQuotation.revisions` and the quotation keeps the SAME
 * quotation number with an incremented `revisionNo` (R1, R2, R3...).
 */
export interface QuotationRevisionSnapshot {
  revisionNo: number;
  revisionDate: string;
  quotationDate: string;
  validTillDate: string;
  buyerName: string;
  mobileNumber: string;
  companyName?: string;
  email?: string;
  gstNumber?: string;
  address?: string;
  items: SavedQuotationItem[];
  subtotal: number;
  discountTotal: number;
  overallDiscountType?: 'amount' | 'percent';
  overallDiscountValue?: number;
  overallDiscountAmount?: number;
  transportationCharges?: number;
  loadingUnloadingCharges?: number;
  installationCharges?: number;
  gstRate: number;
  gstAmount: number;
  grandTotal: number;
  paymentTerms?: string;
  notes?: string;
  signedByName?: string;
  signedByEmail?: string;
  signedAt?: string;
}

export interface SavedQuotation {
  id: string;
  docId?: string;
  quotationNo: string;
  quotationDate: string;
  validTillDate: string;
  buyerName: string;
  mobileNumber: string;
  companyName?: string;
  email?: string;
  gstNumber?: string;
  address?: string;
  items: SavedQuotationItem[];
  subtotal: number;
  discountTotal: number;
  overallDiscountType?: 'amount' | 'percent';
  overallDiscountValue?: number;
  overallDiscountAmount?: number;
  transportationCharges?: number;
  loadingUnloadingCharges?: number;
  installationCharges?: number;
  gstRate: number;
  gstAmount: number;
  grandTotal: number;
  paymentTerms?: string;
  notes?: string;
  status: QuotationStatus;
  isCustomized?: boolean;
  createdBy?: string;
  signedByName?: string;
  signedByEmail?: string;
  signedByRole?: string;
  signedAt?: string;
  piNo?: string;
  piDate?: string;
  piGeneratedAt?: string;
  taxInvoiceNo?: string;
  taxInvoiceDate?: string;
  taxInvoiceGeneratedAt?: string;
  invoiceMeta?: QuotationInvoiceMeta;
  checklistGeneratedAt?: string;
  checklistMeta?: QuotationChecklistMeta;
  convertedOrderId?: string;
  convertedOrderDocId?: string;
  convertedToOrderAt?: string;
  /** Current revision number (1 = original quotation). */
  revisionNo?: number;
  /** ISO timestamp when the current revision was made. */
  revisionDate?: string;
  /** Older versions of this quotation, oldest first. */
  revisions?: QuotationRevisionSnapshot[];
  createdAt: any;
  updatedAt?: any;
}

export function getQuotationRevisionNo(q?: Pick<SavedQuotation, 'revisionNo'> | null): number {
  const n = Number(q?.revisionNo);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

export function getQuotationRevisionDate(
  q: Pick<SavedQuotation, 'revisionDate' | 'signedAt' | 'quotationDate'>
): string {
  return q.revisionDate || q.signedAt || q.quotationDate || '';
}

export function formatRevisionLabel(revisionNo: number): string {
  return `R${revisionNo}`;
}

export function formatQuotationDisplayDate(value?: string): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function snapshotQuotation(q: SavedQuotation): QuotationRevisionSnapshot {
  return {
    revisionNo: getQuotationRevisionNo(q),
    revisionDate: getQuotationRevisionDate(q),
    quotationDate: q.quotationDate || '',
    validTillDate: q.validTillDate || '',
    buyerName: q.buyerName || '',
    mobileNumber: q.mobileNumber || '',
    companyName: q.companyName,
    email: q.email,
    gstNumber: q.gstNumber,
    address: q.address,
    items: (q.items || []).map((it) => ({ ...it })),
    subtotal: Number(q.subtotal) || 0,
    discountTotal: Number(q.discountTotal) || 0,
    ...(q.overallDiscountAmount
      ? {
          overallDiscountType: q.overallDiscountType || 'amount',
          overallDiscountValue: Number(q.overallDiscountValue) || 0,
          overallDiscountAmount: Number(q.overallDiscountAmount) || 0
        }
      : {}),
    ...(q.transportationCharges ? { transportationCharges: Number(q.transportationCharges) || 0 } : {}),
    ...(q.loadingUnloadingCharges ? { loadingUnloadingCharges: Number(q.loadingUnloadingCharges) || 0 } : {}),
    ...(q.installationCharges ? { installationCharges: Number(q.installationCharges) || 0 } : {}),
    gstRate: typeof q.gstRate === 'number' ? q.gstRate : 18,
    gstAmount: Number(q.gstAmount) || 0,
    grandTotal: Number(q.grandTotal) || 0,
    paymentTerms: q.paymentTerms,
    notes: q.notes,
    signedByName: q.signedByName,
    signedByEmail: q.signedByEmail,
    signedAt: q.signedAt
  };
}

type RevisionComparable = Pick<
  SavedQuotation,
  | 'quotationDate'
  | 'validTillDate'
  | 'buyerName'
  | 'mobileNumber'
  | 'companyName'
  | 'email'
  | 'gstNumber'
  | 'address'
  | 'items'
  | 'overallDiscountType'
  | 'overallDiscountValue'
  | 'overallDiscountAmount'
  | 'transportationCharges'
  | 'loadingUnloadingCharges'
  | 'installationCharges'
  | 'gstRate'
  | 'grandTotal'
  | 'paymentTerms'
  | 'notes'
>;

const revisionFingerprint = (q: RevisionComparable): string => {
  const s = (v?: string) => (v || '').trim();
  const n = (v?: number) => Math.round((Number(v) || 0) * 100);
  return JSON.stringify({
    quotationDate: s(q.quotationDate),
    validTillDate: s(q.validTillDate),
    buyerName: s(q.buyerName),
    mobileNumber: s(q.mobileNumber),
    companyName: s(q.companyName),
    email: s(q.email),
    gstNumber: s(q.gstNumber),
    address: s(q.address),
    gstRate: n(q.gstRate),
    overallDiscountType: q.overallDiscountType || 'amount',
    overallDiscountValue: n(q.overallDiscountValue),
    overallDiscountAmount: n(q.overallDiscountAmount),
    transportationCharges: n(q.transportationCharges),
    loadingUnloadingCharges: n(q.loadingUnloadingCharges),
    installationCharges: n(q.installationCharges),
    grandTotal: n(q.grandTotal),
    paymentTerms: s(q.paymentTerms),
    notes: s(q.notes),
    items: (q.items || []).map((it) => ({
      productName: s(it.productName),
      category: s(it.category),
      variantId: s(it.variantId),
      specs: s(it.defaultSpecs),
      optionalSpecs: it.optionalSpecs || {},
      remarks: s(it.remarks),
      imageKey: it.imageRemoved
        ? 'REMOVED'
        : it.imageSrc
          ? `${it.imageSrc.length}:${it.imageSrc.slice(0, 64)}:${it.imageSrc.slice(-32)}`
          : '',
      unitPrice: n(it.unitPrice),
      quantity: n(it.quantity),
      discountPct: n(it.discountPct)
    }))
  });
};

/** True when the edited quotation differs from the saved one in a way that deserves a new revision. */
export function hasQuotationContentChanged(prev: RevisionComparable, next: RevisionComparable): boolean {
  return revisionFingerprint(prev) !== revisionFingerprint(next);
}

export interface QuotationClientPrefill {
  buyerName?: string;
  mobileNumber?: string;
  companyName?: string;
  email?: string;
  gstNumber?: string;
  address?: string;
}

export interface ClientQuotationGroup {
  groupKey: string;
  displayName: string;
  companyName?: string;
  primaryMobile: string;
  mobiles: string[];
  email?: string;
  gstNumber?: string;
  address?: string;
  quotations: SavedQuotation[];
  totalValue: number;
  revisedCount: number;
  convertedCount: number;
  latestDate: string;
  latestTimestamp: number;
}

const GENERIC_CLIENT_NAMES = new Set(['na', 'n/a', 'none', 'nil', 'unknown', 'customer', 'client']);

export function normalizeClientPhone(phone?: string): string {
  const digits = (phone || '').replace(/\D+/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  if (digits.length >= 7) return digits;
  return '';
}

export function normalizeClientText(value?: string): string {
  const cleaned = (value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (cleaned.length < 2 || GENERIC_CLIENT_NAMES.has(cleaned)) return '';
  return cleaned;
}

function toTimestampMs(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const t = Date.parse(val);
    return Number.isNaN(t) ? 0 : t;
  }
  if (typeof val?.toMillis === 'function') {
    try {
      return val.toMillis();
    } catch {
      return 0;
    }
  }
  if (typeof val?.seconds === 'number') {
    return val.seconds * 1000;
  }
  return 0;
}

function getQuotationSortTimestamp(q: SavedQuotation): number {
  return (
    toTimestampMs(q.updatedAt) ||
    toTimestampMs(q.revisionDate) ||
    toTimestampMs(q.createdAt) ||
    toTimestampMs(q.quotationDate)
  );
}

/**
 * Centralizes quotations belonging to the same client (matched by normalized mobile number,
 * customer name, company name, or quotation number) into unified client groups.
 */
export function groupQuotationsByClient(quotations: SavedQuotation[]): ClientQuotationGroup[] {
  const n = quotations.length;
  if (n === 0) return [];

  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    let root = i;
    while (parent[root] !== root) root = parent[root];
    let cur = i;
    while (parent[cur] !== root) {
      const next = parent[cur];
      parent[cur] = root;
      cur = next;
    }
    return root;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const byPhone = new Map<string, number>();
  const byBuyer = new Map<string, number>();
  const byCompany = new Map<string, number>();
  const byQuoteNo = new Map<string, number>();

  const linkKey = (map: Map<string, number>, key: string, idx: number) => {
    if (!key) return;
    const prev = map.get(key);
    if (prev !== undefined) {
      union(prev, idx);
    } else {
      map.set(key, idx);
    }
  };

  quotations.forEach((q, idx) => {
    linkKey(byPhone, normalizeClientPhone(q.mobileNumber), idx);
    linkKey(byBuyer, normalizeClientText(q.buyerName), idx);
    linkKey(byCompany, normalizeClientText(q.companyName), idx);
    linkKey(byQuoteNo, (q.quotationNo || '').trim().toLowerCase(), idx);
  });

  const buckets = new Map<number, SavedQuotation[]>();
  quotations.forEach((q, idx) => {
    const root = find(idx);
    const list = buckets.get(root);
    if (list) list.push(q);
    else buckets.set(root, [q]);
  });

  const groups: ClientQuotationGroup[] = [];
  buckets.forEach((list) => {
    const sorted = [...list].sort(
      (a, b) => getQuotationSortTimestamp(b) - getQuotationSortTimestamp(a)
    );
    const latest = sorted[0];

    const phoneSet = new Set<string>();
    const mobiles: string[] = [];
    sorted.forEach((q) => {
      const raw = (q.mobileNumber || '').trim();
      const norm = normalizeClientPhone(raw);
      const dedupeKey = norm || raw.toLowerCase();
      if (raw && !phoneSet.has(dedupeKey)) {
        phoneSet.add(dedupeKey);
        mobiles.push(raw);
      }
    });

    const firstWith = <K extends keyof SavedQuotation>(field: K): string => {
      for (const q of sorted) {
        const val = q[field];
        if (typeof val === 'string' && val.trim()) return val.trim();
      }
      return '';
    };

    const displayName = firstWith('buyerName') || firstWith('companyName') || 'Unnamed Client';
    const companyName = firstWith('companyName') || undefined;
    const primaryMobile = mobiles[0] || '';
    const email = firstWith('email') || undefined;
    const gstNumber = firstWith('gstNumber') || undefined;
    const address = firstWith('address') || undefined;

    const stablePhone = normalizeClientPhone(primaryMobile);
    const stableBuyer = normalizeClientText(displayName);
    const stableCompany = normalizeClientText(companyName);
    const groupKey = stablePhone
      ? `phone:${stablePhone}`
      : stableBuyer
      ? `buyer:${stableBuyer}`
      : stableCompany
      ? `company:${stableCompany}`
      : `doc:${latest.id}`;

    const totalValue = sorted.reduce((sum, q) => sum + (Number(q.grandTotal) || 0), 0);
    const revisedCount = sorted.filter((q) => getQuotationRevisionNo(q) > 1).length;
    const convertedCount = sorted.filter(
      (q) => q.status === 'converted' || Boolean(q.convertedOrderId)
    ).length;

    groups.push({
      groupKey,
      displayName,
      companyName,
      primaryMobile,
      mobiles,
      email,
      gstNumber,
      address,
      quotations: sorted,
      totalValue,
      revisedCount,
      convertedCount,
      latestDate: getQuotationRevisionDate(latest) || latest.quotationDate || '',
      latestTimestamp: getQuotationSortTimestamp(latest)
    });
  });

  return groups.sort((a, b) => b.latestTimestamp - a.latestTimestamp);
}

export function findMatchingClientGroup(
  groups: ClientQuotationGroup[],
  criteria: {
    mobileNumber?: string;
    buyerName?: string;
    companyName?: string;
    quotationNo?: string;
  }
): ClientQuotationGroup | null {
  const phoneKey = normalizeClientPhone(criteria.mobileNumber);
  const buyerKey = normalizeClientText(criteria.buyerName);
  const companyKey = normalizeClientText(criteria.companyName);
  const quoteKey = (criteria.quotationNo || '').trim().toLowerCase();

  if (!phoneKey && !buyerKey && !companyKey && !quoteKey) return null;

  for (const g of groups) {
    if (phoneKey && g.mobiles.some((m) => normalizeClientPhone(m) === phoneKey)) return g;
    if (quoteKey && g.quotations.some((q) => (q.quotationNo || '').trim().toLowerCase() === quoteKey)) {
      return g;
    }
    if (
      buyerKey &&
      g.quotations.some((q) => normalizeClientText(q.buyerName) === buyerKey)
    ) {
      return g;
    }
    if (
      companyKey &&
      g.quotations.some((q) => normalizeClientText(q.companyName) === companyKey)
    ) {
      return g;
    }
  }
  return null;
}

export function generateDefaultPiNo(quotationNo?: string): string {
  const digits = (quotationNo || '').replace(/\D+/g, '').slice(-6);
  const suffix = digits || Math.floor(100000 + Math.random() * 900000).toString();
  return `PI-SRK-${suffix}`;
}

export function generateDefaultTaxInvoiceNo(quotationNo?: string, dateStr?: string): string {
  const d = dateStr ? new Date(dateStr) : new Date();
  const validDate = Number.isNaN(d.getTime()) ? new Date() : d;
  const year = validDate.getFullYear();
  const month = validDate.getMonth() + 1;
  const fyStart = month >= 4 ? year % 100 : (year - 1) % 100;
  const fyEnd = (fyStart + 1) % 100;
  const fyLabel = `${String(fyStart).padStart(2, '0')}-${String(fyEnd).padStart(2, '0')}`;
  const digits = (quotationNo || '').replace(/\D+/g, '').slice(-4);
  const suffix = digits || Math.floor(1000 + Math.random() * 9000).toString();
  return `SRK/${fyLabel}/${suffix}`;
}

export function isQuotationCustomized(q: Pick<SavedQuotation, 'isCustomized' | 'status'>): boolean {
  return Boolean(q.isCustomized) || q.status === 'customized';
}

export function resolveSignerInfo(
  profile?: { displayName?: string; email?: string; role?: string } | null,
  user?: { displayName?: string | null; email?: string | null } | null
): { name: string; email: string; role: string } {
  const email = (profile?.email || user?.email || '').trim();
  const rawName = (profile?.displayName || user?.displayName || '').trim();

  let name = rawName;
  if (!name && email) {
    const prefix = email.split('@')[0] || '';
    name = prefix
      .replace(/[._-]+/g, ' ')
      .trim()
      .replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
  if (!name) {
    name = 'SRK Authorised Signatory';
  }

  return {
    name,
    email,
    role: profile?.role || 'staff'
  };
}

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

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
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

const QUOTATIONS_PATH = 'quotations';
const getQuotationsCollection = () => collection(db, QUOTATIONS_PATH);

const sanitizeForFirestore = (obj: Record<string, any>): Record<string, any> => {
  const result: Record<string, any> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val === undefined) continue;
    if (Array.isArray(val)) {
      result[key] = val.map((v) =>
        v && typeof v === 'object' ? sanitizeForFirestore(v) : v
      );
    } else if (val && typeof val === 'object' && !(val instanceof Date)) {
      result[key] = sanitizeForFirestore(val);
    } else {
      result[key] = val;
    }
  }
  return result;
};

const QUOTATIONS_CACHE_TTL_MS = 10 * 60 * 1000;
const QUOTATIONS_QUERY_LIMIT = 500;
let quotationsCache: SavedQuotation[] | null = null;
let quotationsLastFetchedAt = 0;
let quotationsInFlight: Promise<SavedQuotation[]> | null = null;
const quotationListeners = new Set<(quotations: SavedQuotation[]) => void>();

function notifyQuotationListeners(list: SavedQuotation[]) {
  quotationsCache = list;
  quotationListeners.forEach((cb) => {
    try {
      cb(list);
    } catch {}
  });
}

async function fetchQuotationsCached(force = false): Promise<SavedQuotation[]> {
  const now = Date.now();
  if (!force && quotationsCache && now - quotationsLastFetchedAt < QUOTATIONS_CACHE_TTL_MS) {
    return quotationsCache;
  }
  if (!force && quotationsInFlight) return quotationsInFlight;

  const run = (async (): Promise<SavedQuotation[]> => {
    const serverRes = await fetchServerCachedCollection<SavedQuotation>('quotations', force);
    if (serverRes.ok) {
      if (!serverRes.stale) quotationsLastFetchedAt = Date.now();
      notifyQuotationListeners(serverRes.docs);
      return serverRes.docs;
    }
    if (serverRes.quotaExceeded) {
      return quotationsCache || [];
    }
    const q = query(getQuotationsCollection(), orderBy('createdAt', 'desc'), limit(QUOTATIONS_QUERY_LIMIT));
    const snapshot = await getDocs(q);
    const list = snapshot.docs.map((d) => ({
      id: d.id,
      docId: d.id,
      ...d.data()
    })) as SavedQuotation[];
    if (!snapshot.empty || !snapshot.metadata.fromCache) {
      quotationsLastFetchedAt = Date.now();
      notifyQuotationListeners(list);
    }
    return quotationsCache || list;
  })();

  quotationsInFlight = run;
  try {
    return await run;
  } finally {
    if (quotationsInFlight === run) quotationsInFlight = null;
  }
}

export const saveQuotation = async (
  quotationData: Omit<SavedQuotation, 'id' | 'docId' | 'createdAt' | 'updatedAt'>
): Promise<string> => {
  const cleanPayload = sanitizeForFirestore({
    ...quotationData,
    createdBy: quotationData.createdBy || auth.currentUser?.email || 'staff'
  });

  const attemptWrite = async () =>
    addDoc(getQuotationsCollection(), {
      ...cleanPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

  try {
    let docRef;
    try {
      docRef = await attemptWrite();
    } catch (firstErr: any) {
      const code = String(firstErr?.code || firstErr?.message || '').toLowerCase();
      if (auth.currentUser && code.includes('permission')) {
        // Self-heal stale ID tokens that were minted before custom role claims were applied
        await auth.currentUser.getIdToken(true);
        docRef = await attemptWrite();
      } else {
        throw firstErr;
      }
    }
    const created = {
      ...cleanPayload,
      id: docRef.id,
      docId: docRef.id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    } as SavedQuotation;
    notifyQuotationListeners([created, ...(quotationsCache || [])]);
    invalidateServerCollectionCache('quotations');
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, QUOTATIONS_PATH);
  }
};

export const updateQuotation = async (
  docId: string,
  updates: Partial<Omit<SavedQuotation, 'id' | 'docId' | 'createdAt'>>
): Promise<void> => {
  const docPath = `${QUOTATIONS_PATH}/${docId}`;
  const cleanUpdates = sanitizeForFirestore(updates);

  const attemptUpdate = async () =>
    updateDoc(doc(db, QUOTATIONS_PATH, docId), {
      ...cleanUpdates,
      updatedAt: serverTimestamp()
    });

  try {
    try {
      await attemptUpdate();
    } catch (firstErr: any) {
      const code = String(firstErr?.code || firstErr?.message || '').toLowerCase();
      if (auth.currentUser && code.includes('permission')) {
        await auth.currentUser.getIdToken(true);
        await attemptUpdate();
      } else {
        throw firstErr;
      }
    }
    if (quotationsCache) {
      notifyQuotationListeners(
        quotationsCache.map((q) =>
          q.docId === docId || q.id === docId
            ? { ...q, ...cleanUpdates, updatedAt: new Date().toISOString() }
            : q
        )
      );
    }
    invalidateServerCollectionCache('quotations');
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
};

export const deleteQuotation = async (docId: string): Promise<void> => {
  const docPath = `${QUOTATIONS_PATH}/${docId}`;
  try {
    await deleteDoc(doc(db, QUOTATIONS_PATH, docId));
    if (quotationsCache) {
      notifyQuotationListeners(quotationsCache.filter((q) => q.docId !== docId && q.id !== docId));
    }
    invalidateServerCollectionCache('quotations');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
};

export const subscribeToQuotations = (
  callback: (quotations: SavedQuotation[]) => void,
  onError?: (err: Error) => void
) => {
  let active = true;
  quotationListeners.add(callback);

  if (quotationsCache) {
    callback(quotationsCache);
  }

  void fetchQuotationsCached(false)
    .then((list) => {
      if (active) callback(list);
    })
    .catch((error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, QUOTATIONS_PATH);
      } catch (wrappedErr) {
        if (active && onError && wrappedErr instanceof Error) {
          onError(wrappedErr);
        }
        if (active && !quotationsCache) {
          callback([]);
        }
      }
    });

  return () => {
    active = false;
    quotationListeners.delete(callback);
  };
};
