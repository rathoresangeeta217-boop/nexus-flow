import {
  invalidateCollectionWarmCache,
  isAllowedCachedCollection,
} from '../../_firestoreRest.js';
import { verifyRequestAuth } from '../../_auth.js';
import { allowedRolesForCachedCollection } from '../[name].js';

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'private, no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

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

  invalidateCollectionWarmCache(rawName);
  return res.status(200).json({ ok: true });
}
