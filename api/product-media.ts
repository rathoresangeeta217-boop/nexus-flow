import {
  fetchProductMediaFromFirestoreRest,
  isValidFirestoreDocId,
} from './_firestoreRest';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const rawId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id;
  if (!isValidFirestoreDocId(rawId)) {
    return res.status(400).json({ error: 'Invalid product id' });
  }

  try {
    const result = await fetchProductMediaFromFirestoreRest(rawId);

    if (result.quotaExceeded && !result.media.primaryImage && result.media.images.length === 0) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(429).json({
        error: 'Product media temporarily unavailable due to daily quota limit.',
        quotaExceeded: true,
        media: result.media,
      });
    }

    // Cache product HD photos on Vercel Edge CDN for 1 hour + 24h stale-while-revalidate
    res.setHeader(
      'Cache-Control',
      'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400'
    );
    res.setHeader(
      'CDN-Cache-Control',
      'public, s-maxage=3600, stale-while-revalidate=86400'
    );
    res.setHeader(
      'Vercel-CDN-Cache-Control',
      'public, s-maxage=3600, stale-while-revalidate=86400'
    );

    return res.status(200).json({
      media: result.media,
      stale: result.stale,
    });
  } catch (error: any) {
    console.error('[api/product-media] Failed to fetch media:', error);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({
      error: 'Could not load product media right now.',
      media: { images: [], spin360Images: [], variantImages: {} },
    });
  }
}
