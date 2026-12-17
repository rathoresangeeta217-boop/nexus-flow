import { 
  collection, 
  addDoc, 
  updateDoc, 
  getDocs, 
  orderBy, 
  query, 
  where,
  serverTimestamp, 
  doc, 
  onSnapshot, 
  deleteDoc, 
  setDoc,
  getDoc,
  limit
} from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { db, auth } from './firebase';
import { fetchServerCachedCollection, invalidateServerCollectionCache } from './cachedCollectionApi';

export type InventoryLoadErrorKind = 'quota_exceeded' | 'permission_denied' | 'network' | null;

function classifyInventoryFirestoreError(err: any): InventoryLoadErrorKind {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  if (
    code.includes('resource-exhausted') ||
    msg.includes('quota') ||
    msg.includes('resource_exhausted') ||
    msg.includes('429')
  ) {
    return 'quota_exceeded';
  }
  if (code.includes('permission-denied') || msg.includes('insufficient permissions')) {
    return 'permission_denied';
  }
  return 'network';
}

function compactHistoryImageForFirestore(img?: string): string {
  if (!img || typeof img !== 'string') return '';
  if (img.startsWith('data:') && img.length > 8192) return '';
  return img;
}

export interface RawMaterialItem {
  id: string;
  docId?: string;
  name: string;
  identificationName?: string;
  sku?: string;
  category: string;
  specs: string;
  availableQuantity: number;
  unit: string;
  minThreshold?: number;
  imageUrl?: string;
  imageName?: string;
  notes?: string;
  unitCost?: number;
  totalReceived: number;
  totalDispatched: number;
  // Custom fields for Plywood & Board category
  boardClassification?: string; // 'Plain' | 'Pre-Laminated' | 'Plywood' | 'PLPB'
  boardType?: string; // 'PLPB' | 'MDF' | 'HDHMR' | 'Plywood'
  boardCompany?: string; // e.g. Action TESA, CenturyPly
  boardThickness?: string; // e.g. '18 mm'
  boardSize?: string; // e.g. '8 x 4'
  colorCode?: string; // e.g. 'SF 101'
  colorName?: string; // e.g. 'Frosty White'
  // Custom fields for Chair / Chairs & Seating category
  chairType?: string; // 'Executive Chair' | 'Ergonomic Mesh Chair' | 'Visitor Chair' | 'Task Chair' | 'Conference Chair'
  chairArmrest?: string; // '3D / 4D Adjustable' | '2D Adjustable' | 'Fixed T-Armrest' | 'No Armrest'
  chairMechanism?: string; // 'Synchro-Tilt Heavy Duty' | 'Push-Back Mechanism' | 'Single Lock'
  chairBase?: string; // 'Heavy Duty Chrome Base' | 'High-Grade Nylon Base' | 'Aluminum Die-Cast Base'
  chairUpholstery?: string; // 'Breathable Mesh' | 'Premium Leatherette' | 'Fabric'
  chairColor?: string; // 'Black' | 'Grey' | 'Tan' | 'Blue'
  chairBrand?: string; // 'Featherlite' | 'Steelcase' | 'Custom / OEM'
  challanOrPoNo?: string;
  receivedFrom?: string;
  invoiceDate?: string; // Actual date of bill / invoice
  createdAt: any;
  updatedAt?: any;
}

export type InventoryTransactionType = 'RECEIVED' | 'DISPATCHED' | 'ADJUSTMENT';

export interface InventoryHistoryEntry {
  id: string;
  docId?: string;
  materialId: string;
  materialName: string;
  identificationName?: string;
  materialUnit?: string;
  materialImage?: string;
  type: InventoryTransactionType;
  quantity: number;
  previousQuantity: number;
  newQuantity: number;
  unitCost?: number; // Rate / Price per unit in ₹
  billDate?: string; // Actual Date of Bill / Invoice (e.g. 2026-10-15)
  projectName?: string; // MANDATORY when type === 'DISPATCHED'
  receivedFrom?: string; // Vendor/Supplier
  challanOrPoNo?: string; // Invoice / Reference
  dispatchedTo?: string; // Recipient / Worker / Assembly Lead
  notes?: string;
  timestamp: string; // Formatted date and time
  rawDate: string; // ISO string
  performedBy?: string;
  createdAt: any;
}

// Initial seed data: Started completely empty as requested by user ("REMOVE ALL product in the inventory section. I will add MANUAL")
const INITIAL_RAW_MATERIALS: RawMaterialItem[] = [];

const INITIAL_HISTORY: InventoryHistoryEntry[] = [];

// Helper to format date and time nicely
export function formatInventoryDateTime(dateObj: Date = new Date()): string {
  const options: Intl.DateTimeFormatOptions = {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  };
  return dateObj.toLocaleString('en-IN', options);
}

// LocalStorage cache helpers
const STORAGE_RAW_MATERIALS = 'srk_raw_materials_cache';
const STORAGE_INVENTORY_HISTORY = 'srk_inventory_history_cache';
const STORAGE_DELETED_MATERIALS = 'srk_deleted_materials_cache';
const STORAGE_DELETED_HISTORY = 'srk_deleted_history_cache';

let memoryDeletedMaterials: string[] | null = null;
let memoryDeletedHistory: string[] | null = null;

export function getDeletedMaterialIds(): string[] {
  if (memoryDeletedMaterials !== null) return memoryDeletedMaterials;
  try {
    const raw = localStorage.getItem(STORAGE_DELETED_MATERIALS);
    if (raw) {
      memoryDeletedMaterials = JSON.parse(raw);
      return memoryDeletedMaterials!;
    }
  } catch (e) {}
  memoryDeletedMaterials = [];
  return memoryDeletedMaterials;
}

export function addDeletedMaterialId(id: string, docId?: string) {
  const current = [...getDeletedMaterialIds()];
  if (id && !current.includes(id)) current.push(id);
  if (docId && !current.includes(docId)) current.push(docId);
  memoryDeletedMaterials = current;
  try {
    localStorage.setItem(STORAGE_DELETED_MATERIALS, JSON.stringify(current));
  } catch (e) {}
}

export function getDeletedHistoryIds(): string[] {
  if (memoryDeletedHistory !== null) return memoryDeletedHistory;
  try {
    const raw = localStorage.getItem(STORAGE_DELETED_HISTORY);
    if (raw) {
      memoryDeletedHistory = JSON.parse(raw);
      return memoryDeletedHistory!;
    }
  } catch (e) {}
  memoryDeletedHistory = [];
  return memoryDeletedHistory;
}

export function addDeletedHistoryId(id: string, docId?: string) {
  const current = [...getDeletedHistoryIds()];
  if (id && !current.includes(id)) current.push(id);
  if (docId && !current.includes(docId)) current.push(docId);
  memoryDeletedHistory = current;
  try {
    localStorage.setItem(STORAGE_DELETED_HISTORY, JSON.stringify(current));
  } catch (e) {}
}

const STORAGE_ADDED_INVOICES = 'srk_added_invoices_cache';

export function getAddedInvoiceNumbers(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_ADDED_INVOICES);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return [];
}

export function registerAddedInvoiceNumber(invNo?: string) {
  if (!invNo || !invNo.trim()) return;
  try {
    const clean = invNo.trim().toUpperCase();
    const current = getAddedInvoiceNumbers();
    if (!current.includes(clean)) {
      current.push(clean);
      localStorage.setItem(STORAGE_ADDED_INVOICES, JSON.stringify(current));
    }
  } catch (e) {}
}

export function findExistingInvoice(invoiceNo?: string): { isDuplicate: boolean; matchedRef?: string; source?: string } {
  if (!invoiceNo || !invoiceNo.trim()) return { isDuplicate: false };

  const target = invoiceNo.trim().toLowerCase();
  const targetNorm = normalizeName(target);
  if (targetNorm.length < 2) return { isDuplicate: false };

  // 1. Check registered invoices cache
  const addedList = getAddedInvoiceNumbers();
  const addedMatch = addedList.find(inv => {
    const invNorm = normalizeName(inv);
    return inv.toLowerCase() === target || (invNorm.length >= 2 && invNorm === targetNorm);
  });
  if (addedMatch) {
    return { isDuplicate: true, matchedRef: addedMatch, source: 'Previously Scanned Invoices' };
  }

  // 2. Check Inventory History ledger
  const history = getLocalHistory();
  const historyMatch = history.find(h => {
    if (!h.challanOrPoNo) return false;
    const ref = h.challanOrPoNo.trim().toLowerCase();
    const refNorm = normalizeName(ref);
    return ref === target || (refNorm.length >= 2 && refNorm === targetNorm);
  });
  if (historyMatch) {
    return { 
      isDuplicate: true, 
      matchedRef: historyMatch.challanOrPoNo, 
      source: `Movement History (${historyMatch.timestamp || historyMatch.billDate || 'Inward Record'})` 
    };
  }

  // 3. Check Raw Materials items
  const materials = getLocalRawMaterials();
  const materialMatch = materials.find(m => {
    if (!m.challanOrPoNo) return false;
    const ref = m.challanOrPoNo.trim().toLowerCase();
    const refNorm = normalizeName(ref);
    return ref === target || (refNorm.length >= 2 && refNorm === targetNorm);
  });
  if (materialMatch) {
    return { 
      isDuplicate: true, 
      matchedRef: materialMatch.challanOrPoNo, 
      source: `Raw Materials Inventory ("${materialMatch.name}")` 
    };
  }

  return { isDuplicate: false };
}

// In-memory primary mirrors prevent data loss/staleness when localStorage hits 5MB QuotaExceededError
let memoryRawMaterials: RawMaterialItem[] | null = null;
let memoryHistory: InventoryHistoryEntry[] | null = null;

function stripLargeImagesForStorage<T extends Record<string, any>>(items: T[]): T[] {
  return items.map((item) => {
    const copy: any = { ...item };
    if (typeof copy.imageUrl === 'string' && copy.imageUrl.startsWith('data:') && copy.imageUrl.length > 2048) {
      copy.imageUrl = '';
    }
    if (typeof copy.materialImage === 'string' && copy.materialImage.startsWith('data:') && copy.materialImage.length > 2048) {
      copy.materialImage = '';
    }
    return copy;
  });
}

export function getLocalRawMaterials(): RawMaterialItem[] {
  const deleted = getDeletedMaterialIds();
  const sanitizeList = (items: RawMaterialItem[]) =>
    items
      .filter(item => !deleted.includes(item.id) && (!item.docId || !deleted.includes(item.docId)))
      .map(item => {
        const cat = (item.category || '').toLowerCase();
        const name = (item.name || '').toLowerCase();
        const isBoardCat = cat.includes('board') || cat.includes('plywood') || name.includes('board') || name.includes('plywood') || name.includes('mdf') || name.includes('hdhmr') || name.includes('plpb');
        if (!isBoardCat) {
          return {
            ...item,
            boardClassification: undefined,
            boardType: undefined,
            boardCompany: undefined,
            boardThickness: undefined,
            boardSize: undefined,
            colorCode: undefined,
            colorName: undefined
          };
        }
        return item;
      });

  if (memoryRawMaterials !== null) {
    return sanitizeList(memoryRawMaterials);
  }

  try {
    const raw = localStorage.getItem(STORAGE_RAW_MATERIALS);
    if (raw !== null) {
      const items: RawMaterialItem[] = JSON.parse(raw);
      return sanitizeList(items);
    }
  } catch (e) {
    console.error('Failed to read local raw materials', e);
  }
  return [];
}

const rawMaterialListeners = new Set<(items: RawMaterialItem[]) => void>();
const inventoryHistoryListeners = new Set<(history: InventoryHistoryEntry[]) => void>();

function notifyRawMaterialListeners(items: RawMaterialItem[]) {
  rawMaterialListeners.forEach((cb) => {
    try {
      cb(items);
    } catch {}
  });
}

function notifyInventoryHistoryListeners(history: InventoryHistoryEntry[]) {
  inventoryHistoryListeners.forEach((cb) => {
    try {
      cb(history);
    } catch {}
  });
}

export function setLocalRawMaterials(items: RawMaterialItem[]) {
  const deleted = getDeletedMaterialIds();
  const cleanItems = items.filter(i => !deleted.includes(i.id) && (!i.docId || !deleted.includes(i.docId)));
  memoryRawMaterials = cleanItems;
  try {
    localStorage.setItem(STORAGE_RAW_MATERIALS, JSON.stringify(cleanItems));
  } catch (e) {
    try {
      localStorage.setItem(STORAGE_RAW_MATERIALS, JSON.stringify(stripLargeImagesForStorage(cleanItems)));
    } catch (err) {
      console.warn('localStorage quota exceeded for raw materials (using in-memory cache):', err);
    }
  }
  notifyRawMaterialListeners(cleanItems);
}

export function getLocalHistory(): InventoryHistoryEntry[] {
  const deleted = getDeletedHistoryIds();
  if (memoryHistory !== null) {
    return memoryHistory.filter(h => !deleted.includes(h.id) && (!h.docId || !deleted.includes(h.docId)));
  }

  try {
    const raw = localStorage.getItem(STORAGE_INVENTORY_HISTORY);
    if (raw !== null) {
      const history: InventoryHistoryEntry[] = JSON.parse(raw);
      return history.filter(h => !deleted.includes(h.id) && (!h.docId || !deleted.includes(h.docId)));
    }
  } catch (e) {
    console.error('Failed to read local history', e);
  }
  return [];
}

export function setLocalHistory(history: InventoryHistoryEntry[]) {
  const deleted = getDeletedHistoryIds();
  const cleanHistory = history.filter(h => !deleted.includes(h.id) && (!h.docId || !deleted.includes(h.docId)));
  memoryHistory = cleanHistory;
  try {
    localStorage.setItem(STORAGE_INVENTORY_HISTORY, JSON.stringify(cleanHistory));
  } catch (e) {
    try {
      localStorage.setItem(STORAGE_INVENTORY_HISTORY, JSON.stringify(stripLargeImagesForStorage(cleanHistory)));
    } catch (err) {
      console.warn('localStorage quota exceeded for inventory history (using in-memory cache):', err);
    }
  }
  notifyInventoryHistoryListeners(cleanHistory);
}


const getRawMaterialsCol = () => collection(db, 'raw_materials');
const getInventoryHistoryCol = () => collection(db, 'inventory_history');

const removeUndefined = (obj: any): any => {
  if (Array.isArray(obj)) return obj.map(removeUndefined);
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

const INVENTORY_CACHE_TTL_MS = 10 * 60 * 1000;
const INVENTORY_QUERY_LIMIT = 500;

let rawMaterialsLastFetchedAt = 0;
let rawMaterialsInFlight: Promise<InventoryLoadErrorKind> | null = null;
let inventoryHistoryLastFetchedAt = 0;
let inventoryHistoryInFlight: Promise<InventoryLoadErrorKind> | null = null;

async function fetchRawMaterialsOnce(force = false): Promise<InventoryLoadErrorKind> {
  const now = Date.now();
  if (!force && rawMaterialsLastFetchedAt > 0 && now - rawMaterialsLastFetchedAt < INVENTORY_CACHE_TTL_MS) {
    return null;
  }
  if (rawMaterialsInFlight) return rawMaterialsInFlight;

  rawMaterialsInFlight = (async (): Promise<InventoryLoadErrorKind> => {
    try {
      const deleted = getDeletedMaterialIds();
      const applyRawList = (items: RawMaterialItem[], confirmedFromServer: boolean) => {
        const seenIds = new Set<string>();
        const deduped = items.filter((item) => {
          const key = item.docId || item.id;
          if (!key || seenIds.has(key)) return false;
          seenIds.add(key);
          return true;
        });
        const activeItems = deduped.filter(
          (item) => !deleted.includes(item.id) && (!item.docId || !deleted.includes(item.docId))
        );
        setLocalRawMaterials(activeItems);
        if (confirmedFromServer) {
          rawMaterialsLastFetchedAt = Date.now();
        }
      };

      // 1. Try shared authenticated server-side cache first (1 Firestore read shared across all users)
      const serverRes = await fetchServerCachedCollection<RawMaterialItem>('raw_materials', force);
      if (serverRes.ok) {
        applyRawList(serverRes.docs, !serverRes.stale);
        return null;
      }
      if (serverRes.quotaExceeded) {
        notifyRawMaterialListeners(getLocalRawMaterials());
        return 'quota_exceeded';
      }

      // 2. Fallback to direct Firestore SDK query
      const q = query(getRawMaterialsCol(), orderBy('name', 'asc'), limit(INVENTORY_QUERY_LIMIT));
      const snapshot = await getDocs(q);

      // Never wipe local cached data when Firestore returns an empty offline cache snapshot
      if (snapshot.empty) {
        if (!snapshot.metadata.fromCache) {
          setLocalRawMaterials([]);
          rawMaterialsLastFetchedAt = Date.now();
        } else {
          notifyRawMaterialListeners(getLocalRawMaterials());
        }
        return null;
      }

      const items = snapshot.docs.map((d) => ({
        ...d.data(),
        id: d.data().id || d.id,
        docId: d.id,
      })) as RawMaterialItem[];
      applyRawList(items, !snapshot.metadata.fromCache);
      return null;
    } catch (err) {
      console.warn('Firestore raw_materials fetch warning:', err);
      notifyRawMaterialListeners(getLocalRawMaterials());
      return classifyInventoryFirestoreError(err);
    } finally {
      rawMaterialsInFlight = null;
    }
  })();

  return rawMaterialsInFlight;
}

async function fetchInventoryHistoryOnce(force = false): Promise<InventoryLoadErrorKind> {
  const now = Date.now();
  if (!force && inventoryHistoryLastFetchedAt > 0 && now - inventoryHistoryLastFetchedAt < INVENTORY_CACHE_TTL_MS) {
    return null;
  }
  if (inventoryHistoryInFlight) return inventoryHistoryInFlight;

  inventoryHistoryInFlight = (async (): Promise<InventoryLoadErrorKind> => {
    try {
      const deleted = getDeletedHistoryIds();
      const applyHistoryList = (history: InventoryHistoryEntry[], confirmedFromServer: boolean) => {
        const seenIds = new Set<string>();
        const deduped = history.filter((h) => {
          const key = h.docId || h.id;
          if (!key || seenIds.has(key)) return false;
          seenIds.add(key);
          return true;
        });
        const activeHistory = deduped.filter(
          (h) => !deleted.includes(h.id) && (!h.docId || !deleted.includes(h.docId))
        );
        setLocalHistory(activeHistory);
        if (confirmedFromServer) {
          inventoryHistoryLastFetchedAt = Date.now();
        }
      };

      // 1. Try shared authenticated server-side cache first
      const serverRes = await fetchServerCachedCollection<InventoryHistoryEntry>('inventory_history', force);
      if (serverRes.ok) {
        applyHistoryList(serverRes.docs, !serverRes.stale);
        return null;
      }
      if (serverRes.quotaExceeded) {
        notifyInventoryHistoryListeners(getLocalHistory());
        return 'quota_exceeded';
      }

      // 2. Fallback to direct Firestore SDK query
      const q = query(getInventoryHistoryCol(), orderBy('rawDate', 'desc'), limit(INVENTORY_QUERY_LIMIT));
      const snapshot = await getDocs(q);

      if (snapshot.empty) {
        if (!snapshot.metadata.fromCache) {
          setLocalHistory([]);
          inventoryHistoryLastFetchedAt = Date.now();
        } else {
          notifyInventoryHistoryListeners(getLocalHistory());
        }
        return null;
      }

      const history = snapshot.docs.map((d) => ({
        ...d.data(),
        id: d.data().id || d.id,
        docId: d.id,
      })) as InventoryHistoryEntry[];
      applyHistoryList(history, !snapshot.metadata.fromCache);
      return null;
    } catch (err) {
      console.warn('Firestore inventory_history fetch warning:', err);
      notifyInventoryHistoryListeners(getLocalHistory());
      return classifyInventoryFirestoreError(err);
    } finally {
      inventoryHistoryInFlight = null;
    }
  })();

  return inventoryHistoryInFlight;
}

export async function refreshInventoryFromFirestore(): Promise<InventoryLoadErrorKind> {
  if (!auth.currentUser) {
    notifyRawMaterialListeners(getLocalRawMaterials());
    notifyInventoryHistoryListeners(getLocalHistory());
    return null;
  }
  const [matErr, histErr] = await Promise.all([
    fetchRawMaterialsOnce(true),
    fetchInventoryHistoryOnce(true),
  ]);
  return matErr || histErr;
}

// Session-cached Raw Materials Subscription (avoids burning Firestore daily read units on tab switches)
export function subscribeToRawMaterials(
  callback: (items: RawMaterialItem[]) => void,
  onError?: (err: InventoryLoadErrorKind) => void
) {
  let active = true;
  rawMaterialListeners.add(callback);

  // Immediately invoke with local cache so UI is non-blocking
  callback(getLocalRawMaterials());

  const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
    if (!active) return;
    if (user) {
      void fetchRawMaterialsOnce(false).then((err) => {
        if (active && onError) onError(err);
      });
    } else {
      callback(getLocalRawMaterials());
    }
  });

  return () => {
    active = false;
    rawMaterialListeners.delete(callback);
    unsubscribeAuth();
  };
}

// Session-cached Inventory History Subscription
export function subscribeToInventoryHistory(
  callback: (history: InventoryHistoryEntry[]) => void,
  onError?: (err: InventoryLoadErrorKind) => void
) {
  let active = true;
  inventoryHistoryListeners.add(callback);

  callback(getLocalHistory());

  const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
    if (!active) return;
    if (user) {
      void fetchInventoryHistoryOnce(false).then((err) => {
        if (active && onError) onError(err);
      });
    } else {
      callback(getLocalHistory());
    }
  });

  return () => {
    active = false;
    inventoryHistoryListeners.delete(callback);
    unsubscribeAuth();
  };
}

export function normalizeName(str: string): string {
  if (!str) return '';
  return str
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

export function findMatchingItemIndex(
  inputMaterial: Partial<RawMaterialItem>,
  currentList: RawMaterialItem[]
): number {
  if (!currentList || currentList.length === 0) return -1;

  if ((inputMaterial as any).createNewItem || (inputMaterial as any).forceNew) {
    return -1;
  }

  const inputName = (inputMaterial.name || '').trim();
  const normInputName = normalizeName(inputName);
  const inputSku = (inputMaterial.sku || '').trim().toLowerCase();
  const inputCost = inputMaterial.unitCost !== undefined && !isNaN(Number(inputMaterial.unitCost)) ? Number(inputMaterial.unitCost) : undefined;
  const inputSpecs = (inputMaterial.specs || '').trim();

  // Helper: do not match if unitCost (Rate), identificationName, or board specs conflict
  const isCompatibleMatch = (x: RawMaterialItem) => {
    // 1. Rate Check: If both items have unit rates specified and they differ by > ₹0.01, do NOT match!
    if (inputCost !== undefined && inputCost > 0 && x.unitCost !== undefined && x.unitCost > 0) {
      if (Math.abs(x.unitCost - inputCost) > 0.01) {
        return false;
      }
    }
    // 2. Identification Name check: keep different project/lot identification tags separate
    if (inputMaterial.identificationName && x.identificationName) {
      if (normalizeName(inputMaterial.identificationName) !== normalizeName(x.identificationName)) return false;
    }
    // 3. Board Attributes Check: If boardType, boardThickness, boardCompany, or boardSize differ, do NOT match!
    if (inputMaterial.boardThickness && x.boardThickness) {
      if (normalizeName(inputMaterial.boardThickness) !== normalizeName(x.boardThickness)) return false;
    }
    if (inputMaterial.boardType && x.boardType) {
      if (normalizeName(inputMaterial.boardType) !== normalizeName(x.boardType)) return false;
    }
    if (inputMaterial.boardCompany && x.boardCompany) {
      if (normalizeName(inputMaterial.boardCompany) !== normalizeName(x.boardCompany)) return false;
    }
    if (inputMaterial.boardSize && x.boardSize) {
      if (normalizeName(inputMaterial.boardSize) !== normalizeName(x.boardSize)) return false;
    }
    if (inputMaterial.colorCode && x.colorCode) {
      if (normalizeName(inputMaterial.colorCode) !== normalizeName(x.colorCode)) return false;
    }
    if (inputMaterial.colorName && x.colorName) {
      if (normalizeName(inputMaterial.colorName) !== normalizeName(x.colorName)) return false;
    }
    return true;
  };

  // 1. Explicit ID or docId match
  if (inputMaterial.id || inputMaterial.docId) {
    const idx = currentList.findIndex(
      x => (inputMaterial.id && x.id === inputMaterial.id) || (inputMaterial.docId && x.docId === inputMaterial.docId)
    );
    if (idx >= 0) return idx;
  }

  // 2. Exact case-insensitive (whitespace-normalized) name match
  if (inputName) {
    const targetNameNorm = inputName.replace(/\s+/g, ' ').toLowerCase();
    const exactIdx = currentList.findIndex(
      x => x.name.trim().replace(/\s+/g, ' ').toLowerCase() === targetNameNorm && isCompatibleMatch(x)
    );
    if (exactIdx >= 0) return exactIdx;
  }

  // 3. Exact SKU match
  if (inputSku && inputSku !== 'rm' && !inputSku.startsWith('rm-scan')) {
    const skuIdx = currentList.findIndex(
      x => (x.sku || '').trim().toLowerCase() === inputSku && isCompatibleMatch(x)
    );
    if (skuIdx >= 0) return skuIdx;
  }

  // 4. Exact Board Attributes Match (Company + Type + Thickness + Size + Rate)
  if (inputMaterial.boardCompany && inputMaterial.boardThickness && inputMaterial.boardSize && inputMaterial.boardType) {
    const boardIdx = currentList.findIndex(x => {
      const companyMatch = normalizeName(x.boardCompany || '') === normalizeName(inputMaterial.boardCompany || '');
      const typeMatch = normalizeName(x.boardType || '') === normalizeName(inputMaterial.boardType || '');
      const thickMatch = normalizeName(x.boardThickness || '') === normalizeName(inputMaterial.boardThickness || '');
      const sizeMatch = normalizeName(x.boardSize || '') === normalizeName(inputMaterial.boardSize || '');
      return companyMatch && typeMatch && thickMatch && sizeMatch && isCompatibleMatch(x);
    });
    if (boardIdx >= 0) return boardIdx;
  }

  return -1;
}

// Save or Update a Raw Material
export async function saveRawMaterialItem(material: Partial<RawMaterialItem>): Promise<string> {
  const currentList = getLocalRawMaterials();
  const inputName = (material.name || '').trim();

  const extractRef = (notes?: string) => {
    if (!notes) return '';
    const match = notes.match(/(?:Ref|Invoice|Bill|Challan|PO|No)[\s:]*([A-Za-z0-9_\-\/]+)/i);
    return match ? match[1] : '';
  };
  const extractVendor = (notes?: string) => {
    if (!notes) return '';
    const match = notes.match(/Vendor[\s:]*([^|]+)/i);
    return match ? match[1].trim() : '';
  };

  const invoiceNo = material.challanOrPoNo || extractRef(material.notes);
  const vendorName = material.receivedFrom || extractVendor(material.notes) || '';

  if (invoiceNo) {
    registerAddedInvoiceNumber(invoiceNo);
  }

  // 1. Find matching item in local list
  let existingIdx = findMatchingItemIndex(material, currentList);

  if (existingIdx >= 0 && !material.id && !material.docId) {
    // === PRODUCT MATCHED IN EXISTING INVENTORY ===
    const existingItem = currentList[existingIdx];
    const qtyToAdd = Number(material.availableQuantity || 0);
    const prevQty = Number(existingItem.availableQuantity || 0);
    const newQty = prevQty + qtyToAdd;
    const newTotalReceived = Number(existingItem.totalReceived || 0) + qtyToAdd;

    const effectiveIdentificationName =
      material.identificationName !== undefined && material.identificationName.trim() !== ''
        ? material.identificationName.trim()
        : existingItem.identificationName;

    const updatedItem: RawMaterialItem = {
      ...existingItem,
      availableQuantity: newQty,
      totalReceived: newTotalReceived,
      ...(effectiveIdentificationName !== undefined ? { identificationName: effectiveIdentificationName } : {}),
      ...(material.specs ? { specs: material.specs } : {}),
      ...(material.boardClassification ? { boardClassification: material.boardClassification } : {}),
      ...(material.boardType ? { boardType: material.boardType } : {}),
      ...(material.boardCompany ? { boardCompany: material.boardCompany } : {}),
      ...(material.boardThickness ? { boardThickness: material.boardThickness } : {}),
      ...(material.boardSize ? { boardSize: material.boardSize } : {}),
      ...(material.colorCode ? { colorCode: material.colorCode } : {}),
      ...(material.colorName ? { colorName: material.colorName } : {}),
      ...(material.unitCost ? { unitCost: Number(material.unitCost) } : {}),
      ...(material.imageUrl ? { imageUrl: material.imageUrl } : {}),
      ...(material.invoiceDate ? { invoiceDate: material.invoiceDate } : {}),
      ...(invoiceNo ? { challanOrPoNo: invoiceNo } : {}),
      ...(vendorName ? { receivedFrom: vendorName } : {}),
      notes: material.notes || existingItem.notes,
      updatedAt: new Date().toISOString()
    };

    currentList[existingIdx] = updatedItem;
    setLocalRawMaterials(currentList);

    // Record Stock Movement History Entry
    const now = new Date();
    const historyEntry: InventoryHistoryEntry = {
      id: `hist-rec-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      materialId: existingItem.id,
      materialName: existingItem.name,
      identificationName: effectiveIdentificationName || '',
      materialUnit: existingItem.unit,
      materialImage: existingItem.imageUrl || material.imageUrl,
      type: 'RECEIVED',
      quantity: qtyToAdd,
      previousQuantity: prevQty,
      newQuantity: newQty,
      unitCost: material.unitCost !== undefined && Number(material.unitCost) > 0 ? Number(material.unitCost) : existingItem.unitCost,
      billDate: material.invoiceDate || (material as any).billDate || existingItem.invoiceDate || '',
      receivedFrom: vendorName,
      challanOrPoNo: invoiceNo,
      notes: material.notes || `Stock Added (+${qtyToAdd} ${existingItem.unit}) ${invoiceNo ? `| Invoice: ${invoiceNo}` : ''}`,
      timestamp: formatInventoryDateTime(now),
      rawDate: now.toISOString(),
      performedBy: 'Store Incharge',
      createdAt: now.toISOString()
    };

    const history = getLocalHistory();
    history.unshift(historyEntry);
    setLocalHistory(history);

    // Background Firestore Sync
    if (existingItem.docId) {
      updateDoc(doc(db, 'raw_materials', existingItem.docId), removeUndefined({
        availableQuantity: newQty,
        totalReceived: newTotalReceived,
        ...(effectiveIdentificationName !== undefined ? { identificationName: effectiveIdentificationName } : {}),
        ...(material.specs ? { specs: material.specs } : {}),
        ...(material.boardClassification ? { boardClassification: material.boardClassification } : {}),
        ...(material.boardType ? { boardType: material.boardType } : {}),
        ...(material.boardCompany ? { boardCompany: material.boardCompany } : {}),
        ...(material.boardThickness ? { boardThickness: material.boardThickness } : {}),
        ...(material.boardSize ? { boardSize: material.boardSize } : {}),
        ...(material.colorCode ? { colorCode: material.colorCode } : {}),
        ...(material.colorName ? { colorName: material.colorName } : {}),
        ...(material.unitCost ? { unitCost: Number(material.unitCost) } : {}),
        ...(material.invoiceDate ? { invoiceDate: material.invoiceDate } : {}),
        ...(invoiceNo ? { challanOrPoNo: invoiceNo } : {}),
        ...(vendorName ? { receivedFrom: vendorName } : {}),
        updatedAt: serverTimestamp()
      })).catch(() => {});
    }

    const cleanHistory = removeUndefined({
      ...historyEntry,
      materialImage: compactHistoryImageForFirestore(historyEntry.materialImage),
      createdAt: serverTimestamp()
    });
    setDoc(doc(db, 'inventory_history', historyEntry.id), cleanHistory).catch(() => {});
    invalidateServerCollectionCache('raw_materials');
    invalidateServerCollectionCache('inventory_history');

    return existingItem.docId || existingItem.id;

  } else if (existingIdx >= 0) {
    // === EXPLICIT EDIT OF EXISTING PRODUCT BY ID ===
    const existingItem = currentList[existingIdx];
    const updatedItem: RawMaterialItem = {
      ...existingItem,
      name: material.name || existingItem.name,
      identificationName: material.identificationName !== undefined ? material.identificationName : existingItem.identificationName,
      sku: material.sku || existingItem.sku,
      category: material.category || existingItem.category,
      specs: material.specs !== undefined ? material.specs : existingItem.specs,
      availableQuantity: material.availableQuantity !== undefined ? Number(material.availableQuantity) : existingItem.availableQuantity,
      unit: material.unit || existingItem.unit,
      minThreshold: material.minThreshold !== undefined ? Number(material.minThreshold) : existingItem.minThreshold,
      imageUrl: material.imageUrl !== undefined ? material.imageUrl : existingItem.imageUrl,
      imageName: material.imageName !== undefined ? material.imageName : existingItem.imageName,
      notes: material.notes !== undefined ? material.notes : existingItem.notes,
      unitCost: material.unitCost !== undefined ? (Number(material.unitCost) || 0) : existingItem.unitCost,
      totalReceived: material.totalReceived !== undefined ? Number(material.totalReceived) : existingItem.totalReceived,
      totalDispatched: material.totalDispatched !== undefined ? Number(material.totalDispatched) : existingItem.totalDispatched,
      challanOrPoNo: material.challanOrPoNo !== undefined ? material.challanOrPoNo : existingItem.challanOrPoNo,
      receivedFrom: material.receivedFrom !== undefined ? material.receivedFrom : existingItem.receivedFrom,
      invoiceDate: material.invoiceDate !== undefined ? material.invoiceDate : existingItem.invoiceDate,
      boardClassification: material.boardClassification !== undefined ? material.boardClassification : existingItem.boardClassification,
      boardType: material.boardType !== undefined ? material.boardType : existingItem.boardType,
      boardCompany: material.boardCompany !== undefined ? material.boardCompany : existingItem.boardCompany,
      boardThickness: material.boardThickness !== undefined ? material.boardThickness : existingItem.boardThickness,
      boardSize: material.boardSize !== undefined ? material.boardSize : existingItem.boardSize,
      colorCode: material.colorCode !== undefined ? material.colorCode : existingItem.colorCode,
      colorName: material.colorName !== undefined ? material.colorName : existingItem.colorName,
      chairType: material.chairType !== undefined ? material.chairType : existingItem.chairType,
      chairArmrest: material.chairArmrest !== undefined ? material.chairArmrest : existingItem.chairArmrest,
      chairMechanism: material.chairMechanism !== undefined ? material.chairMechanism : existingItem.chairMechanism,
      chairBase: material.chairBase !== undefined ? material.chairBase : existingItem.chairBase,
      chairUpholstery: material.chairUpholstery !== undefined ? material.chairUpholstery : existingItem.chairUpholstery,
      chairColor: material.chairColor !== undefined ? material.chairColor : existingItem.chairColor,
      chairBrand: material.chairBrand !== undefined ? material.chairBrand : existingItem.chairBrand,
      updatedAt: new Date().toISOString()
    };

    currentList[existingIdx] = updatedItem;
    setLocalRawMaterials(currentList);

    const cleanData = removeUndefined({
      ...updatedItem,
      updatedAt: serverTimestamp()
    });

    try {
      if (updatedItem.docId) {
        await updateDoc(doc(db, 'raw_materials', updatedItem.docId), cleanData);
      } else if (updatedItem.id) {
        const q = query(getRawMaterialsCol(), where('id', '==', updatedItem.id));
        const snap = await getDocs(q);
        if (!snap.empty) {
          const targetRef = snap.docs[0].ref;
          updatedItem.docId = targetRef.id;
          currentList[existingIdx] = updatedItem;
          setLocalRawMaterials(currentList);
          await updateDoc(targetRef, cleanData);
        }
      }
    } catch (err) {
      console.warn('Firestore update raw_materials warning:', err);
    }
    invalidateServerCollectionCache('raw_materials');

    return updatedItem.docId || updatedItem.id;

  } else {
    // === BRAND NEW PRODUCT (NO MATCH FOUND) ===
    const id = material.id || `rm-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const initialQty = Number(material.availableQuantity || 0);

    const newItem: RawMaterialItem = {
      id,
      name: inputName || 'Unnamed Raw Material',
      identificationName: (material.identificationName || '').trim(),
      sku: material.sku || `RM-${Math.floor(1000 + Math.random() * 9000)}`,
      category: material.category || 'General Consumables',
      specs: material.specs || '',
      availableQuantity: initialQty,
      unit: material.unit || 'Nos',
      minThreshold: Number(material.minThreshold ?? 10),
      imageUrl: material.imageUrl || '',
      imageName: material.imageName || '',
      notes: material.notes || '',
      unitCost: material.unitCost ? Number(material.unitCost) : undefined,
      totalReceived: Number(material.totalReceived || initialQty),
      totalDispatched: Number(material.totalDispatched || 0),
      boardClassification: material.boardClassification || '',
      boardType: material.boardType || '',
      boardCompany: material.boardCompany || '',
      boardThickness: material.boardThickness || '',
      boardSize: material.boardSize || '',
      colorCode: material.colorCode || '',
      colorName: material.colorName || '',
      chairType: material.chairType || '',
      chairArmrest: material.chairArmrest || '',
      chairMechanism: material.chairMechanism || '',
      chairBase: material.chairBase || '',
      chairUpholstery: material.chairUpholstery || '',
      chairColor: material.chairColor || '',
      chairBrand: material.chairBrand || '',
      challanOrPoNo: invoiceNo || '',
      receivedFrom: vendorName || '',
      invoiceDate: material.invoiceDate || (material as any).billDate || '',
      createdAt: material.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    newItem.docId = id;
    currentList.unshift(newItem);
    setLocalRawMaterials(currentList);

    // Create Initial Movement Record for New Product
    const now = new Date();
    const historyEntry: InventoryHistoryEntry = {
      id: `hist-rec-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      materialId: newItem.id,
      materialName: newItem.name,
      identificationName: newItem.identificationName || '',
      materialUnit: newItem.unit,
      materialImage: newItem.imageUrl,
      type: 'RECEIVED',
      quantity: initialQty,
      previousQuantity: 0,
      newQuantity: initialQty,
      unitCost: newItem.unitCost,
      billDate: newItem.invoiceDate || '',
      receivedFrom: vendorName,
      challanOrPoNo: invoiceNo,
      notes: material.notes || `Initial Stock (+${initialQty} ${newItem.unit}) ${invoiceNo ? `| Invoice: ${invoiceNo}` : ''}`,
      timestamp: formatInventoryDateTime(now),
      rawDate: now.toISOString(),
      performedBy: 'Store Incharge',
      createdAt: now.toISOString()
    };

    const history = getLocalHistory();
    history.unshift(historyEntry);
    setLocalHistory(history);

    // Idempotent Firestore write using deterministic doc ID (prevents race/double creation)
    const cleanData = removeUndefined({
      ...newItem,
      createdAt: serverTimestamp()
    });
    setDoc(doc(db, 'raw_materials', id), cleanData).catch((err) => {
      console.warn('Firestore save raw_material warning:', err);
    });

    const cleanHistory = removeUndefined({
      ...historyEntry,
      materialImage: compactHistoryImageForFirestore(historyEntry.materialImage),
      createdAt: serverTimestamp()
    });
    setDoc(doc(db, 'inventory_history', historyEntry.id), cleanHistory).catch((err) => {
      console.warn('Firestore save inventory_history warning:', err);
    });
    invalidateServerCollectionCache('raw_materials');
    invalidateServerCollectionCache('inventory_history');

    return id;
  }
}

// Delete a Raw Material
export async function deleteRawMaterialItem(id: string, docId?: string): Promise<void> {
  addDeletedMaterialId(id, docId);

  const current = getLocalRawMaterials().filter(x => x.id !== id && (!docId || x.docId !== docId));
  setLocalRawMaterials(current);

  // Background fire-and-forget Firestore deletion
  if (docId) {
    deleteDoc(doc(db, 'raw_materials', docId)).catch(() => {});
  }
  if (id && id !== docId) {
    deleteDoc(doc(db, 'raw_materials', id)).catch(() => {});
    try {
      const q = query(getRawMaterialsCol(), where('id', '==', id));
      getDocs(q).then(snap => {
        if (!snap.empty) {
          snap.docs.forEach(d => deleteDoc(d.ref).catch(() => {}));
        }
      }).catch(() => {});
    } catch (_) {}
  }
  invalidateServerCollectionCache('raw_materials');
}

// Clear ALL raw materials from inventory (local & firestore)
export async function clearAllRawMaterials(): Promise<void> {
  setLocalRawMaterials([]);
  try {
    const snap = await getDocs(getRawMaterialsCol());
    const deletePromises = snap.docs.map(d => deleteDoc(d.ref));
    await Promise.all(deletePromises);
  } catch (err) {
    console.warn('Firestore clearAllRawMaterials error:', err);
  }
  invalidateServerCollectionCache('raw_materials');
}

// Delete an individual history entry (local & firestore)
export async function deleteInventoryHistoryEntry(id: string, docId?: string): Promise<void> {
  addDeletedHistoryId(id, docId);

  const current = getLocalHistory().filter(x => x.id !== id && (!docId || x.docId !== docId));
  setLocalHistory(current);

  // Background fire-and-forget Firestore deletion
  if (docId) {
    deleteDoc(doc(db, 'inventory_history', docId)).catch(() => {});
  }
  if (id && id !== docId) {
    deleteDoc(doc(db, 'inventory_history', id)).catch(() => {});
    try {
      const q = query(getInventoryHistoryCol(), where('id', '==', id));
      getDocs(q).then(snap => {
        if (!snap.empty) {
          snap.docs.forEach(d => deleteDoc(d.ref).catch(() => {}));
        }
      }).catch(() => {});
    } catch (_) {}
  }
  invalidateServerCollectionCache('inventory_history');
}

// Clear ALL transaction history entries (local & firestore)
export async function clearAllInventoryHistory(): Promise<void> {
  // Clear local cache immediately
  setLocalHistory([]);
  try {
    const snap = await getDocs(getInventoryHistoryCol()).catch(() => null);
    if (snap && !snap.empty) {
      const deletePromises = snap.docs.map(d => deleteDoc(d.ref).catch(() => {}));
      await Promise.all(deletePromises).catch(() => {});
    }
  } catch (err) {
    console.warn('Firestore clearAllInventoryHistory error:', err);
  }
  invalidateServerCollectionCache('inventory_history');
}

// 2. RECEIVE RAW MATERIAL OPERATION
export interface ReceiveMaterialParams {
  materialId: string;
  quantity: number;
  identificationName?: string;
  receivedFrom?: string;
  challanOrPoNo?: string;
  unitCost?: number;
  billDate?: string;
  notes?: string;
  performedBy?: string;
}

export async function receiveRawMaterialStock(params: ReceiveMaterialParams): Promise<{ updatedItem: RawMaterialItem; historyEntry: InventoryHistoryEntry }> {
  const { materialId, quantity, identificationName, receivedFrom, challanOrPoNo, unitCost, billDate, notes, performedBy } = params;

  if (quantity <= 0) {
    throw new Error('Received quantity must be greater than 0.');
  }

  const materials = getLocalRawMaterials();
  const itemIndex = materials.findIndex(m => m.id === materialId || m.docId === materialId);
  if (itemIndex < 0) {
    throw new Error('Raw material product not found in inventory.');
  }

  const item = materials[itemIndex];
  const prevQty = Number(item.availableQuantity || 0);
  const newQty = prevQty + Number(quantity);
  const totalReceived = Number(item.totalReceived || 0) + Number(quantity);
  const trimmedIdName = identificationName?.trim();
  const effectiveIdName = trimmedIdName || item.identificationName || '';

  const updatedItem: RawMaterialItem = {
    ...item,
    availableQuantity: newQty,
    totalReceived,
    ...(trimmedIdName ? { identificationName: trimmedIdName } : {}),
    ...(unitCost !== undefined && Number(unitCost) > 0 ? { unitCost: Number(unitCost) } : {}),
    ...(billDate ? { invoiceDate: billDate } : {}),
    ...(challanOrPoNo ? { challanOrPoNo } : {}),
    ...(receivedFrom ? { receivedFrom } : {}),
    updatedAt: new Date().toISOString()
  };

  materials[itemIndex] = updatedItem;
  setLocalRawMaterials(materials);

  // Create History Record
  const historyId = `hist-rec-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const now = new Date();
  const historyEntry: InventoryHistoryEntry = {
    id: historyId,
    docId: historyId,
    materialId: item.id,
    materialName: item.name,
    identificationName: effectiveIdName,
    materialUnit: item.unit,
    materialImage: item.imageUrl,
    type: 'RECEIVED',
    quantity: Number(quantity),
    previousQuantity: prevQty,
    newQuantity: newQty,
    unitCost: unitCost !== undefined && Number(unitCost) > 0 ? Number(unitCost) : item.unitCost,
    billDate: billDate || item.invoiceDate || '',
    receivedFrom: receivedFrom || '',
    challanOrPoNo: challanOrPoNo || '',
    notes: notes || `Received +${quantity} ${item.unit}`,
    timestamp: formatInventoryDateTime(now),
    rawDate: now.toISOString(),
    performedBy: performedBy || 'Store Incharge',
    createdAt: now.toISOString()
  };

  const history = getLocalHistory();
  history.unshift(historyEntry);
  setLocalHistory(history);

  // Sync with Firestore
  try {
    if (item.docId) {
      await updateDoc(doc(db, 'raw_materials', item.docId), removeUndefined({
        availableQuantity: newQty,
        totalReceived,
        ...(trimmedIdName ? { identificationName: trimmedIdName } : {}),
        ...(unitCost !== undefined && Number(unitCost) > 0 ? { unitCost: Number(unitCost) } : {}),
        ...(billDate ? { invoiceDate: billDate } : {}),
        ...(challanOrPoNo ? { challanOrPoNo } : {}),
        ...(receivedFrom ? { receivedFrom } : {}),
        updatedAt: serverTimestamp()
      }));
    }

    const cleanHistory = removeUndefined({
      ...historyEntry,
      materialImage: compactHistoryImageForFirestore(historyEntry.materialImage),
      createdAt: serverTimestamp()
    });
    await setDoc(doc(db, 'inventory_history', historyId), cleanHistory);
    invalidateServerCollectionCache('raw_materials');
    invalidateServerCollectionCache('inventory_history');
  } catch (err) {
    console.warn('Firestore receive raw material offline sync:', err);
  }

  return { updatedItem, historyEntry };
}

// 3. DISPATCH RAW MATERIAL OPERATION
export interface DispatchMaterialParams {
  materialId: string;
  quantity: number;
  projectName: string; // MANDATORY!
  dispatchedTo?: string;
  notes?: string;
  performedBy?: string;
}

export async function dispatchRawMaterialStock(params: {
  materialId: string;
  quantity: number;
  projectName: string;
  dispatchedTo?: string;
  notes?: string;
  performedBy?: string;
}): Promise<{ updatedItem: RawMaterialItem; historyEntry: InventoryHistoryEntry }> {
  const { materialId, quantity, projectName, dispatchedTo, notes, performedBy } = params;

  if (!projectName || !projectName.trim()) {
    throw new Error('Project Name is strictly mandatory for dispatching raw materials.');
  }

  if (quantity <= 0) {
    throw new Error('Dispatched quantity must be greater than 0.');
  }

  const materials = getLocalRawMaterials();
  const itemIndex = materials.findIndex(m => m.id === materialId || m.docId === materialId);
  if (itemIndex < 0) {
    throw new Error('Raw material product not found in inventory.');
  }

  const item = materials[itemIndex];
  const prevQty = Number(item.availableQuantity || 0);

  if (prevQty < quantity) {
    throw new Error(`Insufficient stock! Available: ${prevQty} ${item.unit}, requested: ${quantity} ${item.unit}.`);
  }

  const newQty = prevQty - Number(quantity);
  const totalDispatched = Number(item.totalDispatched || 0) + Number(quantity);

  const updatedItem: RawMaterialItem = {
    ...item,
    availableQuantity: newQty,
    totalDispatched,
    updatedAt: new Date().toISOString()
  };

  materials[itemIndex] = updatedItem;
  setLocalRawMaterials(materials);

  // Create History Record with Project Name
  const historyId = `hist-disp-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const now = new Date();
  const historyEntry: InventoryHistoryEntry = {
    id: historyId,
    docId: historyId,
    materialId: item.id,
    materialName: item.name,
    identificationName: item.identificationName || '',
    materialUnit: item.unit,
    materialImage: item.imageUrl,
    type: 'DISPATCHED',
    quantity: Number(quantity),
    previousQuantity: prevQty,
    newQuantity: newQty,
    projectName: projectName.trim(),
    dispatchedTo: dispatchedTo || 'Site Production Team',
    notes: notes || `Dispatched ${quantity} ${item.unit} for Project: ${projectName.trim()}`,
    timestamp: formatInventoryDateTime(now),
    rawDate: now.toISOString(),
    performedBy: performedBy || 'Store Incharge',
    createdAt: now.toISOString()
  };

  const history = getLocalHistory();
  history.unshift(historyEntry);
  setLocalHistory(history);

  // Sync with Firestore
  try {
    if (item.docId) {
      await updateDoc(doc(db, 'raw_materials', item.docId), {
        availableQuantity: newQty,
        totalDispatched,
        updatedAt: serverTimestamp()
      });
    }

    const cleanHistory = removeUndefined({
      ...historyEntry,
      materialImage: compactHistoryImageForFirestore(historyEntry.materialImage),
      createdAt: serverTimestamp()
    });
    await setDoc(doc(db, 'inventory_history', historyId), cleanHistory);
    invalidateServerCollectionCache('raw_materials');
    invalidateServerCollectionCache('inventory_history');
  } catch (err) {
    console.warn('Firestore dispatch raw material offline sync:', err);
  }

  return { updatedItem, historyEntry };
}

// 4. UNMERGE SCANNED ITEMS helper function (concurrency-safe & Firestore history-synced)
let isSeparatingMergedItems = false;

export async function separateMergedScannedItems(): Promise<boolean> {
  if (isSeparatingMergedItems) return false;
  isSeparatingMergedItems = true;

  try {
    const materials = getLocalRawMaterials();
    const history = getLocalHistory();

    let modified = false;
    const newMaterialsList: RawMaterialItem[] = [];
    const updatedHistoryEntries: InventoryHistoryEntry[] = [];

    for (const mat of materials) {
      // Find all RECEIVED history entries for this material with rates specified
      const matLogs = history.filter(h => h.type === 'RECEIVED' && h.materialId === mat.id && h.unitCost && h.unitCost > 0);
      
      // Group logs by unitCost (Rate)
      const ratesMap = new Map<number, InventoryHistoryEntry[]>();
      matLogs.forEach(log => {
        const rate = Number(log.unitCost);
        if (!ratesMap.has(rate)) ratesMap.set(rate, []);
        ratesMap.get(rate)!.push(log);
      });

      if (ratesMap.size > 1) {
        modified = true;
        let isFirst = true;

        ratesMap.forEach((logs, rate) => {
          const totalQtyForRate = logs.reduce((sum, l) => sum + l.quantity, 0);
          const refInvoice = logs[0].challanOrPoNo || mat.challanOrPoNo;
          const refVendor = logs[0].receivedFrom || mat.receivedFrom;
          const refBillDate = logs[0].billDate || mat.invoiceDate;

          if (isFirst) {
            newMaterialsList.push({
              ...mat,
              unitCost: rate,
              availableQuantity: totalQtyForRate,
              totalReceived: totalQtyForRate,
              challanOrPoNo: refInvoice,
              receivedFrom: refVendor,
              invoiceDate: refBillDate
            });
            isFirst = false;
          } else {
            const newId = `rm-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
            const newItem: RawMaterialItem = {
              ...mat,
              id: newId,
              docId: newId,
              sku: mat.sku ? `${mat.sku}-${rate}` : `RM-${Math.floor(1000 + Math.random() * 9000)}`,
              unitCost: rate,
              availableQuantity: totalQtyForRate,
              totalReceived: totalQtyForRate,
              totalDispatched: 0,
              challanOrPoNo: refInvoice,
              receivedFrom: refVendor,
              invoiceDate: refBillDate,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            };
            newMaterialsList.push(newItem);

            logs.forEach(l => {
              l.materialId = newId;
              updatedHistoryEntries.push(l);
            });
          }
        });
      } else {
        newMaterialsList.push(mat);
      }
    }

    if (modified) {
      setLocalRawMaterials(newMaterialsList);
      setLocalHistory(history);

      try {
        for (const item of newMaterialsList) {
          const targetId = item.docId || item.id;
          await setDoc(doc(db, 'raw_materials', targetId), removeUndefined({ ...item, docId: targetId }), { merge: true });
        }
        for (const h of updatedHistoryEntries) {
          if (h.docId) {
            await updateDoc(doc(db, 'inventory_history', h.docId), { materialId: h.materialId });
          }
        }
      } catch (err) {
        console.warn('Firestore unmerge sync warning:', err);
      }
    }

    return modified;
  } finally {
    isSeparatingMergedItems = false;
  }
}

// 5. DUPLICATE DETECTION & CLEANUP HELPERS
export interface MaterialDuplicateGroup {
  key: string;
  primary: RawMaterialItem;
  duplicates: RawMaterialItem[];
  allItems: RawMaterialItem[];
  hasIdenticalStock: boolean;
}

const normalizeSpaceLower = (val?: string): string =>
  (val || '').trim().toLowerCase().replace(/\s+/g, ' ');

function getMaterialSignature(m: RawMaterialItem): string {
  const rateKey = m.unitCost && Number(m.unitCost) > 0 ? Number(m.unitCost).toFixed(2) : '0';
  return [
    normalizeName(m.name || ''),
    normalizeSpaceLower(m.category),
    normalizeSpaceLower(m.unit),
    rateKey,
    normalizeSpaceLower(m.identificationName),
    normalizeName(m.boardCompany || ''),
    normalizeName(m.boardType || ''),
    normalizeName(m.boardThickness || ''),
    normalizeName(m.boardSize || ''),
    normalizeName(m.colorCode || ''),
    normalizeName(m.colorName || ''),
    normalizeName(m.chairType || ''),
    normalizeName(m.chairColor || '')
  ].join('::');
}

function scoreMaterialCompleteness(m: RawMaterialItem): number {
  let score = 0;
  if (m.docId) score += 5;
  if (m.imageUrl) score += 3;
  if (m.specs) score += 2;
  if (m.identificationName) score += 2;
  if (m.challanOrPoNo) score += 1;
  if (m.invoiceDate) score += 1;
  if ((m.totalDispatched || 0) > 0) score += 4;
  return score;
}

export function findDuplicateMaterialGroups(materials: RawMaterialItem[]): MaterialDuplicateGroup[] {
  if (!materials || materials.length < 2) return [];

  // Group by signature OR matching explicit non-empty item id
  const sigMap = new Map<string, RawMaterialItem[]>();
  const idToSig = new Map<string, string>();

  for (const item of materials) {
    let key = getMaterialSignature(item);
    if (item.id && idToSig.has(item.id)) {
      key = idToSig.get(item.id)!;
    } else if (item.id) {
      idToSig.set(item.id, key);
    }
    if (!sigMap.has(key)) sigMap.set(key, []);
    sigMap.get(key)!.push(item);
  }

  const groups: MaterialDuplicateGroup[] = [];

  sigMap.forEach((groupItems, key) => {
    if (groupItems.length <= 1) return;

    const sorted = [...groupItems].sort((a, b) => scoreMaterialCompleteness(b) - scoreMaterialCompleteness(a));
    const primary = sorted[0];
    const duplicates = sorted.slice(1);

    const uniqueQtys = new Set(groupItems.map(i => Number(i.availableQuantity || 0)));
    const sameIdCount = new Set(groupItems.map(i => i.id)).size < groupItems.length;
    const sameInv = Boolean(
      primary.challanOrPoNo &&
      duplicates.some(d => d.challanOrPoNo && normalizeName(d.challanOrPoNo) === normalizeName(primary.challanOrPoNo || ''))
    );

    const hasIdenticalStock = uniqueQtys.size === 1 || sameIdCount || sameInv;

    groups.push({
      key,
      primary,
      duplicates,
      allItems: sorted,
      hasIdenticalStock
    });
  });

  return groups;
}

export function findDuplicateHistoryGroups(history: InventoryHistoryEntry[]): InventoryHistoryEntry[][] {
  if (!history || history.length < 2) return [];

  const groupsMap = new Map<string, InventoryHistoryEntry[]>();
  const seenIds = new Map<string, string>();

  for (const entry of history) {
    const timeKey = entry.timestamp || (entry.rawDate ? entry.rawDate.slice(0, 16) : '');
    let key = [
      entry.type,
      normalizeName(entry.materialName || ''),
      Number(entry.quantity || 0),
      Number(entry.unitCost || 0).toFixed(2),
      normalizeSpaceLower(entry.challanOrPoNo),
      normalizeSpaceLower(entry.billDate),
      normalizeSpaceLower(entry.projectName),
      timeKey
    ].join('::');

    if (entry.id && seenIds.has(entry.id)) {
      key = seenIds.get(entry.id)!;
    } else if (entry.id) {
      seenIds.set(entry.id, key);
    }

    if (!groupsMap.has(key)) groupsMap.set(key, []);
    groupsMap.get(key)!.push(entry);
  }

  const dupes: InventoryHistoryEntry[][] = [];
  groupsMap.forEach((list) => {
    if (list.length > 1) dupes.push(list);
  });
  return dupes;
}

export async function resolveInventoryDuplicates(options: {
  mergeQuantities: boolean;
  cleanHistory: boolean;
  currentMaterials?: RawMaterialItem[];
  currentHistory?: InventoryHistoryEntry[];
}): Promise<{
  removedMaterialsCount: number;
  removedHistoryCount: number;
  updatedMaterials: RawMaterialItem[];
  updatedHistory: InventoryHistoryEntry[];
}> {
  const { mergeQuantities, cleanHistory, currentMaterials, currentHistory } = options;

  let materials: RawMaterialItem[] =
    currentMaterials && currentMaterials.length > 0
      ? currentMaterials.map(m => ({ ...m }))
      : [...getLocalRawMaterials()];

  let history: InventoryHistoryEntry[] =
    currentHistory && currentHistory.length > 0
      ? currentHistory.map(h => ({ ...h }))
      : [...getLocalHistory()];

  // If still empty and user is authenticated, fetch directly from Firestore
  if (auth.currentUser) {
    try {
      if (materials.length === 0) {
        const snap = await getDocs(getRawMaterialsCol());
        const deleted = getDeletedMaterialIds();
        materials = snap.docs
          .map(d => ({ ...d.data(), id: d.data().id || d.id, docId: d.id }) as RawMaterialItem)
          .filter(m => !deleted.includes(m.id) && (!m.docId || !deleted.includes(m.docId)));
      }
      if (history.length === 0) {
        const snap = await getDocs(getInventoryHistoryCol());
        const deletedH = getDeletedHistoryIds();
        history = snap.docs
          .map(d => ({ ...d.data(), id: d.data().id || d.id, docId: d.id }) as InventoryHistoryEntry)
          .filter(h => !deletedH.includes(h.id) && (!h.docId || !deletedH.includes(h.docId)));
      }
    } catch (err) {
      console.warn('Firestore fetch fallback in resolveInventoryDuplicates:', err);
    }
  }

  const matGroups = findDuplicateMaterialGroups(materials);
  let removedMaterialsCount = 0;
  let removedHistoryCount = 0;

  const removedMaterialRefs = new Set<RawMaterialItem>();
  const removedDocIds = new Set<string>();
  const idRemap = new Map<string, string>();

  for (const group of matGroups) {
    const { primary, duplicates, allItems } = group;

    let finalAvail = Number(primary.availableQuantity || 0);
    let finalRec = Number(primary.totalReceived || 0);
    let finalDisp = Number(primary.totalDispatched || 0);

    if (mergeQuantities) {
      finalAvail = allItems.reduce((s, x) => s + Number(x.availableQuantity || 0), 0);
      finalRec = allItems.reduce((s, x) => s + Number(x.totalReceived || 0), 0);
      finalDisp = allItems.reduce((s, x) => s + Number(x.totalDispatched || 0), 0);
    } else if (finalAvail === 0) {
      const withStock = duplicates.find(d => (d.availableQuantity || 0) > 0);
      if (withStock) {
        finalAvail = Number(withStock.availableQuantity || 0);
        finalRec = Math.max(finalRec, Number(withStock.totalReceived || 0));
      }
    }

    const mergedPrimary: RawMaterialItem = {
      ...primary,
      availableQuantity: finalAvail,
      totalReceived: finalRec,
      totalDispatched: finalDisp,
      identificationName: primary.identificationName || duplicates.find(d => d.identificationName)?.identificationName || '',
      specs: primary.specs || duplicates.find(d => d.specs)?.specs || '',
      imageUrl: primary.imageUrl || duplicates.find(d => d.imageUrl)?.imageUrl || '',
      challanOrPoNo: primary.challanOrPoNo || duplicates.find(d => d.challanOrPoNo)?.challanOrPoNo || '',
      receivedFrom: primary.receivedFrom || duplicates.find(d => d.receivedFrom)?.receivedFrom || '',
      invoiceDate: primary.invoiceDate || duplicates.find(d => d.invoiceDate)?.invoiceDate || '',
      notes: primary.notes || duplicates.find(d => d.notes)?.notes || '',
      updatedAt: new Date().toISOString()
    };

    const pIdx = materials.indexOf(primary);
    if (pIdx >= 0) {
      materials[pIdx] = mergedPrimary;
    }

    if (mergedPrimary.docId) {
      try {
        await setDoc(doc(db, 'raw_materials', mergedPrimary.docId), removeUndefined({
          ...mergedPrimary,
          updatedAt: serverTimestamp()
        }), { merge: true });
      } catch (err) {
        console.warn('Firestore primary duplicate merge update error:', err);
      }
    }

    for (const dupe of duplicates) {
      removedMaterialsCount++;
      removedMaterialRefs.add(dupe);

      if (dupe.id && dupe.id !== mergedPrimary.id) {
        idRemap.set(dupe.id, mergedPrimary.id);
      }
      if (dupe.docId && dupe.docId !== mergedPrimary.docId) {
        removedDocIds.add(dupe.docId);
        addDeletedMaterialId(dupe.id !== mergedPrimary.id ? dupe.id : '', dupe.docId);
        try {
          await deleteDoc(doc(db, 'raw_materials', dupe.docId));
        } catch (err) {
          console.warn('Firestore duplicate material delete error:', err);
        }
      } else if (dupe.id && dupe.id !== mergedPrimary.id) {
        addDeletedMaterialId(dupe.id);
        try {
          const q = query(getRawMaterialsCol(), where('id', '==', dupe.id));
          const snap = await getDocs(q);
          for (const d of snap.docs) {
            if (d.id !== mergedPrimary.docId) {
              await deleteDoc(d.ref);
            }
          }
        } catch (_) {}
      }
    }
  }

  materials = materials.filter(m => {
    if (removedMaterialRefs.has(m)) return false;
    if (m.docId && removedDocIds.has(m.docId)) return false;
    return true;
  });

  // Remap history entries pointing to removed duplicate material IDs
  if (idRemap.size > 0) {
    for (const h of history) {
      const remapped = idRemap.get(h.materialId);
      if (remapped) {
        h.materialId = remapped;
        if (h.docId) {
          updateDoc(doc(db, 'inventory_history', h.docId), { materialId: remapped }).catch(() => {});
        }
      }
    }
  }

  // Clean duplicate history entries if enabled
  if (cleanHistory) {
    const histGroups = findDuplicateHistoryGroups(history);
    const removedHistoryRefs = new Set<InventoryHistoryEntry>();
    const removedHistDocIds = new Set<string>();

    for (const hGroup of histGroups) {
      const sortedH = [...hGroup].sort((a, b) => (b.docId ? 1 : 0) - (a.docId ? 1 : 0));
      const keepH = sortedH[0];
      const dupeHs = sortedH.slice(1);

      for (const dh of dupeHs) {
        removedHistoryCount++;
        removedHistoryRefs.add(dh);

        if (dh.docId && dh.docId !== keepH.docId) {
          removedHistDocIds.add(dh.docId);
          addDeletedHistoryId(dh.id !== keepH.id ? dh.id : '', dh.docId);
          try {
            await deleteDoc(doc(db, 'inventory_history', dh.docId));
          } catch (err) {
            console.warn('Firestore duplicate history delete error:', err);
          }
        } else if (dh.id && dh.id !== keepH.id) {
          addDeletedHistoryId(dh.id);
          try {
            const q = query(getInventoryHistoryCol(), where('id', '==', dh.id));
            const snap = await getDocs(q);
            for (const d of snap.docs) {
              if (d.id !== keepH.docId) {
                await deleteDoc(d.ref);
              }
            }
          } catch (_) {}
        }
      }
    }

    history = history.filter(h => {
      if (removedHistoryRefs.has(h)) return false;
      if (h.docId && removedHistDocIds.has(h.docId)) return false;
      return true;
    });
  }

  setLocalRawMaterials(materials);
  setLocalHistory(history);
  if (removedMaterialsCount > 0) invalidateServerCollectionCache('raw_materials');
  if (removedHistoryCount > 0) invalidateServerCollectionCache('inventory_history');

  return {
    removedMaterialsCount,
    removedHistoryCount,
    updatedMaterials: materials,
    updatedHistory: history
  };
}
