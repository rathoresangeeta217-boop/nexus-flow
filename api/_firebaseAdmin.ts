import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { App, ServiceAccount } from 'firebase-admin/app';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import type { AppCheck } from 'firebase-admin/app-check';

const requireAdmin = createRequire(import.meta.url);

export class AdminSdkNotConfiguredError extends Error {
  public readonly statusCode = 503;
  constructor(
    message = 'Firebase Admin SDK credentials are not configured on the server. Set FIREBASE_SERVICE_ACCOUNT_JSON or GOOGLE_APPLICATION_CREDENTIALS.'
  ) {
    super(message);
    this.name = 'AdminSdkNotConfiguredError';
  }
}

export function loadFirebaseProjectIdentifiers(): {
  projectId: string;
  databaseId: string;
} {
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
  } catch {
    // Fall back to env/default identifiers if config file is unavailable
  }

  return { projectId, databaseId };
}

function parseServiceAccountFromEnv(): ServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (raw) {
    try {
      const jsonText = raw.startsWith('{')
        ? raw
        : Buffer.from(raw, 'base64').toString('utf8');
      const parsed = JSON.parse(jsonText);
      if (parsed && typeof parsed.private_key === 'string' && typeof parsed.client_email === 'string') {
        parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
        return parsed as ServiceAccount;
      }
    } catch (err) {
      console.error('[firebase-admin] Failed to parse FIREBASE_SERVICE_ACCOUNT_JSON:', (err as Error)?.message);
    }
  }

  const credPath = process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim();
  if (credPath) {
    try {
      const resolved = path.isAbsolute(credPath) ? credPath : path.resolve(process.cwd(), credPath);
      if (fs.existsSync(resolved)) {
        const parsed = JSON.parse(fs.readFileSync(resolved, 'utf8'));
        if (parsed && typeof parsed.private_key === 'string' && typeof parsed.client_email === 'string') {
          return parsed as ServiceAccount;
        }
      }
    } catch (err) {
      console.error('[firebase-admin] Failed to load GOOGLE_APPLICATION_CREDENTIALS file:', (err as Error)?.message);
    }
  }

  return null;
}

export function isAdminSdkConfigured(): boolean {
  if (parseServiceAccountFromEnv()) return true;
  if (process.env.K_SERVICE || process.env.FUNCTION_TARGET || process.env.GCLOUD_PROJECT) {
    return true;
  }
  return false;
}

let cachedAdminApp: App | null = null;
let cachedFirestore: Firestore | null = null;

export function getAdminApp(): App {
  if (cachedAdminApp) return cachedAdminApp;

  const adminAppMod = requireAdmin('firebase-admin/app') as typeof import('firebase-admin/app');

  const existing = adminAppMod.getApps()[0];
  if (existing) {
    cachedAdminApp = existing;
    return existing;
  }

  const { projectId } = loadFirebaseProjectIdentifiers();
  const serviceAccount = parseServiceAccountFromEnv();

  if (serviceAccount) {
    cachedAdminApp = adminAppMod.initializeApp({
      credential: adminAppMod.cert(serviceAccount),
      projectId: (serviceAccount as any).project_id || projectId,
    });
    return cachedAdminApp;
  }

  if (process.env.K_SERVICE || process.env.FUNCTION_TARGET || process.env.GCLOUD_PROJECT) {
    cachedAdminApp = adminAppMod.initializeApp({
      credential: adminAppMod.applicationDefault(),
      projectId,
    });
    return cachedAdminApp;
  }

  throw new AdminSdkNotConfiguredError();
}

export function getAdminAuth(): Auth {
  const adminAuthMod = requireAdmin('firebase-admin/auth') as typeof import('firebase-admin/auth');
  return adminAuthMod.getAuth(getAdminApp());
}

export function getAdminAppCheck(): AppCheck {
  const adminAppCheckMod = requireAdmin('firebase-admin/app-check') as typeof import('firebase-admin/app-check');
  return adminAppCheckMod.getAppCheck(getAdminApp());
}

export function getAdminFirestore(): Firestore {
  if (cachedFirestore) return cachedFirestore;
  const adminFsMod = requireAdmin('firebase-admin/firestore') as typeof import('firebase-admin/firestore');
  const app = getAdminApp();
  const { databaseId } = loadFirebaseProjectIdentifiers();
  cachedFirestore = databaseId ? adminFsMod.getFirestore(app, databaseId) : adminFsMod.getFirestore(app);
  return cachedFirestore;
}

export function getFieldValue(): typeof import('firebase-admin/firestore').FieldValue {
  const adminFsMod = requireAdmin('firebase-admin/firestore') as typeof import('firebase-admin/firestore');
  return adminFsMod.FieldValue;
}

export function getTimestamp(): typeof import('firebase-admin/firestore').Timestamp {
  const adminFsMod = requireAdmin('firebase-admin/firestore') as typeof import('firebase-admin/firestore');
  return adminFsMod.Timestamp;
}
