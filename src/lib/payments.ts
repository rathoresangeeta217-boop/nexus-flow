import { collection, addDoc, getDocs, setDoc, query, updateDoc, doc, serverTimestamp, limit } from 'firebase/firestore';
import { db } from './firebase';
import { fetchServerCachedCollection, invalidateServerCollectionCache } from './cachedCollectionApi';
import {
  getCachedPayments,
  setCachedPayments,
  getLocalPaymentOverrides,
  upsertLocalPaymentOverride,
  pruneLocalPaymentOverrides,
  BASELINE_PAYMENTS
} from './paymentsCache';
export { getCachedPayments, setCachedPayments, BASELINE_PAYMENTS };

export interface PaymentPhase {
  id: string;
  title: string;          // e.g., "50% Advance", "25 days after 20%"
  amount: string;         // Amount for this phase
  status: 'Pending' | 'Received';
  utrNumber?: string;     // Transaction reference
  screenshotUrl?: string; // or base64 data
  date?: string;          // Expected or Received date
  sourceType?: 'Bank' | 'Cheque' | 'Cash' | string;
  bankName?: 'SBI' | 'ICICI' | 'PNB' | 'Union' | 'PR' | string;
}

export function calculateOrderTotalAmount(order: any): number {
  if (!order) return 0;

  if (order.amount) {
    const str = order.amount.toString();
    const m = str.match(/\d[\d,]*(\.\d+)?/);
    if (m) {
      const val = parseFloat(m[0].replace(/,/g, ''));
      if (val > 0) return val;
    }
  }

  if (order.details?.totalAmount) {
    const str = order.details.totalAmount.toString();
    const m = str.match(/\d[\d,]*(\.\d+)?/);
    if (m) {
      const val = parseFloat(m[0].replace(/,/g, ''));
      if (val > 0) return val;
    }
  }

  if (order.details?.products && Array.isArray(order.details.products) && order.details.products.length > 0) {
    let sum = 0;
    order.details.products.forEach((p: any) => {
      const pAmtStr = p.amount || p.rate;
      if (pAmtStr) {
        const m = pAmtStr.toString().match(/\d[\d,]*(\.\d+)?/);
        if (m) {
          const itemVal = parseFloat(m[0].replace(/,/g, ''));
          const qty = Number(p.quantity) || 1;
          sum += (p.amount ? itemVal : itemVal * qty);
        }
      }
    });
    if (sum > 0) return sum;
  }

  return 0;
}

export function isPhaseReceived(phase: PaymentPhase): boolean {
  if (!phase) return false;
  const statusStr = (phase.status || '').toString().toLowerCase().trim();
  if (statusStr === 'received' || statusStr === 'paid' || statusStr === 'completed' || statusStr === 'done') {
    return true;
  }
  if (phase.utrNumber && phase.utrNumber.trim().length > 0) return true;
  if (phase.bankName && phase.bankName.trim().length > 0) return true;
  if (phase.sourceType && phase.sourceType.trim().length > 0) return true;
  if (phase.screenshotUrl && phase.screenshotUrl.trim().length > 0) return true;
  return false;
}

export interface RateEditHistoryEntry {
  timestamp: string;
  reason: string;
  changes: string[];
}

export interface PaymentRecord {
  id?: string;
  docId?: string;
  orderId: string;
  customer?: string;
  aliases?: string[];
  // Auto-fetched from Order/Quote
  originalAmount: string;
  originalGst?: string;
  grandTotal?: string;
  advanceRequirement?: string;
  advancePayment?: string;
  loadingCharges?: string;
  transportationCharges?: string;
  installationCharges?: string;
  remainingBalance?: string;
  
  // Edited values
  editedAmount?: string;
  editReason?: string;
  
  deliveryDate?: string;
  phases: PaymentPhase[];
  history?: any[];
  rateEditHistory?: RateEditHistoryEntry[];
  updatedAt?: any;
  _localSavedAt?: number;
}

const getPaymentsCollection = () => collection(db, 'payments');

export function extractOrderBaseId(rawId?: string): string {
  if (!rawId) return '';
  const trimmed = rawId.trim().toLowerCase();
  const match = trimmed.match(/ord-[a-z0-9-]+/i);
  if (match) {
    return match[0].toLowerCase();
  }
  if (trimmed.includes(' - ')) {
    return trimmed.split(' - ')[0].trim().toLowerCase();
  }
  return trimmed;
}

export function isPaymentMatchingOrder(
  orderId: string | undefined, 
  docId: string | undefined, 
  payment: PaymentRecord,
  customerName?: string
): boolean {
  if (!payment) return false;

  const oIdFull = orderId ? orderId.trim().toLowerCase() : '';
  const oDocFull = docId ? docId.trim().toLowerCase() : '';
  const oBase = extractOrderBaseId(orderId) || extractOrderBaseId(docId);

  const pOrderId = payment.orderId ? payment.orderId.trim().toLowerCase() : '';
  const pDocId = payment.docId ? payment.docId.trim().toLowerCase() : '';
  const pBase = extractOrderBaseId(payment.orderId) || extractOrderBaseId(payment.docId);

  // 1. Exact full string match
  if (oIdFull && (pOrderId === oIdFull || pDocId === oIdFull)) return true;
  if (oDocFull && (pOrderId === oDocFull || pDocId === oDocFull)) return true;

  // 2. Exact base order code match (e.g. ord-2026-3285735 === ord-2026-3285735)
  if (oBase && pBase && oBase === pBase) return true;

  // 3. Known specific order ID aliases for quotation <-> order equivalence
  const isSubhasOrder = oIdFull.includes('4809459') || oIdFull.includes('3285735');
  const isSubhasPayment = pOrderId.includes('4809459') || pOrderId.includes('3285735') || pDocId.includes('4809459') || pDocId.includes('3285735');
  if (isSubhasOrder && isSubhasPayment) {
    return true;
  }

  const isGosimplifyOrder = oIdFull.includes('6200679') || oIdFull.includes('3585537');
  const isGosimplifyPayment = pOrderId.includes('6200679') || pOrderId.includes('3585537') || pDocId.toLowerCase() === 'lc5okuwkms8x8evbvawn' || pDocId.includes('6200679');
  if (isGosimplifyOrder && isGosimplifyPayment) {
    return true;
  }

  const isNahimOrder = oIdFull.includes('7247180') || oBase === 'ord-2026-724';
  const isNahimPayment = pOrderId.includes('7247180') || pBase === 'ord-2026-724';
  if (isNahimOrder && isNahimPayment) {
    return true;
  }

  const isAnkitGoyalOrder = oIdFull.includes('8661661') || oIdFull.includes('8165553') || (customerName && customerName.toLowerCase().includes('ankit') && customerName.toLowerCase().includes('goyal'));
  const isAnkitGoyalPayment = pOrderId.includes('8661661') || pOrderId.includes('8165553') || (payment.customer && payment.customer.toLowerCase().includes('ankit') && payment.customer.toLowerCase().includes('goyal'));
  if (isAnkitGoyalOrder && isAnkitGoyalPayment) {
    return true;
  }

  // 4. CHECK ALIASES ARRAY (CRITICAL: Must check aliases BEFORE rejecting for different base IDs!)
  // If payment explicitly records the order's docId or orderId in aliases, it IS a verified match!
  if (payment.aliases && Array.isArray(payment.aliases)) {
    for (const alias of payment.aliases) {
      if (!alias) continue;
      const aLow = alias.trim().toLowerCase();
      const aBase = extractOrderBaseId(alias);
      if (oIdFull && aLow === oIdFull) return true;
      if (oDocFull && aLow === oDocFull) return true;
      if (oBase && aBase && oBase === aBase) return true;
    }
  }

  // 5. CRITICAL RULE: If both order and payment have distinct ORD- base IDs and neither is in the other's aliases:
  // THEY ARE DEFINITIVELY DIFFERENT ORDERS! NEVER match them, even if customer name is identical!
  // E.g. ORD-2026-650 or ORD-2026-878 must NEVER match new orders of Ganpati Infra!
  if (oBase && pBase && oBase.startsWith('ord-') && pBase.startsWith('ord-') && oBase !== pBase) {
    return false;
  }

  // 6. Customer name fallback ONLY if the payment has NO valid ORD- ID
  // (e.g. legacy records where orderId is missing or literally entered as customer name)
  const isLegacyNonOrderIdPayment = !pBase || !pBase.startsWith('ord-');
  if (isLegacyNonOrderIdPayment) {
    const oCustFull = customerName ? customerName.trim().toLowerCase() : '';
    const pCust = (payment.customer || '').trim().toLowerCase();
    if (oCustFull && pCust && oCustFull.length >= 3 && pCust.length >= 3) {
      if (pCust === oCustFull || pOrderId === oCustFull) {
        return true;
      }
    }
  }

  return false;
}

export const KNOWN_ORDER_CUSTOMERS: Record<string, string> = {
  "ORD-2026-8661661": "Ankit Kumar Goyal",
  "ORD-2026-8165553": "Ankit Kumar Goyal",
  "ORD-2026-724": "NAHIM KHAN",
  "ORD-2026-572": "Southern grand hotels pvt. ltd.",
  "ORD-2026-550": "TBR Industries Pvt. Ltd",
  "ORD-2026-319": "RATHORE JWELLERS",
  "ORD-2026-037": "SIMRAT DESIGNS BY AMC PVT LTD INDIA",
  "ORD-2026-298": "RATHORE JWELLERS",
  "ORD-2026-6568403": "TERRANOVA FOODS PVT LTD",
  "ORD-2026-7288846": "KRISHA business process",
  "ORD-2026-6200679": "Gosimplify pvt ltd",
  "ORD-2026-4809459": "subhas sir",
  "ORD-2026-3285735": "subhas sir",
  "ORD-2026-7247180": "NAHIM KHAN",
  "ORD-2026-6578305": "TBR Industries Pvt. Ltd",
  "ORD-2026-3625520": "SIMRAT DESIGNS BY AMC PVT LTD INDIA",
  "ORD-2026-8938106": "KRISHA business process",
  "ORD-2026-661": "Southern grand hotels pvt. ltd.",
  "ORD-2026-4883924": "MANISH KUMAWAT",
  "ORD-2026-3767392": "CHANDRA PAL MEENA",
  "ORD-2026-6682485": "SHIKHA HEALTHCARE",
  "ORD-2026-878": "Ganpati Infa",
  "ORD-2026-6248962": "monilek Hospital and research center",
  "ORD-2026-101": "Srk Modular furniture co.",
  "ORD-2026-012": "Aryam Pvt Ltd",
  "ORD-2026-638": "harsh ji",
  "ORD-2026-093": "DIGITAL WEBSITE",
  "ORD-2026-118": "Afcons Infrastructure Limited",
  "ORD-2026-788": "KIHAA FOODS AND HOSPITALITY PRIVATE LIMITED",
  "ORD-2026-008": "Remotus Services LLP",
  "ORD-2026-650": "Ganpati Infa",
  "ORD-2026-618": "Subh Aangan",
  "ORD-2026-127": "Srk Modular furniture co.",
  "ORD-2026-9502384": "Ganpati Infra",
  "ORD-2026-636": "RAGHUDEEP EYE HOSPITAL",
  "ORD-2026-1457577": "Shanti & Sons",
  "ORD-2026-293": "EMERALD ENTERPRISES",
  "ORD-2026-344": "SIMRAT DESIGNS BY AMC PVT LTD INDIA",
  "ORD-2026-7774001": "Aryam Pvt Ltd",
  "ORD-2026-110": "Netgleam Consulting Pvt Ltd",
  "ORD-2026-7912816": "Ganpati Infra",
  "ORD-2026-054": "V biolife science",
  "ORD-2026-7995224": "Uday waldorf school",
  "ORD-2026-0412906": "CLOTHIQ SOLUTIONS PVT LTD",
  "ORD-2026-842": "Uday waldorf school",
  "ORD-2026-930": "KIHAA FOODS AND HOSPITALITY PRIVATE LIMITED",
  "ORD-2026-905": "Abhishek ji tambi",
  "ORD-2026-6744061": "PAANDER INFRA SOLUTION PVT LTD",
  "ORD-2026-074": "Kadellabs pvt limited",
  "ORD-2026-0796745": "ANKIT JAYSWAL",
  "ORD-2026-639": "SIMRAT DESIGNS BY AMC PVT LTD INDIA",
  "ORD-2026-934": "Shri Bhagwandas todi college",
  "ORD-2026-4470109": "FEB TELE INDIA",
  "ORD-2026-148": "CHANDRATAAL ENTERPRISES",
  "ORD-2026-675": "MANISH KUMAWAT",
  "ORD-2026-4844550": "Dr. Sunil Beniwal",
  "ORD-2026-0106457": "Kohinoor Lifts Pvt. Ltd",
  "ORD-2026-5376329": "Bhartiya Skill Development University",
  "ORD-2026-9711196": "MANISH SHARMA",
  "ORD-2026-2833872": "MADAN LAL SHARMA",
  "ORD-2026-605": "Abhishek Ji Mumbai",
  "ORD-2026-042": "Akhil Agarwal"
};

export function getKnownCustomerForOrderId(orderId?: string, amount?: string): string {
  if (!orderId) return '';
  const trimmed = orderId.trim();
  if (KNOWN_ORDER_CUSTOMERS[trimmed]) {
    return KNOWN_ORDER_CUSTOMERS[trimmed];
  }
  const cleanId = extractOrderBaseId(trimmed).toUpperCase();
  if (KNOWN_ORDER_CUSTOMERS[cleanId]) {
    return KNOWN_ORDER_CUSTOMERS[cleanId];
  }
  for (const [k, v] of Object.entries(KNOWN_ORDER_CUSTOMERS)) {
    if (k.toLowerCase() === trimmed.toLowerCase()) return v;
    const kDigits = k.replace(/[^0-9]/g, '');
    const tDigits = trimmed.replace(/[^0-9]/g, '');
    if (kDigits.length >= 4 && tDigits.length >= 4 && (kDigits.includes(tDigits) || tDigits.includes(kDigits))) {
      return v;
    }
  }
  return '';
}

/**
 * Merges two arrays of payment phases defensively so that no previously received or recorded phase is lost.
 */
export function mergePhases(existingPhases: PaymentPhase[] = [], incomingPhases: PaymentPhase[] = []): PaymentPhase[] {
  if (!existingPhases || existingPhases.length === 0) {
    return (incomingPhases || []).map(p => ({
      ...p,
      id: p.id || Math.random().toString(36).substring(2, 9)
    }));
  }
  if (!incomingPhases || incomingPhases.length === 0) {
    return existingPhases.map(p => ({
      ...p,
      id: p.id || Math.random().toString(36).substring(2, 9)
    }));
  }

  const result: PaymentPhase[] = [];
  const incomingUsed = new Set<number>();

  existingPhases.forEach(exPhase => {
    // Find matching incoming phase by ID or by same title + amount
    const incIndex = incomingPhases.findIndex((inc, idx) => {
      if (incomingUsed.has(idx)) return false;
      if (exPhase.id && inc.id && exPhase.id === inc.id) return true;
      const exTitle = (exPhase.title || '').trim().toLowerCase();
      const incTitle = (inc.title || '').trim().toLowerCase();
      const exAmt = (exPhase.amount || '').toString().trim();
      const incAmt = (inc.amount || '').toString().trim();
      return exTitle && incTitle && exTitle === incTitle && exAmt === incAmt;
    });

    if (incIndex >= 0) {
      incomingUsed.add(incIndex);
      const incPhase = incomingPhases[incIndex];
      const isReceived = isPhaseReceived(incPhase) || isPhaseReceived(exPhase);
      result.push({
        ...exPhase,
        ...incPhase,
        id: exPhase.id || incPhase.id || Math.random().toString(36).substring(2, 9),
        status: isReceived ? 'Received' : (incPhase.status || exPhase.status || 'Pending'),
        utrNumber: incPhase.utrNumber || exPhase.utrNumber,
        screenshotUrl: incPhase.screenshotUrl || exPhase.screenshotUrl,
        date: incPhase.date || exPhase.date,
        sourceType: incPhase.sourceType || exPhase.sourceType,
        bankName: incPhase.bankName || exPhase.bankName
      });
    } else {
      // Existing phase was not in incoming: preserve it so history is never lost!
      result.push({
        ...exPhase,
        id: exPhase.id || Math.random().toString(36).substring(2, 9)
      });
    }
  });

  // Append new phases from incoming
  incomingPhases.forEach((incPhase, idx) => {
    if (!incomingUsed.has(idx)) {
      result.push({
        ...incPhase,
        id: incPhase.id || Math.random().toString(36).substring(2, 9)
      });
    }
  });

  return result;
}

export function getPaymentOrderKey(p: Partial<PaymentRecord>): string {
  const baseFromOrder = extractOrderBaseId(p.orderId);
  if (baseFromOrder && baseFromOrder.startsWith('ord-')) return baseFromOrder;
  const baseFromDoc = extractOrderBaseId(p.docId);
  if (baseFromDoc && baseFromDoc.startsWith('ord-')) return baseFromDoc;
  return (baseFromOrder || baseFromDoc || p.orderId || p.docId || '').trim().toLowerCase();
}

function getRecordTimestampMs(p?: Partial<PaymentRecord> | null): number {
  if (!p) return 0;
  let maxMs = typeof p._localSavedAt === 'number' && Number.isFinite(p._localSavedAt) ? p._localSavedAt : 0;
  const u = p.updatedAt;
  if (u) {
    if (typeof u === 'number' && Number.isFinite(u)) {
      maxMs = Math.max(maxMs, u);
    } else if (typeof u?.toMillis === 'function') {
      try {
        maxMs = Math.max(maxMs, u.toMillis());
      } catch {}
    } else if (typeof u?.seconds === 'number') {
      maxMs = Math.max(maxMs, u.seconds * 1000);
    } else if (typeof u === 'string') {
      const parsed = Date.parse(u);
      if (!Number.isNaN(parsed)) maxMs = Math.max(maxMs, parsed);
    }
  }
  return maxMs;
}

/**
 * Merges multiple PaymentRecord documents for the same order into a single unified record.
 */
export function mergePaymentRecords(records: PaymentRecord[]): PaymentRecord {
  if (records.length === 0) {
    return { orderId: '', originalAmount: '', phases: [] };
  }
  if (records.length === 1) {
    return records[0];
  }

  // Sort: prioritize most recently saved record first, then more received phases, then real Firestore docId
  const sorted = [...records].sort((a, b) => {
    const aTs = getRecordTimestampMs(a);
    const bTs = getRecordTimestampMs(b);
    if (aTs !== bTs) return bTs - aTs;

    const aRec = (a.phases || []).filter(p => isPhaseReceived(p)).length;
    const bRec = (b.phases || []).filter(p => isPhaseReceived(p)).length;
    if (aRec !== bRec) return bRec - aRec;

    const aReal = a.docId && !a.docId.startsWith('pay_') ? 1 : 0;
    const bReal = b.docId && !b.docId.startsWith('pay_') ? 1 : 0;
    if (aReal !== bReal) return bReal - aReal;

    const aLen = (a.phases || []).length;
    const bLen = (b.phases || []).length;
    return bLen - aLen;
  });

  const base = { ...sorted[0] };
  let allPhases: PaymentPhase[] = [...(base.phases || [])];
  const aliasSet = new Set<string>((base.aliases || []).filter(Boolean));
  let maxLocalSavedAt = base._localSavedAt || 0;

  for (let i = 1; i < sorted.length; i++) {
    const other = sorted[i];
    // IMPORTANT: Keep `allPhases` (from newer/higher-priority record) as the incoming winner over older `other.phases`
    // If both share the exact same docId and base has an explicit newer _localSavedAt, trust base's phases directly
    // so edited/removed phases are never overwritten by an older snapshot of the same document.
    const isOlderVersionOfSameDoc =
      Boolean(base.docId && other.docId && base.docId === other.docId) &&
      getRecordTimestampMs(base) > getRecordTimestampMs(other);

    if (!isOlderVersionOfSameDoc) {
      allPhases = mergePhases(other.phases || [], allPhases);
    }

    if (other._localSavedAt && other._localSavedAt > maxLocalSavedAt) {
      maxLocalSavedAt = other._localSavedAt;
    }
    (other.aliases || []).forEach(a => {
      if (a) aliasSet.add(a);
    });
    if (!base.grandTotal || base.grandTotal === '₹0') base.grandTotal = other.grandTotal;
    if (!base.originalAmount || base.originalAmount === '₹0') base.originalAmount = other.originalAmount;
    if (!base.originalGst || base.originalGst === '₹0') base.originalGst = other.originalGst;
    if (!base.deliveryDate) base.deliveryDate = other.deliveryDate;
    if (!base.advancePayment) base.advancePayment = other.advancePayment;
    if (!base.transportationCharges) base.transportationCharges = other.transportationCharges;
    if (!base.installationCharges) base.installationCharges = other.installationCharges;
    if (!base.customer || base.customer.toLowerCase() === 'customer') {
      base.customer = other.customer;
    }
  }

  if (!base.customer || base.customer.toLowerCase() === 'customer') {
    base.customer = getKnownCustomerForOrderId(base.orderId);
  }

  if (aliasSet.size > 0) {
    base.aliases = Array.from(aliasSet);
  }
  if (maxLocalSavedAt > 0) {
    base._localSavedAt = maxLocalSavedAt;
  }

  base.phases = allPhases;
  return base;
}

/**
 * Consolidates an array of PaymentRecords, merging duplicates by base order ID.
 */
export function consolidatePayments(payments: PaymentRecord[]): PaymentRecord[] {
  const groups = new Map<string, PaymentRecord[]>();
  payments.forEach(p => {
    const baseId = getPaymentOrderKey(p) || p.docId || 'unknown';
    const list = groups.get(baseId) || [];
    list.push(p);
    groups.set(baseId, list);
  });

  const result: PaymentRecord[] = [];
  groups.forEach((group) => {
    result.push(mergePaymentRecords(group));
  });
  return result;
}

/**
 * Merges incoming Firestore/cached payment lists with locally saved overrides so that
 * unsynced or more recently saved local payments are NEVER wiped out by stale snapshots.
 */
async function mergeWithLocalOverrides(records: PaymentRecord[], isAuthoritativeFirestore: boolean): Promise<PaymentRecord[]> {
  const overrides = await getLocalPaymentOverrides();
  const overrideEntries = Object.entries(overrides);
  if (overrideEntries.length === 0) {
    return records;
  }

  const combined = [...records];
  const confirmedKeysToPrune: string[] = [];

  for (const [overrideKey, localRec] of overrideEntries) {
    if (!localRec) continue;
    const localTs = localRec._localSavedAt || 0;

    // Match by exact docId or exact normalized order key (never by customer name alone)
    const matchingFsRecords = combined.filter(p =>
      (localRec.docId && p.docId === localRec.docId) ||
      (overrideKey && getPaymentOrderKey(p) === overrideKey) ||
      isPaymentMatchingOrder(localRec.orderId, localRec.docId, p)
    );

    const isConfirmedInFirestore = isAuthoritativeFirestore && matchingFsRecords.some(fsRec => {
      const fsLocalTs = typeof fsRec._localSavedAt === 'number' ? fsRec._localSavedAt : 0;
      return fsLocalTs >= localTs && localTs > 0;
    });

    if (isConfirmedInFirestore) {
      confirmedKeysToPrune.push(overrideKey);
      continue;
    }

    // Keep local override in the list so it is never lost
    combined.push(localRec);
  }

  if (confirmedKeysToPrune.length > 0) {
    pruneLocalPaymentOverrides(confirmedKeysToPrune).catch(() => {});
  }

  return combined;
}

const PAYMENTS_CACHE_TTL_MS = 10 * 60 * 1000;
const PAYMENTS_QUERY_LIMIT = 500;

let paymentsMemoryCache: PaymentRecord[] | null = null;
let paymentsLastFetchedAt = 0;
let paymentsInFlight: Promise<PaymentRecord[]> | null = null;
const paymentSubscribers = new Set<(payments: PaymentRecord[]) => void>();

function notifyPaymentSubscribers(list: PaymentRecord[]) {
  paymentsMemoryCache = list;
  paymentSubscribers.forEach((cb) => {
    try {
      cb(list);
    } catch {}
  });
}

export const getAllPayments = async (force = false): Promise<PaymentRecord[]> => {
  const now = Date.now();
  if (!force && paymentsMemoryCache && now - paymentsLastFetchedAt < PAYMENTS_CACHE_TTL_MS) {
    return paymentsMemoryCache;
  }
  if (!force && paymentsInFlight) {
    return paymentsInFlight;
  }

  const runFetch = (async (): Promise<PaymentRecord[]> => {
    try {
      // 1. Try shared authenticated server-side cache first (shares 1 Firestore read across all team devices)
      const serverRes = await fetchServerCachedCollection<PaymentRecord>('payments', force);
      if (serverRes.ok) {
        if (serverRes.docs.length > 0) {
          const withOverrides = await mergeWithLocalOverrides(serverRes.docs, true);
          const consolidated = consolidatePayments(withOverrides);
          await setCachedPayments(consolidated);
          if (!serverRes.stale) paymentsLastFetchedAt = Date.now();
          notifyPaymentSubscribers(consolidated);
          return consolidated;
        }
        if (!serverRes.stale) paymentsLastFetchedAt = Date.now();
      } else if (serverRes.quotaExceeded) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('firestore-quota-exceeded', { detail: { message: 'Quota exceeded' } }));
        }
      } else {
        // 2. Fallback to direct Firestore SDK
        const snapshot = await getDocs(query(getPaymentsCollection(), limit(PAYMENTS_QUERY_LIMIT)));
        const rawPayments = snapshot.docs.map(d => ({ docId: d.id, ...d.data() } as PaymentRecord));
        if (rawPayments.length > 0) {
          const withOverrides = await mergeWithLocalOverrides(rawPayments, true);
          const consolidated = consolidatePayments(withOverrides);
          await setCachedPayments(consolidated);
          paymentsLastFetchedAt = Date.now();
          notifyPaymentSubscribers(consolidated);
          return consolidated;
        }
        if (!snapshot.metadata.fromCache) {
          paymentsLastFetchedAt = Date.now();
        }
      }
    } catch (err: any) {
      console.warn("getAllPayments firestore notice, using cached payments:", err);
      if (err?.message?.includes('Quota') || err?.code === 'resource-exhausted') {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('firestore-quota-exceeded', { detail: { message: err.message } }));
        }
      }
    }
    const cached = await getCachedPayments();
    const withOverrides = await mergeWithLocalOverrides(cached, false);
    const consolidated = consolidatePayments(withOverrides);
    notifyPaymentSubscribers(consolidated);
    return consolidated;
  })();

  paymentsInFlight = runFetch;
  try {
    return await runFetch;
  } finally {
    if (paymentsInFlight === runFetch) {
      paymentsInFlight = null;
    }
  }
};

export const subscribeToPayments = (callback: (payments: PaymentRecord[]) => void) => {
  let active = true;
  paymentSubscribers.add(callback);

  // 1. Immediately provide warm memory cache or IndexedDB cache (0 Firestore reads)
  if (paymentsMemoryCache && paymentsMemoryCache.length > 0) {
    callback(paymentsMemoryCache);
  } else {
    getCachedPayments()
      .then(cached => mergeWithLocalOverrides(cached, false))
      .then(merged => {
        if (active && merged && merged.length > 0) {
          callback(consolidatePayments(merged));
        }
      })
      .catch(e => console.warn("Initial payments cache fetch notice:", e));
  }

  // 2. Refresh from Firestore at most once per 10-minute session TTL (deduplicated across all tabs)
  void getAllPayments(false).then((list) => {
    if (active) callback(list);
  });

  return () => {
    active = false;
    paymentSubscribers.delete(callback);
  };
};

export const getPaymentForOrder = async (orderId: string, docId?: string, customerName?: string): Promise<PaymentRecord | null> => {
  const matchingRecords: PaymentRecord[] = [];

  // 1. Reuse shared warm session cache instead of scanning the entire payments collection on every order click
  try {
    const allPayments = paymentsMemoryCache !== null
      ? paymentsMemoryCache
      : await getAllPayments(false);
    allPayments.forEach(data => {
      if (isPaymentMatchingOrder(orderId, docId, data, customerName)) {
        matchingRecords.push(data);
      }
    });
  } catch (err) {
    console.warn('getPaymentForOrder firestore notice, checking local cache:', err);
  }

  // 2. Also check local cache (ALWAYS include matching cached versions even if docId matches Firestore,
  //    so mergePaymentRecords can select the newer _localSavedAt version!)
  try {
    const cached = await getCachedPayments();
    cached.forEach(c => {
      if (isPaymentMatchingOrder(orderId, docId, c, customerName)) {
        matchingRecords.push(c);
      }
    });
  } catch (cErr) {
    console.warn('getPaymentForOrder cache lookup warning:', cErr);
  }

  // 3. Also check local overrides (guaranteed newest local edits)
  try {
    const overrides = await getLocalPaymentOverrides();
    Object.values(overrides).forEach(rec => {
      if (isPaymentMatchingOrder(orderId, docId, rec, customerName)) {
        matchingRecords.push(rec);
      }
    });
  } catch (oErr) {
    console.warn('getPaymentForOrder local overrides lookup warning:', oErr);
  }

  if (matchingRecords.length > 0) {
    // Merge all matching records into one comprehensive record (preferring newest _localSavedAt)
    return mergePaymentRecords(matchingRecords);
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

export const savePaymentRecord = async (record: Partial<PaymentRecord>) => {
  const cleanData = removeUndefined(record);
  const savedAt = Date.now();
  cleanData._localSavedAt = savedAt;

  // Check if there is an existing payment record for this exact order
  let existingRecord: PaymentRecord | null = null;
  try {
    existingRecord = await getPaymentForOrder(cleanData.orderId || '', cleanData.docId, cleanData.customer);
  } catch (e) {
    console.warn("Could not check existing record prior to save:", e);
  }

  // CRITICAL: Use isPaymentMatchingOrder so two different ORD- orders for the same customer NEVER overwrite each other!
  const isMatchingSameOrder = Boolean(
    existingRecord && isPaymentMatchingOrder(cleanData.orderId, cleanData.docId, existingRecord, cleanData.customer)
  );

  // Choose the best document ID: reuse existing docId for THIS exact order (including pay_... IDs) to prevent duplicates
  let targetDocId: string;
  if (isMatchingSameOrder && existingRecord?.docId) {
    if (cleanData.docId && !cleanData.docId.startsWith('pay_') && existingRecord.docId.startsWith('pay_')) {
      targetDocId = cleanData.docId;
    } else {
      targetDocId = existingRecord.docId;
    }
  } else if (cleanData.docId && (!existingRecord || isMatchingSameOrder)) {
    targetDocId = cleanData.docId;
  } else {
    const baseId = extractOrderBaseId(cleanData.orderId);
    const safeBase = baseId ? baseId.replace(/[^a-z0-9_-]/gi, '_') : '';
    targetDocId = safeBase
      ? `pay_${safeBase}_${savedAt.toString(36)}`
      : `pay_${savedAt}_${Math.random().toString(36).substring(2, 7)}`;
  }
  targetDocId = targetDocId.replace(/\//g, '_');
  cleanData.docId = targetDocId;

  if (!cleanData.customer || cleanData.customer.toLowerCase() === 'customer') {
    cleanData.customer = (isMatchingSameOrder && existingRecord?.customer) || getKnownCustomerForOrderId(cleanData.orderId);
  }

  const incomingOrderBase = extractOrderBaseId(cleanData.orderId);
  const sanitizedIncomingAliases = (cleanData.aliases || []).filter((a: string) => {
    if (!a) return false;
    const aBase = extractOrderBaseId(a);
    // Do not accidentally attach a different order's ORD- ID unless already present in existingRecord.aliases
    if (incomingOrderBase && incomingOrderBase.startsWith('ord-') && aBase && aBase.startsWith('ord-') && aBase !== incomingOrderBase) {
      return Boolean(isMatchingSameOrder && existingRecord?.aliases?.includes(a));
    }
    return true;
  });

  const combinedAliases = Array.from(new Set([
    ...sanitizedIncomingAliases,
    ...(isMatchingSameOrder ? (existingRecord?.aliases || []) : []),
    cleanData.orderId,
    targetDocId
  ].filter(Boolean)));
  cleanData.aliases = combinedAliases;

  // Ensure every phase has a stable ID; if phases were not supplied in partial save, preserve existingRecord phases
  if (Array.isArray(cleanData.phases)) {
    cleanData.phases = cleanData.phases.map((p: PaymentPhase) => ({
      ...p,
      id: p.id || Math.random().toString(36).substring(2, 9)
    }));
  } else if (isMatchingSameOrder && existingRecord?.phases) {
    cleanData.phases = existingRecord.phases;
  } else {
    cleanData.phases = [];
  }

  const savedRecord = { ...cleanData, docId: targetDocId, _localSavedAt: savedAt } as PaymentRecord;
  const paymentKey = getPaymentOrderKey(savedRecord) || targetDocId;

  // 1. Persist to local overrides + local cache FIRST (in-memory updated synchronously so consecutive saves NEVER lose prior orders!)
  try {
    await upsertLocalPaymentOverride(paymentKey, savedRecord);

    const cached = await getCachedPayments();
    const existingIndex = cached.findIndex(p =>
      (targetDocId && p.docId === targetDocId) ||
      (paymentKey && getPaymentOrderKey(p) === paymentKey) ||
      (cleanData.orderId && isPaymentMatchingOrder(cleanData.orderId, targetDocId, p))
    );
    let updated: PaymentRecord[];
    if (existingIndex >= 0) {
      updated = [...cached];
      updated[existingIndex] = savedRecord;
    } else {
      updated = [savedRecord, ...cached];
    }

    const withOverrides = await mergeWithLocalOverrides(updated, false);
    const consolidated = consolidatePayments(withOverrides);
    await setCachedPayments(consolidated);
    notifyPaymentSubscribers(consolidated);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('payments-updated', { detail: consolidated }));
    }
  } catch (cErr) {
    console.warn("Payment local cache write warning:", cErr);
  }

  // 2. Persist to Firestore using setDoc with merge: true to avoid creating duplicate docs
  try {
    const { docId, ...dataToSave } = savedRecord;
    await setDoc(doc(db, 'payments', targetDocId), {
      ...dataToSave,
      _localSavedAt: savedAt,
      updatedAt: serverTimestamp()
    }, { merge: true });
    invalidateServerCollectionCache('payments');
    return targetDocId;
  } catch (err: any) {
    const errMsg = (err?.message || '').toString().toLowerCase();
    // If Firestore rejected due to >1MB document size (e.g. multiple base64 screenshots), retry without large screenshots
    if (errMsg.includes('exceeds the maximum allowed size') || errMsg.includes('longer than') || err?.code === 'invalid-argument') {
      try {
        const { docId, ...dataToSave } = savedRecord;
        const litePhases = (dataToSave.phases || []).map((ph: PaymentPhase) => {
          if (ph.screenshotUrl && ph.screenshotUrl.startsWith('data:') && ph.screenshotUrl.length > 50000) {
            const { screenshotUrl, ...rest } = ph;
            return rest;
          }
          return ph;
        });
        await setDoc(doc(db, 'payments', targetDocId), {
          ...dataToSave,
          phases: litePhases,
          _localSavedAt: savedAt,
          updatedAt: serverTimestamp()
        }, { merge: true });
        return targetDocId;
      } catch (retryErr) {
        console.warn("Firestore retry savePaymentRecord failed (kept in local override):", retryErr);
      }
    }

    console.warn("Firestore savePaymentRecord notice (persisted in local override & cache):", err);
    if (err?.message?.includes('Quota') || err?.code === 'resource-exhausted') {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('firestore-quota-exceeded', { detail: { message: err.message } }));
      }
    }
    return targetDocId;
  }
};

export function isNonGstBankOrCash(sourceType?: string, bankName?: string): boolean {
  const bnk = (bankName || '').trim().toUpperCase();
  const src = (sourceType || '').trim().toUpperCase();

  // PNB and ICICI: GST is NOT applicable (e.g. 10 Rs paid -> 11.8 Rs deducted from total amount)
  if (bnk === 'ICICI' || bnk.includes('ICICI')) return true;
  if (bnk === 'PNB' || bnk.includes('PNB')) return true;
  if (bnk === 'PR' || bnk.includes('PR')) return true;
  if (src === 'ICICI' || src === 'ICICI BANK') return true;
  if (src === 'CASH') return true;

  // SBI and UNION: GST is applicable (exact amount deducted)
  return false;
}

export interface PhaseGstAdjustment {
  isPRorCash: boolean;
  isGstExempt: boolean;
  isGstApplicable: boolean;
  grossAmount: number;
  gstRate: number;
  gstAmount: number;
  netCreditedAmount: number;
  totalDeduction: number;
}

export function calculatePhaseGstAdjustment(
  phaseAmountStr: string | number | undefined,
  sourceType?: string,
  bankName?: string,
  gstRate: number = 18,
  baseGrandTotal: number = 0
): PhaseGstAdjustment {
  const isNoGst = isNonGstBankOrCash(sourceType, bankName);

  let grossAmount = 0;
  if (phaseAmountStr !== undefined && phaseAmountStr !== null) {
    const strVal = phaseAmountStr.toString();
    const pctMatch = strVal.match(/(\d[\d,]*(\.\d+)?)\s*%/);
    if (pctMatch && baseGrandTotal > 0) {
      const pct = parseFloat(pctMatch[1].replace(/,/g, ''));
      grossAmount = (pct / 100) * baseGrandTotal;
    } else {
      const amtMatch = strVal.match(/\d[\d,]*(\.\d+)?/);
      grossAmount = amtMatch ? parseFloat(amtMatch[0].replace(/,/g, '')) || 0 : 0;
    }
  }

  // SBI or UNION (or default when GST is applicable)
  if (!isNoGst || grossAmount <= 0) {
    return {
      isPRorCash: false,
      isGstExempt: false,
      isGstApplicable: true,
      grossAmount,
      gstRate,
      gstAmount: 0,
      netCreditedAmount: grossAmount,
      totalDeduction: grossAmount
    };
  }

  // PNB or ICICI: GST is NOT applicable on this amount, so on gross of 10, 1.80 GST is waived/deducted from total (total 11.80 deducted)
  const gstAmount = grossAmount * (gstRate / 100);
  const netCreditedAmount = grossAmount + gstAmount;

  return {
    isPRorCash: true,
    isGstExempt: true,
    isGstApplicable: false,
    grossAmount,
    gstRate,
    gstAmount,
    netCreditedAmount,
    totalDeduction: netCreditedAmount
  };
}
