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
  createdAt: any;
  updatedAt?: any;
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
  try {
    const cleanPayload = sanitizeForFirestore({
      ...quotationData,
      createdBy: quotationData.createdBy || auth.currentUser?.email || 'staff'
    });
    const docRef = await addDoc(getQuotationsCollection(), {
      ...cleanPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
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
  try {
    const cleanUpdates = sanitizeForFirestore(updates);
    await updateDoc(doc(db, QUOTATIONS_PATH, docId), {
      ...cleanUpdates,
      updatedAt: serverTimestamp()
    });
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
