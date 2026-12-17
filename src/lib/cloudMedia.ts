import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from './firebase';

const STORAGE_DISABLED_SESSION_KEY = 'srk_firebase_storage_disabled_v1';

function isStorageDisabledInSession(): boolean {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage.getItem(STORAGE_DISABLED_SESSION_KEY) === '1';
    }
  } catch {}
  return false;
}

function markStorageDisabledInSession(): void {
  storageDisabledForSession = true;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(STORAGE_DISABLED_SESSION_KEY, '1');
    }
  } catch {}
}

let storageDisabledForSession = isStorageDisabledInSession();
let inflightStorageProbe: Promise<boolean> | null = null;

function dataUrlToBlob(dataUrl: string): { blob: Blob; contentType: string } | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  const contentType = match[1] || 'image/jpeg';
  const base64 = match[2];
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { blob: new Blob([bytes], { type: contentType }), contentType };
  } catch {
    return null;
  }
}

/**
 * Uploads an image data URL to Firebase Cloud Storage and returns its short HTTPS download URL,
 * keeping Firestore documents tiny (<1 KB) so Firestore Enterprise 4 KiB read-unit usage drops ~50x.
 * Falls back cleanly to null if Firebase Storage is unavailable, unprovisioned, or slow.
 */
export async function uploadImageToCloudStorage(
  storagePath: string,
  source?: string
): Promise<string | null> {
  if (!source || typeof source !== 'string') return null;
  if (/^https?:\/\//i.test(source)) return source;
  if (!source.startsWith('data:image') || storageDisabledForSession) return null;

  // If another concurrent upload is currently probing Storage availability, wait for it first
  // so bulk-uploaded items don't each hang when the bucket is missing (404).
  if (inflightStorageProbe) {
    const available = await inflightStorageProbe;
    if (!available || storageDisabledForSession) return null;
  }

  const decoded = dataUrlToBlob(source);
  if (!decoded) return null;

  let resolveProbe: ((ok: boolean) => void) | null = null;
  if (!inflightStorageProbe) {
    inflightStorageProbe = new Promise<boolean>((res) => {
      resolveProbe = res;
    });
  }

  try {
    const storageRef = ref(storage, storagePath);
    const uploadPromise = uploadBytes(storageRef, decoded.blob, {
      contentType: decoded.contentType,
      cacheControl: 'public, max-age=31536000, immutable',
    }).then((snap) => getDownloadURL(snap.ref));

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Firebase Storage upload timed out')), 1800)
    );

    const url = await Promise.race([uploadPromise, timeoutPromise]);
    const valid = typeof url === 'string' && /^https?:\/\//i.test(url) ? url : null;
    if (!valid) {
      markStorageDisabledInSession();
    }
    resolveProbe?.(Boolean(valid));
    return valid;
  } catch (err: any) {
    // Disable Storage for the session on ANY failure or timeout so uploads
    // never stall on an unprovisioned/CORS-blocked bucket.
    markStorageDisabledInSession();
    resolveProbe?.(false);
    console.warn(`[CloudMedia] Storage upload skipped for ${storagePath}, using Firestore fallback:`, err?.message || err);
    return null;
  } finally {
    if (resolveProbe) {
      inflightStorageProbe = null;
    }
  }
}
