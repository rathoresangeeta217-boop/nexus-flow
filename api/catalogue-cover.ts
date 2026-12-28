import fs from 'node:fs';
import path from 'node:path';

const SAFE_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const DATA_URL_IMAGE_RE = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i;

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

const coverCache = new Map<string, { mimeType: string; buffer: Buffer; fetchedAt: number }>();
const CACHE_TTL_MS = 10 * 60 * 1000;

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const rawId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id;
  if (typeof rawId !== 'string' || !SAFE_DOC_ID_RE.test(rawId)) {
    return res.redirect(302, '/logo.png');
  }

  try {
    const cached = coverCache.get(rawId);
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      res.setHeader('Content-Type', cached.mimeType);
      res.setHeader('Content-Length', String(cached.buffer.length));
      res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
      res.setHeader('CDN-Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
      res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
      return req.method === 'HEAD' ? res.status(200).end() : res.status(200).send(cached.buffer);
    }

    const baseUrl = getFirestoreBaseUrl();
    const resp = await fetch(`${baseUrl}/catalogues/${encodeURIComponent(rawId)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (!resp.ok) {
      res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
      return res.redirect(302, '/logo.png');
    }

    const rawDoc = (await resp.json()) as { fields?: Record<string, any> };
    const coverData = String(rawDoc?.fields?.coverImageData?.stringValue || '').trim();
    const match = coverData.match(DATA_URL_IMAGE_RE);

    if (!match) {
      res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=1800');
      return res.redirect(302, '/logo.png');
    }

    const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');

    if (coverCache.size > 60) {
      const oldestKey = coverCache.keys().next().value;
      if (oldestKey) coverCache.delete(oldestKey);
    }
    coverCache.set(rawId, { mimeType, buffer, fetchedAt: Date.now() });

    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
    res.setHeader('CDN-Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');

    return req.method === 'HEAD' ? res.status(200).end() : res.status(200).send(buffer);
  } catch (error: any) {
    console.error('[api/catalogue-cover] Error:', error?.message || error);
    return res.redirect(302, '/logo.png');
  }
}
