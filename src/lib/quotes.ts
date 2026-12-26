import { collection, addDoc, getDocs, orderBy, query, serverTimestamp, doc, onSnapshot, updateDoc, deleteDoc } from 'firebase/firestore';
import { db } from './firebase';
import { getFirebaseBearerHeaders } from './authHeaders';

export interface QuoteItem {
  id?: string;
  productId?: string;
  productName: string;
  specification: string;
  quantity: string;
  specialRemarks: string;
  imageUrl?: string;
  expectedDeliveryDate?: string;
  quoteDeadline?: string;
  vendorPrice?: string;
  vendorRemarks?: string;
  vendorImageUrl?: string;
}

export interface QuoteRequest {
  id: string;
  docId?: string;
  category: string;
  vendorId: string;
  status: 'pending' | 'submitted';
  createdAt: any;
  updatedAt?: any;
  
  // New array-based items
  items?: QuoteItem[];
  
  // Legacy fields for backward compatibility
  productId?: string;
  productName?: string;
  specification?: string;
  quantity?: string;
  specialRemarks?: string;
  vendorPrice?: string;
  vendorRemarks?: string;
  vendorImageUrl?: string;
  expectedDeliveryDate?: string;
  quoteDeadline?: string;
}

const getQuotesCollection = () => collection(db, 'quotes');

export const saveQuoteRequest = async (quoteData: Partial<QuoteRequest>) => {
  const finalData = Object.fromEntries(
    Object.entries(quoteData).filter(([_, v]) => v !== undefined)
  );
  const docRef = await addDoc(getQuotesCollection(), {
    ...finalData,
    status: 'pending',
    createdAt: serverTimestamp()
  });
  return docRef.id;
};

export const subscribeToQuotes = (callback: (quotes: QuoteRequest[]) => void) => {
  const q = query(getQuotesCollection(), orderBy('createdAt', 'desc'));
  return onSnapshot(q, (snapshot) => {
    const quotes = snapshot.docs.map(doc => ({
      id: doc.id,
      docId: doc.id,
      ...doc.data()
    })) as QuoteRequest[];
    callback(quotes);
  }, (error) => { console.warn('Firestore snapshot error', error); callback([]); });
};

export const updateQuoteStatus = async (docId: string, updates: Partial<QuoteRequest>) => {
  await updateDoc(doc(db, 'quotes', docId), {
    ...updates,
    updatedAt: serverTimestamp()
  });
};

export const deleteQuoteRequest = async (docId: string) => {
  await deleteDoc(doc(db, 'quotes', docId));
};

/**
 * Generates an expiring HMAC-signed vendor quote URL via the authenticated server endpoint.
 */
export const buildSignedVendorQuoteUrl = async (quoteId: string, baseUrl: string): Promise<string> => {
  const headers = await getFirebaseBearerHeaders({ 'Content-Type': 'application/json' });
  const resp = await fetch('/api/vendor-quote?action=sign', {
    method: 'POST',
    headers,
    body: JSON.stringify({ quoteId }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.token) {
    throw new Error(data?.error || 'Could not sign vendor quote link. Ensure VENDOR_QUOTE_SIGNING_SECRET is configured.');
  }
  const sep = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${sep}quoteId=${encodeURIComponent(quoteId)}&token=${encodeURIComponent(data.token)}`;
};
