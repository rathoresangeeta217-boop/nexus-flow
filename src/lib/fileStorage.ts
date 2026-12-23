import { set, get, del, keys } from 'idb-keyval';

export async function saveOrderFiles(orderId: string, files: { quotationFileData?: string, poFileData?: string, drawingFileData?: string, ocFileData?: string, checklistFileData?: string }) {
  const existing = (await get(`order_files_${orderId}`)) || {};
  const cleanedUpdates: any = {};
  for (const key in files) {
    if ((files as any)[key] !== undefined) {
      cleanedUpdates[key] = (files as any)[key];
    }
  }
  await set(`order_files_${orderId}`, { ...existing, ...cleanedUpdates });
}

export async function getOrderFiles(orderId: string) {
  return await get(`order_files_${orderId}`) || {};
}

export async function deleteOrderFiles(orderId: string) {
  await del(`order_files_${orderId}`);
}

export async function savePurchaseFile(purchaseId: string, fileData: string) {
  await set(`purchase_file_${purchaseId}`, fileData);
}

export async function getPurchaseFile(purchaseId: string) {
  return await get(`purchase_file_${purchaseId}`);
}

export async function deletePurchaseFile(purchaseId: string) {
  await del(`purchase_file_${purchaseId}`);
}

export async function saveProductFile(productId: string, fileData: string) {
  await set(`product_file_${productId}`, fileData);
}

export async function getProductFile(productId: string) {
  return await get(`product_file_${productId}`);
}

export async function deleteProductFile(productId: string) {
  await del(`product_file_${productId}`);
}

export async function saveProductImages(productId: string, images: string[]) {
  await set(`product_images_${productId}`, images);
}

export async function getProductImages(productId: string): Promise<string[]> {
  return (await get(`product_images_${productId}`)) || [];
}

export async function deleteProductImages(productId: string) {
  await del(`product_images_${productId}`);
}

export async function listLocalSavedProductPhotoIds(): Promise<string[]> {
  try {
    const allKeys = await keys();
    const candidateIds = new Set<string>();
    for (const rawKey of allKeys) {
      if (typeof rawKey !== 'string') continue;
      if (rawKey.startsWith('product_file_')) {
        const id = rawKey.slice('product_file_'.length).trim();
        if (id) candidateIds.add(id);
      } else if (rawKey.startsWith('product_images_')) {
        const id = rawKey.slice('product_images_'.length).trim();
        if (id) candidateIds.add(id);
      }
    }
    return Array.from(candidateIds);
  } catch {
    return [];
  }
}

export async function listLocalSavedVariantPhotoIds(): Promise<Set<string>> {
  try {
    const allKeys = await keys();
    const out = new Set<string>();
    for (const rawKey of allKeys) {
      if (typeof rawKey === 'string' && rawKey.startsWith('variant_file_')) {
        const id = rawKey.slice('variant_file_'.length).trim();
        if (id) out.add(id);
      }
    }
    return out;
  } catch {
    return new Set();
  }
}

export async function saveProduct360(productId: string, frames: string[]) {
  await set(`product_360_${productId}`, frames);
}

export async function getProduct360(productId: string): Promise<string[]> {
  return (await get(`product_360_${productId}`)) || [];
}

export async function deleteProduct360(productId: string) {
  await del(`product_360_${productId}`);
}

export interface StoredProductGlbModel {
  fileName: string;
  buffer: ArrayBuffer;
  updatedAt: string;
}

export async function saveProductGlbModel(productId: string, fileName: string, buffer: ArrayBuffer) {
  await set(`product_glb_${productId}`, {
    fileName,
    buffer,
    updatedAt: new Date().toISOString(),
  } as StoredProductGlbModel);
}

export async function getProductGlbModel(productId: string): Promise<StoredProductGlbModel | null> {
  return (await get(`product_glb_${productId}`)) || null;
}

export async function deleteProductGlbModel(productId: string) {
  await del(`product_glb_${productId}`);
}

export async function saveProductOpenStorageImage(productId: string, dataUrl: string) {
  await set(`product_open_storage_${productId}`, dataUrl);
}

export async function getProductOpenStorageImage(productId: string): Promise<string | null> {
  return (await get(`product_open_storage_${productId}`)) || null;
}


const LEGACY_SHARED_EXEC_VARIANT_RE = /^exec_(?:sz|col|ret|mat)_exec_/i;

export async function saveVariantFile(variantId: string, fileData: string) {
  if (!variantId || LEGACY_SHARED_EXEC_VARIANT_RE.test(variantId)) {
    return;
  }
  await set(`variant_file_${variantId}`, fileData);
}

export async function getVariantFile(variantId: string) {
  if (!variantId || LEGACY_SHARED_EXEC_VARIANT_RE.test(variantId)) {
    // Never read legacy non-unique shared Executive Table variant keys (they leaked images across products)
    if (variantId && LEGACY_SHARED_EXEC_VARIANT_RE.test(variantId)) {
      del(`variant_file_${variantId}`).catch(() => {});
    }
    return undefined;
  }
  return await get(`variant_file_${variantId}`);
}

export async function deleteVariantFile(variantId: string) {
  if (!variantId) return;
  await del(`variant_file_${variantId}`);
}

export async function compressDataUrl(
  dataUrl: string,
  maxWidth = 1400,
  quality = 0.88
): Promise<string> {
  if (!dataUrl || typeof dataUrl !== 'string') return dataUrl;
  if (!dataUrl.startsWith('data:image')) return dataUrl;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (res: string) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(res);
    };
    const timer = window.setTimeout(() => finish(dataUrl), 3500);
    const img = new Image();
    img.onload = () => {
      try {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        if (width > maxWidth || height > maxWidth) {
          if (width >= height) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          } else {
            width = Math.round((width * maxWidth) / height);
            height = maxWidth;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(dataUrl);
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        finish(canvas.toDataURL('image/jpeg', quality));
      } catch {
        finish(dataUrl);
      }
    };
    img.onerror = () => finish(dataUrl);
    img.src = dataUrl;
  });
}

export async function compressImageFile(file: File, maxWidth = 1600, quality = 0.92): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        if (width > maxWidth || height > maxWidth) {
          if (width >= height) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          } else {
            width = Math.round((width * maxWidth) / height);
            height = maxWidth;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(event.target?.result as string);
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => resolve(event.target?.result as string);
      img.src = event.target?.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
