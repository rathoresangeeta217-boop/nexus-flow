import fs from 'node:fs';
import path from 'node:path';

function loadFirestoreIdentifiers(): { projectId: string; databaseId: string } {
  let projectId = process.env.FIREBASE_PROJECT_ID || 'gen-lang-client-0388415499';
  let databaseId =
    process.env.FIREBASE_DATABASE_ID ||
    'ai-studio-nexusflowenterpr-71986131-a5cc-4eb8-8637-e19c6c912d2c';

  try {
    const cfgPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (typeof parsed?.projectId === 'string' && parsed.projectId.trim()) {
        projectId = parsed.projectId.trim();
      }
      if (typeof parsed?.firestoreDatabaseId === 'string' && parsed.firestoreDatabaseId.trim()) {
        databaseId = parsed.firestoreDatabaseId.trim();
      }
    }
  } catch {
    // Use fallback identifiers if config file is not bundled in cwd
  }

  return { projectId, databaseId };
}

const { projectId: FIRESTORE_PROJECT_ID, databaseId: FIRESTORE_DATABASE_ID } =
  loadFirestoreIdentifiers();

const FIRESTORE_BASE_URL = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
  FIRESTORE_PROJECT_ID
)}/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}/documents`;

const SAFE_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export function isValidFirestoreDocId(id: unknown): id is string {
  return typeof id === 'string' && SAFE_DOC_ID_RE.test(id);
}

function decodeFirestoreValue(val: any): any {
  if (!val || typeof val !== 'object') return null;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return val.timestampValue;
  if ('referenceValue' in val) return val.referenceValue;
  if ('arrayValue' in val) {
    const arr = val.arrayValue?.values;
    return Array.isArray(arr) ? arr.map(decodeFirestoreValue) : [];
  }
  if ('mapValue' in val) {
    const fields = val.mapValue?.fields || {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return null;
}

function decodeFirestoreDocument(docObj: any): Record<string, any> | null {
  if (!docObj || typeof docObj !== 'object' || typeof docObj.name !== 'string') {
    return null;
  }
  const segments = docObj.name.split('/');
  const docId = segments[segments.length - 1] || '';
  const fields = docObj.fields || {};
  const data: Record<string, any> = {};
  for (const [k, v] of Object.entries(fields)) {
    data[k] = decodeFirestoreValue(v);
  }
  return {
    ...data,
    docId,
    id: data.id || docId,
  };
}

interface WarmCache<T> {
  data: T;
  fetchedAt: number;
}

let catalogWarmCache: WarmCache<any[]> | null = null;
let bannerWarmCache: WarmCache<string | null> | null = null;
const mediaWarmCache = new Map<string, WarmCache<any>>();
const catalogueWarmCache = new Map<string, WarmCache<Record<string, any> | null>>();

const CATALOG_WARM_TTL_MS = 60 * 1000;
const MEDIA_WARM_TTL_MS = 30 * 60 * 1000;
const EMPTY_MEDIA_WARM_TTL_MS = 2 * 60 * 1000;
const BANNER_WARM_TTL_MS = 60 * 60 * 1000;
const CATALOGUE_WARM_TTL_MS = 5 * 60 * 1000;

export async function fetchCatalogueByIdFromFirestoreRest(
  catalogueId: string
): Promise<Record<string, any> | null> {
  if (!isValidFirestoreDocId(catalogueId)) return null;

  const now = Date.now();
  const cached = catalogueWarmCache.get(catalogueId);
  if (cached && now - cached.fetchedAt < CATALOGUE_WARM_TTL_MS) {
    return cached.data;
  }

  try {
    const url = `${FIRESTORE_BASE_URL}/catalogues/${encodeURIComponent(catalogueId)}`;
    const resp = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (resp.status === 404) {
      catalogueWarmCache.set(catalogueId, { data: null, fetchedAt: Date.now() });
      return null;
    }

    if (!resp.ok) {
      throw new Error(`Firestore REST catalogue error ${resp.status}`);
    }

    const rawDoc = await resp.json();
    const decoded = decodeFirestoreDocument(rawDoc);

    if (catalogueWarmCache.size > 100) {
      const oldestKey = catalogueWarmCache.keys().next().value;
      if (oldestKey) catalogueWarmCache.delete(oldestKey);
    }
    catalogueWarmCache.set(catalogueId, { data: decoded, fetchedAt: Date.now() });
    return decoded;
  } catch (err) {
    console.warn(`[API catalogue] Firestore REST fetch failed for ${catalogueId}:`, err);
    if (cached) return cached.data;
    throw err;
  }
}

export function invalidateCatalogWarmCache(productId?: string): void {
  catalogWarmCache = null;
  if (productId && isValidFirestoreDocId(productId)) {
    mediaWarmCache.delete(productId);
  } else {
    mediaWarmCache.clear();
  }
}

function toMillis(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const t = Date.parse(val);
    return Number.isFinite(t) ? t : 0;
  }
  if (typeof val === 'object' && typeof val.seconds === 'number') {
    return val.seconds * 1000;
  }
  return 0;
}

export async function fetchCatalogFromFirestoreRest(force = false): Promise<{
  products: any[];
  stale: boolean;
  quotaExceeded: boolean;
}> {
  const now = Date.now();
  if (!force && catalogWarmCache && now - catalogWarmCache.fetchedAt < CATALOG_WARM_TTL_MS) {
    return { products: catalogWarmCache.data, stale: false, quotaExceeded: false };
  }

  try {
    const collected: any[] = [];
    let lastDocName: string | undefined;
    const pageSize = 150;
    const maxPages = 6;

    for (let page = 0; page < maxPages; page++) {
      const structuredQuery: Record<string, any> = {
        from: [{ collectionId: 'products' }],
        orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
        limit: pageSize,
      };
      if (lastDocName) {
        structuredQuery.startAt = {
          values: [{ referenceValue: lastDocName }],
          before: false,
        };
      }

      const resp = await fetch(`${FIRESTORE_BASE_URL}:runQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ structuredQuery }),
      });

      if (resp.status === 429) {
        if (catalogWarmCache) {
          return { products: catalogWarmCache.data, stale: true, quotaExceeded: true };
        }
        return { products: [], stale: true, quotaExceeded: true };
      }

      if (!resp.ok) {
        throw new Error(`Firestore REST error ${resp.status}`);
      }

      const rows = (await resp.json()) as Array<{ document?: any }>;
      const docs = Array.isArray(rows) ? rows.map((r) => r?.document).filter(Boolean) : [];
      for (const d of docs) {
        const decoded = decodeFirestoreDocument(d);
        if (decoded) {
          collected.push(decoded);
        }
      }

      if (docs.length < pageSize || collected.length >= 800) {
        break;
      }
      lastDocName = docs[docs.length - 1]?.name;
      if (!lastDocName) break;
    }

    collected.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
    catalogWarmCache = { data: collected, fetchedAt: Date.now() };
    return { products: collected, stale: false, quotaExceeded: false };
  } catch (err) {
    console.warn('[API catalog] Firestore REST fetch failed:', err);
    if (catalogWarmCache) {
      return { products: catalogWarmCache.data, stale: true, quotaExceeded: false };
    }
    throw err;
  }
}

export async function fetchProductMediaFromFirestoreRest(
  productId: string,
  force = false
): Promise<{
  media: {
    primaryImage?: string;
    images: string[];
    spin360Images: string[];
    variantImages: Record<string, string>;
  };
  stale: boolean;
  quotaExceeded: boolean;
}> {
  if (!isValidFirestoreDocId(productId)) {
    throw new Error('Invalid product ID');
  }

  const now = Date.now();
  const cached = mediaWarmCache.get(productId);
  if (!force && cached) {
    const hasMedia =
      Boolean(cached.data?.primaryImage) ||
      (Array.isArray(cached.data?.images) && cached.data.images.length > 0) ||
      Object.keys(cached.data?.variantImages || {}).length > 0;
    const ttl = hasMedia ? MEDIA_WARM_TTL_MS : EMPTY_MEDIA_WARM_TTL_MS;
    if (now - cached.fetchedAt < ttl) {
      return { media: cached.data, stale: false, quotaExceeded: false };
    }
  }

  try {
    const url = `${FIRESTORE_BASE_URL}/products/${encodeURIComponent(productId)}:runQuery`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'media' }],
          limit: 60,
        },
      }),
    });

    if (resp.status === 429) {
      if (cached) return { media: cached.data, stale: true, quotaExceeded: true };
      return {
        media: { images: [], spin360Images: [], variantImages: {} },
        stale: true,
        quotaExceeded: true,
      };
    }

    if (resp.status === 404) {
      const empty = { images: [], spin360Images: [], variantImages: {} };
      mediaWarmCache.set(productId, { data: empty, fetchedAt: Date.now() });
      return { media: empty, stale: false, quotaExceeded: false };
    }

    if (!resp.ok) {
      throw new Error(`Firestore REST media error ${resp.status}`);
    }

    const rows = (await resp.json()) as Array<{ document?: any }>;
    const docs = Array.isArray(rows) ? rows.map((r) => r?.document).filter(Boolean) : [];

    let primaryImage: string | undefined;
    let galleryCountLimit: number | null = null;
    const galleryEntries: { index: number; dataUrl: string }[] = [];
    const spinEntries: { index: number; dataUrl: string }[] = [];
    const variantImages: Record<string, string> = {};

    for (const rawDoc of docs) {
      const d = decodeFirestoreDocument(rawDoc);
      if (!d) continue;
      if (d.docId === 'primary' || d.kind === 'primary') {
        if (typeof d.galleryCount === 'number' && Number.isFinite(d.galleryCount)) {
          galleryCountLimit = d.galleryCount;
        }
        if (typeof d.dataUrl === 'string' && d.dataUrl) {
          primaryImage = d.dataUrl;
        }
        continue;
      }
      if (typeof d.dataUrl !== 'string' || !d.dataUrl) continue;
      if (d.kind === 'gallery' || d.docId.startsWith('gallery_')) {
        galleryEntries.push({
          index: typeof d.index === 'number' ? d.index : galleryEntries.length,
          dataUrl: d.dataUrl,
        });
      } else if (d.kind === 'spin360' || d.docId.startsWith('spin_')) {
        spinEntries.push({
          index: typeof d.index === 'number' ? d.index : spinEntries.length,
          dataUrl: d.dataUrl,
        });
      } else if (d.kind === 'variant' || d.docId.startsWith('variant_')) {
        const vId = d.variantId || d.docId.replace(/^variant_/, '');
        if (vId && !/^exec_(?:sz|col|ret|mat)_exec_/i.test(vId)) {
          variantImages[vId] = d.dataUrl;
        }
      }
    }

    galleryEntries.sort((a, b) => a.index - b.index);
    spinEntries.sort((a, b) => a.index - b.index);

    const boundedGallery =
      galleryCountLimit !== null
        ? galleryEntries.filter((e) => e.index < galleryCountLimit!)
        : galleryEntries;

    const resolvedImages = boundedGallery.map((e) => e.dataUrl);
    if (primaryImage && !resolvedImages.includes(primaryImage)) {
      resolvedImages.unshift(primaryImage);
    }

    const firstVariantImg = Object.values(variantImages).find((v) => typeof v === 'string' && v.length > 0);
    const media = {
      primaryImage: primaryImage || resolvedImages[0] || firstVariantImg,
      images: resolvedImages,
      spin360Images: spinEntries.map((e) => e.dataUrl),
      variantImages,
    };

    if (mediaWarmCache.size > 120) {
      const oldestKey = mediaWarmCache.keys().next().value;
      if (oldestKey) mediaWarmCache.delete(oldestKey);
    }
    mediaWarmCache.set(productId, { data: media, fetchedAt: Date.now() });

    return { media, stale: false, quotaExceeded: false };
  } catch (err) {
    console.warn(`[API product-media] Firestore REST fetch failed for ${productId}:`, err);
    if (cached) {
      return { media: cached.data, stale: true, quotaExceeded: false };
    }
    throw err;
  }
}

export async function fetchBannerFromFirestoreRest(): Promise<{
  bannerUrl: string | null;
  stale: boolean;
  quotaExceeded: boolean;
}> {
  const now = Date.now();
  if (bannerWarmCache && now - bannerWarmCache.fetchedAt < BANNER_WARM_TTL_MS) {
    return { bannerUrl: bannerWarmCache.data, stale: false, quotaExceeded: false };
  }

  try {
    const url = `${FIRESTORE_BASE_URL}/storefront_settings/banner`;
    const resp = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (resp.status === 429) {
      if (bannerWarmCache) {
        return { bannerUrl: bannerWarmCache.data, stale: true, quotaExceeded: true };
      }
      return { bannerUrl: null, stale: true, quotaExceeded: true };
    }

    if (resp.status === 404) {
      bannerWarmCache = { data: null, fetchedAt: Date.now() };
      return { bannerUrl: null, stale: false, quotaExceeded: false };
    }

    if (!resp.ok) {
      throw new Error(`Firestore REST banner error ${resp.status}`);
    }

    const rawDoc = await resp.json();
    const decoded = decodeFirestoreDocument(rawDoc);
    const cloudBanner = String(decoded?.bannerData || decoded?.url || '').trim() || null;

    bannerWarmCache = { data: cloudBanner, fetchedAt: Date.now() };
    return { bannerUrl: cloudBanner, stale: false, quotaExceeded: false };
  } catch (err) {
    console.warn('[API banner] Firestore REST fetch failed:', err);
    if (bannerWarmCache) {
      return { bannerUrl: bannerWarmCache.data, stale: true, quotaExceeded: false };
    }
    throw err;
  }
}

export type CachedCollectionName =
  | 'raw_materials'
  | 'inventory_history'
  | 'payments'
  | 'vendors'
  | 'vendor_payments'
  | 'purchases'
  | 'projects'
  | 'quotations';

interface CollectionQuerySpec {
  orderByField?: string;
  direction?: 'ASCENDING' | 'DESCENDING';
  limit: number;
}

const CACHED_COLLECTION_SPECS: Record<CachedCollectionName, CollectionQuerySpec> = {
  raw_materials: { orderByField: 'name', direction: 'ASCENDING', limit: 500 },
  inventory_history: { orderByField: 'rawDate', direction: 'DESCENDING', limit: 500 },
  payments: { limit: 500 },
  vendors: { orderByField: 'createdAt', direction: 'DESCENDING', limit: 500 },
  vendor_payments: { limit: 500 },
  purchases: { orderByField: 'createdAt', direction: 'DESCENDING', limit: 500 },
  projects: { orderByField: 'createdAt', direction: 'DESCENDING', limit: 500 },
  quotations: { orderByField: 'createdAt', direction: 'DESCENDING', limit: 500 },
};

export function isAllowedCachedCollection(name: unknown): name is CachedCollectionName {
  return typeof name === 'string' && Object.prototype.hasOwnProperty.call(CACHED_COLLECTION_SPECS, name);
}

const COLLECTION_WARM_TTL_MS = 15 * 60 * 1000;
const collectionWarmCache = new Map<CachedCollectionName, WarmCache<any[]>>();
const collectionInFlight = new Map<
  CachedCollectionName,
  Promise<{ docs: any[]; stale: boolean; quotaExceeded: boolean }>
>();

export function invalidateCollectionWarmCache(name?: CachedCollectionName): void {
  if (name) {
    collectionWarmCache.delete(name);
  } else {
    collectionWarmCache.clear();
  }
}

export async function fetchCollectionFromFirestoreRest(
  collectionName: CachedCollectionName,
  force = false
): Promise<{ docs: any[]; stale: boolean; quotaExceeded: boolean }> {
  const now = Date.now();
  const cached = collectionWarmCache.get(collectionName);
  if (!force && cached && now - cached.fetchedAt < COLLECTION_WARM_TTL_MS) {
    return { docs: cached.data, stale: false, quotaExceeded: false };
  }

  const existingInFlight = collectionInFlight.get(collectionName);
  if (!force && existingInFlight) {
    return existingInFlight;
  }

  const spec = CACHED_COLLECTION_SPECS[collectionName];

  const run = (async (): Promise<{ docs: any[]; stale: boolean; quotaExceeded: boolean }> => {
    try {
      const structuredQuery: Record<string, any> = {
        from: [{ collectionId: collectionName }],
        limit: spec.limit,
      };
      if (spec.orderByField) {
        structuredQuery.orderBy = [
          {
            field: { fieldPath: spec.orderByField },
            direction: spec.direction || 'ASCENDING',
          },
        ];
      }

      const resp = await fetch(`${FIRESTORE_BASE_URL}:runQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ structuredQuery }),
      });

      if (resp.status === 429) {
        if (cached) {
          return { docs: cached.data, stale: true, quotaExceeded: true };
        }
        return { docs: [], stale: true, quotaExceeded: true };
      }

      if (!resp.ok) {
        throw new Error(`Firestore REST error ${resp.status} for ${collectionName}`);
      }

      const rows = (await resp.json()) as Array<{ document?: any }>;
      const docs = Array.isArray(rows)
        ? rows.map((r) => (r?.document ? decodeFirestoreDocument(r.document) : null)).filter(Boolean)
        : [];

      collectionWarmCache.set(collectionName, { data: docs, fetchedAt: Date.now() });
      return { docs, stale: false, quotaExceeded: false };
    } catch (err) {
      console.warn(`[API cached-collection] Firestore REST fetch failed for ${collectionName}:`, err);
      if (cached) {
        return { docs: cached.data, stale: true, quotaExceeded: false };
      }
      throw err;
    }
  })();

  collectionInFlight.set(collectionName, run);
  try {
    return await run;
  } finally {
    if (collectionInFlight.get(collectionName) === run) {
      collectionInFlight.delete(collectionName);
    }
  }
}
