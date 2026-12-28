import {
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from './firebase';

export type ExpenseBook = 'business' | 'house';
export type ExpenseType = 'out' | 'in';

export interface ExpenseEntry {
  id: string;
  book: ExpenseBook; // 'business' (Office/Company) or 'house' (Home/Personal)
  type: ExpenseType; // 'out' (Money Going / Expense) or 'in' (Money Coming / Income)
  amount: number;
  date: string; // YYYY-MM-DD
  category: string;
  source: string; // Payment source / mode: Cash, UPI, SBI, ICICI, PNB, Union, Card, Cheque, Other
  party?: string; // Paid To / Received From
  remarks?: string;
  createdBy?: string;
  createdAt?: any;
  updatedAt?: any;
}

export const BUSINESS_EXPENSE_CATEGORIES = [
  'Material / Vendor',
  'Transport / Fuel',
  'Labour / Wages',
  'Salary / Staff',
  'Rent & Electricity',
  'Office / Tea & Snacks',
  'Showroom / Marketing',
  'Maintenance / Repair',
  'Client Payment (In)',
  'Cash / Bank Deposit (In)',
  'Other',
];

export const HOUSE_EXPENSE_CATEGORIES = [
  'Groceries & Vegetables',
  'Milk & Dairy',
  'Electricity / Water / Gas',
  'Maid / Domestic Help',
  'Home Maintenance',
  'Medical / Pharmacy',
  'School / Education',
  'Petrol / Travel',
  'Shopping / Personal',
  'Home Budget Received (In)',
  'Other',
];

export const PAYMENT_SOURCES = [
  'Cash',
  'UPI / GPay / PhonePe',
  'SBI Bank',
  'ICICI Bank',
  'PNB Bank',
  'Union Bank',
  'Card',
  'Cheque',
  'Other',
];

const EXPENSES_COLLECTION = 'expenses';

export const subscribeToExpenses = (
  onUpdate: (entries: ExpenseEntry[]) => void,
  onError?: (err: any) => void
) => {
  const q = query(collection(db, EXPENSES_COLLECTION), orderBy('date', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: ExpenseEntry[] = snapshot.docs.map((d) => {
        const data = d.data() as any;
        return {
          id: d.id,
          book: data.book === 'house' ? 'house' : 'business',
          type: data.type === 'in' ? 'in' : 'out',
          amount: Number(data.amount) || 0,
          date: String(data.date || new Date().toISOString().slice(0, 10)),
          category: String(data.category || 'Other'),
          source: String(data.source || 'Cash'),
          party: data.party ? String(data.party) : '',
          remarks: data.remarks ? String(data.remarks) : '',
          createdBy: data.createdBy ? String(data.createdBy) : '',
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        };
      });

      // Secondary sort by createdAt descending for same-day entries
      list.sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        const ta = a.createdAt?.seconds || a.createdAt?._seconds || 0;
        const tb = b.createdAt?.seconds || b.createdAt?._seconds || 0;
        return tb - ta;
      });

      onUpdate(list);
    },
    (err) => {
      console.error('Expenses subscription error:', err);
      if (onError) onError(err);
    }
  );
};

export const addExpenseEntry = async (
  entry: Omit<ExpenseEntry, 'id' | 'createdAt' | 'updatedAt'>
): Promise<string> => {
  const payload = {
    book: entry.book,
    type: entry.type,
    amount: Math.max(0, Number(entry.amount) || 0),
    date: entry.date || new Date().toISOString().slice(0, 10),
    category: (entry.category || 'Other').trim(),
    source: (entry.source || 'Cash').trim(),
    party: (entry.party || '').trim(),
    remarks: (entry.remarks || '').trim(),
    createdBy: (entry.createdBy || '').trim(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const docRef = await addDoc(collection(db, EXPENSES_COLLECTION), payload);
  return docRef.id;
};

export const updateExpenseEntry = async (
  id: string,
  updates: Partial<Omit<ExpenseEntry, 'id' | 'createdAt'>>
): Promise<void> => {
  const payload: Record<string, any> = {
    updatedAt: serverTimestamp(),
  };
  if (updates.book !== undefined) payload.book = updates.book;
  if (updates.type !== undefined) payload.type = updates.type;
  if (updates.amount !== undefined) payload.amount = Math.max(0, Number(updates.amount) || 0);
  if (updates.date !== undefined) payload.date = updates.date;
  if (updates.category !== undefined) payload.category = updates.category.trim();
  if (updates.source !== undefined) payload.source = updates.source.trim();
  if (updates.party !== undefined) payload.party = updates.party.trim();
  if (updates.remarks !== undefined) payload.remarks = updates.remarks.trim();

  await updateDoc(doc(db, EXPENSES_COLLECTION, id), payload);
};

export const deleteExpenseEntry = async (id: string): Promise<void> => {
  await deleteDoc(doc(db, EXPENSES_COLLECTION, id));
};
