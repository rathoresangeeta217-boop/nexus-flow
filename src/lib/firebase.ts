import { initializeApp } from 'firebase/app';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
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

let db: any;
try {
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager()
    }),
    experimentalAutoDetectLongPolling: true,
  }, config.firestoreDatabaseId);
} catch (e) {
  console.warn("Falling back to standard firestore initialization:", e);
  db = initializeFirestore(app, {
    experimentalAutoDetectLongPolling: true,
  }, config.firestoreDatabaseId);
}

const auth = getAuth(app);
const storage = getStorage(app);

export const googleProvider = new GoogleAuthProvider();

export { db, auth, storage };
