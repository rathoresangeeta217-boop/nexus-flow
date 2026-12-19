/**
 * Fast client-side perceptual image hashing (64-bit dHash) for detecting
 * duplicate product photos across Excel uploads and existing catalog items,
 * even when images have been resized or recompressed as JPEG/PNG.
 */

export interface ImageFingerprint {
  /** 16-character hex 64-bit perceptual difference hash (null if CORS/decode failed or solid color) */
  dHash: string | null;
  /** Exact normalized URL or lightweight content signature fallback */
  exactKey: string;
}

const hashCache = new Map<string, Promise<ImageFingerprint>>();

function quickStringHash(str: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

export function normalizeImageExactKey(src: string): string {
  const trimmed = String(src || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:')) {
    // Strip data URI prefix and hash base64 content for compact exact comparison
    const commaIdx = trimmed.indexOf(',');
    const payload = commaIdx >= 0 ? trimmed.slice(commaIdx + 1) : trimmed;
    return `data:${payload.length}:${quickStringHash(payload)}`;
  }
  return `url:${trimmed.toLowerCase()}`;
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    const timer = window.setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      resolve(null);
    }, 4000);

    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

/**
 * Computes a 64-bit dHash (9x8 grayscale horizontal gradient comparison)
 * returned as a 16-char lowercase hex string.
 */
export function computeImageFingerprint(src: string): Promise<ImageFingerprint> {
  const trimmed = String(src || '').trim();
  if (!trimmed) {
    return Promise.resolve({ dHash: null, exactKey: '' });
  }

  const exactKey = normalizeImageExactKey(trimmed);
  const cached = hashCache.get(exactKey);
  if (cached) return cached;

  const task = (async (): Promise<ImageFingerprint> => {
    try {
      const img = await loadImageElement(trimmed);
      if (!img || img.naturalWidth === 0 || img.naturalHeight === 0) {
        return { dHash: null, exactKey };
      }

      const canvas = document.createElement('canvas');
      canvas.width = 9;
      canvas.height = 8;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return { dHash: null, exactKey };

      // Fill white first so transparent PNGs and white-background JPEGs hash identically
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, 9, 8);
      ctx.drawImage(img, 0, 0, 9, 8);

      const { data } = ctx.getImageData(0, 0, 9, 8);
      const grays: number[] = new Array(72);
      let minGray = 255;
      let maxGray = 0;

      for (let i = 0; i < 72; i++) {
        const idx = i * 4;
        const gray = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
        grays[i] = gray;
        if (gray < minGray) minGray = gray;
        if (gray > maxGray) maxGray = gray;
      }

      // Avoid false perceptual matches on flat solid-color placeholder squares
      if (maxGray - minGray < 12) {
        return { dHash: null, exactKey };
      }

      let hex = '';
      for (let y = 0; y < 8; y++) {
        let rowByte = 0;
        for (let x = 0; x < 8; x++) {
          const left = grays[y * 9 + x];
          const right = grays[y * 9 + x + 1];
          rowByte = (rowByte << 1) | (left > right ? 1 : 0);
        }
        hex += rowByte.toString(16).padStart(2, '0');
      }

      return { dHash: hex, exactKey };
    } catch {
      // Cross-origin tainted canvas or decode error — fall back to exactKey
      return { dHash: null, exactKey };
    }
  })();

  hashCache.set(exactKey, task);
  return task;
}

const POPCOUNT_4BIT = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

/**
 * Returns the Hamming distance (0..64) between two 16-char hex 64-bit hashes.
 */
export function hammingDistanceHex64(hashA: string, hashB: string): number {
  if (!hashA || !hashB || hashA.length !== 16 || hashB.length !== 16) return 64;
  let dist = 0;
  for (let i = 0; i < 16; i++) {
    const a = parseInt(hashA[i], 16);
    const b = parseInt(hashB[i], 16);
    if (Number.isNaN(a) || Number.isNaN(b)) return 64;
    dist += POPCOUNT_4BIT[a ^ b];
  }
  return dist;
}

/**
 * Returns true if two image fingerprints represent the same product image.
 * Threshold of 6/64 bits catches exact and recompressed/resized copies while
 * keeping distinct product photos separate.
 */
export function areImageFingerprintsDuplicate(
  a: ImageFingerprint | null | undefined,
  b: ImageFingerprint | null | undefined,
  maxHammingDistance = 6
): boolean {
  if (!a || !b) return false;
  if (a.exactKey && b.exactKey && a.exactKey === b.exactKey) return true;
  if (a.dHash && b.dHash) {
    return hammingDistanceHex64(a.dHash, b.dHash) <= maxHammingDistance;
  }
  return false;
}

/**
 * Deduplicates an ordered list of image URLs / data URIs using both exact keys
 * and perceptual dHash similarity (catches Cloud 1080px vs IndexedDB 1600px copies
 * or duplicate re-uploads of the same photo).
 */
export async function dedupeImagesVisual(
  sources: Array<string | null | undefined>,
  maxHammingDistance = 6
): Promise<string[]> {
  const cleaned: string[] = [];
  const seenRaw = new Set<string>();
  for (const s of sources) {
    if (typeof s !== 'string') continue;
    const trimmed = s.trim();
    if (!trimmed || seenRaw.has(trimmed)) continue;
    seenRaw.add(trimmed);
    cleaned.push(trimmed);
  }
  if (cleaned.length <= 1) return cleaned;

  const fps = await Promise.all(cleaned.map((s) => computeImageFingerprint(s)));
  const kept: { src: string; fp: ImageFingerprint }[] = [];

  for (let i = 0; i < cleaned.length; i++) {
    const src = cleaned[i];
    const fp = fps[i];
    const isDup = kept.some((k) => areImageFingerprintsDuplicate(k.fp, fp, maxHammingDistance));
    if (!isDup) {
      kept.push({ src, fp });
    }
  }
  return kept.map((k) => k.src);
}
