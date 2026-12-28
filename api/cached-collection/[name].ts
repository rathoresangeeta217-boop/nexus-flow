import {
  fetchCollectionFromFirestoreRest,
  invalidateCollectionWarmCache,
  isAllowedCachedCollection,
  type CachedCollectionName,
} from '../_firestoreRest.js';
import { verifyRequestAuth, type AppRole } from '../_auth.js';

export function allowedRolesForCachedCollection(name: CachedCollectionName): readonly AppRole[] {
  switch (name) {
    case 'vendors':
    case 'vendor_payments':
    case 'purchases':
    case 'projects':
      return ['super_admin', 'admin'];
    case 'payments':
    case 'quotations':
      return ['super_admin', 'admin', 'sales_executive'];
    case 'raw_materials':
    case 'inventory_history':
      return ['super_admin', 'admin', 'sales_executive', 'employee', 'viewer'];
    default:
      return ['super_admin'];
  }
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'private, no-store');

  const rawName = Array.isArray(req.query?.name) ? req.query.name[0] : req.query?.name;
  if (!isAllowedCachedCollection(rawName)) {
    return res.status(400).json({ error: 'Unsupported collection' });
  }

  const authResult = await verifyRequestAuth(req, {
    allowedRoles: allowedRolesForCachedCollection(rawName),
  });
  if (!authResult.ok) {
    return res.status(authResult.status).json({ error: authResult.error });
  }

  if (req.method === 'POST') {
    invalidateCollectionWarmCache(rawName);
    return res.status(200).json({ ok: true });
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const rawForce = Array.isArray(req.query?.force) ? req.query.force[0] : req.query?.force;
  const force = rawForce === '1' || rawForce === 'true';

  try {
    const result = await fetchCollectionFromFirestoreRest(rawName, force);
    if (result.quotaExceeded && result.docs.length === 0) {
      return res.status(429).json({
        error: 'Firestore daily read quota limit reached.',
        quotaExceeded: true,
        docs: [],
      });
    }
    return res.status(200).json({
      docs: result.docs,
      stale: result.stale,
      quotaExceeded: result.quotaExceeded,
    });
  } catch (error: any) {
    console.error(`[api/cached-collection/${rawName}] Error:`, error?.message || error);
    return res.status(502).json({ error: 'Could not load collection right now.', docs: [] });
  }
}
