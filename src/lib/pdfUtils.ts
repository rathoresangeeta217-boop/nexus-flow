import * as pdfjsLib from 'pdfjs-dist';

// Ensure worker URL is configured reliably across local and production (Vercel) builds
if (typeof window !== 'undefined' && pdfjsLib) {
  try {
    const version = pdfjsLib.version || '4.10.38';
    pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${version}/pdf.worker.min.mjs`;
  } catch (e) {
    console.warn('PDF.js worker setup warning:', e);
  }
}

/**
 * Checks if a file or MIME string is a PDF document
 */
export function isPdfFile(fileOrMime: File | string): boolean {
  if (typeof fileOrMime === 'string') {
    const lower = fileOrMime.toLowerCase();
    return lower.includes('pdf') || lower.endsWith('.pdf');
  }
  return (
    fileOrMime.type === 'application/pdf' ||
    fileOrMime.type.includes('pdf') ||
    fileOrMime.name.toLowerCase().endsWith('.pdf')
  );
}

/**
 * Extracts readable row-aligned text from all pages of a digital PDF using pdfjs-dist.
 * Returns an empty string for scanned/image-only PDFs.
 */
export async function extractTextFromPdf(pdfInput: File | string, maxPages = 10): Promise<string> {
  try {
    let arrayBuffer: ArrayBuffer;
    if (pdfInput instanceof File) {
      arrayBuffer = await pdfInput.arrayBuffer();
    } else if (typeof pdfInput === 'string' && pdfInput.startsWith('data:')) {
      const base64 = pdfInput.split(',')[1] || '';
      const binaryString = window.atob(base64);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      arrayBuffer = bytes.buffer;
    } else {
      return '';
    }

    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(arrayBuffer),
      useSystemFonts: true,
      isEvalSupported: false
    });

    const pdf = await loadingTask.promise;
    const totalPages = Math.min(pdf.numPages, maxPages);
    const pageTexts: string[] = [];

    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      const rows: Array<{ y: number; items: Array<{ x: number; str: string }> }> = [];

      for (const rawItem of content.items as any[]) {
        const str = typeof rawItem?.str === 'string' ? rawItem.str.trim() : '';
        if (!str) continue;
        const transform = Array.isArray(rawItem.transform) ? rawItem.transform : [1, 0, 0, 1, 0, 0];
        const x = Number(transform[4]) || 0;
        const y = Number(transform[5]) || 0;

        let targetRow = rows.find((r) => Math.abs(r.y - y) <= 3.5);
        if (!targetRow) {
          targetRow = { y, items: [] };
          rows.push(targetRow);
        }
        targetRow.items.push({ x, str });
      }

      // Sort top-to-bottom (higher Y first in PDF coordinate space) and left-to-right within each row
      rows.sort((a, b) => b.y - a.y);
      const lines = rows.map((row) => {
        row.items.sort((a, b) => a.x - b.x);
        return row.items.map((it) => it.str).join('  ').replace(/\s{3,}/g, '  ').trim();
      });

      pageTexts.push(lines.filter(Boolean).join('\n'));
    }

    return pageTexts.filter(Boolean).join('\n--- PAGE BREAK ---\n').trim();
  } catch (err) {
    console.warn('PDF text extraction skipped:', err);
    return '';
  }
}

/**
 * Converts a PDF file or data URL into a compressed JPEG image data URL of its page(s).
 * This makes scanning ultra-fast, eliminates Vercel payload limits, and ensures 100% OCR precision with Gemini.
 */
export async function convertPdfToImage(pdfInput: File | string, maxPages = 2): Promise<string> {
  let arrayBuffer: ArrayBuffer;

  try {
    if (pdfInput instanceof File) {
      arrayBuffer = await pdfInput.arrayBuffer();
    } else if (typeof pdfInput === 'string' && pdfInput.startsWith('data:')) {
      const base64 = pdfInput.split(',')[1] || '';
      const binaryString = window.atob(base64);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      arrayBuffer = bytes.buffer;
    } else {
      throw new Error('Invalid PDF input');
    }

    // Load PDF using pdfjsLib
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(arrayBuffer),
      useSystemFonts: true,
      isEvalSupported: false
    });

    const pdf = await loadingTask.promise;
    const totalPages = Math.min(pdf.numPages, maxPages);

    if (totalPages === 0) {
      throw new Error('PDF has no pages');
    }

    const pageCanvases: HTMLCanvasElement[] = [];
    let totalWidth = 0;
    let totalHeight = 0;

    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      // Scale 1.8 gives high text readability (~1500px width for standard A4)
      const viewport = page.getViewport({ scale: 1.8 });

      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;

      const ctx = canvas.getContext('2d');
      if (ctx) {
        await page.render({ canvasContext: ctx, viewport } as any).promise;
        pageCanvases.push(canvas);
        totalWidth = Math.max(totalWidth, viewport.width);
        totalHeight += viewport.height;
      }
    }

    if (pageCanvases.length === 0) {
      throw new Error('Failed to render PDF pages to canvas');
    }

    // Combine page canvases vertically if multi-page invoice
    const combinedCanvas = document.createElement('canvas');
    combinedCanvas.width = totalWidth;
    combinedCanvas.height = totalHeight;
    const combinedCtx = combinedCanvas.getContext('2d');

    if (!combinedCtx) {
      throw new Error('Canvas 2D context unavailable');
    }

    // Fill white background for transparency safety
    combinedCtx.fillStyle = '#FFFFFF';
    combinedCtx.fillRect(0, 0, totalWidth, totalHeight);

    let currentY = 0;
    for (const canvas of pageCanvases) {
      combinedCtx.drawImage(canvas, 0, currentY);
      currentY += canvas.height;
    }

    // Downscale combined canvas if too large (keep width <= 1600)
    let finalCanvas = combinedCanvas;
    if (totalWidth > 1600) {
      const scaleFactor = 1600 / totalWidth;
      const scaledCanvas = document.createElement('canvas');
      scaledCanvas.width = 1600;
      scaledCanvas.height = Math.round(totalHeight * scaleFactor);
      const scaledCtx = scaledCanvas.getContext('2d');
      if (scaledCtx) {
        scaledCtx.fillStyle = '#FFFFFF';
        scaledCtx.fillRect(0, 0, scaledCanvas.width, scaledCanvas.height);
        scaledCtx.drawImage(combinedCanvas, 0, 0, scaledCanvas.width, scaledCanvas.height);
        finalCanvas = scaledCanvas;
      }
    }

    return finalCanvas.toDataURL('image/jpeg', 0.88);
  } catch (err) {
    console.warn('PDF page image rendering failed, falling back to raw PDF string:', err);

    // Fallback: Return raw data URL if string input, or read File as data URL
    if (typeof pdfInput === 'string' && pdfInput.startsWith('data:')) {
      return pdfInput;
    } else if (pdfInput instanceof File) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(pdfInput);
      });
    }

    throw err;
  }
}
