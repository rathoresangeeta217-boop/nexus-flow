import { fetchBannerFromFirestoreRest } from './_firestoreRest';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const result = await fetchBannerFromFirestoreRest();

    if (result.quotaExceeded && !result.bannerUrl) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(429).json({
        error: 'Banner temporarily unavailable due to daily quota limit.',
        quotaExceeded: true,
        bannerUrl: null,
      });
    }

    res.setHeader(
      'Cache-Control',
      'public, max-age=120, s-maxage=1800, stale-while-revalidate=86400'
    );
    res.setHeader(
      'CDN-Cache-Control',
      'public, s-maxage=1800, stale-while-revalidate=86400'
    );
    res.setHeader(
      'Vercel-CDN-Cache-Control',
      'public, s-maxage=1800, stale-while-revalidate=86400'
    );

    return res.status(200).json({
      bannerUrl: result.bannerUrl,
      stale: result.stale,
    });
  } catch (error: any) {
    console.error('[api/banner] Failed to fetch banner:', error);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({
      error: 'Could not load storefront banner.',
      bannerUrl: null,
    });
  }
}
