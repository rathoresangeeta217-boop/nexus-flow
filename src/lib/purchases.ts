import { collection, addDoc, getDocs, orderBy, query, serverTimestamp, doc, deleteDoc, updateDoc, limit } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { db, auth } from './firebase';
import { fetchServerCachedCollection, invalidateServerCollectionCache } from './cachedCollectionApi';

export interface PurchaseDetails {
  projectId?: string;
  projectName?: string;
  productName?: string;
  specification?: string;
  price?: string;
  vendorId?: string;
  vendorName?: string;
  details?: string;
  productImageName?: string;
  productImageData?: string;
  poNumber?: string;
  productId?: string;
  quantity?: string;
  measuringMetric?: string;
  totalUnitPrice?: string;
  perUnitPrice?: string;
  advancePayment?: string;
  gstPercent?: number;
  eta?: string;
  deliveryQC?: any;
}

export interface Purchase {
  id: string;
  docId?: string;
  productName: string;
  vendorName: string;
  price: string;
  status: string;
  createdAt: any;
  details?: PurchaseDetails;
}

const getPurchasesCollection = () => collection(db, 'purchases');

const PURCHASES_CACHE_TTL_MS = 10 * 60 * 1000;
const PURCHASES_QUERY_LIMIT = 500;
let purchasesCache: Purchase[] | null = null;
let purchasesLastFetchedAt = 0;
let purchasesInFlight: Promise<Purchase[]> | null = null;
const purchaseListeners = new Set<(purchases: Purchase[]) => void>();

function notifyPurchaseListeners(list: Purchase[]) {
  purchasesCache = list;
  purchaseListeners.forEach((cb) => {
    try {
      cb(list);
    } catch {}
  });
}

async function fetchPurchasesCached(force = false): Promise<Purchase[]> {
  const now = Date.now();
  if (!force && purchasesCache && now - purchasesLastFetchedAt < PURCHASES_CACHE_TTL_MS) {
    return purchasesCache;
  }
  if (!force && purchasesInFlight) return purchasesInFlight;

  const run = (async (): Promise<Purchase[]> => {
    try {
      const serverRes = await fetchServerCachedCollection<Purchase>('purchases', force);
      if (serverRes.ok) {
        if (!serverRes.stale) purchasesLastFetchedAt = Date.now();
        notifyPurchaseListeners(serverRes.docs);
        return serverRes.docs;
      }
      if (serverRes.quotaExceeded) {
        return purchasesCache || [];
      }
      const q = query(getPurchasesCollection(), orderBy('createdAt', 'desc'), limit(PURCHASES_QUERY_LIMIT));
      const snapshot = await getDocs(q);
      const purchases = snapshot.docs.map(d => ({
        ...d.data(),
        id: d.data().id || d.id,
        docId: d.id
      })) as Purchase[];
      if (!snapshot.empty || !snapshot.metadata.fromCache) {
        purchasesLastFetchedAt = Date.now();
        notifyPurchaseListeners(purchases);
      }
      return purchasesCache || purchases;
    } catch (error) {
      console.warn("Error fetching purchases:", error);
      return purchasesCache || [];
    }
  })();

  purchasesInFlight = run;
  try {
    return await run;
  } finally {
    if (purchasesInFlight === run) purchasesInFlight = null;
  }
}

const removeUndefined = (obj: any): any => {
  if (Array.isArray(obj)) {
    return obj.map(removeUndefined);
  }
  if (obj !== null && typeof obj === 'object') {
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

export const savePurchase = async (purchaseData: Partial<Purchase>) => {
  let finalData = removeUndefined(purchaseData);
  delete finalData.docId;

  if (purchaseData.docId) {
    const docRef = doc(db, 'purchases', purchaseData.docId);
    await updateDoc(docRef, finalData);
    const list = purchasesCache ? [...purchasesCache] : [];
    const idx = list.findIndex(p => p.docId === purchaseData.docId);
    if (idx >= 0) {
      list[idx] = { ...list[idx], ...finalData, docId: purchaseData.docId };
      notifyPurchaseListeners(list);
    }
    invalidateServerCollectionCache('purchases');
    return purchaseData.docId;
  }

  const docRef = await addDoc(getPurchasesCollection(), {
    ...finalData,
    createdAt: serverTimestamp()
  });
  const created = {
    ...finalData,
    id: finalData.id || docRef.id,
    docId: docRef.id,
    createdAt: new Date().toISOString()
  } as Purchase;
  notifyPurchaseListeners([created, ...(purchasesCache || [])]);
  invalidateServerCollectionCache('purchases');
  return docRef.id;
};

export const deletePurchase = async (docId: string) => {
  await deleteDoc(doc(db, 'purchases', docId));
  if (purchasesCache) {
    notifyPurchaseListeners(purchasesCache.filter(p => p.docId !== docId));
  }
  invalidateServerCollectionCache('purchases');
};

export const subscribeToPurchases = (callback: (purchases: Purchase[]) => void) => {
  let active = true;
  purchaseListeners.add(callback);

  if (purchasesCache) {
    callback(purchasesCache);
  }

  const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
    if (!active) return;
    if (user) {
      void fetchPurchasesCached(false).then((list) => {
        if (active) callback(list);
      });
    } else {
      callback([]);
    }
  });

  return () => {
    active = false;
    purchaseListeners.delete(callback);
    unsubscribeAuth();
  };
};
