import { doc, getDoc, setDoc } from 'firebase/firestore';
import { get, set, del } from 'idb-keyval';
import { db, auth } from './firebase';
import { compressDataUrl, compressImageFile } from './fileStorage';
import { uploadImageToCloudStorage } from './cloudMedia';

const BANNER_DOC_REF = () => doc(db, 'storefront_settings', 'banner');
const LOCAL_BANNER_KEY = 'storefront_banner';
const LOCAL_BANNER_SYNCED_AT_KEY = 'storefront_banner_synced_at_v1';
const BANNER_EVENT = 'srk-storefront-banner-updated';
const BANNER_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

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

const broadcastBannerUpdate = (url: string | null) => {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(BANNER_EVENT, { detail: url }));
    }
  } catch {}
};

/**
 * Compresses and saves the Storefront hero banner to Firebase Storage (preferred, keeps Firestore doc tiny)
 * with fallback to Firestore, plus local IndexedDB cache.
 */
export async function saveStorefrontBanner(fileOrDataUrl: File | string): Promise<string> {
  const initialDataUrl =
    typeof fileOrDataUrl === 'string'
      ? fileOrDataUrl
      : await compressImageFile(fileOrDataUrl, 1600, 0.82);

  const safeDataUrl = await ensureFirestoreSafeBanner(initialDataUrl);

  // Offload banner image to Firebase Cloud Storage so Firestore only stores a tiny HTTPS URL
  const cloudUrl = await uploadImageToCloudStorage(`storefront/banner_${Date.now()}.jpg`, safeDataUrl);
  const valueToPersist = cloudUrl || safeDataUrl;

  if (!cloudUrl && safeDataUrl.length > 950_000) {
    throw new Error('Banner image is still too large after compression. Please try a smaller image.');
  }

  await setDoc(
    BANNER_DOC_REF(),
    {
      bannerData: valueToPersist,
      updatedAt: new Date().toISOString()
    },
    { merge: true }
  );

  try {
    await set(LOCAL_BANNER_KEY, valueToPersist);
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LOCAL_BANNER_SYNCED_AT_KEY, String(Date.now()));
    }
  } catch {
    // Ignore local cache failures
  }

  broadcastBannerUpdate(valueToPersist);
  return valueToPersist;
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
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LOCAL_BANNER_SYNCED_AT_KEY, String(Date.now()));
    }
  } catch {
    // Ignore local cache failures
  }
  broadcastBannerUpdate(null);
}

/**
 * Loads the Storefront banner using local IndexedDB cache -> Vercel Edge CDN (/api/banner) -> Firestore getDoc.
 */
export function subscribeToStorefrontBanner(
  callback: (bannerUrl: string | null) => void
): () => void {
  let active = true;

  const handleLocalEvent = (e: Event) => {
    if (!active) return;
    const detail = (e as CustomEvent<string | null>).detail;
    callback(detail ?? null);
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(BANNER_EVENT, handleLocalEvent);
  }

  (async () => {
    let localCachedBanner: string | null = null;
    try {
      const cached = await get(LOCAL_BANNER_KEY);
      if (active && typeof cached === 'string' && cached.trim()) {
        localCachedBanner = cached;
        callback(cached);
      }
    } catch {}

    // Skip network fetch if cached banner was synced recently
    try {
      const lastSync = typeof window !== 'undefined' && window.localStorage
        ? Number(window.localStorage.getItem(LOCAL_BANNER_SYNCED_AT_KEY) || 0)
        : 0;
      if (localCachedBanner && lastSync > 0 && Date.now() - lastSync < BANNER_CACHE_TTL_MS) {
        return;
      }
    } catch {}

    // 1. Try CDN-cached /api/banner endpoint first (zero Firestore reads per mobile visitor)
    try {
      const resp = await fetch('/api/banner', { method: 'GET' });
      if (resp.ok) {
        const json = (await resp.json()) as { bannerUrl?: string | null };
        if (!active) return;
        const cdnBanner = (json?.bannerUrl || '').trim();
        if (typeof window !== 'undefined' && window.localStorage) {
          try {
            window.localStorage.setItem(LOCAL_BANNER_SYNCED_AT_KEY, String(Date.now()));
          } catch {}
        }
        if (cdnBanner) {
          callback(cdnBanner);
          set(LOCAL_BANNER_KEY, cdnBanner).catch(() => {});
          return;
        }
        if (!localCachedBanner) {
          callback(null);
        }
        return;
      }
      if (resp.status === 429) {
        // Quota exceeded — keep local cache without hitting Firestore directly
        return;
      }
    } catch {
      // Fall through to direct Firestore read if /api/banner is unavailable
    }

    // 2. Fallback to direct Firestore getDoc
    try {
      const snap = await getDoc(BANNER_DOC_REF());
      if (!active) return;
      const data = snap.exists() ? (snap.data() as { bannerData?: string; url?: string }) : null;
      const cloudBanner = (data?.bannerData || data?.url || '').trim();

      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          window.localStorage.setItem(LOCAL_BANNER_SYNCED_AT_KEY, String(Date.now()));
        } catch {}
      }

      if (cloudBanner) {
        callback(cloudBanner);
        set(LOCAL_BANNER_KEY, cloudBanner).catch(() => {});
        return;
      }

      if (localCachedBanner && !snap.exists() && auth.currentUser) {
        try {
          const migrated = await saveStorefrontBanner(localCachedBanner);
          if (active) callback(migrated);
          return;
        } catch {}
      }

      callback(null);
      del(LOCAL_BANNER_KEY).catch(() => {});
    } catch (error) {
      console.warn('Could not load Firestore storefront banner (keeping local cache):', error);
    }
  })();

  return () => {
    active = false;
    if (typeof window !== 'undefined') {
      window.removeEventListener(BANNER_EVENT, handleLocalEvent);
    }
  };
}
