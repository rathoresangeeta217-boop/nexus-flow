import fs from 'node:fs';
import path from 'node:path';

const SAFE_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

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
  return { ...data, docId };
}

const mediaWarmCache = new Map<string, { media: any; fetchedAt: number }>();
const WARM_TTL_MS = 30 * 60 * 1000;
const EMPTY_WARM_TTL_MS = 2 * 60 * 1000;

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const rawId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id;
  if (typeof rawId !== 'string' || !SAFE_DOC_ID_RE.test(rawId)) {
    return res.status(400).json({ error: 'Invalid product id' });
  }
  const rawVersion = Array.isArray(req.query?.v) ? req.query.v[0] : req.query?.v;
  const rawForce = Array.isArray(req.query?.force) ? req.query.force[0] : req.query?.force;
  const forceRefresh = rawForce === '1' || rawForce === 'true';
  const hasVersion = typeof rawVersion === 'string' && rawVersion.trim().length > 0;
  const cacheKey = hasVersion ? `${rawId}::${rawVersion.trim()}` : rawId;

  const setCacheHeaders = (hasMedia: boolean) => {
    if (forceRefresh || !hasMedia) {
      res.setHeader('Cache-Control', 'no-store');
      return;
    }
    const header = hasVersion
      ? 'public, max-age=60, s-maxage=300, stale-while-revalidate=600'
      : 'public, max-age=30, s-maxage=120, stale-while-revalidate=300';
    res.setHeader('Cache-Control', header);
    res.setHeader('CDN-Cache-Control', header);
    res.setHeader('Vercel-CDN-Cache-Control', header);
  };

  try {
    const now = Date.now();
    const cached = mediaWarmCache.get(cacheKey);
    if (!forceRefresh && cached) {
      const hasMedia =
        Boolean(cached.media?.primaryImage) ||
        (Array.isArray(cached.media?.images) && cached.media.images.length > 0) ||
        Object.keys(cached.media?.variantImages || {}).length > 0;
      const ttl = hasMedia ? WARM_TTL_MS : EMPTY_WARM_TTL_MS;
      if (now - cached.fetchedAt < ttl) {
        setCacheHeaders(hasMedia);
        return res.status(200).json({ media: cached.media, stale: false });
      }
    }

    const baseUrl = getFirestoreBaseUrl();
    const url = `${baseUrl}/products/${encodeURIComponent(rawId)}:runQuery`;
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
      if (cached) {
        setCacheHeaders(true);
        return res.status(200).json({ media: cached.media, stale: true });
      }
      res.setHeader('Cache-Control', 'no-store');
      return res.status(429).json({
        error: 'Product media temporarily unavailable due to daily quota limit.',
        quotaExceeded: true,
        media: { images: [], spin360Images: [], variantImages: {} },
      });
    }

    if (resp.status === 404) {
      const empty = { images: [], spin360Images: [], variantImages: {} };
      setCacheHeaders(false);
      return res.status(200).json({ media: empty, stale: false });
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
      const d = decodeDoc(rawDoc);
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
        // Never serve legacy non-unique shared Executive Table variant keys (leaked across products)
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
    let resolvedPrimary = primaryImage || resolvedImages[0] || firstVariantImg;

    // If media subcollection had no primary/gallery image, check parent product document (older/legacy products)
    if (!resolvedPrimary && resolvedImages.length === 0) {
      try {
        const parentResp = await fetch(`${baseUrl}/products/${encodeURIComponent(rawId)}`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
        });
        if (parentResp.ok) {
          const parentDoc = decodeDoc(await parentResp.json());
          if (parentDoc) {
            const parentImg =
              parentDoc.productImageData ||
              parentDoc.thumbnailData ||
              parentDoc.details?.productImageData ||
              (Array.isArray(parentDoc.images) ? parentDoc.images[0] : undefined) ||
              (Array.isArray(parentDoc.details?.images) ? parentDoc.details.images[0] : undefined);
            if (typeof parentImg === 'string' && parentImg) {
              resolvedPrimary = parentImg;
              resolvedImages.push(parentImg);
            }
          }
        }
      } catch {
        // ignore parent fallback error
      }
    }

    const media = {
      primaryImage: resolvedPrimary,
      images: resolvedImages,
      spin360Images: spinEntries.map((e) => e.dataUrl),
      variantImages,
    };

    const hasMedia =
      Boolean(media.primaryImage) ||
      media.images.length > 0 ||
      Object.keys(media.variantImages).length > 0;

    if (mediaWarmCache.size > 120) {
      const oldest = mediaWarmCache.keys().next().value;
      if (oldest) mediaWarmCache.delete(oldest);
    }
    mediaWarmCache.set(cacheKey, { media, fetchedAt: Date.now() });

    setCacheHeaders(hasMedia);
    return res.status(200).json({ media, stale: false });
  } catch (error: any) {
    console.error('[api/product-media] Error:', error);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({
      error: 'Could not load product media right now.',
      media: { images: [], spin360Images: [], variantImages: {} },
    });
  }
}
