import {
  collection,
  addDoc,
  orderBy,
  query,
  serverTimestamp,
  doc,
  onSnapshot,
  updateDoc,
  deleteDoc,
  where,
  getDocs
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
  try {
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
    const docRef = await addDoc(collection(db, PROJECTS_PATH), {
      ...clean,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, PROJECTS_PATH);
  }
};

export const updateCustomizedProject = async (
  docId: string,
  updates: Partial<Omit<CustomizedProject, 'id' | 'docId' | 'createdAt'>>
): Promise<void> => {
  const docPath = `${PROJECTS_PATH}/${docId}`;
  try {
    const clean = sanitizePayload(updates);
    await updateDoc(doc(db, PROJECTS_PATH, docId), {
      ...clean,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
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
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
};

export const subscribeToCustomizedProjects = (
  callback: (projects: CustomizedProject[]) => void,
  onError?: (err: Error) => void
) => {
  const q = query(collection(db, PROJECTS_PATH), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        id: d.id,
        docId: d.id,
        ...d.data()
      })) as CustomizedProject[];
      callback(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, PROJECTS_PATH);
      } catch (wrappedErr) {
        if (onError && wrappedErr instanceof Error) onError(wrappedErr);
        callback([]);
      }
    }
  );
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
  const q = query(collection(db, PROJECT_PRODUCTS_PATH), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => ({
        id: d.id,
        docId: d.id,
        ...d.data()
      })) as CustomizedProjectProduct[];
      callback(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, PROJECT_PRODUCTS_PATH);
      } catch (wrappedErr) {
        if (onError && wrappedErr instanceof Error) onError(wrappedErr);
        callback([]);
      }
    }
  );
};
