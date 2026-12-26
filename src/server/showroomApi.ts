import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { requireRole, SHOWROOM_ROLES, verifyOptionalRequestAuth } from '../../api/_auth';

export interface ShowroomStoreData {
  stock: Record<string, any>[];
  qrUnits: Record<string, any>[];
  scans: Record<string, any>[];
  bills: Record<string, any>[];
  footfall?: Record<string, any>[];
  footfallVisits?: Record<string, any>[];
  movements?: Record<string, any>[];
  weeklyStockingStatus?: Record<string, Record<string, any>>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_FILE = path.resolve(DATA_DIR, 'showroom-store.json');

const ALLOWED_SCAN_ACTIONS = new Set([
  'qr_generated',
  'weekly_verify',
  'marked_sold',
  'check_in',
  'stock_out',
  'stock_audit',
  'billing_scan',
  'customer_lookup'
]);

const ALLOWED_STOCK_STATUSES = new Set([
  'in_stock',
  'low_stock',
  'out_of_stock',
  'reserved'
]);

const ALLOWED_UNIT_STATUSES = new Set(['available', 'sold']);
const ALLOWED_PAYMENT_MODES = new Set([
  'Cash',
  'UPI',
  'Card',
  'Bank Transfer',
  'Credit / Partial'
]);
const ALLOWED_PAYMENT_STATUSES = new Set(['paid', 'partial', 'pending']);

const VALID_ID_REGEX = /^[a-zA-Z0-9_\-]{1,128}$/;

function isValidId(id: unknown): id is string {
  return typeof id === 'string' && VALID_ID_REGEX.test(id);
}

function cleanStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

function cleanNum(val: unknown, fallback = 0, min = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, n);
}

function cleanSignedNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function generateId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function computeStatus(qty: number, minLevel: number, explicit?: string): string {
  if (explicit === 'reserved' && qty > 0) return 'reserved';
  if (qty <= 0) return 'out_of_stock';
  if (qty <= Math.max(1, minLevel)) return 'low_stock';
  return 'in_stock';
}

function getIsoWeekKey(inputDate: Date = new Date()): string {
  const d = new Date(Date.UTC(inputDate.getFullYear(), inputDate.getMonth(), inputDate.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function extractQrCode(rawInput: string): string {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return '';
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const parsed = new URL(trimmed);
      const qrParam = parsed.searchParams.get('qr') || parsed.searchParams.get('code');
      if (qrParam) return qrParam.trim().toUpperCase().slice(0, 128);
    }
  } catch {
    // ignore URL parse error
  }
  const match = trimmed.match(/[?&](?:qr|code)=([^&#]+)/i);
  if (match && match[1]) {
    try {
      return decodeURIComponent(match[1]).trim().toUpperCase().slice(0, 128);
    } catch {
      return match[1].trim().toUpperCase().slice(0, 128);
    }
  }
  return trimmed.toUpperCase().slice(0, 128);
}

let storeCache: ShowroomStoreData | null = null;

function ensureStoreLoaded(): ShowroomStoreData {
  if (storeCache) return storeCache;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      storeCache = {
        stock: Array.isArray(parsed.stock) ? parsed.stock : [],
        qrUnits: Array.isArray(parsed.qrUnits) ? parsed.qrUnits : [],
        scans: Array.isArray(parsed.scans) ? parsed.scans : [],
        bills: Array.isArray(parsed.bills) ? parsed.bills : [],
        footfall: Array.isArray(parsed.footfall) ? parsed.footfall : [],
        footfallVisits: Array.isArray(parsed.footfallVisits) ? parsed.footfallVisits : [],
        movements: Array.isArray(parsed.movements) ? parsed.movements : [],
        weeklyStockingStatus:
          parsed.weeklyStockingStatus && typeof parsed.weeklyStockingStatus === 'object'
            ? parsed.weeklyStockingStatus
            : {}
      };
      return storeCache;
    }
  } catch (err) {
    console.warn('[ShowroomAPI] Failed to read store file, initializing empty store:', err);
  }
  storeCache = {
    stock: [],
    qrUnits: [],
    scans: [],
    bills: [],
    footfall: [],
    footfallVisits: [],
    movements: [],
    weeklyStockingStatus: {}
  };
  return storeCache;
}

function persistStore(store: ShowroomStoreData): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpFile = `${STORE_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(store), 'utf-8');
    fs.renameSync(tmpFile, STORE_FILE);
  } catch (err) {
    console.error('[ShowroomAPI] Failed to persist showroom store:', err);
  }
}

export function createShowroomApiRouter() {
  const router = express.Router();
  const requireShowroomStaff = requireRole(SHOWROOM_ROLES);

  // Public QR code lookup for phone camera scans (/?qr=...):
  // Unauthenticated visitors only receive non-sensitive display details (no costPrice, bills, or staff audit logs).
  router.get('/qr-lookup', async (req, res) => {
    const rawCode = typeof req.query.code === 'string' ? req.query.code : '';
    const code = extractQrCode(rawCode);
    if (!code) {
      return res.json({ unit: null, stockItem: null, unitScans: [] });
    }

    const staffUser = await verifyOptionalRequestAuth(req, SHOWROOM_ROLES);
    const store = ensureStoreLoaded();
    let unit =
      store.qrUnits.find((u) => String(u.qrCode || '').toUpperCase() === code) || null;

    if (!unit) {
      const matchingSku = store.qrUnits.filter(
        (u) => String(u.productSku || '').toUpperCase() === code
      );
      if (matchingSku.length > 0) {
        const wk = getIsoWeekKey();
        unit =
          matchingSku.find((u) => u.status === 'available' && u.lastScannedWeek !== wk) ||
          matchingSku.find((u) => u.status === 'available') ||
          matchingSku[0];
      }
    }

    let stockItem = unit?.stockDocId
      ? store.stock.find((s) => (s.docId || s.id) === unit.stockDocId) || null
      : null;

    if (!stockItem) {
      const lookupSku = unit?.productSku || code.replace(/-U\d+$/i, '');
      stockItem =
        store.stock.find((s) => String(s.sku || '').toUpperCase() === lookupSku) || null;
    }

    if (!staffUser) {
      const publicUnit = unit
        ? {
            id: unit.id,
            docId: unit.docId,
            qrCode: unit.qrCode,
            unitNumber: unit.unitNumber,
            stockDocId: unit.stockDocId,
            productId: unit.productId,
            productSku: unit.productSku,
            productName: unit.productName,
            category: unit.category,
            floorZone: unit.floorZone,
            unitPrice: unit.unitPrice,
            imageData: unit.imageData,
            status: unit.status,
          }
        : null;
      const publicStockItem = stockItem
        ? {
            id: stockItem.id,
            docId: stockItem.docId,
            sku: stockItem.sku,
            productId: stockItem.productId,
            productName: stockItem.productName,
            category: stockItem.category,
            floorZone: stockItem.floorZone,
            dimensions: stockItem.dimensions,
            finishColor: stockItem.finishColor,
            unitPrice: stockItem.unitPrice,
            imageData: stockItem.imageData,
            status: stockItem.status,
          }
        : null;
      return res.json({ unit: publicUnit, stockItem: publicStockItem, unitScans: [] });
    }

    const scanCode = unit?.qrCode || code;
    const unitScans = store.scans
      .filter((s) => String(s.code || '').toUpperCase() === String(scanCode).toUpperCase())
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

    res.json({ unit, stockItem, unitScans });
  });

  // All remaining showroom routes (full state, stock, QR mutations, scans, bills, footfall, movements)
  // require an authenticated staff account with a verified showroom custom claim.
  router.use(requireShowroomStaff);

  // Full showroom state (fast, zero Firestore quota)
  router.get('/state', (_req, res) => {
    const store = ensureStoreLoaded();
    res.json(store);
  });

  // Create showroom stock item
  router.post('/stock', (req, res) => {
    const body = req.body || {};
    const productName = cleanStr(body.productName, 200);
    if (!productName) {
      return res.status(400).json({ error: 'productName is required' });
    }
    const store = ensureStoreLoaded();
    const docId = isValidId(body.docId) ? body.docId : generateId('stk');
    const nowIso = new Date().toISOString();
    const qty = Math.floor(cleanNum(body.quantity, 0, 0));
    const minLevel = Math.floor(cleanNum(body.minStockLevel, 2, 0));
    const explicitStatus = ALLOWED_STOCK_STATUSES.has(body.status) ? body.status : undefined;

    const record = {
      id: docId,
      docId,
      sku: cleanStr(body.sku, 64, `SRK-SH-${Math.floor(1000 + Math.random() * 9000)}`).toUpperCase(),
      productId: cleanStr(body.productId, 128),
      productName,
      category: cleanStr(body.category, 120, 'Ready to Ship'),
      floorZone: cleanStr(body.floorZone, 120, 'Floor Display — Zone A'),
      dimensions: cleanStr(body.dimensions, 160),
      finishColor: cleanStr(body.finishColor, 120),
      quantity: qty,
      minStockLevel: minLevel,
      unitPrice: cleanNum(body.unitPrice, 0, 0),
      costPrice: cleanNum(body.costPrice, 0, 0),
      imageData: (() => {
        const raw = typeof body.imageData === 'string' ? body.imageData.trim() : '';
        if (!raw) return '';
        if (raw.startsWith('data:image/') && raw.length > 340000) return '';
        return raw.length <= 340000 ? raw : '';
      })(),
      status: computeStatus(qty, minLevel, explicitStatus),
      lastScannedAt: cleanStr(body.lastScannedAt, 64),
      notes: cleanStr(body.notes, 1000),
      createdBy: cleanStr(body.createdBy, 160, 'staff'),
      createdAt: nowIso,
      updatedAt: nowIso
    };

    const existingIdx = store.stock.findIndex((s) => (s.docId || s.id) === docId);
    if (existingIdx >= 0) {
      store.stock[existingIdx] = {
        ...store.stock[existingIdx],
        ...record,
        createdAt: store.stock[existingIdx].createdAt || nowIso
      };
    } else {
      store.stock.unshift(record);
    }
    persistStore(store);
    res.json({ id: docId, item: record });
  });

  // Upsert showroom stock item by docId
  router.put('/stock/:docId', (req, res) => {
    const { docId } = req.params;
    if (!isValidId(docId)) {
      return res.status(400).json({ error: 'Invalid stock document ID' });
    }
    const body = req.body || {};
    const store = ensureStoreLoaded();
    const existingIdx = store.stock.findIndex((s) => (s.docId || s.id) === docId);
    const existing = existingIdx >= 0 ? store.stock[existingIdx] : null;
    const nowIso = new Date().toISOString();

    const qty = Math.floor(cleanNum(body.quantity ?? existing?.quantity, 0, 0));
    const minLevel = Math.floor(cleanNum(body.minStockLevel ?? existing?.minStockLevel, 2, 0));
    const explicitStatus = ALLOWED_STOCK_STATUSES.has(body.status) ? body.status : undefined;

    const record = {
      id: docId,
      docId,
      sku: cleanStr(body.sku ?? existing?.sku, 64, `SRK-SH-${Math.floor(1000 + Math.random() * 9000)}`).toUpperCase(),
      productId: cleanStr(body.productId ?? existing?.productId, 128),
      productName: cleanStr(body.productName ?? existing?.productName, 200, 'Untitled Product'),
      category: cleanStr(body.category ?? existing?.category, 120, 'Ready to Ship'),
      floorZone: cleanStr(body.floorZone ?? existing?.floorZone, 120, 'Floor Display — Zone A'),
      dimensions: cleanStr(body.dimensions ?? existing?.dimensions, 160),
      finishColor: cleanStr(body.finishColor ?? existing?.finishColor, 120),
      quantity: qty,
      minStockLevel: minLevel,
      unitPrice: cleanNum(body.unitPrice ?? existing?.unitPrice, 0, 0),
      costPrice: cleanNum(body.costPrice ?? existing?.costPrice, 0, 0),
      imageData: (() => {
        const candidate = body.imageData ?? existing?.imageData;
        const raw = typeof candidate === 'string' ? candidate.trim() : '';
        if (!raw) return '';
        if (raw.startsWith('data:image/') && raw.length > 340000) return '';
        return raw.length <= 340000 ? raw : '';
      })(),
      status: computeStatus(qty, minLevel, explicitStatus),
      lastScannedAt: cleanStr(body.lastScannedAt ?? existing?.lastScannedAt, 64),
      notes: cleanStr(body.notes ?? existing?.notes, 1000),
      createdBy: cleanStr(body.createdBy ?? existing?.createdBy, 160, 'staff'),
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso
    };

    if (existingIdx >= 0) {
      store.stock[existingIdx] = record;
    } else {
      store.stock.unshift(record);
    }
    persistStore(store);
    res.json({ id: docId, item: record });
  });

  // Partial update showroom stock item
  router.patch('/stock/:docId', (req, res) => {
    const { docId } = req.params;
    if (!isValidId(docId)) {
      return res.status(400).json({ error: 'Invalid stock document ID' });
    }
    const store = ensureStoreLoaded();
    const idx = store.stock.findIndex((s) => (s.docId || s.id) === docId);
    if (idx < 0) {
      return res.status(404).json({ error: 'Stock item not found' });
    }
    const existing = store.stock[idx];
    const body = req.body || {};
    const nextQty =
      body.quantity !== undefined ? Math.floor(cleanNum(body.quantity, existing.quantity, 0)) : existing.quantity;
    const nextMin =
      body.minStockLevel !== undefined
        ? Math.floor(cleanNum(body.minStockLevel, existing.minStockLevel || 2, 0))
        : existing.minStockLevel || 2;
    const explicitStatus = ALLOWED_STOCK_STATUSES.has(body.status) ? body.status : undefined;

    const updated = {
      ...existing,
      ...(body.sku !== undefined ? { sku: cleanStr(body.sku, 64).toUpperCase() } : {}),
      ...(body.productName !== undefined ? { productName: cleanStr(body.productName, 200) } : {}),
      ...(body.category !== undefined ? { category: cleanStr(body.category, 120) } : {}),
      ...(body.floorZone !== undefined ? { floorZone: cleanStr(body.floorZone, 120) } : {}),
      ...(body.dimensions !== undefined ? { dimensions: cleanStr(body.dimensions, 160) } : {}),
      ...(body.finishColor !== undefined ? { finishColor: cleanStr(body.finishColor, 120) } : {}),
      ...(body.unitPrice !== undefined ? { unitPrice: cleanNum(body.unitPrice, 0, 0) } : {}),
      ...(body.costPrice !== undefined ? { costPrice: cleanNum(body.costPrice, 0, 0) } : {}),
      ...(body.imageData !== undefined ? { imageData: typeof body.imageData === 'string' && body.imageData.trim().length <= 340000 ? body.imageData.trim() : '' } : {}),
      ...(body.lastScannedAt !== undefined ? { lastScannedAt: cleanStr(body.lastScannedAt, 64) } : {}),
      ...(body.notes !== undefined ? { notes: cleanStr(body.notes, 1000) } : {}),
      quantity: nextQty,
      minStockLevel: nextMin,
      status: computeStatus(nextQty, nextMin, explicitStatus),
      updatedAt: new Date().toISOString()
    };

    store.stock[idx] = updated;
    persistStore(store);
    res.json({ id: docId, item: updated });
  });

  router.delete('/stock/:docId', (req, res) => {
    const { docId } = req.params;
    if (!isValidId(docId)) {
      return res.status(400).json({ error: 'Invalid stock document ID' });
    }
    const store = ensureStoreLoaded();
    store.stock = store.stock.filter((s) => (s.docId || s.id) !== docId);
    persistStore(store);
    res.json({ deleted: true });
  });

  // Create serialized QR unit
  router.post('/qr-units', (req, res) => {
    const body = req.body || {};
    const qrCode = cleanStr(body.qrCode, 128).toUpperCase();
    const stockDocId = cleanStr(body.stockDocId, 128);
    const productName = cleanStr(body.productName, 200);
    if (!qrCode || !stockDocId || !productName) {
      return res.status(400).json({ error: 'qrCode, stockDocId, and productName are required' });
    }

    const store = ensureStoreLoaded();
    const docId = isValidId(body.docId) ? body.docId : generateId('qru');
    const nowIso = new Date().toISOString();

    const record = {
      id: docId,
      docId,
      qrCode,
      unitNumber: Math.max(1, Math.floor(cleanNum(body.unitNumber, 1, 1))),
      stockDocId,
      productId: cleanStr(body.productId, 128),
      productSku: cleanStr(body.productSku, 64, qrCode).toUpperCase(),
      productName,
      category: cleanStr(body.category, 120, 'Ready to Ship'),
      floorZone: cleanStr(body.floorZone, 120, 'Floor Display — Zone A'),
      unitPrice: cleanNum(body.unitPrice, 0, 0),
      imageData: typeof body.imageData === 'string' && body.imageData.trim().length <= 340000 ? body.imageData.trim() : '',
      status: ALLOWED_UNIT_STATUSES.has(body.status) ? body.status : 'available',
      generatedAt: cleanStr(body.generatedAt, 64, nowIso),
      generatedBy: cleanStr(body.generatedBy, 160, 'staff'),
      lastScannedAt: cleanStr(body.lastScannedAt, 64),
      lastScannedWeek: cleanStr(body.lastScannedWeek, 24),
      lastScannedBy: cleanStr(body.lastScannedBy, 160),
      soldAt: cleanStr(body.soldAt, 64),
      soldBy: cleanStr(body.soldBy, 160),
      billNo: cleanStr(body.billNo, 64),
      notes: cleanStr(body.notes, 500),
      createdAt: nowIso,
      updatedAt: nowIso
    };

    store.qrUnits.unshift(record);
    persistStore(store);
    res.json({ id: docId, unit: record });
  });

  // Update serialized QR unit (Complete Stocking / Mark Sold / Restore)
  router.patch('/qr-units/:docId', (req, res) => {
    const { docId } = req.params;
    if (!isValidId(docId)) {
      return res.status(400).json({ error: 'Invalid QR unit ID' });
    }
    const store = ensureStoreLoaded();
    const idx = store.qrUnits.findIndex((u) => (u.docId || u.id) === docId);
    if (idx < 0) {
      return res.status(404).json({ error: 'QR unit not found' });
    }
    const existing = store.qrUnits[idx];
    const body = req.body || {};

    const updated = {
      ...existing,
      ...(body.status !== undefined && ALLOWED_UNIT_STATUSES.has(body.status)
        ? { status: body.status }
        : {}),
      ...(body.floorZone !== undefined ? { floorZone: cleanStr(body.floorZone, 120) } : {}),
      ...(body.lastScannedAt !== undefined ? { lastScannedAt: cleanStr(body.lastScannedAt, 64) } : {}),
      ...(body.lastScannedWeek !== undefined ? { lastScannedWeek: cleanStr(body.lastScannedWeek, 24) } : {}),
      ...(body.lastScannedBy !== undefined ? { lastScannedBy: cleanStr(body.lastScannedBy, 160) } : {}),
      ...(body.soldAt !== undefined ? { soldAt: cleanStr(body.soldAt, 64) } : {}),
      ...(body.soldBy !== undefined ? { soldBy: cleanStr(body.soldBy, 160) } : {}),
      ...(body.billNo !== undefined ? { billNo: cleanStr(body.billNo, 64) } : {}),
      ...(body.notes !== undefined ? { notes: cleanStr(body.notes, 500) } : {}),
      updatedAt: new Date().toISOString()
    };

    store.qrUnits[idx] = updated;
    persistStore(store);
    res.json({ id: docId, unit: updated });
  });

  router.delete('/qr-units/:docId', (req, res) => {
    const { docId } = req.params;
    if (!isValidId(docId)) {
      return res.status(400).json({ error: 'Invalid QR unit ID' });
    }
    const store = ensureStoreLoaded();
    store.qrUnits = store.qrUnits.filter((u) => (u.docId || u.id) !== docId);
    persistStore(store);
    res.json({ deleted: true });
  });

  // Record showroom scan log
  router.post('/scans', (req, res) => {
    const body = req.body || {};
    const code = cleanStr(body.code, 128).toUpperCase();
    const productName = cleanStr(body.productName, 200);
    const action = ALLOWED_SCAN_ACTIONS.has(body.action) ? body.action : 'weekly_verify';
    if (!code || !productName) {
      return res.status(400).json({ error: 'code and productName are required' });
    }

    const store = ensureStoreLoaded();
    const docId = generateId('scn');
    const nowIso = new Date().toISOString();

    const record = {
      id: docId,
      docId,
      code,
      stockItemId: cleanStr(body.stockItemId, 128),
      qrUnitId: cleanStr(body.qrUnitId, 128),
      productName,
      category: cleanStr(body.category, 120),
      floorZone: cleanStr(body.floorZone, 120),
      action,
      quantityDelta: cleanSignedNum(body.quantityDelta, 0),
      ...(typeof body.previousQty === 'number' ? { previousQty: body.previousQty } : {}),
      ...(typeof body.resultingQty === 'number' ? { resultingQty: body.resultingQty } : {}),
      auditWeek: cleanStr(body.auditWeek, 24),
      scannedBy: cleanStr(body.scannedBy, 160, 'staff'),
      notes: cleanStr(body.notes, 500),
      createdAt: nowIso
    };

    store.scans.unshift(record);
    if (store.scans.length > 2000) {
      store.scans = store.scans.slice(0, 2000);
    }
    persistStore(store);
    res.json({ id: docId, scan: record });
  });

  router.delete('/scans/:docId', (req, res) => {
    const { docId } = req.params;
    if (!isValidId(docId)) {
      return res.status(400).json({ error: 'Invalid scan ID' });
    }
    const store = ensureStoreLoaded();
    store.scans = store.scans.filter((s) => (s.docId || s.id) !== docId);
    persistStore(store);
    res.json({ deleted: true });
  });

  // Showroom bills
  router.post('/bills', (req, res) => {
    const body = req.body || {};
    const customerName = cleanStr(body.customerName, 150);
    if (!customerName) {
      return res.status(400).json({ error: 'customerName is required' });
    }
    const store = ensureStoreLoaded();
    const docId = generateId('bil');
    const nowIso = new Date().toISOString();

    const items = Array.isArray(body.items)
      ? body.items.slice(0, 100).map((it: any) => ({
          stockItemId: cleanStr(it?.stockItemId, 128),
          sku: cleanStr(it?.sku, 64).toUpperCase(),
          productName: cleanStr(it?.productName, 200),
          category: cleanStr(it?.category, 120),
          quantity: Math.max(1, Math.floor(cleanNum(it?.quantity, 1, 1))),
          unitPrice: cleanNum(it?.unitPrice, 0, 0),
          discountPct: Math.min(100, cleanNum(it?.discountPct, 0, 0)),
          lineTotal: cleanNum(it?.lineTotal, 0, 0)
        }))
      : [];

    const record = {
      id: docId,
      docId,
      billNo: cleanStr(body.billNo, 64, `SH-${Date.now().toString().slice(-6)}`),
      billDate: cleanStr(body.billDate, 32, nowIso.slice(0, 10)),
      customerName,
      customerMobile: cleanStr(body.customerMobile, 40),
      customerCompany: cleanStr(body.customerCompany, 200),
      customerGst: cleanStr(body.customerGst, 32).toUpperCase(),
      customerAddress: cleanStr(body.customerAddress, 500),
      items,
      subtotal: cleanNum(body.subtotal, 0, 0),
      discountTotal: cleanNum(body.discountTotal, 0, 0),
      gstRate: cleanNum(body.gstRate, 18, 0),
      gstAmount: cleanNum(body.gstAmount, 0, 0),
      grandTotal: cleanNum(body.grandTotal, 0, 0),
      paymentMode: ALLOWED_PAYMENT_MODES.has(body.paymentMode) ? body.paymentMode : 'UPI',
      paymentStatus: ALLOWED_PAYMENT_STATUSES.has(body.paymentStatus) ? body.paymentStatus : 'paid',
      paidAmount: cleanNum(body.paidAmount, 0, 0),
      notes: cleanStr(body.notes, 1000),
      createdBy: cleanStr(body.createdBy, 160, 'staff'),
      createdAt: nowIso,
      updatedAt: nowIso
    };

    store.bills.unshift(record);
    persistStore(store);
    res.json({ id: docId, bill: record });
  });

  router.patch('/bills/:docId', (req, res) => {
    const { docId } = req.params;
    if (!isValidId(docId)) {
      return res.status(400).json({ error: 'Invalid bill ID' });
    }
    const store = ensureStoreLoaded();
    const idx = store.bills.findIndex((b) => (b.docId || b.id) === docId);
    if (idx < 0) {
      return res.status(404).json({ error: 'Bill not found' });
    }
    const body = req.body || {};
    const existing = store.bills[idx];
    const updated = {
      ...existing,
      ...(body.paymentStatus !== undefined && ALLOWED_PAYMENT_STATUSES.has(body.paymentStatus)
        ? { paymentStatus: body.paymentStatus }
        : {}),
      ...(body.paymentMode !== undefined && ALLOWED_PAYMENT_MODES.has(body.paymentMode)
        ? { paymentMode: body.paymentMode }
        : {}),
      ...(body.paidAmount !== undefined ? { paidAmount: cleanNum(body.paidAmount, 0, 0) } : {}),
      ...(body.notes !== undefined ? { notes: cleanStr(body.notes, 1000) } : {}),
      updatedAt: new Date().toISOString()
    };
    store.bills[idx] = updated;
    persistStore(store);
    res.json({ id: docId, bill: updated });
  });

  router.delete('/bills/:docId', (req, res) => {
    const { docId } = req.params;
    if (!isValidId(docId)) {
      return res.status(400).json({ error: 'Invalid bill ID' });
    }
    const store = ensureStoreLoaded();
    store.bills = store.bills.filter((b) => (b.docId || b.id) !== docId);
    persistStore(store);
    res.json({ deleted: true });
  });

  // Upsert daily customer footfall entry (keyed by YYYY-MM-DD)
  router.post('/footfall', (req, res) => {
    const body = req.body || {};
    const nowIso = new Date().toISOString();
    const dateStr = cleanStr(body.date, 16, nowIso.slice(0, 10));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return res.status(400).json({ error: 'Valid YYYY-MM-DD date is required' });
    }
    const store = ensureStoreLoaded();
    if (!Array.isArray(store.footfall)) store.footfall = [];
    const docId = `ff_${dateStr.replace(/-/g, '')}`;
    const existingIdx = store.footfall.findIndex(
      (f) => f.date === dateStr || (f.docId || f.id) === docId
    );
    const existing = existingIdx >= 0 ? store.footfall[existingIdx] : null;
    const deltaWalkIns = Number(body.deltaWalkIns);

    const walkIns = Number.isFinite(deltaWalkIns)
      ? Math.max(0, Math.floor((Number(existing?.walkIns) || 0) + deltaWalkIns))
      : Math.floor(cleanNum(body.walkIns, Number(existing?.walkIns) || 0, 0));
    const enquiries =
      body.enquiries !== undefined
        ? Math.floor(cleanNum(body.enquiries, 0, 0))
        : Number(existing?.enquiries) || 0;
    const conversions =
      body.conversions !== undefined
        ? Math.floor(cleanNum(body.conversions, 0, 0))
        : Number(existing?.conversions) || 0;

    const record = {
      id: docId,
      docId,
      date: dateStr,
      walkIns,
      enquiries,
      conversions,
      notes: body.notes !== undefined ? cleanStr(body.notes, 500) : existing?.notes || '',
      updatedBy: cleanStr(body.updatedBy, 160, 'staff'),
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso
    };

    if (existingIdx >= 0) {
      store.footfall[existingIdx] = record;
    } else {
      store.footfall.unshift(record);
    }
    store.footfall.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    persistStore(store);
    res.json({ id: docId, entry: record });
  });

  router.delete('/footfall/:docId', (req, res) => {
    const { docId } = req.params;
    if (!isValidId(docId)) {
      return res.status(400).json({ error: 'Invalid footfall ID' });
    }
    const store = ensureStoreLoaded();
    store.footfall = (store.footfall || []).filter((f) => (f.docId || f.id) !== docId);
    persistStore(store);
    res.json({ deleted: true });
  });

  // Individual Customer Footfall Visit Register
  const ALLOWED_VISIT_OUTCOMES = new Set(['walk_in', 'enquiry', 'quotation', 'converted']);

  router.post('/footfall-visits', (req, res) => {
    const body = req.body || {};
    const customerName = cleanStr(body.customerName, 160);
    if (!customerName) {
      return res.status(400).json({ error: 'customerName is required' });
    }
    const store = ensureStoreLoaded();
    if (!Array.isArray(store.footfallVisits)) store.footfallVisits = [];
    const docId = generateId('fv');
    const nowIso = new Date().toISOString();
    const dateStr = cleanStr(body.date, 16, nowIso.slice(0, 10));

    const record = {
      id: docId,
      docId,
      date: /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : nowIso.slice(0, 10),
      visitTime: cleanStr(
        body.visitTime,
        16,
        new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
      ),
      customerName,
      customerPhone: cleanStr(body.customerPhone, 40),
      customerCompany: cleanStr(body.customerCompany, 160),
      visitorCount: Math.max(1, Math.min(50, Math.floor(cleanNum(body.visitorCount, 1, 1)))),
      interestedCategory: cleanStr(body.interestedCategory, 120, 'General Visit'),
      interestedProducts: Array.isArray(body.interestedProducts)
        ? body.interestedProducts
            .filter((p: any) => p && typeof p.productName === 'string' && p.productName.trim())
            .slice(0, 20)
            .map((p: any) => ({
              productId: cleanStr(p.productId, 128),
              productName: cleanStr(p.productName, 200),
              sku: cleanStr(p.sku, 64),
              price: cleanNum(p.price, 0, 0)
            }))
        : [],
      outcome: ALLOWED_VISIT_OUTCOMES.has(body.outcome) ? body.outcome : 'walk_in',
      attendedBy: cleanStr(body.attendedBy, 160, 'staff'),
      notes: cleanStr(body.notes, 500),
      createdAt: nowIso,
      updatedAt: nowIso
    };

    store.footfallVisits.unshift(record);
    if (store.footfallVisits.length > 1000) {
      store.footfallVisits = store.footfallVisits.slice(0, 1000);
    }
    persistStore(store);
    res.json({ id: docId, visit: record });
  });

  router.patch('/footfall-visits/:docId', (req, res) => {
    const { docId } = req.params;
    if (!isValidId(docId)) {
      return res.status(400).json({ error: 'Invalid visit ID' });
    }
    const store = ensureStoreLoaded();
    if (!Array.isArray(store.footfallVisits)) store.footfallVisits = [];
    const idx = store.footfallVisits.findIndex((v) => (v.docId || v.id) === docId);
    if (idx < 0) {
      return res.status(404).json({ error: 'Visit not found' });
    }
    const body = req.body || {};
    const existing = store.footfallVisits[idx];
    const updated = {
      ...existing,
      ...(body.outcome && ALLOWED_VISIT_OUTCOMES.has(body.outcome)
        ? { outcome: body.outcome }
        : {}),
      ...(body.notes !== undefined ? { notes: cleanStr(body.notes, 500) } : {}),
      ...(body.attendedBy !== undefined ? { attendedBy: cleanStr(body.attendedBy, 160) } : {}),
      updatedAt: new Date().toISOString()
    };
    store.footfallVisits[idx] = updated;
    persistStore(store);
    res.json({ id: docId, visit: updated });
  });

  router.delete('/footfall-visits/:docId', (req, res) => {
    const { docId } = req.params;
    if (!isValidId(docId)) {
      return res.status(400).json({ error: 'Invalid visit ID' });
    }
    const store = ensureStoreLoaded();
    store.footfallVisits = (store.footfallVisits || []).filter(
      (v) => (v.docId || v.id) !== docId
    );
    persistStore(store);
    res.json({ deleted: true });
  });

  // Log showroom product arrival or dispatch
  router.post('/movements', (req, res) => {
    const body = req.body || {};
    const type = body.type === 'dispatch' ? 'dispatch' : 'arrival';
    const productName = cleanStr(body.productName, 200);
    if (!productName) {
      return res.status(400).json({ error: 'productName is required' });
    }
    const store = ensureStoreLoaded();
    if (!Array.isArray(store.movements)) store.movements = [];
    const docId = generateId('mov');
    const nowIso = new Date().toISOString();

    const record = {
      id: docId,
      docId,
      type,
      date: cleanStr(body.date, 16, nowIso.slice(0, 10)),
      productName,
      sku: cleanStr(body.sku, 64).toUpperCase(),
      category: cleanStr(body.category, 120, 'Showroom'),
      quantity: Math.max(1, Math.floor(cleanNum(body.quantity, 1, 1))),
      partyOrSource: cleanStr(body.partyOrSource, 200),
      referenceNo: cleanStr(body.referenceNo, 100),
      notes: cleanStr(body.notes, 500),
      loggedBy: cleanStr(body.loggedBy, 160, 'staff'),
      createdAt: nowIso
    };

    store.movements.unshift(record);
    if (store.movements.length > 500) {
      store.movements = store.movements.slice(0, 500);
    }
    persistStore(store);
    res.json({ id: docId, movement: record });
  });

  router.delete('/movements/:docId', (req, res) => {
    const { docId } = req.params;
    if (!isValidId(docId)) {
      return res.status(400).json({ error: 'Invalid movement ID' });
    }
    const store = ensureStoreLoaded();
    store.movements = (store.movements || []).filter((m) => (m.docId || m.id) !== docId);
    persistStore(store);
    res.json({ deleted: true });
  });

  // Weekly stocking audit status sign-off (Done / Pending)
  router.post('/stocking-status', (req, res) => {
    const body = req.body || {};
    const weekKey = cleanStr(body.weekKey, 20, getIsoWeekKey());
    if (!/^\d{4}-W\d{2}$/.test(weekKey)) {
      return res.status(400).json({ error: 'Invalid ISO weekKey' });
    }
    const store = ensureStoreLoaded();
    if (!store.weeklyStockingStatus || typeof store.weeklyStockingStatus !== 'object') {
      store.weeklyStockingStatus = {};
    }
    const status = body.status === 'done' ? 'done' : 'pending';
    const nowIso = new Date().toISOString();
    const record = {
      weekKey,
      status,
      completedAt: status === 'done' ? nowIso : '',
      completedBy: status === 'done' ? cleanStr(body.completedBy, 160, 'staff') : '',
      notes: cleanStr(body.notes, 500),
      updatedAt: nowIso
    };
    store.weeklyStockingStatus[weekKey] = record;
    persistStore(store);
    res.json({ weekKey, record });
  });

  return router;
}
