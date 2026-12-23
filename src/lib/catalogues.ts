import {
  collection,
  doc,
  setDoc,
  updateDoc,
  getDocs,
  deleteDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp
} from 'firebase/firestore';
import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval';
import * as pdfjsLib from 'pdfjs-dist';
import { db, auth } from './firebase';
import { compressDataUrl } from './fileStorage';

if (typeof window !== 'undefined' && pdfjsLib) {
  try {
    const version = pdfjsLib.version || '4.10.38';
    pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${version}/pdf.worker.min.mjs`;
  } catch (e) {
    console.warn('PDF.js worker initialization warning:', e);
  }
}

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface CatalogueItem {
  id: string;
  docId: string;
  title: string;
  description?: string;
  category: string;
  sourceType?: 'pdf' | 'drive';
  driveUrl?: string;
  fileName: string;
  fileSize: number;
  pageCount?: number;
  chunkCount: number;
  displayOrder?: number;
  coverImageData?: string;
  uploadedBy?: string;
  createdAt?: any;
  updatedAt?: any;
}

export function normalizeCatalogueUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function extractGoogleDriveFileId(rawUrl?: string): string | null {
  const normalized = normalizeCatalogueUrl(rawUrl);
  if (!normalized) return null;
  try {
    const parsed = new URL(normalized);
    const host = parsed.hostname.toLowerCase();
    if (!host.includes('drive.google.com') && !host.includes('docs.google.com')) {
      return null;
    }
    // /file/d/<ID>/...
    const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
    if (fileMatch) return fileMatch[1];
    // /open?id=<ID> or /uc?id=<ID>
    const idParam = parsed.searchParams.get('id');
    if (idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam)) return idParam;
    return null;
  } catch {
    return null;
  }
}

export function getCatalogueDriveViewUrl(rawUrl?: string): string {
  const normalized = normalizeCatalogueUrl(rawUrl);
  if (!normalized) return '';
  const fileId = extractGoogleDriveFileId(normalized);
  if (fileId) {
    return `https://drive.google.com/file/d/${fileId}/view`;
  }
  return normalized;
}

export function getCatalogueDriveDownloadUrl(rawUrl?: string): string {
  const normalized = normalizeCatalogueUrl(rawUrl);
  if (!normalized) return '';
  const fileId = extractGoogleDriveFileId(normalized);
  if (fileId) {
    return `https://drive.google.com/uc?export=download&id=${fileId}`;
  }
  return normalized;
}

export const CATALOGUE_CATEGORIES = [
  'General',
  'Office Studio',
  'Workstations',
  'Executive & Conference Tables',
  'Seating Series',
  'Storages & Lockers',
  'Ready to Ship',
  'Homes',
  'Educational & Institutional',
  'Factories & Warehouses',
  'Other Catalogues',
] as const;

export const MAX_CATALOGUE_PDF_BYTES = 25 * 1024 * 1024; // 25 MB
const CHUNK_CHAR_SIZE = 620_000; // Safe under Firestore 1 MB document limit

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function deriveTitleFromFilename(fileName: string): string {
  return (fileName || 'Product Catalogue')
    .replace(/\.pdf$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const blockSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += blockSize) {
    const slice = bytes.subarray(i, Math.min(i + blockSize, bytes.length));
    parts.push(String.fromCharCode.apply(null, Array.from(slice)));
  }
  return btoa(parts.join(''));
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Extracts total page count and renders Page 1 of a PDF file into a compact JPEG cover preview.
 * Fails gracefully so PDF uploads still succeed even if client-side rendering is unavailable.
 */
export async function extractPdfMetaAndCover(
  file: File
): Promise<{ pageCount: number; coverImageData?: string }> {
  try {
    const buffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(buffer),
      useSystemFonts: true,
      isEvalSupported: false,
    });
    const pdf = await loadingTask.promise;
    const pageCount = pdf.numPages || 1;

    try {
      const page = await pdf.getPage(1);
      const baseViewport = page.getViewport({ scale: 1 });
      const targetWidth = 640;
      const scale = Math.min(2, Math.max(0.5, targetWidth / Math.max(1, baseViewport.width)));
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport } as any).promise;
        let dataUrl = canvas.toDataURL('image/jpeg', 0.8);
        if (dataUrl.length > 260_000) {
          dataUrl = await compressDataUrl(dataUrl, 520, 0.68);
        }
        return {
          pageCount,
          coverImageData: dataUrl.length <= 320_000 ? dataUrl : undefined,
        };
      }
    } catch (renderErr) {
      console.warn('Could not render Page 1 cover thumbnail:', renderErr);
    }

    return { pageCount };
  } catch (err) {
    console.warn('Could not parse PDF metadata locally:', err);
    return { pageCount: 0 };
  }
}

async function prepareCoverDataUrl(dataUrl?: string): Promise<string | undefined> {
  if (!dataUrl || typeof dataUrl !== 'string') return undefined;
  if (!dataUrl.startsWith('data:image')) return undefined;
  let result = await compressDataUrl(dataUrl, 640, 0.76);
  if (result.length > 260_000) {
    result = await compressDataUrl(result, 480, 0.64);
  }
  return result.length <= 320_000 ? result : undefined;
}

function getChunkDocId(index: number): string {
  return `chunk_${String(index).padStart(4, '0')}`;
}

function toTimestampMs(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'string') {
    const t = Date.parse(val);
    return Number.isNaN(t) ? 0 : t;
  }
  if (typeof val?.toMillis === 'function') {
    try {
      return val.toMillis();
    } catch {
      return 0;
    }
  }
  if (typeof val?.seconds === 'number') return val.seconds * 1000;
  return 0;
}

export function sortCatalogues(items: CatalogueItem[]): CatalogueItem[] {
  return [...items].sort((a, b) => {
    const orderA = typeof a.displayOrder === 'number' && a.displayOrder > 0 ? a.displayOrder : null;
    const orderB = typeof b.displayOrder === 'number' && b.displayOrder > 0 ? b.displayOrder : null;
    if (orderA !== null && orderB !== null && orderA !== orderB) {
      return orderA - orderB;
    }
    if (orderA !== null && orderB === null) return -1;
    if (orderA === null && orderB !== null) return 1;
    return toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt);
  });
}

export function subscribeToCatalogues(
  callback: (items: CatalogueItem[]) => void,
  onError?: (err: Error) => void
) {
  const path = 'catalogues';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: CatalogueItem[] = snapshot.docs.map((d) => {
        const data = d.data() as any;
        const driveUrl = typeof data.driveUrl === 'string' ? data.driveUrl.trim() : '';
        const chunkCount = Number(data.chunkCount) || 0;
        const sourceType: 'pdf' | 'drive' =
          data.sourceType === 'drive' || (Boolean(driveUrl) && chunkCount === 0) ? 'drive' : 'pdf';
        const rawOrder = Number(data.displayOrder);
        return {
          id: d.id,
          docId: d.id,
          title: data.title || 'Untitled Catalogue',
          description: data.description || '',
          category: data.category || 'General',
          sourceType,
          driveUrl: driveUrl || undefined,
          fileName: data.fileName || (sourceType === 'drive' ? '' : `${data.title || 'catalogue'}.pdf`),
          fileSize: Number(data.fileSize) || 0,
          pageCount: Number(data.pageCount) || 0,
          chunkCount,
          displayOrder: Number.isFinite(rawOrder) && rawOrder > 0 ? Math.floor(rawOrder) : undefined,
          coverImageData: data.coverImageData || undefined,
          uploadedBy: data.uploadedBy || '',
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        };
      });
      callback(sortCatalogues(list));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError) onError(wrapped as Error);
      }
    }
  );
}

export interface UploadCatalogueParams {
  file: File;
  title: string;
  category: string;
  description?: string;
  coverImageData?: string;
  pageCount?: number;
  displayOrder?: number;
  uploadedBy?: string;
  onProgress?: (percent: number) => void;
}

export async function uploadCataloguePdf(params: UploadCatalogueParams): Promise<CatalogueItem> {
  const { file, title, category, description = '', uploadedBy = '', onProgress } = params;

  const isPdf =
    file.type === 'application/pdf' ||
    file.type.includes('pdf') ||
    file.name.toLowerCase().endsWith('.pdf');
  if (!isPdf) {
    throw new Error('Please select a valid PDF file (.pdf).');
  }
  if (file.size > MAX_CATALOGUE_PDF_BYTES) {
    throw new Error(
      `PDF exceeds the ${formatFileSize(MAX_CATALOGUE_PDF_BYTES)} limit. Please upload a smaller or compressed PDF.`
    );
  }

  onProgress?.(5);
  const buffer = await file.arrayBuffer();
  const base64 = arrayBufferToBase64(buffer);

  const chunks: string[] = [];
  for (let offset = 0; offset < base64.length; offset += CHUNK_CHAR_SIZE) {
    chunks.push(base64.slice(offset, offset + CHUNK_CHAR_SIZE));
  }

  onProgress?.(15);

  let coverImageData = await prepareCoverDataUrl(params.coverImageData);
  let pageCount = params.pageCount || 0;

  if (!coverImageData || !pageCount) {
    const extracted = await extractPdfMetaAndCover(file);
    if (!pageCount && extracted.pageCount) pageCount = extracted.pageCount;
    if (!coverImageData && extracted.coverImageData) coverImageData = extracted.coverImageData;
  }

  const catalogueRef = doc(collection(db, 'catalogues'));
  const catalogueId = catalogueRef.id;
  const chunksPath = `catalogues/${catalogueId}/chunks`;

  try {
    // Write chunks in parallel batches of 4
    const batchSize = 4;
    for (let i = 0; i < chunks.length; i += batchSize) {
      const slice = chunks.slice(i, i + batchSize);
      await Promise.all(
        slice.map((chunkData, offsetIdx) => {
          const chunkIdx = i + offsetIdx;
          return setDoc(doc(db, chunksPath, getChunkDocId(chunkIdx)), {
            index: chunkIdx,
            data: chunkData,
          });
        })
      );
      const pct = 20 + Math.round(((i + slice.length) / Math.max(1, chunks.length)) * 70);
      onProgress?.(Math.min(92, pct));
    }

    const cleanTitle = title.trim().slice(0, 200) || deriveTitleFromFilename(file.name);
    const payload: Record<string, any> = {
      title: cleanTitle,
      description: description.trim().slice(0, 1000),
      category: (category || 'General').trim().slice(0, 120),
      fileName: file.name.slice(0, 260),
      fileSize: file.size,
      pageCount,
      chunkCount: chunks.length,
      uploadedBy: uploadedBy.slice(0, 160),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (coverImageData) {
      payload.coverImageData = coverImageData;
    }
    if (typeof params.displayOrder === 'number' && params.displayOrder > 0) {
      payload.displayOrder = Math.floor(params.displayOrder);
    }

    await setDoc(catalogueRef, payload);

    // Cache locally in IndexedDB for instant opening
    try {
      await idbSet(`catalogue_pdf_${catalogueId}`, base64);
    } catch {
      // Non-fatal if browser storage quota is tight
    }

    onProgress?.(100);

    return {
      id: catalogueId,
      docId: catalogueId,
      title: cleanTitle,
      description: payload.description,
      category: payload.category,
      fileName: payload.fileName,
      fileSize: file.size,
      pageCount,
      chunkCount: chunks.length,
      coverImageData,
      uploadedBy: payload.uploadedBy,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `catalogues/${catalogueId}`);
  }
}

export interface CreateDriveCatalogueParams {
  driveUrl: string;
  title: string;
  category: string;
  description?: string;
  coverImageData?: string;
  displayOrder?: number;
  uploadedBy?: string;
  onProgress?: (percent: number) => void;
}

export async function createDriveCatalogue(
  params: CreateDriveCatalogueParams
): Promise<CatalogueItem> {
  const { title, category, description = '', uploadedBy = '', onProgress } = params;
  const normalizedUrl = normalizeCatalogueUrl(params.driveUrl);
  if (!normalizedUrl) {
    throw new Error('Please enter a valid Google Drive or web link (starting with https://).');
  }

  onProgress?.(25);
  const coverImageData = await prepareCoverDataUrl(params.coverImageData);
  onProgress?.(60);

  const catalogueRef = doc(collection(db, 'catalogues'));
  const catalogueId = catalogueRef.id;
  const cleanTitle = title.trim().slice(0, 200) || 'Product Catalogue';

  try {
    const payload: Record<string, any> = {
      title: cleanTitle,
      description: description.trim().slice(0, 1000),
      category: (category || 'General').trim().slice(0, 120),
      sourceType: 'drive',
      driveUrl: normalizedUrl,
      fileName: '',
      fileSize: 0,
      pageCount: 0,
      chunkCount: 0,
      uploadedBy: uploadedBy.slice(0, 160),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (coverImageData) {
      payload.coverImageData = coverImageData;
    }
    if (typeof params.displayOrder === 'number' && params.displayOrder > 0) {
      payload.displayOrder = Math.floor(params.displayOrder);
    }

    await setDoc(catalogueRef, payload);
    onProgress?.(100);

    return {
      id: catalogueId,
      docId: catalogueId,
      title: cleanTitle,
      description: payload.description,
      category: payload.category,
      sourceType: 'drive',
      driveUrl: normalizedUrl,
      fileName: '',
      fileSize: 0,
      pageCount: 0,
      chunkCount: 0,
      coverImageData,
      uploadedBy: payload.uploadedBy,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `catalogues/${catalogueId}`);
  }
}

export interface UpdateCatalogueParams {
  catalogueId: string;
  previousChunkCount: number;
  title: string;
  category: string;
  description?: string;
  coverImageData?: string;
  driveUrl?: string;
  sourceType?: 'pdf' | 'drive';
  displayOrder?: number;
  newFile?: File | null;
  pageCount?: number;
  onProgress?: (percent: number) => void;
}

export async function updateCatalogueItem(params: UpdateCatalogueParams): Promise<void> {
  const {
    catalogueId,
    previousChunkCount,
    title,
    category,
    description = '',
    newFile,
    onProgress,
  } = params;
  const docPath = `catalogues/${catalogueId}`;
  const chunksPath = `catalogues/${catalogueId}/chunks`;

  try {
    const updates: Record<string, any> = {
      title: title.trim().slice(0, 200) || 'Untitled Catalogue',
      description: description.trim().slice(0, 1000),
      category: (category || 'General').trim().slice(0, 120),
      updatedAt: serverTimestamp(),
    };

    if (params.sourceType === 'drive') {
      const normalizedUrl = normalizeCatalogueUrl(params.driveUrl);
      if (!normalizedUrl) {
        throw new Error('Please enter a valid Google Drive or web link (starting with https://).');
      }
      updates.sourceType = 'drive';
      updates.driveUrl = normalizedUrl;
    } else if (params.driveUrl !== undefined) {
      const trimmed = params.driveUrl.trim();
      if (trimmed) {
        const normalizedUrl = normalizeCatalogueUrl(trimmed);
        if (!normalizedUrl) {
          throw new Error('Please enter a valid Google Drive or web link (starting with https://).');
        }
        updates.driveUrl = normalizedUrl;
      } else {
        updates.driveUrl = '';
      }
    }

    if (typeof params.displayOrder === 'number' && params.displayOrder > 0) {
      updates.displayOrder = Math.floor(params.displayOrder);
    }

    if (params.coverImageData !== undefined) {
      const prepared = await prepareCoverDataUrl(params.coverImageData);
      if (prepared) {
        updates.coverImageData = prepared;
      }
    }

    if (newFile) {
      const isPdf =
        newFile.type === 'application/pdf' ||
        newFile.type.includes('pdf') ||
        newFile.name.toLowerCase().endsWith('.pdf');
      if (!isPdf) {
        throw new Error('Please select a valid PDF file (.pdf).');
      }
      if (newFile.size > MAX_CATALOGUE_PDF_BYTES) {
        throw new Error(`PDF exceeds the ${formatFileSize(MAX_CATALOGUE_PDF_BYTES)} limit.`);
      }

      onProgress?.(10);
      const buffer = await newFile.arrayBuffer();
      const base64 = arrayBufferToBase64(buffer);
      const chunks: string[] = [];
      for (let offset = 0; offset < base64.length; offset += CHUNK_CHAR_SIZE) {
        chunks.push(base64.slice(offset, offset + CHUNK_CHAR_SIZE));
      }

      let pageCount = params.pageCount || 0;
      if (!pageCount || !updates.coverImageData) {
        const extracted = await extractPdfMetaAndCover(newFile);
        if (!pageCount && extracted.pageCount) pageCount = extracted.pageCount;
        if (!updates.coverImageData && extracted.coverImageData) {
          updates.coverImageData = extracted.coverImageData;
        }
      }

      const batchSize = 4;
      for (let i = 0; i < chunks.length; i += batchSize) {
        const slice = chunks.slice(i, i + batchSize);
        await Promise.all(
          slice.map((chunkData, offsetIdx) => {
            const chunkIdx = i + offsetIdx;
            return setDoc(doc(db, chunksPath, getChunkDocId(chunkIdx)), {
              index: chunkIdx,
              data: chunkData,
            });
          })
        );
        const pct = 20 + Math.round(((i + slice.length) / Math.max(1, chunks.length)) * 65);
        onProgress?.(Math.min(88, pct));
      }

      // Clean up any leftover chunks if the replacement PDF is smaller
      if (previousChunkCount > chunks.length) {
        const deletes: Promise<void>[] = [];
        for (let idx = chunks.length; idx < previousChunkCount; idx++) {
          deletes.push(deleteDoc(doc(db, chunksPath, getChunkDocId(idx))));
        }
        await Promise.all(deletes);
      }

      updates.sourceType = 'pdf';
      updates.fileName = newFile.name.slice(0, 260);
      updates.fileSize = newFile.size;
      updates.pageCount = pageCount;
      updates.chunkCount = chunks.length;

      try {
        await idbSet(`catalogue_pdf_${catalogueId}`, base64);
      } catch {
        // Non-fatal
      }
    }

    await updateDoc(doc(db, 'catalogues', catalogueId), updates);
    onProgress?.(100);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

const memoryPdfBytesCache = new Map<string, Uint8Array>();

export async function loadCataloguePdfBytes(
  catalogueId: string,
  onProgress?: (percent: number) => void
): Promise<Uint8Array> {
  const cachedMem = memoryPdfBytesCache.get(catalogueId);
  if (cachedMem) {
    onProgress?.(100);
    return cachedMem;
  }

  try {
    const cachedBase64 = await idbGet<string>(`catalogue_pdf_${catalogueId}`);
    if (cachedBase64 && typeof cachedBase64 === 'string' && cachedBase64.length > 0) {
      const bytes = base64ToUint8Array(cachedBase64);
      memoryPdfBytesCache.set(catalogueId, bytes);
      onProgress?.(100);
      return bytes;
    }
  } catch {
    // Proceed to Firestore fetch
  }

  const chunksPath = `catalogues/${catalogueId}/chunks`;
  try {
    onProgress?.(20);
    const snap = await getDocs(collection(db, chunksPath));
    onProgress?.(75);
    if (snap.empty) {
      throw new Error('Catalogue PDF file data was not found.');
    }

    const ordered = snap.docs
      .map((d) => {
        const data = d.data() as any;
        return {
          index: Number(data.index) || 0,
          data: String(data.data || ''),
        };
      })
      .sort((a, b) => a.index - b.index);

    const fullBase64 = ordered.map((c) => c.data).join('');
    const bytes = base64ToUint8Array(fullBase64);
    memoryPdfBytesCache.set(catalogueId, bytes);

    try {
      await idbSet(`catalogue_pdf_${catalogueId}`, fullBase64);
    } catch {
      // Non-fatal
    }

    onProgress?.(100);
    return bytes;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, chunksPath);
  }
}

export async function downloadCataloguePdf(
  catalogue: CatalogueItem,
  onProgress?: (percent: number) => void
): Promise<void> {
  const bytes = await loadCataloguePdfBytes(catalogue.docId || catalogue.id, onProgress);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const blobUrl = URL.createObjectURL(blob);
  const safeName = (catalogue.fileName || `${catalogue.title}.pdf`).endsWith('.pdf')
    ? catalogue.fileName || `${catalogue.title}.pdf`
    : `${catalogue.title || 'catalogue'}.pdf`;

  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
}

/**
 * Saves sequential 1-based `displayOrder` numbers (1, 2, 3, ...) for the given catalogue IDs.
 */
export async function reorderCatalogues(orderedDocIds: string[]): Promise<void> {
  try {
    await Promise.all(
      orderedDocIds.map((docId, idx) =>
        updateDoc(doc(db, 'catalogues', docId), {
          displayOrder: idx + 1,
          updatedAt: serverTimestamp(),
        })
      )
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'catalogues');
  }
}

export async function deleteCatalogueItem(catalogueId: string): Promise<void> {
  const docPath = `catalogues/${catalogueId}`;
  const chunksPath = `catalogues/${catalogueId}/chunks`;
  try {
    const snap = await getDocs(collection(db, chunksPath));
    if (!snap.empty) {
      await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
    }
    await deleteDoc(doc(db, 'catalogues', catalogueId));
    memoryPdfBytesCache.delete(catalogueId);
    try {
      await idbDel(`catalogue_pdf_${catalogueId}`);
    } catch {
      // Ignore
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}
