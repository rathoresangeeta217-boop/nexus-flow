import fs from 'node:fs';
import path from 'node:path';

function getFirestoreBaseUrl(): string {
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
  } catch {}

  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents`;
}

function decodeValue(val: any): any {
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
    return Array.isArray(arr) ? arr.map(decodeValue) : [];
  }
  if ('mapValue' in val) {
    const fields = val.mapValue?.fields || {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeValue(v);
    }
    return out;
  }
  return null;
}

function decodeDoc(docObj: any): Record<string, any> | null {
  if (!docObj || typeof docObj !== 'object' || typeof docObj.name !== 'string') return null;
  const segments = docObj.name.split('/');
  const docId = segments[segments.length - 1] || '';
  const fields = docObj.fields || {};
  const data: Record<string, any> = {};
  for (const [k, v] of Object.entries(fields)) {
    data[k] = decodeValue(v);
  }
  return { ...data, docId, id: data.id || docId };
}

function toMillis(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const t = Date.parse(val);
    return Number.isFinite(t) ? t : 0;
  }
  if (typeof val === 'object' && typeof val.seconds === 'number') return val.seconds * 1000;
  return 0;
}

let warmCache: { products: any[]; fetchedAt: number } | null = null;
const WARM_TTL_MS = 60 * 1000; // 60 seconds server warm cache so newly uploaded products appear across devices quickly

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const rawForce = Array.isArray(req.query?.force) ? req.query.force[0] : req.query?.force;
    const forceRefresh = rawForce === '1' || rawForce === 'true';
    const now = Date.now();
    if (!forceRefresh && warmCache && now - warmCache.fetchedAt < WARM_TTL_MS) {
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=120');
      res.setHeader('CDN-Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
      res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
      return res.status(200).json({ products: warmCache.products, stale: false, cachedAt: new Date(warmCache.fetchedAt).toISOString() });
    }

    const baseUrl = getFirestoreBaseUrl();
    const collected: any[] = [];
    let lastDocName: string | undefined;
    const pageSize = 150;

    for (let page = 0; page < 6; page++) {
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

      const resp = await fetch(`${baseUrl}:runQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ structuredQuery }),
      });

      if (resp.status === 429) {
        if (warmCache && warmCache.products.length > 0) {
          res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=600, stale-while-revalidate=86400');
          return res.status(200).json({ products: warmCache.products, stale: true, cachedAt: new Date(warmCache.fetchedAt).toISOString() });
        }
        res.setHeader('Cache-Control', 'no-store');
        return res.status(429).json({
          error: 'Catalog temporarily busy due to Firestore daily quota limit.',
          quotaExceeded: true,
          products: [],
        });
      }

      if (!resp.ok) {
        throw new Error(`Firestore REST error ${resp.status}`);
      }

      const rows = (await resp.json()) as Array<{ document?: any }>;
      const docs = Array.isArray(rows) ? rows.map((r) => r?.document).filter(Boolean) : [];
      for (const d of docs) {
        const decoded = decodeDoc(d);
        if (decoded) collected.push(decoded);
      }

      if (docs.length < pageSize || collected.length >= 800) break;
      lastDocName = docs[docs.length - 1]?.name;
      if (!lastDocName) break;
    }

    collected.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
    warmCache = { products: collected, fetchedAt: Date.now() };

    res.setHeader('Cache-Control', forceRefresh ? 'no-store' : 'public, max-age=0, s-maxage=60, stale-while-revalidate=120');
    if (!forceRefresh) {
      res.setHeader('CDN-Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
      res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
    }
    return res.status(200).json({
      products: collected,
      stale: false,
      cachedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error('[api/catalog] Error:', error);
    if (warmCache && warmCache.products.length > 0) {
      res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400');
      return res.status(200).json({ products: warmCache.products, stale: true });
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'Could not load catalog right now.', products: [] });
  }
}
