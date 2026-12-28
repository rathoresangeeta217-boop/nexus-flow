import { collection, addDoc, getDocs, doc, deleteDoc, updateDoc, setDoc, onSnapshot, query, where, orderBy, serverTimestamp, getDoc, limit } from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { db, auth } from './firebase';
import { getCachedOrders, setCachedOrders } from './ordersCache';
import { getUserProfile } from './users';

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
  resetAt?: string;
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
  firstChallanDate?: string;
  scheduledAt?: string;
  dispatchedConfirmedAt?: string;
  challanDownloadedForCurrentBatch?: boolean;
  scheduledReason?: 'CUSTOMER ISSUE' | 'LOGISTIC ISSUE' | 'PAYMENT DELAY' | 'UNSATISFACTION' | string;
  deliveryChallans?: DeliveryChallanRecord[];
  archivedChallans?: DeliveryChallanRecord[];
  sourceQuotationId?: string;
  sourceQuotationNo?: string;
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

  const originalDocId = typeof finalData.docId === 'string' && finalData.docId.trim() ? finalData.docId.trim() : undefined;

  // Persist to local cache and immediately update live subscribers so UI transitions right away
  try {
    const baseList = sharedOrdersLatest && sharedOrdersLatest.length > 0
      ? sharedOrdersLatest
      : await getCachedOrders();
    const existingIndex = baseList.findIndex(
      o => o.id === targetId || (originalDocId && (o.docId === originalDocId || o.id === originalDocId))
    );
    let updated: Order[];
    if (existingIndex >= 0) {
      updated = [...baseList];
      updated[existingIndex] = {
        ...updated[existingIndex],
        ...finalData,
        id: targetId,
        docId: originalDocId || updated[existingIndex].docId || targetId,
      } as Order;
    } else {
      updated = [{ ...finalData, id: targetId, docId: originalDocId || targetId } as Order, ...baseList];
    }
    const sorted = sortOrdersDesc(updated);
    sharedOrdersLatest = sorted;
    emitOrdersToSubscribers(sorted);
    await setCachedOrders(sorted);
  } catch (cacheErr) {
    console.warn("Local orders cache write warning:", cacheErr);
  }

  try {
    const payload = { ...finalData };
    delete payload.docId;

    if (originalDocId) {
      try {
        await updateDoc(doc(db, 'orders', originalDocId), {
          ...payload,
          updatedAt: serverTimestamp()
        });
        return originalDocId;
      } catch (updateErr: any) {
        // If docId was actually the order.id rather than the Firestore auto-ID, locate the real doc
        if (updateErr?.code === 'not-found' && targetId) {
          const qs = await getDocs(query(getOrdersCollection(), where('id', '==', targetId)));
          if (!qs.empty) {
            const realDocId = qs.docs[0].id;
            await updateDoc(qs.docs[0].ref, {
              ...payload,
              updatedAt: serverTimestamp()
            });
            return realDocId;
          }
          await setDoc(doc(db, 'orders', originalDocId), {
            ...payload,
            createdAt: payload.createdAt || serverTimestamp(),
            updatedAt: serverTimestamp()
          }, { merge: true });
          return originalDocId;
        }
        throw updateErr;
      }
    } else {
      // Check if an existing Firestore doc already matches targetId before creating a duplicate
      try {
        const qs = await getDocs(query(getOrdersCollection(), where('id', '==', targetId)));
        if (!qs.empty) {
          const realDocId = qs.docs[0].id;
          await updateDoc(qs.docs[0].ref, {
            ...payload,
            updatedAt: serverTimestamp()
          });
          return realDocId;
        }
      } catch {
        // Fall through to addDoc
      }
      const docRef = await addDoc(getOrdersCollection(), {
        ...payload,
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
    return originalDocId || targetId;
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
    challanDownloadedForCurrentBatch: _cd,
    scheduledAt: _sa,
    dispatchedConfirmedAt: _dca,
    ...restDetails
  } = currentDetails;

  const resetProducts = (currentDetails.products || []).map((p) => ({
    ...p,
    scheduledQuantity: 0,
    dispatchedQuantity: 0,
    isDispatched: false,
  }));

  // Preserve permanent challan history and firstChallanDate when resetting scheduled quantities
  const nowIso = new Date().toISOString();
  const existingActiveChallans = Array.isArray(currentDetails.deliveryChallans)
    ? currentDetails.deliveryChallans
    : [];
  const existingArchivedChallans = Array.isArray(currentDetails.archivedChallans)
    ? currentDetails.archivedChallans
    : [];
  const newlyArchived = existingActiveChallans.map((ch) => ({
    ...ch,
    resetAt: ch.resetAt || nowIso,
  }));
  const mergedArchivedChallans = [...existingArchivedChallans, ...newlyArchived];

  const allHistoricalDates = [...mergedArchivedChallans]
    .map((ch) => ch.createdAt)
    .filter((d): d is string => Boolean(d))
    .sort((a, b) => new Date(a).getTime() - new Date(b).getTime());

  const preservedFirstChallanDate =
    currentDetails.firstChallanDate ||
    allHistoricalDates[0] ||
    undefined;

  const cleanedDetails = removeUndefined({
    ...restDetails,
    products: resetProducts,
    deliveryChallans: [],
    archivedChallans: mergedArchivedChallans.length > 0 ? mergedArchivedChallans : undefined,
    firstChallanDate: preservedFirstChallanDate,
  });

  // Update persistent local cache and live subscribers immediately
  try {
    const baseList = sharedOrdersLatest && sharedOrdersLatest.length > 0
      ? sharedOrdersLatest
      : await getCachedOrders();
    const updatedCache = baseList.map((o) =>
      o.id === order.id || (targetDocId && o.docId === targetDocId)
        ? { ...o, status: 'New Order', details: cleanedDetails }
        : o
    );
    sharedOrdersLatest = updatedCache;
    emitOrdersToSubscribers(updatedCache);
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
    const baseList = sharedOrdersLatest && sharedOrdersLatest.length > 0
      ? sharedOrdersLatest
      : await getCachedOrders();
    const filtered = baseList.filter(o => o.docId !== docId && o.id !== docId);
    sharedOrdersLatest = filtered;
    emitOrdersToSubscribers(filtered);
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
  _firebaseUser?: OrderViewerAuthUser | null
): boolean => {
  const role = (profile?.role || '').toLowerCase().trim();
  return role === 'super_admin' || role === 'admin';
};

export const isSalesExecutiveUser = (
  profile?: OrderViewerProfile | null,
  _firebaseUser?: OrderViewerAuthUser | null
): boolean => {
  const role = (profile?.role || '').toLowerCase().trim();
  return role === 'sales_executive';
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

const ORDERS_QUERY_LIMIT = 500;
const ORDERS_IDLE_TEARDOWN_MS = 60_000;

const sharedOrdersSubscribers = new Set<(orders: Order[]) => void>();
let sharedOrdersLatest: Order[] | null = null;
let sharedOrdersUnsubscribe: (() => void) | null = null;
let sharedOrdersAuthUnsubscribe: (() => void) | null = null;
let sharedOrdersIdleTimer: ReturnType<typeof setTimeout> | null = null;
let sharedViewerProfile: OrderViewerProfile | null = null;
let sharedViewerProfileUid: string | null = null;
let sharedProfileResolved = !auth.currentUser;

function canDeliverOrdersWithCurrentIdentity() {
  if (sharedProfileResolved) return true;
  if (!auth.currentUser) return true;
  return (
    isAdminOrSuperAdmin(sharedViewerProfile, auth.currentUser) ||
    isSalesExecutiveUser(sharedViewerProfile, auth.currentUser)
  );
}

function sortOrdersDesc(orders: Order[]): Order[] {
  return [...orders].sort((a, b) => {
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
}

function emitOrdersToSubscribers(orders: Order[]) {
  if (!canDeliverOrdersWithCurrentIdentity()) return;
  const filtered = filterOrdersForUser(orders, sharedViewerProfile, auth.currentUser);
  sharedOrdersSubscribers.forEach((cb) => {
    try {
      cb(filtered);
    } catch {}
  });
}

function ensureSharedOrdersListener() {
  if (sharedOrdersIdleTimer !== null) {
    clearTimeout(sharedOrdersIdleTimer);
    sharedOrdersIdleTimer = null;
  }

  if (!sharedOrdersAuthUnsubscribe) {
    sharedOrdersAuthUnsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        if (sharedViewerProfileUid !== user.uid) {
          sharedViewerProfileUid = user.uid;
          sharedProfileResolved = false;
          try {
            const timeoutPromise = new Promise<null>(resolve => setTimeout(() => resolve(null), 2500));
            sharedViewerProfile = await Promise.race([getUserProfile(user.uid), timeoutPromise]);
          } catch (err) {
            console.warn('Profile fetch error in subscribeToOrders:', err);
          }
        }
      } else {
        sharedViewerProfile = null;
        sharedViewerProfileUid = null;
      }
      sharedProfileResolved = true;
      if (sharedOrdersLatest) {
        emitOrdersToSubscribers(sharedOrdersLatest);
      } else {
        getCachedOrders()
          .then((cached) => {
            if (cached && cached.length > 0 && !sharedOrdersLatest) {
              emitOrdersToSubscribers(cached);
            }
          })
          .catch(() => {});
      }
    });
  }

  if (!sharedOrdersUnsubscribe) {
    const q = query(getOrdersCollection(), limit(ORDERS_QUERY_LIMIT));
    sharedOrdersUnsubscribe = onSnapshot(
      q,
      (snapshot) => {
        if (snapshot.empty && snapshot.metadata.fromCache) {
          return;
        }
        const raw = snapshot.docs.map((d) => ({
          ...d.data(),
          id: d.data().id || d.id,
          docId: d.id,
        })) as Order[];
        const sorted = sortOrdersDesc(raw);
        sharedOrdersLatest = sorted;
        if (sorted.length > 0) {
          setCachedOrders(sorted);
        }
        emitOrdersToSubscribers(sorted);
      },
      async (error) => {
        console.warn("Error fetching orders snapshot:", error);
        if (error?.message?.includes('Quota') || (error as any)?.code === 'resource-exhausted') {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('firestore-quota-exceeded', { detail: { message: error.message } }));
          }
        }
        if (sharedOrdersUnsubscribe) {
          sharedOrdersUnsubscribe();
          sharedOrdersUnsubscribe = null;
        }
        const cached = await getCachedOrders();
        if (cached) {
          emitOrdersToSubscribers(cached);
        }
      }
    );
  }
}

export const subscribeToOrders = (callback: (orders: Order[]) => void) => {
  sharedOrdersSubscribers.add(callback);

  // Immediately deliver in-memory live orders or IndexedDB cache (0 extra reads)
  if (sharedOrdersLatest && canDeliverOrdersWithCurrentIdentity()) {
    callback(filterOrdersForUser(sharedOrdersLatest, sharedViewerProfile, auth.currentUser));
  } else {
    getCachedOrders()
      .then((cached) => {
        if (sharedOrdersSubscribers.has(callback) && cached && !sharedOrdersLatest && canDeliverOrdersWithCurrentIdentity()) {
          callback(filterOrdersForUser(cached, sharedViewerProfile, auth.currentUser));
        }
      })
      .catch((e) => console.warn("Initial cache fetch notice:", e));
  }

  ensureSharedOrdersListener();

  return () => {
    sharedOrdersSubscribers.delete(callback);
    if (sharedOrdersSubscribers.size === 0 && sharedOrdersIdleTimer === null) {
      sharedOrdersIdleTimer = setTimeout(() => {
        sharedOrdersIdleTimer = null;
        if (sharedOrdersSubscribers.size === 0) {
          if (sharedOrdersUnsubscribe) {
            sharedOrdersUnsubscribe();
            sharedOrdersUnsubscribe = null;
          }
          if (sharedOrdersAuthUnsubscribe) {
            sharedOrdersAuthUnsubscribe();
            sharedOrdersAuthUnsubscribe = null;
          }
        }
      }, ORDERS_IDLE_TEARDOWN_MS);
    }
  };
};
