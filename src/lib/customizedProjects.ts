import {
  collection,
  addDoc,
  setDoc,
  orderBy,
  query,
  serverTimestamp,
  doc,
  onSnapshot,
  updateDoc,
  deleteDoc,
  where,
  getDocs,
  getDocsFromCache
} from 'firebase/firestore';
import { db, auth } from './firebase';
import { deleteProduct } from './products';

export type CustomizedProjectStatus = 'active' | 'in_progress' | 'completed';

export interface CustomizedProject {
  id: string;
  docId?: string;
  projectName: string;
  clientName?: string;
  companyName?: string;
  mobileNumber?: string;
  location?: string;
  linkedQuotationId?: string;
  linkedQuotationNo?: string;
  description?: string;
  coverImage?: string;
  status: CustomizedProjectStatus;
  createdBy?: string;
  createdAt: any;
  updatedAt?: any;
}

export interface CustomizedProjectProduct {
  id: string;
  docId?: string;
  projectId: string;
  productName: string;
  category: string;
  dimensions?: string;
  materialFinish?: string;
  color?: string;
  quantity: number;
  unitPrice: number;
  specifications?: string;
  imageData?: string;
  createdBy?: string;
  createdAt: any;
  updatedAt?: any;
}

export const CUSTOM_PRODUCT_CATEGORIES = [
  'Workstation',
  'Executive Table',
  'Conference Table',
  'Reception Table',
  'Workstation Chair',
  'Almera / Storage',
  'Cabinet & Locker',
  'Custom Furniture'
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

const PROJECTS_PATH = 'customized_projects';
const PROJECT_PRODUCTS_PATH = 'customized_project_products';
const PROJECTS_CACHE_KEY = 'srk_customized_projects_cache_v1';
const LEGACY_PRODUCTS_CACHE_KEY = 'srk_customized_project_products_cache_v1';

const projectListeners = new Set<(projects: CustomizedProject[]) => void>();
const legacyProductListeners = new Set<(products: CustomizedProjectProduct[]) => void>();

function readCache<T>(key: string): T[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCache<T>(key: string, items: T[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(items));
  } catch {
    try {
      const compact = items.map((item: any) => ({
        ...item,
        coverImage:
          typeof item?.coverImage === 'string' && item.coverImage.length > 40000
            ? ''
            : item?.coverImage,
        imageData:
          typeof item?.imageData === 'string' && item.imageData.length > 40000
            ? ''
            : item?.imageData
      }));
      window.localStorage.setItem(key, JSON.stringify(compact));
    } catch {
      // Ignore storage quota errors
    }
  }
}

let cachedProjects: CustomizedProject[] = readCache<CustomizedProject>(PROJECTS_CACHE_KEY);
let cachedLegacyProducts: CustomizedProjectProduct[] = readCache<CustomizedProjectProduct>(
  LEGACY_PRODUCTS_CACHE_KEY
);

function getTimestampMillis(ts: any): number {
  if (!ts) return 0;
  if (typeof ts?.toMillis === 'function') return ts.toMillis();
  if (typeof ts?.seconds === 'number') return ts.seconds * 1000;
  const parsed = Date.parse(String(ts));
  return Number.isFinite(parsed) ? parsed : 0;
}

function sortByCreatedDesc<T extends { createdAt?: any }>(list: T[]): T[] {
  return [...list].sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
}

function notifyProjectListeners() {
  const snapshot = [...cachedProjects];
  projectListeners.forEach((cb) => cb(snapshot));
}

function notifyLegacyProductListeners() {
  const snapshot = [...cachedLegacyProducts];
  legacyProductListeners.forEach((cb) => cb(snapshot));
}

function isQuotaOrNetworkError(error: unknown): boolean {
  const msg = String((error as any)?.message || (error as any)?.code || '').toLowerCase();
  return (
    msg.includes('resource-exhausted') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('429') ||
    msg.includes('unavailable')
  );
}

const sanitizePayload = (obj: Record<string, any>): Record<string, any> => {
  const clean: Record<string, any> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val === undefined) continue;
    clean[key] = val;
  }
  return clean;
};

export const createCustomizedProject = async (
  data: Omit<CustomizedProject, 'id' | 'docId' | 'createdAt' | 'updatedAt'>
): Promise<string> => {
  const clean = sanitizePayload({
    ...data,
    projectName: data.projectName.trim().slice(0, 200),
    clientName: data.clientName?.trim().slice(0, 150) || '',
    companyName: data.companyName?.trim().slice(0, 200) || '',
    mobileNumber: data.mobileNumber?.trim().slice(0, 40) || '',
    location: data.location?.trim().slice(0, 200) || '',
    description: data.description?.trim().slice(0, 2000) || '',
    status: data.status || 'active',
    createdBy: data.createdBy || auth.currentUser?.email || 'staff'
  });

  try {
    const docRef = await addDoc(collection(db, PROJECTS_PATH), {
      ...clean,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    const nowIso = new Date().toISOString();
    const created: CustomizedProject = {
      id: docRef.id,
      docId: docRef.id,
      ...(clean as any),
      createdAt: nowIso,
      updatedAt: nowIso
    };
    cachedProjects = [created, ...cachedProjects.filter((p) => (p.docId || p.id) !== docRef.id)];
    writeCache(PROJECTS_CACHE_KEY, cachedProjects);
    notifyProjectListeners();
    return docRef.id;
  } catch (error) {
    if (isQuotaOrNetworkError(error)) {
      const localId = `proj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      const nowIso = new Date().toISOString();
      const created: CustomizedProject = {
        id: localId,
        docId: localId,
        ...(clean as any),
        createdAt: nowIso,
        updatedAt: nowIso
      };
      cachedProjects = [created, ...cachedProjects];
      writeCache(PROJECTS_CACHE_KEY, cachedProjects);
      notifyProjectListeners();
      return localId;
    }
    handleFirestoreError(error, OperationType.CREATE, PROJECTS_PATH);
  }
};

export const updateCustomizedProject = async (
  docId: string,
  updates: Partial<Omit<CustomizedProject, 'id' | 'docId' | 'createdAt'>>
): Promise<void> => {
  const docPath = `${PROJECTS_PATH}/${docId}`;
  const clean = sanitizePayload(updates);
  const nowIso = new Date().toISOString();
  try {
    await setDoc(
      doc(db, PROJECTS_PATH, docId),
      {
        ...clean,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
  } catch (error) {
    if (!isQuotaOrNetworkError(error)) {
      handleFirestoreError(error, OperationType.UPDATE, docPath);
    }
  }
  const exists = cachedProjects.some((p) => (p.docId || p.id) === docId);
  if (exists) {
    cachedProjects = cachedProjects.map((p) =>
      (p.docId || p.id) === docId ? { ...p, ...clean, updatedAt: nowIso } : p
    );
  } else {
    cachedProjects = [
      {
        id: docId,
        docId,
        projectName: clean.projectName || 'Customized Project',
        status: clean.status || 'active',
        ...(clean as any),
        createdAt: nowIso,
        updatedAt: nowIso
      },
      ...cachedProjects
    ];
  }
  writeCache(PROJECTS_CACHE_KEY, cachedProjects);
  notifyProjectListeners();
};

export const deleteCustomizedProject = async (docId: string): Promise<void> => {
  const docPath = `${PROJECTS_PATH}/${docId}`;
  try {
    // Clean up legacy custom products belonging to this project
    const prodSnap = await getDocs(
      query(collection(db, PROJECT_PRODUCTS_PATH), where('projectId', '==', docId))
    );
    await Promise.all(prodSnap.docs.map((d) => deleteDoc(doc(db, PROJECT_PRODUCTS_PATH, d.id))));

    // Clean up full catalog products linked to this customized project
    const fullProdSnap = await getDocs(
      query(collection(db, 'products'), where('customizedProjectId', '==', docId))
    );
    await Promise.allSettled(
      fullProdSnap.docs.map((d) => deleteProduct(d.id, (d.data() as any)?.variants))
    );

    await deleteDoc(doc(db, PROJECTS_PATH, docId));
  } catch (error) {
    if (!isQuotaOrNetworkError(error)) {
      handleFirestoreError(error, OperationType.DELETE, docPath);
    }
  }
  cachedProjects = cachedProjects.filter((p) => (p.docId || p.id) !== docId);
  writeCache(PROJECTS_CACHE_KEY, cachedProjects);
  notifyProjectListeners();
};

export const subscribeToCustomizedProjects = (
  callback: (projects: CustomizedProject[]) => void,
  onError?: (err: Error) => void
) => {
  let active = true;
  let unsubscribeSnapshot: (() => void) | undefined;

  projectListeners.add(callback);
  if (cachedProjects.length > 0) {
    callback([...cachedProjects]);
  }

  const handleDocs = (docs: any[]) => {
    const list = sortByCreatedDesc(
      docs.map((d) => ({
        id: d.id,
        docId: d.id,
        ...d.data()
      })) as CustomizedProject[]
    );
    if (list.length > 0 || cachedProjects.length === 0) {
      cachedProjects = list;
      writeCache(PROJECTS_CACHE_KEY, list);
    }
    if (active) {
      callback([...cachedProjects]);
    }
  };

  // Immediately hydrate from Firestore's local IndexedDB cache (zero quota cost)
  void getDocsFromCache(collection(db, PROJECTS_PATH))
    .then((cacheSnap) => {
      if (active && cacheSnap.docs.length > 0) {
        handleDocs(cacheSnap.docs);
      }
    })
    .catch(() => {
      // ignore cache miss
    });

  const attachFallback = () => {
    if (!active) return;
    unsubscribeSnapshot = onSnapshot(
      collection(db, PROJECTS_PATH),
      (snapshot) => handleDocs(snapshot.docs),
      (fallbackErr) => {
        if (onError && fallbackErr instanceof Error) onError(fallbackErr);
        void getDocsFromCache(collection(db, PROJECTS_PATH))
          .then((cacheSnap) => {
            if (active && cacheSnap.docs.length > 0) {
              handleDocs(cacheSnap.docs);
            } else if (active) {
              callback([...cachedProjects]);
            }
          })
          .catch(() => {
            if (active) callback([...cachedProjects]);
          });
      }
    );
  };

  const q = query(collection(db, PROJECTS_PATH), orderBy('createdAt', 'desc'));
  unsubscribeSnapshot = onSnapshot(
    q,
    (snapshot) => handleDocs(snapshot.docs),
    (error) => {
      console.warn('Ordered customized_projects query failed, retrying unordered:', error);
      if (unsubscribeSnapshot) {
        unsubscribeSnapshot();
        unsubscribeSnapshot = undefined;
      }
      attachFallback();
    }
  );

  return () => {
    active = false;
    projectListeners.delete(callback);
    if (unsubscribeSnapshot) unsubscribeSnapshot();
  };
};

export const createCustomizedProjectProduct = async (
  data: Omit<CustomizedProjectProduct, 'id' | 'docId' | 'createdAt' | 'updatedAt'>
): Promise<string> => {
  try {
    const clean = sanitizePayload({
      ...data,
      productName: data.productName.trim().slice(0, 200),
      category: data.category.trim().slice(0, 120) || 'Custom Furniture',
      dimensions: data.dimensions?.trim().slice(0, 160) || '',
      materialFinish: data.materialFinish?.trim().slice(0, 200) || '',
      color: data.color?.trim().slice(0, 100) || '',
      quantity: Math.max(1, Number(data.quantity) || 1),
      unitPrice: Math.max(0, Number(data.unitPrice) || 0),
      specifications: data.specifications?.trim().slice(0, 2000) || '',
      createdBy: data.createdBy || auth.currentUser?.email || 'staff'
    });
    const docRef = await addDoc(collection(db, PROJECT_PRODUCTS_PATH), {
      ...clean,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, PROJECT_PRODUCTS_PATH);
  }
};

export const updateCustomizedProjectProduct = async (
  docId: string,
  updates: Partial<Omit<CustomizedProjectProduct, 'id' | 'docId' | 'createdAt'>>
): Promise<void> => {
  const docPath = `${PROJECT_PRODUCTS_PATH}/${docId}`;
  try {
    const clean = sanitizePayload(updates);
    await updateDoc(doc(db, PROJECT_PRODUCTS_PATH, docId), {
      ...clean,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
};

export const deleteCustomizedProjectProduct = async (docId: string): Promise<void> => {
  const docPath = `${PROJECT_PRODUCTS_PATH}/${docId}`;
  try {
    await deleteDoc(doc(db, PROJECT_PRODUCTS_PATH, docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
};

export const subscribeToCustomizedProjectProducts = (
  callback: (products: CustomizedProjectProduct[]) => void,
  onError?: (err: Error) => void
) => {
  let active = true;
  let unsubscribeSnapshot: (() => void) | undefined;

  legacyProductListeners.add(callback);
  if (cachedLegacyProducts.length > 0) {
    callback([...cachedLegacyProducts]);
  }

  const handleDocs = (docs: any[]) => {
    const list = sortByCreatedDesc(
      docs.map((d) => ({
        id: d.id,
        docId: d.id,
        ...d.data()
      })) as CustomizedProjectProduct[]
    );
    if (list.length > 0 || cachedLegacyProducts.length === 0) {
      cachedLegacyProducts = list;
      writeCache(LEGACY_PRODUCTS_CACHE_KEY, list);
    }
    if (active) {
      callback([...cachedLegacyProducts]);
    }
  };

  // Immediately hydrate from Firestore's local IndexedDB cache (zero quota cost)
  void getDocsFromCache(collection(db, PROJECT_PRODUCTS_PATH))
    .then((cacheSnap) => {
      if (active && cacheSnap.docs.length > 0) {
        handleDocs(cacheSnap.docs);
      }
    })
    .catch(() => {
      // ignore cache miss
    });

  const attachFallback = () => {
    if (!active) return;
    unsubscribeSnapshot = onSnapshot(
      collection(db, PROJECT_PRODUCTS_PATH),
      (snapshot) => handleDocs(snapshot.docs),
      (fallbackErr) => {
        if (onError && fallbackErr instanceof Error) onError(fallbackErr);
        void getDocsFromCache(collection(db, PROJECT_PRODUCTS_PATH))
          .then((cacheSnap) => {
            if (active && cacheSnap.docs.length > 0) {
              handleDocs(cacheSnap.docs);
            } else if (active) {
              callback([...cachedLegacyProducts]);
            }
          })
          .catch(() => {
            if (active) callback([...cachedLegacyProducts]);
          });
      }
    );
  };

  const q = query(collection(db, PROJECT_PRODUCTS_PATH), orderBy('createdAt', 'desc'));
  unsubscribeSnapshot = onSnapshot(
    q,
    (snapshot) => handleDocs(snapshot.docs),
    (error) => {
      console.warn('Ordered customized_project_products query failed, retrying unordered:', error);
      if (unsubscribeSnapshot) {
        unsubscribeSnapshot();
        unsubscribeSnapshot = undefined;
      }
      attachFallback();
    }
  );

  return () => {
    active = false;
    legacyProductListeners.delete(callback);
    if (unsubscribeSnapshot) unsubscribeSnapshot();
  };
};
