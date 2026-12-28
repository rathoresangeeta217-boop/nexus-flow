import { fetchProductMediaFromFirestoreRest, isValidFirestoreDocId } from './_firestoreRest.js';
import { ADMIN_ROLES, verifyOptionalRequestAuth } from './_auth.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const rawId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id;
  if (!isValidFirestoreDocId(rawId)) {
    return res.status(400).json({ error: 'Invalid product id' });
  }
  const rawVersion = Array.isArray(req.query?.v) ? req.query.v[0] : req.query?.v;
  const rawForce = Array.isArray(req.query?.force) ? req.query.force[0] : req.query?.force;
  const requestedForce = rawForce === '1' || rawForce === 'true';
  const adminUser = requestedForce ? await verifyOptionalRequestAuth(req, ADMIN_ROLES) : null;
  const forceRefresh = Boolean(requestedForce && adminUser);
  const hasVersion = typeof rawVersion === 'string' && rawVersion.trim().length > 0;

  try {
    const result = await fetchProductMediaFromFirestoreRest(rawId, forceRefresh);
    if (
      result.quotaExceeded &&
      !result.media.primaryImage &&
      result.media.images.length === 0
    ) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(429).json({
        error: 'Product media temporarily unavailable due to daily quota limit.',
        quotaExceeded: true,
        media: result.media,
      });
    }

    const hasMedia =
      Boolean(result.media.primaryImage) ||
      result.media.images.length > 0 ||
      Object.keys(result.media.variantImages || {}).length > 0;

    if (forceRefresh || !hasMedia) {
      res.setHeader('Cache-Control', 'no-store');
    } else {
      const header = hasVersion
        ? 'public, max-age=60, s-maxage=300, stale-while-revalidate=600'
        : 'public, max-age=30, s-maxage=120, stale-while-revalidate=300';
      res.setHeader('Cache-Control', header);
      res.setHeader('CDN-Cache-Control', header);
      res.setHeader('Vercel-CDN-Cache-Control', header);
    }

    return res.status(200).json({ media: result.media, stale: result.stale });
  } catch (error: any) {
    console.error('[api/product-media] Error:', error?.message || error);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({
      error: 'Could not load product media right now.',
      media: { images: [], spin360Images: [], variantImages: {} },
    });
  }
}
