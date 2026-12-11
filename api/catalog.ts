import { fetchCatalogFromFirestoreRest } from './_firestoreRest';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const result = await fetchCatalogFromFirestoreRest();

    if (result.quotaExceeded && result.products.length === 0) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(429).json({
        error: 'Catalog temporarily busy due to Firestore daily quota limit.',
        quotaExceeded: true,
        products: [],
      });
    }

    // Serve via Vercel Edge CDN for 10 min and keep serving stale cache up to 24h while revalidating
    res.setHeader(
      'Cache-Control',
      'public, max-age=60, s-maxage=600, stale-while-revalidate=86400'
    );
    res.setHeader(
      'CDN-Cache-Control',
      'public, s-maxage=600, stale-while-revalidate=86400'
    );
    res.setHeader(
      'Vercel-CDN-Cache-Control',
      'public, s-maxage=600, stale-while-revalidate=86400'
    );

    return res.status(200).json({
      products: result.products,
      stale: result.stale,
      cachedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error('[api/catalog] Failed to fetch catalog:', error);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({
      error: 'Could not load catalog right now.',
      products: [],
    });
  }
}
