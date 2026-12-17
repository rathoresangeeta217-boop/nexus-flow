import fs from 'node:fs';
import path from 'node:path';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import {
  fetchCollectionFromFirestoreRest,
  invalidateCollectionWarmCache,
  isAllowedCachedCollection,
} from '../_firestoreRest';

function ensureFirebaseAdminAuth() {
  if (getApps().length === 0) {
    let projectId = process.env.FIREBASE_PROJECT_ID || 'gen-lang-client-0388415499';
    try {
      const cfgPath = path.join(process.cwd(), 'firebase-applet-config.json');
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        if (typeof parsed?.projectId === 'string' && parsed.projectId.trim()) {
          projectId = parsed.projectId.trim();
        }
      }
    } catch {}
    initializeApp({ projectId });
  }
  return getAuth();
}

async function verifyBearer(req: any): Promise<boolean> {
  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return false;
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) return false;
  try {
    await ensureFirebaseAdminAuth().verifyIdToken(idToken);
    return true;
  } catch {
    return false;
  }
}

export default async function handler(req: any, res: any) {
  const authed = await verifyBearer(req);
  if (!authed) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const rawName = Array.isArray(req.query?.name) ? req.query.name[0] : req.query?.name;
  if (!isAllowedCachedCollection(rawName)) {
    return res.status(400).json({ error: 'Unsupported collection' });
  }

  if (req.method === 'POST') {
    invalidateCollectionWarmCache(rawName);
    res.setHeader('Cache-Control', 'no-store');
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
      res.setHeader('Cache-Control', 'no-store');
      return res.status(429).json({
        error: 'Firestore daily read quota limit reached.',
        quotaExceeded: true,
        docs: [],
      });
    }
    res.setHeader('Cache-Control', 'private, max-age=120');
    return res.status(200).json({
      docs: result.docs,
      stale: result.stale,
      quotaExceeded: result.quotaExceeded,
    });
  } catch (error: any) {
    console.error(`[api/cached-collection/${rawName}] Error:`, error);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'Could not load collection right now.', docs: [] });
  }
}
