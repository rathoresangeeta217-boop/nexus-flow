import { fetchCatalogFromFirestoreRest, filterPublicCatalogProducts } from './_firestoreRest.js';
import { ADMIN_ROLES, STAFF_ROLES, verifyOptionalRequestAuth } from './_auth.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const rawForce = Array.isArray(req.query?.force) ? req.query.force[0] : req.query?.force;
    const requestedForce = rawForce === '1' || rawForce === 'true';
    const staffUser = await verifyOptionalRequestAuth(req, STAFF_ROLES);
    const isAdmin = Boolean(staffUser && ADMIN_ROLES.includes(staffUser.role));
    // Authenticated staff can bypass the warm cache via ?force=1 so newly uploaded products appear immediately
    const forceRefresh = Boolean(requestedForce && (isAdmin || staffUser));

    const result = await fetchCatalogFromFirestoreRest(forceRefresh);
    if (result.quotaExceeded && result.products.length === 0) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(429).json({
        error: 'Catalog temporarily busy due to Firestore daily quota limit.',
        quotaExceeded: true,
        products: [],
      });
    }

    const responseProducts = staffUser
      ? result.products
      : filterPublicCatalogProducts(result.products);

    if (staffUser || forceRefresh) {
      res.setHeader('Cache-Control', 'private, no-store');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400');
      res.setHeader('CDN-Cache-Control', 'public, s-maxage=300, stale-while-revalidate=86400');
      res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=300, stale-while-revalidate=86400');
    }
    return res.status(200).json({
      products: responseProducts,
      stale: result.stale,
      cachedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error('[api/catalog] Error:', error?.message || error);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'Could not load catalog right now.', products: [] });
  }
}
