import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { get, set, del } from 'idb-keyval';
import { db } from './firebase';
import { compressDataUrl, compressImageFile } from './fileStorage';

const BANNER_DOC_REF = () => doc(db, 'storefront_settings', 'banner');
const LOCAL_BANNER_KEY = 'storefront_banner';

async function ensureFirestoreSafeBanner(dataUrl: string): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image')) {
    return dataUrl;
  }
  let current = await compressDataUrl(dataUrl, 1600, 0.8);
  if (current.length > 700_000) {
    current = await compressDataUrl(current, 1280, 0.72);
  }
  if (current.length > 820_000) {
    current = await compressDataUrl(current, 1024, 0.62);
  }
  if (current.length > 900_000) {
    current = await compressDataUrl(current, 800, 0.55);
  }
  return current;
}

/**
 * Compresses and saves the Storefront hero banner to Firestore (so it appears across
 * Vercel deployments and all devices/browsers) as well as local IndexedDB cache.
 */
export async function saveStorefrontBanner(fileOrDataUrl: File | string): Promise<string> {
  const initialDataUrl =
    typeof fileOrDataUrl === 'string'
      ? fileOrDataUrl
      : await compressImageFile(fileOrDataUrl, 1600, 0.82);

  const safeDataUrl = await ensureFirestoreSafeBanner(initialDataUrl);

  if (safeDataUrl.length > 950_000) {
    throw new Error('Banner image is still too large after compression. Please try a smaller image.');
  }

  await setDoc(
    BANNER_DOC_REF(),
    {
      bannerData: safeDataUrl,
      updatedAt: new Date().toISOString()
    },
    { merge: true }
  );

  try {
    await set(LOCAL_BANNER_KEY, safeDataUrl);
  } catch {
    // Ignore local cache failures
  }

  return safeDataUrl;
}

export async function removeStorefrontBanner(): Promise<void> {
  await setDoc(
    BANNER_DOC_REF(),
    {
      bannerData: '',
      updatedAt: new Date().toISOString()
    },
    { merge: true }
  );
  try {
    await del(LOCAL_BANNER_KEY);
  } catch {
    // Ignore local cache failures
  }
}

/**
 * Subscribes to the cloud-synced Storefront banner in Firestore.
 * Also auto-migrates any legacy browser-local IndexedDB banner up to Firestore
 * if Firestore does not yet have one.
 */
export function subscribeToStorefrontBanner(
  callback: (bannerUrl: string | null) => void
): () => void {
  let active = true;
  let localCachedBanner: string | null = null;
  let migratedOnce = false;

  // 1. Show local cached banner immediately while Firestore connects
  get(LOCAL_BANNER_KEY)
    .then((cached) => {
      if (active && typeof cached === 'string' && cached.trim()) {
        localCachedBanner = cached;
        callback(cached);
      }
    })
    .catch(() => {});

  // 2. Listen live to Firestore storefront_settings/banner (works publicly on Vercel too)
  const unsubscribe = onSnapshot(
    BANNER_DOC_REF(),
    async (snap) => {
      if (!active) return;
      const data = snap.exists() ? (snap.data() as { bannerData?: string; url?: string }) : null;
      const cloudBanner = (data?.bannerData || data?.url || '').trim();

      if (cloudBanner) {
        callback(cloudBanner);
        set(LOCAL_BANNER_KEY, cloudBanner).catch(() => {});
        return;
      }

      // If Firestore doesn't have a banner yet, migrate legacy local banner once
      if (!migratedOnce) {
        migratedOnce = true;
        try {
          const localVal = localCachedBanner || (await get(LOCAL_BANNER_KEY));
          if (typeof localVal === 'string' && localVal.trim() && !snap.exists()) {
            const migrated = await saveStorefrontBanner(localVal);
            if (active) callback(migrated);
            return;
          }
        } catch (err) {
          console.warn('Could not migrate local storefront banner to Firestore:', err);
        }
      }

      callback(null);
      del(LOCAL_BANNER_KEY).catch(() => {});
    },
    (error) => {
      console.warn('Could not subscribe to Firestore storefront banner:', error);
    }
  );

  return () => {
    active = false;
    unsubscribe();
  };
}
