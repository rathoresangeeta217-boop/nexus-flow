import { initializeApp } from 'firebase/app';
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

export const googleProvider = new GoogleAuthProvider();

export { db, auth, storage };
