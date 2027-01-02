import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import QRCode from 'qrcode';
import jsPDF from 'jspdf';
import { db } from './firebase';

export const PUBLIC_DYNAMIC_QR_ORIGIN = 'https://nexus-flow.srkwork.workers.dev';

export interface DynamicQrLink {
  code: string;
  productId: string;
  productName: string;
  productCategory?: string;
  productSlug?: string;
  linkedBy?: string;
  createdAt?: string;
  updatedAt: string;
}

export interface ParsedScannedQr {
  kind: 'dynamic_url' | 'legacy_showroom_url' | 'external_url' | 'raw_code' | 'invalid';
  code: string;
  rawText: string;
  googleLensReady: boolean;
  warning?: string;
}

export function getPublicQrOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    const host = (window.location.hostname || '').toLowerCase();
    const isLocal =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('192.168.') ||
      host.startsWith('10.') ||
      host.endsWith('.local') ||
      host.endsWith('.run.app');
    if (!isLocal) return window.location.origin;
  }
  return PUBLIC_DYNAMIC_QR_ORIGIN;
}

export function sanitizeQrCodeId(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
}

export function buildDynamicQrUrl(code: string): string {
  const clean = sanitizeQrCodeId(code);
  return `${getPublicQrOrigin()}/q/${encodeURIComponent(clean)}`;
}

export function parseScannedQrInput(rawInput: string): ParsedScannedQr {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return { kind: 'invalid', code: '', rawText: '', googleLensReady: false };
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const host = url.hostname.toLowerCase();
      const isOurLiveHost =
        host === 'nexus-flow.srkwork.workers.dev' ||
        host.endsWith('.workers.dev') ||
        host === 'srkmodular.com' ||
        host === 'www.srkmodular.com' ||
        host.endsWith('.pages.dev') ||
        host.endsWith('.web.app') ||
        (typeof window !== 'undefined' && host === window.location.hostname.toLowerCase());

      // Match /q/<code...>
      const qMatch = url.pathname.match(/^\/q\/([^/?#]+)/i);
      if (qMatch && qMatch[1]) {
        const code = sanitizeQrCodeId(decodeURIComponent(qMatch[1]));
        if (code) {
          return {
            kind: 'dynamic_url',
            code,
            rawText: trimmed,
            googleLensReady: isOurLiveHost && host !== 'localhost' && host !== '127.0.0.1',
            ...(host === 'localhost' || host === '127.0.0.1'
              ? { warning: 'This QR points to localhost. Reprint with live URL for Google Lens.' }
              : !isOurLiveHost
              ? { warning: `This QR points to ${host}, not your live SRK Modular domain.` }
              : {}),
          };
        }
      }

      // Match ?qr=<code>
      const qrParam = url.searchParams.get('qr') || url.searchParams.get('code');
      if (qrParam) {
        const code = sanitizeQrCodeId(qrParam);
        const isOldPreview =
          host.endsWith('.run.app') ||
          host === 'srkwork.vercel.app' ||
          host === 'localhost' ||
          host === '127.0.0.1';
        return {
          kind: 'legacy_showroom_url',
          code,
          rawText: trimmed,
          googleLensReady: isOurLiveHost && !isOldPreview,
          ...(isOldPreview
            ? {
                warning: `This sticker has an old domain (${host}) printed on it. Linking works in your app scanner (/scanner), but for Google Lens please print a new Dynamic QR sticker pointing to nexus-flow.srkwork.workers.dev/q/...`,
              }
            : {}),
        };
      }

      return {
        kind: 'external_url',
        code: sanitizeQrCodeId(url.pathname.split('/').filter(Boolean).pop() || ''),
        rawText: trimmed,
        googleLensReady: false,
        warning: `This QR points to an external URL (${host}), so Google Lens will open that website instead of nexus-flow.srkwork.workers.dev.`,
      };
    } catch {
      // fall through to raw code
    }
  }

  const clean = sanitizeQrCodeId(trimmed);
  if (clean.length >= 2) {
    return {
      kind: 'raw_code',
      code: clean,
      rawText: trimmed,
      googleLensReady: true,
    };
  }

  return { kind: 'invalid', code: '', rawText: trimmed, googleLensReady: false };
}

export async function getDynamicQrLink(code: string): Promise<DynamicQrLink | null> {
  const clean = sanitizeQrCodeId(code);
  if (!clean) return null;
  const snap = await getDoc(doc(db, 'qr_links', clean));
  if (!snap.exists()) return null;
  const data = snap.data() as DynamicQrLink;
  return { ...data, code: data.code || snap.id };
}

export async function getQrLinksForProduct(productId: string): Promise<DynamicQrLink[]> {
  if (!productId) return [];
  const q = query(collection(db, 'qr_links'), where('productId', '==', productId));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => {
      const data = d.data() as DynamicQrLink;
      return { ...data, code: data.code || d.id };
    })
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

export async function linkQrCodeToProduct(input: {
  code: string;
  productId: string;
  productName: string;
  productCategory?: string;
  productSlug?: string;
  linkedBy?: string;
}): Promise<DynamicQrLink> {
  const cleanCode = sanitizeQrCodeId(input.code);
  if (!cleanCode || cleanCode.length < 2) {
    throw new Error('Please enter or scan a valid QR code (e.g. SRK-001).');
  }
  const nowIso = new Date().toISOString();
  const payload: DynamicQrLink = {
    code: cleanCode,
    productId: input.productId,
    productName: input.productName.trim() || 'Product',
    ...(input.productCategory ? { productCategory: input.productCategory } : {}),
    ...(input.productSlug ? { productSlug: input.productSlug } : {}),
    ...(input.linkedBy ? { linkedBy: input.linkedBy } : {}),
    updatedAt: nowIso,
    createdAt: nowIso,
  };
  await setDoc(doc(db, 'qr_links', cleanCode), payload, { merge: true });
  return payload;
}

export async function unlinkQrCode(code: string): Promise<void> {
  const cleanCode = sanitizeQrCodeId(code);
  if (!cleanCode) return;
  await deleteDoc(doc(db, 'qr_links', cleanCode));
}

export function suggestDynamicQrCode(productName?: string): string {
  const shortPart = String(productName || 'PRD')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4) || 'PRD';
  const rand = Math.floor(100 + Math.random() * 900);
  return `SRK-${shortPart}-${rand}`;
}

export async function renderDynamicQrPngDataUrl(
  code: string,
  subtitle?: string
): Promise<string> {
  const cleanCode = sanitizeQrCodeId(code);
  const url = buildDynamicQrUrl(cleanCode);
  const qrImgSrc = await QRCode.toDataURL(url, {
    width: 420,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: { dark: '#0F172A', light: '#FFFFFF' },
  });

  const canvas = document.createElement('canvas');
  canvas.width = 520;
  canvas.height = subtitle ? 620 : 580;
  const ctx = canvas.getContext('2d');
  if (!ctx) return qrImgSrc;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 4;
  ctx.strokeRect(12, 12, canvas.width - 24, canvas.height - 24);

  // Header
  ctx.fillStyle = '#8B4513';
  ctx.font = 'bold 20px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('SRK MODULAR FURNITURE CO.', canvas.width / 2, 48);

  // Draw QR
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = qrImgSrc;
  });
  ctx.drawImage(img, 50, 62, 420, 420);

  // Code text
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 28px monospace';
  ctx.fillText(cleanCode, canvas.width / 2, 518);

  ctx.fillStyle = '#64748B';
  ctx.font = '16px Arial, sans-serif';
  ctx.fillText('Scan with Google Lens for Product Details', canvas.width / 2, 548);

  if (subtitle) {
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 17px Arial, sans-serif';
    const trimmed = subtitle.length > 36 ? subtitle.slice(0, 35) + '…' : subtitle;
    ctx.fillText(trimmed, canvas.width / 2, 586);
  }

  return canvas.toDataURL('image/png');
}

export async function downloadSingleDynamicQrPng(code: string, subtitle?: string): Promise<void> {
  const cleanCode = sanitizeQrCodeId(code);
  const dataUrl = await renderDynamicQrPngDataUrl(cleanCode, subtitle);
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `SRK-QR-${cleanCode}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export async function downloadDynamicQrSheetPdf(options: {
  prefix?: string;
  startNumber: number;
  count: number;
  padLength?: number;
}): Promise<void> {
  const prefix = sanitizeQrCodeId(options.prefix || 'SRK') || 'SRK';
  const start = Math.max(1, Math.floor(options.startNumber || 1));
  const count = Math.min(150, Math.max(1, Math.floor(options.count || 15)));
  const pad = Math.max(3, options.padLength || 3);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const cols = 3;
  const rows = 5;
  const perPage = cols * rows;
  const marginX = 12;
  const marginY = 12;
  const gapX = 5;
  const gapY = 5;
  const cellW = (210 - marginX * 2 - gapX * (cols - 1)) / cols; // ~58.6mm
  const cellH = (297 - marginY * 2 - gapY * (rows - 1)) / rows; // ~50.6mm

  for (let i = 0; i < count; i++) {
    if (i > 0 && i % perPage === 0) {
      doc.addPage();
    }
    const idxOnPage = i % perPage;
    const col = idxOnPage % cols;
    const row = Math.floor(idxOnPage / cols);
    const x = marginX + col * (cellW + gapX);
    const y = marginY + row * (cellH + gapY);

    const numStr = String(start + i).padStart(pad, '0');
    const code = `${prefix}-${numStr}`;
    const url = buildDynamicQrUrl(code);

    const qrDataUrl = await QRCode.toDataURL(url, {
      width: 280,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0F172A', light: '#FFFFFF' },
    });

    // Cut border
    doc.setDrawColor(180, 190, 204);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, y, cellW, cellH, 2, 2);

    // Mini header
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(139, 69, 19);
    doc.text('SRK MODULAR FURNITURE', x + cellW / 2, y + 4.8, { align: 'center' });

    // QR image
    const qrSize = 33;
    doc.addImage(qrDataUrl, 'PNG', x + (cellW - qrSize) / 2, y + 6.5, qrSize, qrSize);

    // Code label
    doc.setFont('courier', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(code, x + cellW / 2, y + 44, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.8);
    doc.setTextColor(100, 116, 139);
    doc.text('Scan with Google Lens', x + cellW / 2, y + 48, { align: 'center' });
  }

  const endNum = String(start + count - 1).padStart(pad, '0');
  const startNum = String(start).padStart(pad, '0');
  doc.save(`SRK-Dynamic-QR-Stickers-${prefix}-${startNum}-to-${endNum}.pdf`);
}
