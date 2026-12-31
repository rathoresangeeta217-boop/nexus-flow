import { collection, addDoc, getDocs, getDoc, updateDoc, orderBy, query, serverTimestamp, doc, deleteDoc, limit, writeBatch } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { db, auth } from './firebase';
import { fetchServerCachedCollection, invalidateServerCollectionCache } from './cachedCollectionApi';

export interface VendorSpecField {
  label: string;
  value: string;
}

export interface VendorProduct {
  id: string;
  title: string;
  specification: string;
  specFields?: VendorSpecField[];
  price: number;
  metric?: string;
  imageData?: string;
  createdAt?: string;
}

export interface Vendor {
  id: string;
  docId?: string;
  name: string;
  contactPerson?: string;
  category?: string;
  email?: string;
  phone?: string;
  gst?: string;
  address?: string;
  additionalDetails?: string;
  bankName?: string;
  accountName?: string;
  accountNumber?: string;
  ifscCode?: string;
  qrCodeData?: string;
  qrCodeName?: string;
  products?: VendorProduct[];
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

export const bulkSaveVendors = async (
  vendorsList: Partial<Vendor>[],
  onProgress?: (uploaded: number, total: number) => void
): Promise<number> => {
  if (!vendorsList || vendorsList.length === 0) return 0;

  const BATCH_SIZE = 400;
  const colRef = getVendorsCollection();
  const createdRecords: Vendor[] = [];
  let uploaded = 0;

  for (let i = 0; i < vendorsList.length; i += BATCH_SIZE) {
    const chunk = vendorsList.slice(i, i + BATCH_SIZE);
    const batch = writeBatch(db);

    for (const raw of chunk) {
      const clean = Object.fromEntries(
        Object.entries(raw).filter(([_, v]) => v !== undefined && v !== null && String(v).trim() !== '')
      );
      if (!clean.name) continue;
      const newDocRef = doc(colRef);
      batch.set(newDocRef, {
        ...clean,
        createdAt: serverTimestamp(),
      });
      createdRecords.push({
        ...(clean as any),
        id: newDocRef.id,
        docId: newDocRef.id,
        createdAt: new Date().toISOString(),
      } as Vendor);
    }

    await batch.commit();
    uploaded += chunk.length;
    if (onProgress) onProgress(uploaded, vendorsList.length);
  }

  if (createdRecords.length > 0) {
    notifyVendorListeners([...createdRecords, ...(vendorsCache || [])]);
    invalidateServerCollectionCache('vendors');
  }
  return createdRecords.length;
};

export const deleteVendor = async (docId: string) => {
  await deleteDoc(doc(db, 'vendors', docId));
  if (vendorsCache) {
    notifyVendorListeners(vendorsCache.filter(v => v.docId !== docId && v.id !== docId));
  }
  invalidateServerCollectionCache('vendors');
};

export const addProductToVendor = async (
  vendorDocId: string,
  productInput: Omit<VendorProduct, 'id' | 'createdAt'>
): Promise<VendorProduct> => {
  const cleanProduct: VendorProduct = {
    id: `vp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: productInput.title.trim(),
    specification: productInput.specification.trim(),
    price: Number(productInput.price) || 0,
    metric: (productInput.metric || 'Pcs').trim() || 'Pcs',
    createdAt: new Date().toISOString(),
  };
  if (productInput.specFields && productInput.specFields.length > 0) {
    cleanProduct.specFields = productInput.specFields
      .map(f => ({ label: f.label.trim(), value: f.value.trim() }))
      .filter(f => f.label && f.value);
  }
  if (productInput.imageData) {
    cleanProduct.imageData = productInput.imageData;
  }

  const vendorRef = doc(db, 'vendors', vendorDocId);
  let existingProducts: VendorProduct[] = [];
  const cachedVendor = vendorsCache?.find(v => v.docId === vendorDocId || v.id === vendorDocId);
  if (cachedVendor && Array.isArray(cachedVendor.products)) {
    existingProducts = cachedVendor.products;
  } else {
    const snap = await getDoc(vendorRef);
    if (snap.exists() && Array.isArray(snap.data().products)) {
      existingProducts = snap.data().products as VendorProduct[];
    }
  }

  const updatedProducts = [cleanProduct, ...existingProducts];
  await updateDoc(vendorRef, { products: updatedProducts });

  if (vendorsCache) {
    const updatedList = vendorsCache.map(v =>
      (v.docId === vendorDocId || v.id === vendorDocId)
        ? { ...v, products: updatedProducts }
        : v
    );
    notifyVendorListeners(updatedList);
  }
  invalidateServerCollectionCache('vendors');
  return cleanProduct;
};

export const removeProductFromVendor = async (
  vendorDocId: string,
  productId: string
): Promise<void> => {
  const vendorRef = doc(db, 'vendors', vendorDocId);
  let existingProducts: VendorProduct[] = [];
  const cachedVendor = vendorsCache?.find(v => v.docId === vendorDocId || v.id === vendorDocId);
  if (cachedVendor && Array.isArray(cachedVendor.products)) {
    existingProducts = cachedVendor.products;
  } else {
    const snap = await getDoc(vendorRef);
    if (snap.exists() && Array.isArray(snap.data().products)) {
      existingProducts = snap.data().products as VendorProduct[];
    }
  }

  const updatedProducts = existingProducts.filter(p => p.id !== productId);
  await updateDoc(vendorRef, { products: updatedProducts });

  if (vendorsCache) {
    const updatedList = vendorsCache.map(v =>
      (v.docId === vendorDocId || v.id === vendorDocId)
        ? { ...v, products: updatedProducts }
        : v
    );
    notifyVendorListeners(updatedList);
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
