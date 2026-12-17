import { collection, addDoc, getDocs, orderBy, query, serverTimestamp, doc, deleteDoc, limit } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { db, auth } from './firebase';
import { fetchServerCachedCollection, invalidateServerCollectionCache } from './cachedCollectionApi';

export interface Vendor {
  id: string;
  docId?: string;
  name: string;
  contactPerson?: string;
  category?: string;
  email?: string;
  phone?: string;
  address?: string;
  bankName?: string;
  accountName?: string;
  accountNumber?: string;
  ifscCode?: string;
  qrCodeData?: string;
  qrCodeName?: string;
  createdAt: any;
}

const getVendorsCollection = () => collection(db, 'vendors');

const VENDORS_CACHE_TTL_MS = 10 * 60 * 1000;
const VENDORS_QUERY_LIMIT = 500;
let vendorsCache: Vendor[] | null = null;
let vendorsLastFetchedAt = 0;
let vendorsInFlight: Promise<Vendor[]> | null = null;
const vendorListeners = new Set<(vendors: Vendor[]) => void>();

function notifyVendorListeners(list: Vendor[]) {
  vendorsCache = list;
  vendorListeners.forEach((cb) => {
    try {
      cb(list);
    } catch {}
  });
}

async function fetchVendorsCached(force = false): Promise<Vendor[]> {
  const now = Date.now();
  if (!force && vendorsCache && now - vendorsLastFetchedAt < VENDORS_CACHE_TTL_MS) {
    return vendorsCache;
  }
  if (!force && vendorsInFlight) return vendorsInFlight;

  const run = (async (): Promise<Vendor[]> => {
    try {
      const serverRes = await fetchServerCachedCollection<Vendor>('vendors', force);
      if (serverRes.ok) {
        if (!serverRes.stale) vendorsLastFetchedAt = Date.now();
        notifyVendorListeners(serverRes.docs);
        return serverRes.docs;
      }
      if (serverRes.quotaExceeded) {
        return vendorsCache || [];
      }
      const q = query(getVendorsCollection(), orderBy('createdAt', 'desc'), limit(VENDORS_QUERY_LIMIT));
      const snapshot = await getDocs(q);
      const vendors = snapshot.docs.map(docSnap => ({
        ...docSnap.data(),
        id: docSnap.id,
        docId: docSnap.id
      })) as Vendor[];
      if (!snapshot.empty || !snapshot.metadata.fromCache) {
        vendorsLastFetchedAt = Date.now();
        notifyVendorListeners(vendors);
      }
      return vendorsCache || vendors;
    } catch (error) {
      console.warn("Error fetching vendors:", error);
      return vendorsCache || [];
    }
  })();

  vendorsInFlight = run;
  try {
    return await run;
  } finally {
    if (vendorsInFlight === run) vendorsInFlight = null;
  }
}

export const saveVendor = async (vendorData: Partial<Vendor>) => {
  const finalData = Object.fromEntries(
    Object.entries(vendorData).filter(([_, v]) => v !== undefined)
  );
  const docRef = await addDoc(getVendorsCollection(), {
    ...finalData,
    createdAt: serverTimestamp()
  });
  const created = {
    ...finalData,
    id: docRef.id,
    docId: docRef.id,
    createdAt: new Date().toISOString()
  } as Vendor;
  notifyVendorListeners([created, ...(vendorsCache || [])]);
  invalidateServerCollectionCache('vendors');
  return docRef.id;
};

export const deleteVendor = async (docId: string) => {
  await deleteDoc(doc(db, 'vendors', docId));
  if (vendorsCache) {
    notifyVendorListeners(vendorsCache.filter(v => v.docId !== docId && v.id !== docId));
  }
  invalidateServerCollectionCache('vendors');
};

export const subscribeToVendors = (callback: (vendors: Vendor[]) => void) => {
  let active = true;
  vendorListeners.add(callback);

  if (vendorsCache) {
    callback(vendorsCache);
  }

  const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
    if (!active) return;
    if (user) {
      void fetchVendorsCached(false).then((list) => {
        if (active) callback(list);
      });
    } else {
      callback([]);
    }
  });

  return () => {
    active = false;
    vendorListeners.delete(callback);
    unsubscribeAuth();
  };
};

export const getAllVendors = async (force = false): Promise<Vendor[]> => {
  return fetchVendorsCached(force);
};
