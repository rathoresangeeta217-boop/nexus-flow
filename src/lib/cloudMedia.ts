import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { storage } from './firebase';

let storageDisabledForSession = false;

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
 * Falls back cleanly to null if Firebase Storage is unavailable or blocked.
 */
export async function uploadImageToCloudStorage(
  storagePath: string,
  source?: string
): Promise<string | null> {
  if (!source || typeof source !== 'string') return null;
  if (/^https?:\/\//i.test(source)) return source;
  if (!source.startsWith('data:image') || storageDisabledForSession) return null;

  const decoded = dataUrlToBlob(source);
  if (!decoded) return null;

  try {
    const storageRef = ref(storage, storagePath);
    const uploadPromise = uploadBytes(storageRef, decoded.blob, {
      contentType: decoded.contentType,
      cacheControl: 'public, max-age=31536000, immutable',
    }).then((snap) => getDownloadURL(snap.ref));

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Firebase Storage upload timed out')), 10000)
    );

    const url = await Promise.race([uploadPromise, timeoutPromise]);
    return typeof url === 'string' && /^https?:\/\//i.test(url) ? url : null;
  } catch (err: any) {
    const code = String(err?.code || '').toLowerCase();
    // Avoid stalling subsequent images in a batch if Storage bucket is not provisioned/authorized
    if (
      code.includes('unauthorized') ||
      code.includes('unauthenticated') ||
      code.includes('bucket-not-found') ||
      code.includes('project-not-found')
    ) {
      storageDisabledForSession = true;
    }
    console.warn(`[CloudMedia] Storage upload skipped for ${storagePath}, using fallback:`, err);
    return null;
  }
}
