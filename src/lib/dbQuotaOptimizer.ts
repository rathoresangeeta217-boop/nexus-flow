import { collection, doc, getDocs, limit, query, updateDoc } from 'firebase/firestore';
import { db } from './firebase';
import {
  fetchServerCachedCollection,
  invalidateServerCollectionCache,
  ServerCachedCollectionName,
} from './cachedCollectionApi';
import { refreshInventoryFromFirestore } from './inventory';

export interface OptimizerProgress {
  stage: string;
  collection: string;
  current: number;
  total: number;
  percent: number;
  docsUpdatedSoFar: number;
  bytesSavedSoFar: number;
}

export interface OptimizerCollectionStats {
  collection: ServerCachedCollectionName;
  label: string;
  scanned: number;
  updated: number;
  bytesSaved: number;
}

export interface OptimizerSummary {
  docsScanned: number;
  docsUpdated: number;
  bytesSaved: number;
  estimatedReadUnitsSavedPerLoad: number;
  quotaExceeded: boolean;
  collections: OptimizerCollectionStats[];
}

function isQuotaError(err: unknown): boolean {
  const code = String((err as any)?.code || '').toLowerCase();
  const msg = String((err as any)?.message || '').toLowerCase();
  return code.includes('resource-exhausted') || msg.includes('quota') || msg.includes('429');
}

function recompressBase64Image(
  dataUrl: string,
  maxDim: number,
  quality: number
): Promise<string> {
  return new Promise((resolve) => {
    if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      resolve(dataUrl);
      return;
    }

    let settled = false;
    const finish = (result: string) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const timer = window.setTimeout(() => finish(dataUrl), 5000);
    const img = new Image();

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const srcW = img.naturalWidth || img.width;
        const srcH = img.naturalHeight || img.height;
        if (!srcW || !srcH) {
          finish(dataUrl);
          return;
        }

        const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
        const targetW = Math.max(1, Math.round(srcW * scale));
        const targetH = Math.max(1, Math.round(srcH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(dataUrl);
          return;
        }

        // Fill white background so PNGs with transparency compress cleanly to JPEG
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const compressed = canvas.toDataURL('image/jpeg', quality);
        if (compressed && compressed.startsWith('data:image/') && compressed.length < dataUrl.length) {
          finish(compressed);
        } else {
          finish(dataUrl);
        }
      } catch {
        finish(dataUrl);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      finish(dataUrl);
    };

    img.src = dataUrl;
  });
}

async function loadCollectionForOptimization(
  collectionName: ServerCachedCollectionName
): Promise<{ docs: any[]; quotaExceeded: boolean }> {
  // Prefer the shared server cache first so scanning does not burn extra Firestore reads
  const serverRes = await fetchServerCachedCollection<any>(collectionName, false);
  if (serverRes.ok) {
    return { docs: serverRes.docs, quotaExceeded: false };
  }
  if (serverRes.quotaExceeded) {
    return { docs: [], quotaExceeded: true };
  }

  try {
    const snap = await getDocs(query(collection(db, collectionName), limit(600)));
    const docs = snap.docs.map((d) => ({
      ...d.data(),
      docId: d.id,
      id: d.data().id || d.id,
    }));
    return { docs, quotaExceeded: false };
  } catch (err) {
    if (isQuotaError(err)) {
      return { docs: [], quotaExceeded: true };
    }
    return { docs: [], quotaExceeded: false };
  }
}

export async function optimizeDatabaseForFreeTier(
  onProgress?: (progress: OptimizerProgress) => void
): Promise<OptimizerSummary> {
  const collectionStats: OptimizerCollectionStats[] = [];
  let totalScanned = 0;
  let totalUpdated = 0;
  let totalBytesSaved = 0;
  let quotaExceeded = false;
  const modifiedCollections = new Set<ServerCachedCollectionName>();

  const emit = (
    stage: string,
    collectionLabel: string,
    current: number,
    total: number,
    stageIndex: number,
    stageCount: number
  ) => {
    if (!onProgress) return;
    const stageFrac = total > 0 ? current / total : 1;
    const percent = Math.min(100, Math.round(((stageIndex + stageFrac) / stageCount) * 100));
    onProgress({
      stage,
      collection: collectionLabel,
      current,
      total,
      percent,
      docsUpdatedSoFar: totalUpdated,
      bytesSavedSoFar: totalBytesSaved,
    });
  };

  const STAGE_COUNT = 5;

  // 1. inventory_history — remove duplicated base64 materialImage blobs (already stored on raw_materials)
  {
    const label = 'Movement History Ledger';
    emit('Scanning duplicated history photos...', label, 0, 1, 0, STAGE_COUNT);
    const { docs, quotaExceeded: qe } = await loadCollectionForOptimization('inventory_history');
    if (qe) quotaExceeded = true;

    let updated = 0;
    let saved = 0;
    totalScanned += docs.length;

    for (let i = 0; i < docs.length; i++) {
      const item = docs[i];
      const docId = item?.docId || item?.id;
      const img = item?.materialImage;
      if (docId && typeof img === 'string' && img.startsWith('data:') && img.length > 8192) {
        try {
          await updateDoc(doc(db, 'inventory_history', docId), { materialImage: '' });
          updated++;
          totalUpdated++;
          saved += img.length;
          totalBytesSaved += img.length;
          modifiedCollections.add('inventory_history');
        } catch (err) {
          if (isQuotaError(err)) {
            quotaExceeded = true;
            break;
          }
        }
      }
      if (i % 5 === 0 || i === docs.length - 1) {
        emit('Stripping duplicated photos from ledger...', label, i + 1, Math.max(1, docs.length), 0, STAGE_COUNT);
      }
    }

    collectionStats.push({
      collection: 'inventory_history',
      label,
      scanned: docs.length,
      updated,
      bytesSaved: saved,
    });
  }

  // 2. raw_materials — re-compress oversized material thumbnails (>35 KB -> ~12-20 KB crisp JPEG)
  if (!quotaExceeded) {
    const label = 'Raw Materials';
    emit('Scanning raw material thumbnails...', label, 0, 1, 1, STAGE_COUNT);
    const { docs, quotaExceeded: qe } = await loadCollectionForOptimization('raw_materials');
    if (qe) quotaExceeded = true;

    let updated = 0;
    let saved = 0;
    totalScanned += docs.length;

    for (let i = 0; i < docs.length; i++) {
      const item = docs[i];
      const docId = item?.docId || item?.id;
      const img = item?.imageUrl;
      if (docId && typeof img === 'string' && img.startsWith('data:image/') && img.length > 35_000) {
        const compressed = await recompressBase64Image(img, 360, 0.68);
        const diff = img.length - compressed.length;
        if (diff > img.length * 0.2) {
          try {
            await updateDoc(doc(db, 'raw_materials', docId), { imageUrl: compressed });
            updated++;
            totalUpdated++;
            saved += diff;
            totalBytesSaved += diff;
            modifiedCollections.add('raw_materials');
          } catch (err) {
            if (isQuotaError(err)) {
              quotaExceeded = true;
              break;
            }
          }
        }
      }
      if (i % 4 === 0 || i === docs.length - 1) {
        emit('Compressing oversized raw material photos...', label, i + 1, Math.max(1, docs.length), 1, STAGE_COUNT);
      }
    }

    collectionStats.push({
      collection: 'raw_materials',
      label,
      scanned: docs.length,
      updated,
      bytesSaved: saved,
    });
  }

  // 3. payments — re-compress oversized phase payment receipt screenshots (>45 KB -> readable 720px JPEG)
  if (!quotaExceeded) {
    const label = 'Client Payments';
    emit('Scanning payment receipts...', label, 0, 1, 2, STAGE_COUNT);
    const { docs, quotaExceeded: qe } = await loadCollectionForOptimization('payments');
    if (qe) quotaExceeded = true;

    let updated = 0;
    let saved = 0;
    totalScanned += docs.length;

    for (let i = 0; i < docs.length; i++) {
      const record = docs[i];
      const docId = record?.docId || record?.id;
      const phases = Array.isArray(record?.phases) ? record.phases : null;
      if (docId && phases && phases.length > 0) {
        let recordChanged = false;
        let recordSaved = 0;
        const nextPhases = [];

        for (const phase of phases) {
          const shot = phase?.screenshotUrl;
          if (typeof shot === 'string' && shot.startsWith('data:image/') && shot.length > 45_000) {
            const compressed = await recompressBase64Image(shot, 720, 0.62);
            const diff = shot.length - compressed.length;
            if (diff > shot.length * 0.2) {
              recordChanged = true;
              recordSaved += diff;
              nextPhases.push({ ...phase, screenshotUrl: compressed });
              continue;
            }
          }
          nextPhases.push(phase);
        }

        if (recordChanged) {
          try {
            await updateDoc(doc(db, 'payments', docId), { phases: nextPhases });
            updated++;
            totalUpdated++;
            saved += recordSaved;
            totalBytesSaved += recordSaved;
            modifiedCollections.add('payments');
          } catch (err) {
            if (isQuotaError(err)) {
              quotaExceeded = true;
              break;
            }
          }
        }
      }
      if (i % 4 === 0 || i === docs.length - 1) {
        emit('Compressing payment receipt screenshots...', label, i + 1, Math.max(1, docs.length), 2, STAGE_COUNT);
      }
    }

    collectionStats.push({
      collection: 'payments',
      label,
      scanned: docs.length,
      updated,
      bytesSaved: saved,
    });
  }

  // 4. vendor_payments — re-compress oversized vendor payment screenshots
  if (!quotaExceeded) {
    const label = 'Vendor Payments';
    emit('Scanning vendor payment receipts...', label, 0, 1, 3, STAGE_COUNT);
    const { docs, quotaExceeded: qe } = await loadCollectionForOptimization('vendor_payments');
    if (qe) quotaExceeded = true;

    let updated = 0;
    let saved = 0;
    totalScanned += docs.length;

    for (let i = 0; i < docs.length; i++) {
      const record = docs[i];
      const docId = record?.docId || record?.id;
      const phases = Array.isArray(record?.phases) ? record.phases : null;
      if (docId && phases && phases.length > 0) {
        let recordChanged = false;
        let recordSaved = 0;
        const nextPhases = [];

        for (const phase of phases) {
          const shot = phase?.screenshotUrl;
          if (typeof shot === 'string' && shot.startsWith('data:image/') && shot.length > 45_000) {
            const compressed = await recompressBase64Image(shot, 720, 0.62);
            const diff = shot.length - compressed.length;
            if (diff > shot.length * 0.2) {
              recordChanged = true;
              recordSaved += diff;
              nextPhases.push({ ...phase, screenshotUrl: compressed });
              continue;
            }
          }
          nextPhases.push(phase);
        }

        if (recordChanged) {
          try {
            await updateDoc(doc(db, 'vendor_payments', docId), { phases: nextPhases });
            updated++;
            totalUpdated++;
            saved += recordSaved;
            totalBytesSaved += recordSaved;
            modifiedCollections.add('vendor_payments');
          } catch (err) {
            if (isQuotaError(err)) {
              quotaExceeded = true;
              break;
            }
          }
        }
      }
      if (i % 4 === 0 || i === docs.length - 1) {
        emit('Compressing vendor payment screenshots...', label, i + 1, Math.max(1, docs.length), 3, STAGE_COUNT);
      }
    }

    collectionStats.push({
      collection: 'vendor_payments',
      label,
      scanned: docs.length,
      updated,
      bytesSaved: saved,
    });
  }

  // 5. vendors — re-compress oversized UPI QR code images (>45 KB -> scannable 480px JPEG)
  if (!quotaExceeded) {
    const label = 'Vendors';
    emit('Scanning vendor QR images...', label, 0, 1, 4, STAGE_COUNT);
    const { docs, quotaExceeded: qe } = await loadCollectionForOptimization('vendors');
    if (qe) quotaExceeded = true;

    let updated = 0;
    let saved = 0;
    totalScanned += docs.length;

    for (let i = 0; i < docs.length; i++) {
      const vendor = docs[i];
      const docId = vendor?.docId || vendor?.id;
      const qr = vendor?.qrCodeData;
      if (docId && typeof qr === 'string' && qr.startsWith('data:image/') && qr.length > 45_000) {
        const compressed = await recompressBase64Image(qr, 480, 0.72);
        const diff = qr.length - compressed.length;
        if (diff > qr.length * 0.2) {
          try {
            await updateDoc(doc(db, 'vendors', docId), { qrCodeData: compressed });
            updated++;
            totalUpdated++;
            saved += diff;
            totalBytesSaved += diff;
            modifiedCollections.add('vendors');
          } catch (err) {
            if (isQuotaError(err)) {
              quotaExceeded = true;
              break;
            }
          }
        }
      }
      if (i % 4 === 0 || i === docs.length - 1) {
        emit('Compressing oversized vendor QR codes...', label, i + 1, Math.max(1, docs.length), 4, STAGE_COUNT);
      }
    }

    collectionStats.push({
      collection: 'vendors',
      label,
      scanned: docs.length,
      updated,
      bytesSaved: saved,
    });
  }

  // Invalidate shared server caches for all modified collections so everyone immediately gets smaller docs
  modifiedCollections.forEach((col) => {
    invalidateServerCollectionCache(col);
  });

  if (modifiedCollections.has('raw_materials') || modifiedCollections.has('inventory_history')) {
    await refreshInventoryFromFirestore().catch(() => null);
  }

  emit('Optimization complete', 'All Collections', 1, 1, STAGE_COUNT - 1, STAGE_COUNT);

  return {
    docsScanned: totalScanned,
    docsUpdated: totalUpdated,
    bytesSaved: totalBytesSaved,
    estimatedReadUnitsSavedPerLoad: Math.round(totalBytesSaved / 4096),
    quotaExceeded,
    collections: collectionStats,
  };
}
