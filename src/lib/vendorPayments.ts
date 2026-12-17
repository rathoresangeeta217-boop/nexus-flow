import { collection, addDoc, getDocs, query, where, updateDoc, doc, serverTimestamp, deleteDoc, limit } from 'firebase/firestore';
import { db } from './firebase';
import { fetchServerCachedCollection, invalidateServerCollectionCache } from './cachedCollectionApi';

export interface VendorPaymentPhase {
  id: string;
  title: string;
  amount: string;
  status: 'Pending' | 'Paid' | 'Request Payment';
  utrNumber?: string;
  screenshotUrl?: string;
  date?: string;
  sourceType?: 'Bank' | 'Cash' | 'ICICI BANK' | 'ICICI' | 'Cheque';
  bankName?: 'SBI' | 'Union' | 'PNB' | 'ICICI' | 'PR';
}

export interface VendorPaymentRecord {
  id?: string;
  docId?: string;
  poNumber?: string;
  projectId?: string;
  projectName?: string;
  projectVendorId?: string;
  vendorName: string;
  totalAmount: string;
  phases: VendorPaymentPhase[];
  updatedAt?: any;
}

const getVendorPaymentsCollection = () => collection(db, 'vendor_payments');

const VENDOR_PAYMENTS_CACHE_TTL_MS = 10 * 60 * 1000;
const VENDOR_PAYMENTS_QUERY_LIMIT = 500;
let vendorPaymentsCache: VendorPaymentRecord[] | null = null;
let vendorPaymentsLastFetchedAt = 0;
let vendorPaymentsInFlight: Promise<VendorPaymentRecord[]> | null = null;
const vendorPaymentListeners = new Set<(payments: VendorPaymentRecord[]) => void>();

function notifyVendorPaymentListeners(list: VendorPaymentRecord[]) {
  vendorPaymentsCache = list;
  vendorPaymentListeners.forEach((cb) => {
    try {
      cb(list);
    } catch {}
  });
}

export const getAllVendorPayments = async (force = false): Promise<VendorPaymentRecord[]> => {
  const now = Date.now();
  if (!force && vendorPaymentsCache && now - vendorPaymentsLastFetchedAt < VENDOR_PAYMENTS_CACHE_TTL_MS) {
    return vendorPaymentsCache;
  }
  if (!force && vendorPaymentsInFlight) return vendorPaymentsInFlight;

  const run = (async (): Promise<VendorPaymentRecord[]> => {
    try {
      const serverRes = await fetchServerCachedCollection<VendorPaymentRecord>('vendor_payments', force);
      if (serverRes.ok) {
        if (!serverRes.stale) vendorPaymentsLastFetchedAt = Date.now();
        notifyVendorPaymentListeners(serverRes.docs);
        return serverRes.docs;
      }
      if (serverRes.quotaExceeded) {
        return vendorPaymentsCache || [];
      }
      const snapshot = await getDocs(query(getVendorPaymentsCollection(), limit(VENDOR_PAYMENTS_QUERY_LIMIT)));
      const payments = snapshot.docs.map(d => ({ docId: d.id, ...d.data() } as VendorPaymentRecord));
      if (!snapshot.empty || !snapshot.metadata.fromCache) {
        vendorPaymentsLastFetchedAt = Date.now();
        notifyVendorPaymentListeners(payments);
      }
      return vendorPaymentsCache || payments;
    } catch (error) {
      console.warn('Firestore fetch error in src/lib/vendorPayments.ts:', error);
      return vendorPaymentsCache || [];
    }
  })();

  vendorPaymentsInFlight = run;
  try {
    return await run;
  } finally {
    if (vendorPaymentsInFlight === run) vendorPaymentsInFlight = null;
  }
};

export const subscribeToVendorPayments = (callback: (payments: VendorPaymentRecord[]) => void) => {
  let active = true;
  vendorPaymentListeners.add(callback);

  if (vendorPaymentsCache) {
    callback(vendorPaymentsCache);
  }

  void getAllVendorPayments(false).then((list) => {
    if (active) callback(list);
  });

  return () => {
    active = false;
    vendorPaymentListeners.delete(callback);
  };
};

export const getPaymentForPO = async (poNumber: string): Promise<VendorPaymentRecord | null> => {
  if (vendorPaymentsCache) {
    const found = vendorPaymentsCache.find(p => p.poNumber === poNumber);
    if (found) return found;
  }
  const q = query(getVendorPaymentsCollection(), where("poNumber", "==", poNumber), limit(5));
  const snapshot = await getDocs(q);
  if (!snapshot.empty) {
    const docData = snapshot.docs[0];
    return { docId: docData.id, ...docData.data() } as VendorPaymentRecord;
  }
  return null;
};

export const getPaymentForProjectVendor = async (projectVendorId: string): Promise<VendorPaymentRecord | null> => {
  if (vendorPaymentsCache) {
    const found = vendorPaymentsCache.find(p => p.projectVendorId === projectVendorId);
    if (found) return found;
  }
  const q = query(getVendorPaymentsCollection(), where("projectVendorId", "==", projectVendorId), limit(5));
  const snapshot = await getDocs(q);
  if (!snapshot.empty) {
    const docData = snapshot.docs[0];
    return { docId: docData.id, ...docData.data() } as VendorPaymentRecord;
  }
  return null;
};

const removeUndefined = (obj: any): any => {
  if (Array.isArray(obj)) {
    return obj.map(removeUndefined);
  } else if (obj !== null && typeof obj === 'object') {
    const newObj: any = {};
    for (const key in obj) {
      if (obj[key] !== undefined) {
        newObj[key] = removeUndefined(obj[key]);
      }
    }
    return newObj;
  }
  return obj;
};

export const saveVendorPaymentRecord = async (record: Partial<VendorPaymentRecord>) => {
  try {
    const cleanData = removeUndefined(record);
    if (cleanData.docId) {
      const { docId, ...updateData } = cleanData;
      await updateDoc(doc(db, 'vendor_payments', docId), {
        ...updateData,
        updatedAt: serverTimestamp()
      });
      const updatedRec = { ...cleanData, docId } as VendorPaymentRecord;
      const list = vendorPaymentsCache ? [...vendorPaymentsCache] : [];
      const idx = list.findIndex(p => p.docId === docId);
      if (idx >= 0) list[idx] = { ...list[idx], ...updatedRec };
      else list.unshift(updatedRec);
      notifyVendorPaymentListeners(list);
      invalidateServerCollectionCache('vendor_payments');
      return docId;
    } else {
      const docRef = await addDoc(getVendorPaymentsCollection(), {
        ...cleanData,
        updatedAt: serverTimestamp()
      });
      const createdRec = { ...cleanData, docId: docRef.id } as VendorPaymentRecord;
      notifyVendorPaymentListeners([createdRec, ...(vendorPaymentsCache || [])]);
      invalidateServerCollectionCache('vendor_payments');
      return docRef.id;
    }
  } catch (err) {
    console.error("Firebase saveVendorPaymentRecord Error: ", err);
    throw err;
  }
};

export const deleteVendorPaymentRecord = async (docId: string) => {
  try {
    await deleteDoc(doc(db, 'vendor_payments', docId));
    if (vendorPaymentsCache) {
      notifyVendorPaymentListeners(vendorPaymentsCache.filter(p => p.docId !== docId));
    }
    invalidateServerCollectionCache('vendor_payments');
  } catch (err) {
    console.error("Firebase deleteVendorPaymentRecord Error: ", err);
    throw err;
  }
};
