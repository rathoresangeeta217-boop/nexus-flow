import { initializeApp } from 'firebase/app';
import {
  initializeAppCheck,
  ReCaptchaV3Provider,
  getToken as getAppCheckToken,
  type AppCheck,
} from 'firebase/app-check';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  memoryLocalCache,
} from 'firebase/firestore';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getStorage } from 'firebase/storage';
import config from '../../firebase-applet-config.json';

const firebaseConfig = {
  apiKey: config.apiKey,
  authDomain: config.authDomain,
  projectId: config.projectId,
  storageBucket: config.storageBucket,
  messagingSenderId: config.messagingSenderId,
  appId: config.appId
};

const app = initializeApp(firebaseConfig);

function canUsePersistentBrowserStorage(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const testKey = '__srk_storage_test__';
    window.localStorage.setItem(testKey, '1');
    window.localStorage.removeItem(testKey);
    return typeof window.indexedDB !== 'undefined';
  } catch {
    return false;
  }
}

let db: any;
const usePersistentCache = canUsePersistentBrowserStorage();
try {
  db = initializeFirestore(
    app,
    {
      localCache: usePersistentCache
        ? persistentLocalCache({
            tabManager: persistentMultipleTabManager(),
          })
        : memoryLocalCache(),
      experimentalAutoDetectLongPolling: true,
    },
    config.firestoreDatabaseId
  );
} catch (e) {
  console.warn("Falling back to standard firestore initialization:", e);
  db = initializeFirestore(
    app,
    {
      localCache: memoryLocalCache(),
      experimentalAutoDetectLongPolling: true,
    },
    config.firestoreDatabaseId
  );
}

const auth = getAuth(app);
const storage = getStorage(app);

// Optional Firebase App Check (activated automatically once VITE_FIREBASE_APPCHECK_RECAPTCHA_SITE_KEY is set)
let appCheckInstance: AppCheck | null = null;
if (typeof window !== 'undefined') {
  const siteKey = String((import.meta as any).env?.VITE_FIREBASE_APPCHECK_RECAPTCHA_SITE_KEY || '').trim();
  const debugToken = String((import.meta as any).env?.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN || '').trim();
  if (debugToken) {
    (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken === 'true' ? true : debugToken;
  }
  if (siteKey) {
    try {
      appCheckInstance = initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(siteKey),
        isTokenAutoRefreshEnabled: true,
      });
    } catch (err) {
      console.warn('Could not initialize Firebase App Check:', err);
    }
  }
}

export async function getAppCheckHeader(): Promise<Record<string, string>> {
  if (!appCheckInstance) return {};
  try {
    const result = await getAppCheckToken(appCheckInstance, false);
    if (result?.token) {
      return { 'X-Firebase-AppCheck': result.token };
    }
  } catch (err) {
    console.warn('Could not retrieve Firebase App Check token:', err);
  }
  return {};
}

export const googleProvider = new GoogleAuthProvider();

export { db, auth, storage, appCheckInstance };
