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

let bannerWarmCache: { bannerUrl: string | null; fetchedAt: number } | null = null;
const WARM_TTL_MS = 15 * 60 * 1000;

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const now = Date.now();
    if (bannerWarmCache && now - bannerWarmCache.fetchedAt < WARM_TTL_MS) {
      res.setHeader('Cache-Control', 'public, max-age=120, s-maxage=1800, stale-while-revalidate=86400');
      res.setHeader('CDN-Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=86400');
      res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=86400');
      return res.status(200).json({ bannerUrl: bannerWarmCache.bannerUrl, stale: false });
    }

    const baseUrl = getFirestoreBaseUrl();
    const resp = await fetch(`${baseUrl}/storefront_settings/banner`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (resp.status === 429) {
      if (bannerWarmCache && bannerWarmCache.bannerUrl) {
        res.setHeader('Cache-Control', 'public, max-age=120, s-maxage=1800, stale-while-revalidate=86400');
        return res.status(200).json({ bannerUrl: bannerWarmCache.bannerUrl, stale: true });
      }
      res.setHeader('Cache-Control', 'no-store');
      return res.status(429).json({
        error: 'Banner temporarily unavailable due to daily quota limit.',
        quotaExceeded: true,
        bannerUrl: null,
      });
    }

    if (resp.status === 404) {
      bannerWarmCache = { bannerUrl: null, fetchedAt: Date.now() };
      res.setHeader('Cache-Control', 'public, max-age=120, s-maxage=1800, stale-while-revalidate=86400');
      return res.status(200).json({ bannerUrl: null, stale: false });
    }

    if (!resp.ok) {
      throw new Error(`Firestore REST banner error ${resp.status}`);
    }

    const rawDoc = (await resp.json()) as { fields?: Record<string, any> };
    const fields = rawDoc?.fields || {};
    const bannerStr = String(
      fields?.bannerData?.stringValue || fields?.url?.stringValue || ''
    ).trim();
    const bannerUrl = bannerStr || null;

    bannerWarmCache = { bannerUrl, fetchedAt: Date.now() };
    res.setHeader('Cache-Control', 'public, max-age=120, s-maxage=1800, stale-while-revalidate=86400');
    res.setHeader('CDN-Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=86400');
    res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=86400');
    return res.status(200).json({ bannerUrl, stale: false });
  } catch (error: any) {
    console.error('[api/banner] Error:', error?.message || error);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'Could not load storefront banner.', bannerUrl: null });
  }
}
