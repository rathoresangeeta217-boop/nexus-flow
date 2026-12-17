import fs from 'node:fs';
import path from 'node:path';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import {
  invalidateCollectionWarmCache,
  isAllowedCachedCollection,
} from '../../_firestoreRest';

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

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const authHeader = req.headers?.authorization || req.headers?.Authorization;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    await ensureFirebaseAdminAuth().verifyIdToken(authHeader.slice(7).trim());
  } catch {
    return res.status(401).json({ error: 'Invalid or expired authentication token' });
  }

  const rawName = Array.isArray(req.query?.name) ? req.query.name[0] : req.query?.name;
  if (!isAllowedCachedCollection(rawName)) {
    return res.status(400).json({ error: 'Unsupported collection' });
  }

  invalidateCollectionWarmCache(rawName);
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ ok: true });
}
