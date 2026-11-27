import { collection, addDoc, getDocs, doc, deleteDoc, updateDoc, onSnapshot, query, where, orderBy, serverTimestamp, getDoc } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { db, auth } from './firebase';
import { getCachedOrders, setCachedOrders } from './ordersCache';

export interface OrderProduct {
  id: string;
  name: string;
  quantity: number;
  isDispatched: boolean;
  requiresInstallation?: boolean;
  dispatchedQuantity?: number;
  scheduledQuantity?: number; // Cumulative quantity already scheduled/dispatched across previous challans
  size?: string;
  image?: string;
  rate?: string;
  amount?: string;
  description?: string;
  details?: any;
}

export interface DeliveryChallanRecord {
  id: string;
  challanNumber: string;
  createdAt: string;
  vehicleNumber?: string;
  driverName?: string;
  driverMobile?: string;
  logisticCharges?: string;
  reasonForTransport?: string;
  items: {
    productId?: string;
    name: string;
    quantity: number;
    size?: string;
  }[];
}

export interface OrderDetails {
  products?: OrderProduct[];
  customerName?: string;
  companyName?: string;
  mobileNumber?: string;
  email?: string;
  address?: string;
  gst?: string;
  totalAmount?: string;
  employeeName?: string;
  quotationFileName?: string;
  quotationFileData?: string;
  poFileName?: string;
  poFileData?: string;
  poUploadedAt?: string;
  drawingFileName?: string;
  drawingFileData?: string;
  drawingUploadedAt?: string;
  checklistFileName?: string;
  checklistFileData?: string;
  checklistUploadedAt?: string;
  ocFileName?: string;
  ocFileData?: string;
  ocUploadedAt?: string;
  advancePayment?: string;
  transportationCharges?: string;
  installationCharges?: string;
  bankDetails?: string;
  dispatchAddress?: string;
  vehicleNumber?: string;
  driverName?: string;
  driverMobile?: string;
  logisticCharges?: string;
  firstDispatchAmount?: string;
  secondDispatchAmount?: string;
  placeOfSupply?: string;
  reasonForTransport?: string;
  challanApprovalStatus?: string;
  challanPendingReason?: string;
  challanApprovalType?: 'partial_dispatch' | 'pending_payment' | 'partial_and_payment' | string;
  challanPartialSummary?: {
    dispatchedItems: { name: string; quantity: number; size?: string }[];
    heldBackItems: { name: string; quantity: number; size?: string }[];
  };
  challanApprovedBy?: string;
  challanApprovedAt?: string;
  installerName?: string;
  installationHelpers?: string;
  installationDate?: string;
  deliveryDate?: string;
  scheduledReason?: 'CUSTOMER ISSUE' | 'LOGISTIC ISSUE' | 'PAYMENT DELAY' | 'UNSATISFACTION' | string;
  deliveryChallans?: DeliveryChallanRecord[];
}

export const getProductScheduledQty = (product: OrderProduct, order?: Order): number => {
  // If deliveryChallans exist, compute cumulative quantity from actual generated delivery challans
  if (order?.details?.deliveryChallans && order.details.deliveryChallans.length > 0) {
    let sum = 0;
    for (const ch of order.details.deliveryChallans) {
      const match = ch.items?.find(i => i.productId === product.id || (i.name && i.name.toLowerCase() === product.name.toLowerCase()));
      if (match) sum += (Number(match.quantity) || 0);
    }
    return sum;
  }

  // If no delivery challans exist yet, items are NOT scheduled into a challan
  return 0;
};

export interface Order {
  id: string;
  docId?: string;
  customer: string;
  amount: string;
  date: string;
  status: string;
  items: number;
  project?: string;
  employee?: string;
  dispatchAddress?: string;
  vehicleNumber?: string;
  driverName?: string;
  driverMobile?: string;
  logisticCharges?: string;
  reasonForTransport?: string;
  createdAt: any;
  updatedAt?: any;
  details?: OrderDetails & { employeeName?: string };
}

const getOrdersCollection = () => collection(db, 'orders');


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

export const saveOrder = async (orderData: Partial<Order>) => {
  const finalData = removeUndefined(orderData);
  let targetId = finalData.id;
  if (!targetId && finalData.docId) {
    try {
      const cached = await getCachedOrders();
      const existing = cached.find(o => o.docId === finalData.docId || o.id === finalData.docId);
      if (existing?.id) {
        targetId = existing.id;
      }
    } catch (e) {
      // fallback
    }
  }
  if (!targetId) {
    targetId = `ORD-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}`;
  }
  finalData.id = targetId;

  // Persist to local cache immediately so zero data is lost
  try {
    const cached = await getCachedOrders();
    const existingIndex = cached.findIndex(o => o.id === targetId || (finalData.docId && o.docId === finalData.docId));
    let updated: Order[];
    if (existingIndex >= 0) {
      updated = [...cached];
      updated[existingIndex] = { ...updated[existingIndex], ...finalData } as Order;
    } else {
      updated = [{ ...finalData, id: targetId, docId: finalData.docId || targetId } as Order, ...cached];
    }
    await setCachedOrders(updated);
  } catch (cacheErr) {
    console.warn("Local orders cache write warning:", cacheErr);
  }

  try {
    if (finalData.docId) {
      const docId = finalData.docId as string;
      delete finalData.docId;
      await updateDoc(doc(db, 'orders', docId), {
        ...finalData,
        updatedAt: serverTimestamp()
      });
      return docId;
    } else {
      const docRef = await addDoc(getOrdersCollection(), {
        ...finalData,
        createdAt: serverTimestamp()
      });
      return docRef.id;
    }
  } catch (firestoreErr: any) {
    console.warn("Firestore save notice (saved to persistent local cache):", firestoreErr);
    if (firestoreErr?.message?.includes('Quota') || firestoreErr?.code === 'resource-exhausted') {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('firestore-quota-exceeded', { detail: { message: firestoreErr.message } }));
      }
    }
    return finalData.docId || targetId;
  }
};

export const resetOrderToPendingDispatch = async (order: Order): Promise<string> => {
  let targetDocId = order.docId;

  // Verify targetDocId exists in Firestore; if not, look up by order.id
  if (targetDocId) {
    try {
      const snap = await getDoc(doc(db, 'orders', targetDocId));
      if (!snap.exists()) {
        targetDocId = undefined;
      }
    } catch {
      // Keep targetDocId if offline/transient error
    }
  }

  if (!targetDocId && order.id) {
    try {
      const qs = await getDocs(query(getOrdersCollection(), where('id', '==', order.id)));
      if (!qs.empty) {
        targetDocId = qs.docs[0].id;
      }
    } catch (lookupErr) {
      console.warn('Could not query order by id:', lookupErr);
    }
  }

  const currentDetails = (order.details || {}) as OrderDetails;
  const {
    scheduledReason: _sr,
    challanApprovalStatus: _cas,
    challanPendingReason: _cpr,
    challanApprovalType: _cat,
    challanPartialSummary: _cps,
    challanApprovedBy: _cab,
    challanApprovedAt: _caa,
    installerName: _in,
    installationHelpers: _ih,
    installationDate: _id,
    ...restDetails
  } = currentDetails;

  const resetProducts = (currentDetails.products || []).map((p) => ({
    ...p,
    scheduledQuantity: 0,
    dispatchedQuantity: 0,
    isDispatched: false,
  }));

  const cleanedDetails = removeUndefined({
    ...restDetails,
    products: resetProducts,
    deliveryChallans: [],
  });

  // Update persistent local cache immediately
  try {
    const cached = await getCachedOrders();
    const updatedCache = cached.map((o) =>
      o.id === order.id || (targetDocId && o.docId === targetDocId)
        ? { ...o, status: 'New Order', details: cleanedDetails }
        : o
    );
    await setCachedOrders(updatedCache);
  } catch (cacheErr) {
    console.warn('Local orders cache reset warning:', cacheErr);
  }

  if (targetDocId) {
    await updateDoc(doc(db, 'orders', targetDocId), {
      status: 'New Order',
      details: cleanedDetails,
      updatedAt: serverTimestamp(),
    });
    return targetDocId;
  }

  return saveOrder({
    ...order,
    status: 'New Order',
    details: cleanedDetails,
  });
};

export const getOrder = async (docId: string): Promise<Order | null> => {
  try {
    const docRef = doc(db, 'orders', docId);
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      return { ...docSnap.data(), docId: docSnap.id } as Order;
    }
    const q = query(getOrdersCollection(), where('id', '==', docId));
    const qs = await getDocs(q);
    if (!qs.empty) {
      return { ...qs.docs[0].data(), docId: qs.docs[0].id } as Order;
    }
  } catch (error) {
    console.warn("Error fetching order from firestore, checking local cache:", error);
  }
  const cached = await getCachedOrders();
  return cached.find(o => o.id === docId || o.docId === docId) || null;
};

export const deleteOrder = async (docId: string) => {
  try {
    const cached = await getCachedOrders();
    const filtered = cached.filter(o => o.docId !== docId && o.id !== docId);
    await setCachedOrders(filtered);
  } catch (err) {
    console.warn("Error deleting from local cache:", err);
  }

  try {
    await deleteDoc(doc(db, 'orders', docId));
  } catch (err) {
    console.warn("Firestore delete notice:", err);
  }
};

export interface OrderViewerProfile {
  uid?: string | null;
  email?: string | null;
  displayName?: string | null;
  role?: string | null;
}

export interface OrderViewerAuthUser {
  uid?: string | null;
  email?: string | null;
  displayName?: string | null;
}

const normalizeSalespersonKey = (raw: string): string => {
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (cleaned.includes('khushboo') || cleaned.includes('khushbu') || cleaned.includes('khuhboo')) {
    return 'khushboo';
  }
  if (cleaned.includes('abhilasha')) {
    return 'abhilasha';
  }
  return cleaned;
};

export const isAdminOrSuperAdmin = (
  profile?: OrderViewerProfile | null,
  firebaseUser?: OrderViewerAuthUser | null
): boolean => {
  const role = (profile?.role || '').toLowerCase().trim();
  if (role === 'super_admin' || role === 'admin') return true;
  if (role === 'sales_executive') return false;

  const email = (profile?.email || firebaseUser?.email || '').toLowerCase().trim();
  const name = (profile?.displayName || firebaseUser?.displayName || '').toLowerCase().trim();

  if (!email && !name) return false;

  return (
    email === 'marketing.srkmodular@gmail.com' ||
    email === 'rathoresangeeta217@gmail.com' ||
    email === 'nidhi@srkmodular.com' ||
    email.includes('bhawna') ||
    email.includes('bmethi') ||
    email.includes('anshuman') ||
    email.includes('deepak') ||
    email.includes('nidhi') ||
    email.includes('mahesh') ||
    name.includes('bhawna') ||
    name.includes('anshuman') ||
    name.includes('deepak') ||
    name.includes('nidhi') ||
    name.includes('mahesh')
  );
};

export const isSalesExecutiveUser = (
  profile?: OrderViewerProfile | null,
  firebaseUser?: OrderViewerAuthUser | null
): boolean => {
  if (isAdminOrSuperAdmin(profile, firebaseUser)) return false;
  const role = (profile?.role || '').toLowerCase().trim();
  if (role === 'sales_executive') return true;

  const combined = `${profile?.email || ''} ${profile?.displayName || ''} ${firebaseUser?.email || ''} ${firebaseUser?.displayName || ''}`.toLowerCase();
  return (
    combined.includes('khushboo') ||
    combined.includes('khushbu') ||
    combined.includes('khuhboo') ||
    combined.includes('abhilasha')
  );
};

export const getCanonicalSalespersonName = (
  profile?: OrderViewerProfile | null,
  firebaseUser?: OrderViewerAuthUser | null
): string => {
  const combined = `${profile?.email || ''} ${profile?.displayName || ''} ${firebaseUser?.email || ''} ${firebaseUser?.displayName || ''}`.toLowerCase();
  if (combined.includes('khushboo') || combined.includes('khushbu') || combined.includes('khuhboo')) {
    return 'Khushboo Modi';
  }
  if (combined.includes('abhilasha')) {
    return 'Abhilasha verma';
  }
  return (profile?.displayName || firebaseUser?.displayName || '').trim();
};

export const doesOrderBelongToSalesperson = (
  order: Order,
  profile?: OrderViewerProfile | null,
  firebaseUser?: OrderViewerAuthUser | null
): boolean => {
  const rawEmp = (order.details?.employeeName || order.employee || '').trim();
  if (!rawEmp) return false;

  const empLower = rawEmp.toLowerCase();
  const empKey = normalizeSalespersonKey(rawEmp);
  const empFirst = empLower.split(/\s+/)[0] || '';

  const email = (profile?.email || firebaseUser?.email || '').toLowerCase().trim();
  const emailLocal = (email.split('@')[0] || '').replace(/[^a-z0-9]/g, '');

  const candidates = [
    profile?.displayName,
    firebaseUser?.displayName,
    emailLocal
  ]
    .filter((v): v is string => Boolean(v && v.trim()))
    .map(v => v.toLowerCase().trim());

  if (candidates.length === 0) return false;

  for (const cand of candidates) {
    const candKey = normalizeSalespersonKey(cand);
    if ((candKey === 'khushboo' || candKey === 'abhilasha') && empKey === candKey) {
      return true;
    }

    if (empLower === cand || empLower.includes(cand) || cand.includes(empLower)) {
      return true;
    }

    const candFirst = cand.split(/\s+/)[0] || '';
    if (
      empFirst.length >= 3 &&
      candFirst.length >= 3 &&
      (empFirst === candFirst || empFirst.startsWith(candFirst) || candFirst.startsWith(empFirst))
    ) {
      return true;
    }
  }

  return false;
};

export const filterOrdersForUser = (
  orders: Order[],
  profile?: OrderViewerProfile | null,
  firebaseUser?: OrderViewerAuthUser | null
): Order[] => {
  if (isAdminOrSuperAdmin(profile, firebaseUser)) {
    return orders;
  }
  if (isSalesExecutiveUser(profile, firebaseUser)) {
    return orders.filter(order => doesOrderBelongToSalesperson(order, profile, firebaseUser));
  }
  return orders;
};

export const subscribeToOrders = (callback: (orders: Order[]) => void) => {
  const q = query(getOrdersCollection());
  let lastDocs: any[] | null = null;
  let currentProfile: OrderViewerProfile | null = null;
  let profileResolved = !auth.currentUser;
  let isUnsubscribed = false;

  const canDeliverWithCurrentIdentity = () => {
    if (profileResolved) return true;
    if (!auth.currentUser) return true;
    return isAdminOrSuperAdmin(currentProfile, auth.currentUser) || isSalesExecutiveUser(currentProfile, auth.currentUser);
  };

  const applyFilter = (orders: Order[]) => filterOrdersForUser(orders, currentProfile, auth.currentUser);

  const deliverCached = async () => {
    try {
      const cached = await getCachedOrders();
      if (!isUnsubscribed && cached && !lastDocs && canDeliverWithCurrentIdentity()) {
        callback(applyFilter(cached));
      }
    } catch (e) {
      console.warn("Initial cache fetch notice:", e);
    }
  };

  // Immediately deliver filtered cached orders when user role is already known
  deliverCached();

  const processAndDeliver = () => {
    if (isUnsubscribed) return;
    if (!canDeliverWithCurrentIdentity()) return;
    if (!lastDocs) {
      deliverCached();
      return;
    }

    const orders = lastDocs.map(doc => ({
      ...doc.data(),
      id: doc.data().id || doc.id,
      docId: doc.id
    })) as Order[];

    // Sort in memory by createdAt/date descending
    orders.sort((a, b) => {
      const getTime = (o: Order) => {
        if (o.createdAt?.seconds) return o.createdAt.seconds * 1000;
        if (o.date) {
          const t = new Date(o.date).getTime();
          if (!isNaN(t)) return t;
        }
        return 0;
      };
      return getTime(b) - getTime(a);
    });

    if (orders.length > 0) {
      setCachedOrders(orders);
    }

    callback(applyFilter(orders));
  };

  // Execute an immediate getDocs query
  getDocs(q).then((snapshot) => {
    if (isUnsubscribed) return;
    if (!lastDocs || lastDocs.length === 0) {
      if (!snapshot.empty) {
        lastDocs = snapshot.docs;
        processAndDeliver();
      }
    }
  }).catch((err) => {
    console.warn("Immediate getDocs fallback notice:", err);
    if (err?.message?.includes('Quota') || err?.code === 'resource-exhausted') {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('firestore-quota-exceeded', { detail: { message: err.message } }));
      }
    }
  });

  const unsubAuth = onAuthStateChanged(auth, async (user) => {
    if (isUnsubscribed) return;
    if (user) {
      try {
        const { getUserProfile } = await import('./users');
        const timeoutPromise = new Promise<null>(resolve => setTimeout(() => resolve(null), 2500));
        currentProfile = await Promise.race([getUserProfile(user.uid), timeoutPromise]);
      } catch (err) {
        console.warn('Profile fetch error in subscribeToOrders:', err);
      }
    } else {
      currentProfile = null;
    }
    profileResolved = true;
    processAndDeliver();
  });

  const unsubSnapshot = onSnapshot(q, (snapshot) => {
    if (isUnsubscribed) return;
    lastDocs = snapshot.docs;
    processAndDeliver();
  }, async (error) => {
    if (isUnsubscribed) return;
    console.warn("Error fetching orders snapshot:", error);
    if (error?.message?.includes('Quota') || (error as any)?.code === 'resource-exhausted') {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('firestore-quota-exceeded', { detail: { message: error.message } }));
      }
    }
    // Deliver role-filtered cached orders on error instead of leaking all orders
    const cached = await getCachedOrders();
    if (!isUnsubscribed && canDeliverWithCurrentIdentity()) {
      callback(applyFilter(cached));
    }
  });

  return () => {
    isUnsubscribed = true;
    unsubAuth();
    unsubSnapshot();
  };
};

export function getOverdueUnconfirmedDispatches(orders: Order[]): Order[] {
  const now = Date.now();
  const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000; // 48 hours

  return orders.filter(order => {
    const status = order.status || '';

    // Completed or fully dispatched orders are not pending confirmation
    const isFullyDispatchedOrCompleted = 
      status === 'Dispatched' || 
      status === 'Delivered' || 
      status === 'Completed' || 
      status === 'Installation Pending' || 
      status === 'Installed' ||
      status === 'Cancelled';

    if (isFullyDispatchedOrCompleted) return false;

    // Must be in a scheduled dispatch state, or challan approved, or partially dispatched
    const isPendingDispatchConfirmation = 
      status === 'Scheduled Dispatched' || 
      order.details?.challanApprovalStatus === 'Approved' ||
      (order.details?.products && order.details.products.some(p => p.dispatchedQuantity && p.dispatchedQuantity > 0 && !p.isDispatched));

    if (!isPendingDispatchConfirmation) return false;

    // Find the reference creation/scheduling timestamp
    let refTime: number | null = null;
    if (order.details?.challanApprovedAt) {
      refTime = new Date(order.details.challanApprovedAt).getTime();
    } else if (order.details?.installationDate) {
      refTime = new Date(order.details.installationDate).getTime();
    } else if (order.updatedAt) {
      refTime = typeof order.updatedAt === 'string' ? new Date(order.updatedAt).getTime() : (order.updatedAt?.seconds ? order.updatedAt.seconds * 1000 : null);
    }
    
    if (!refTime || isNaN(refTime)) {
      if (order.createdAt) {
        refTime = typeof order.createdAt === 'string' ? new Date(order.createdAt).getTime() : (order.createdAt?.seconds ? order.createdAt.seconds * 1000 : null);
      } else if (order.date) {
        refTime = new Date(order.date).getTime();
      }
    }

    if (!refTime || isNaN(refTime)) return false;

    // If older than 2 days (48 hours), it's overdue!
    return (now - refTime) > TWO_DAYS_MS;
  });
}
