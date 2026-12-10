/**
 * Client-side HD Product Photo Enhancer:
 * - Auto-trims excess blank white/light borders around small Excel/catalog thumbnails
 * - Multi-step progressive high-quality bicubic upscaling to crisp 1:1 HD studio square (1200x1200)
 * - Edge-preserving Unsharp Mask sharpening to restore furniture lines & wood grain clarity
 * - Subtle studio contrast & white-balance normalization without altering product colors/design
 */

export interface ImageDimensions {
  width: number;
  height: number;
}

export interface EnhancedImageResult {
  dataUrl: string;
  originalWidth: number;
  originalHeight: number;
  outputWidth: number;
  outputHeight: number;
  wasTrimmed: boolean;
}

export interface EnhanceImageOptions {
  /** Target square output dimension in px (default 1200) */
  targetSize?: number;
  /** Fraction of the square canvas filled by the product subject (default 0.92) */
  fillRatio?: number;
  /** Unsharp mask strength (0..1.5, default 0.55) */
  sharpenAmount?: number;
  /** Slight studio clarity/contrast lift (default true) */
  studioClarity?: boolean;
  /** Output JPEG quality (default 0.92) */
  jpegQuality?: number;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    const timer = window.setTimeout(() => {
      reject(new Error('Image timed out while loading'));
    }, 8000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('Could not load image for HD enhancement'));
    };
    img.src = src;
  });
}

export async function getImageDimensions(src: string): Promise<ImageDimensions | null> {
  if (!src) return null;
  try {
    const img = await loadImage(src);
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
    };
  } catch {
    return null;
  }
}

/**
 * Detects uniform near-white / transparent outer margins so small product photos
 * embedded with wide blank padding fill the 1:1 studio frame cleanly.
 */
function detectContentBounds(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): { sx: number; sy: number; sw: number; sh: number; trimmed: boolean } {
  const { data } = ctx.getImageData(0, 0, w, h);

  // Sample corner pixels to check if the image has a uniform bright/white outer border
  const corners = [
    0,
    (w - 1) * 4,
    (h - 1) * w * 4,
    ((h - 1) * w + (w - 1)) * 4,
  ];
  let brightCorners = 0;
  for (const idx of corners) {
    if (data[idx] >= 235 && data[idx + 1] >= 235 && data[idx + 2] >= 235) {
      brightCorners++;
    }
  }
  // Only trim when at least 3 corners are clean studio white/off-white
  if (brightCorners < 3) {
    return { sx: 0, sy: 0, sw: w, sh: h, trimmed: false };
  }

  const isBgPixel = (x: number, y: number) => {
    const idx = (y * w + x) * 4;
    return data[idx] >= 242 && data[idx + 1] >= 242 && data[idx + 2] >= 242;
  };

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isBgPixel(x, y)) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX <= minX || maxY <= minY) {
    return { sx: 0, sy: 0, sw: w, sh: h, trimmed: false };
  }

  const pad = Math.max(2, Math.round(Math.min(w, h) * 0.015));
  const sx = Math.max(0, minX - pad);
  const sy = Math.max(0, minY - pad);
  const ex = Math.min(w - 1, maxX + pad);
  const ey = Math.min(h - 1, maxY + pad);
  const sw = ex - sx + 1;
  const sh = ey - sy + 1;

  // Only treat as trimmed if we removed meaningful excess whitespace (>= 6% area)
  const areaRatio = (sw * sh) / (w * h);
  if (areaRatio < 0.08 || areaRatio > 0.94) {
    return { sx: 0, sy: 0, sw: w, sh: h, trimmed: false };
  }

  return { sx, sy, sw, sh, trimmed: true };
}

/**
 * Progressive step-by-step upscale avoids soft single-pass blur when enlarging small thumbnails.
 */
function progressiveScaleCanvas(
  sourceCanvas: HTMLCanvasElement,
  targetW: number,
  targetH: number
): HTMLCanvasElement {
  let current = sourceCanvas;
  let cw = current.width;
  let ch = current.height;

  // Upscale in <= 1.5x steps
  while (cw * 1.5 < targetW || ch * 1.5 < targetH) {
    const nextW = Math.min(targetW, Math.round(cw * 1.5));
    const nextH = Math.min(targetH, Math.round(ch * 1.5));
    const step = document.createElement('canvas');
    step.width = nextW;
    step.height = nextH;
    const sctx = step.getContext('2d');
    if (!sctx) break;
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';
    sctx.fillStyle = '#FFFFFF';
    sctx.fillRect(0, 0, nextW, nextH);
    sctx.drawImage(current, 0, 0, nextW, nextH);
    current = step;
    cw = nextW;
    ch = nextH;
  }

  // Final exact step
  if (cw !== targetW || ch !== targetH) {
    const finalStep = document.createElement('canvas');
    finalStep.width = targetW;
    finalStep.height = targetH;
    const fctx = finalStep.getContext('2d');
    if (fctx) {
      fctx.imageSmoothingEnabled = true;
      fctx.imageSmoothingQuality = 'high';
      fctx.fillStyle = '#FFFFFF';
      fctx.fillRect(0, 0, targetW, targetH);
      fctx.drawImage(current, 0, 0, targetW, targetH);
      current = finalStep;
    }
  }

  return current;
}

/**
 * Applies a fast 3x3 edge-preserving unsharp mask + subtle studio clarity boost
 * directly on the ImageData buffer.
 */
function applyStudioSharpenAndClarity(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sharpenAmount: number,
  studioClarity: boolean
): void {
  const imageData = ctx.getImageData(0, 0, w, h);
  const src = new Uint8ClampedArray(imageData.data);
  const dst = imageData.data;

  // Threshold prevents amplifying flat JPEG compression noise in smooth areas
  const edgeThreshold = 6;
  const amount = Math.max(0, Math.min(1.5, sharpenAmount));

  for (let y = 1; y < h - 1; y++) {
    const rowOff = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = (rowOff + x) * 4;
      const up = ((y - 1) * w + x) * 4;
      const dn = ((y + 1) * w + x) * 4;
      const lt = (rowOff + x - 1) * 4;
      const rt = (rowOff + x + 1) * 4;
      const ul = ((y - 1) * w + x - 1) * 4;
      const ur = ((y - 1) * w + x + 1) * 4;
      const dl = ((y + 1) * w + x - 1) * 4;
      const dr = ((y + 1) * w + x + 1) * 4;

      for (let c = 0; c < 3; c++) {
        const center = src[idx + c];
        // Gaussian-weighted 3x3 blur approximation
        const blur =
          (center * 4 +
            (src[up + c] + src[dn + c] + src[lt + c] + src[rt + c]) * 2 +
            (src[ul + c] + src[ur + c] + src[dl + c] + src[dr + c])) /
          16;

        const diff = center - blur;
        let val = center;
        if (Math.abs(diff) >= edgeThreshold) {
          val = center + diff * amount * 1.45;
        }

        if (studioClarity) {
          // Gentle S-curve clarity & clean studio whites
          if (val > 246) {
            val = 255;
          } else {
            val = (val - 128) * 1.05 + 129;
          }
        }

        dst[idx + c] = val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
      }
      dst[idx + 3] = 255;
    }
  }

  ctx.putImageData(imageData, 0, 0);
}

/**
 * Enhances a product image into a crisp, properly framed 1:1 HD studio JPEG data URL.
 */
export async function enhanceProductImageHD(
  src: string,
  options: EnhanceImageOptions = {}
): Promise<EnhancedImageResult> {
  const {
    targetSize = 1200,
    fillRatio = 0.94,
    sharpenAmount = 0.62,
    studioClarity = true,
    jpegQuality = 0.92,
  } = options;

  const img = await loadImage(src);
  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;
  if (!origW || !origH) {
    throw new Error('Invalid image dimensions');
  }

  // 1. Paint source onto working canvas with white background
  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = origW;
  baseCanvas.height = origH;
  const baseCtx = baseCanvas.getContext('2d', { willReadFrequently: true });
  if (!baseCtx) throw new Error('Canvas 2D context unavailable');
  baseCtx.fillStyle = '#FFFFFF';
  baseCtx.fillRect(0, 0, origW, origH);
  baseCtx.drawImage(img, 0, 0, origW, origH);

  // 2. Auto-trim excess blank white borders (very common in Excel catalog cutouts)
  const bounds = detectContentBounds(baseCtx, origW, origH);
  const croppedCanvas = document.createElement('canvas');
  croppedCanvas.width = bounds.sw;
  croppedCanvas.height = bounds.sh;
  const cropCtx = croppedCanvas.getContext('2d');
  if (!cropCtx) throw new Error('Canvas 2D context unavailable');
  cropCtx.fillStyle = '#FFFFFF';
  cropCtx.fillRect(0, 0, bounds.sw, bounds.sh);
  cropCtx.drawImage(baseCanvas, bounds.sx, bounds.sy, bounds.sw, bounds.sh, 0, 0, bounds.sw, bounds.sh);

  // 3. Fit cropped product into targetSize x targetSize 1:1 studio frame
  const maxInner = Math.round(targetSize * fillRatio);
  const scale = Math.min(maxInner / bounds.sw, maxInner / bounds.sh);
  const scaledW = Math.max(1, Math.round(bounds.sw * scale));
  const scaledH = Math.max(1, Math.round(bounds.sh * scale));

  // Progressively scale subject for clean interpolation
  const scaledSubject = progressiveScaleCanvas(croppedCanvas, scaledW, scaledH);

  // 4. Composite centered on pure white 1:1 HD studio canvas
  const outCanvas = document.createElement('canvas');
  outCanvas.width = targetSize;
  outCanvas.height = targetSize;
  const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!outCtx) throw new Error('Canvas 2D context unavailable');

  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';
  outCtx.fillStyle = '#FFFFFF';
  outCtx.fillRect(0, 0, targetSize, targetSize);

  const offsetX = Math.round((targetSize - scaledW) / 2);
  const offsetY = Math.round((targetSize - scaledH) / 2);
  outCtx.drawImage(scaledSubject, offsetX, offsetY, scaledW, scaledH);

  // 5. Apply adaptive sharpening (stronger boost for small low-res inputs)
  const upscaleFactor = Math.max(scaledW / bounds.sw, scaledH / bounds.sh);
  const adaptiveSharpen =
    upscaleFactor >= 2.2
      ? Math.min(0.9, sharpenAmount + 0.22)
      : upscaleFactor >= 1.4
      ? Math.min(0.75, sharpenAmount + 0.1)
      : sharpenAmount * 0.75;

  applyStudioSharpenAndClarity(outCtx, targetSize, targetSize, adaptiveSharpen, studioClarity);

  // 6. Export crisp JPEG keeping safely within Firestore 1MB subcollection doc limit
  let q = jpegQuality;
  let dataUrl = outCanvas.toDataURL('image/jpeg', q);
  while (dataUrl.length > 860_000 && q > 0.72) {
    q = Math.max(0.72, Number((q - 0.06).toFixed(2)));
    dataUrl = outCanvas.toDataURL('image/jpeg', q);
  }

  return {
    dataUrl,
    originalWidth: origW,
    originalHeight: origH,
    outputWidth: targetSize,
    outputHeight: targetSize,
    wasTrimmed: bounds.trimmed,
  };
}
