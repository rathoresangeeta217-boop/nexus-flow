import { collection, addDoc, updateDoc, getDoc, getDocs, getDocsFromCache, orderBy, query, limit, serverTimestamp, doc, onSnapshot, deleteDoc, setDoc } from 'firebase/firestore';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { db, auth } from './firebase';
import { getFirebaseBearerHeaders } from './authHeaders';
import { uploadImageToCloudStorage } from './cloudMedia';
import { 
  saveProductFile, 
  getProductFile,
  deleteProductFile, 
  saveVariantFile, 
  getVariantFile,
  deleteVariantFile,
  saveProductImages,
  getProductImages,
  deleteProductImages,
  saveProduct360,
  getProduct360,
  deleteProduct360,
  listLocalSavedProductPhotoIds,
  listLocalSavedVariantPhotoIds,
  compressDataUrl
} from './fileStorage';

export interface ColorComboStop {
  name: string;
  colorCode: string;
}

export interface ProductVariant {
  id: string;
  variantType?: 'color' | 'size' | 'side_storage' | 'electric' | 'custom' | string;
  groupName?: string;
  name: string;
  size?: string;
  returnStorageSize?: string;
  color?: string;
  colorCode?: string;
  comboColors?: ColorComboStop[];
  isColorCombo?: boolean;
  sideStorage?: string;
  electricOption?: string;
  price: string | number;
  priceMode?: 'total' | 'addon';
  originalPrice?: string | number;
  imageName?: string;
  imageData?: string;
  sku?: string;
}

export const POPULAR_COLOR_COMBOS: Array<{ label: string; stops: ColorComboStop[] }> = [
  {
    label: 'Walnut + White',
    stops: [
      { name: 'Classic Walnut', colorCode: '#4E342E' },
      { name: 'Frosty White', colorCode: '#F8FAFC' },
    ],
  },
  {
    label: 'Teak + Charcoal',
    stops: [
      { name: 'Natural Teak', colorCode: '#8D6E63' },
      { name: 'Charcoal Black', colorCode: '#1E293B' },
    ],
  },
  {
    label: 'Walnut + Grey',
    stops: [
      { name: 'Classic Walnut', colorCode: '#4E342E' },
      { name: 'Gothic Grey', colorCode: '#78909C' },
    ],
  },
  {
    label: 'White + Grey',
    stops: [
      { name: 'Frosty White', colorCode: '#F8FAFC' },
      { name: 'Gothic Grey', colorCode: '#78909C' },
    ],
  },
  {
    label: 'Black + Gray',
    stops: [
      { name: 'Black', colorCode: '#18181B' },
      { name: 'Gray', colorCode: '#71717A' },
    ],
  },
  {
    label: 'Black + Blue',
    stops: [
      { name: 'Black', colorCode: '#18181B' },
      { name: 'Royal Blue', colorCode: '#2563EB' },
    ],
  },
];

export const getVariantComboColors = (
  variant?: Partial<ProductVariant> | null
): ColorComboStop[] => {
  if (!variant || !Array.isArray(variant.comboColors)) return [];
  return variant.comboColors
    .filter((c): c is ColorComboStop => Boolean(c && (c.colorCode || c.name)))
    .map((c) => ({
      name: String(c.name || '').trim() || 'Finish',
      colorCode: String(c.colorCode || '#94A3B8').trim(),
    }));
};

export const isColorComboVariant = (variant?: Partial<ProductVariant> | null): boolean => {
  if (!variant) return false;
  const stops = getVariantComboColors(variant);
  return Boolean(variant.isColorCombo && stops.length >= 1) || stops.length >= 2;
};

export const formatColorComboName = (stops: ColorComboStop[]): string =>
  stops
    .map((s) => String(s.name || '').trim())
    .filter(Boolean)
    .join(' + ');

export const getVariantSwatchStyle = (
  variant?: Partial<ProductVariant> | null,
  fallbackHex = '#CBD5E1'
): { background?: string; backgroundColor?: string } => {
  const stops = getVariantComboColors(variant);
  if (stops.length === 2) {
    return {
      background: `linear-gradient(135deg, ${stops[0].colorCode} 50%, ${stops[1].colorCode} 50%)`,
    };
  }
  if (stops.length >= 3) {
    return {
      background: `linear-gradient(135deg, ${stops[0].colorCode} 33.33%, ${stops[1].colorCode} 33.33% 66.66%, ${stops[2].colorCode} 66.66%)`,
    };
  }
  return { backgroundColor: variant?.colorCode || stops[0]?.colorCode || fallbackHex };
};

export const parsePriceNumber = (val: string | number | undefined | null): number => {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const parsed = parseFloat(val.replace(/[^0-9.]/g, ''));
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
};

export const resolveVariantPriceMode = (
  variant: ProductVariant,
  baseProductPrice: number
): 'total' | 'addon' => {
  if (variant.priceMode === 'total' || variant.priceMode === 'addon') {
    return variant.priceMode;
  }
  const vType = variant.variantType;
  if (vType === 'side_storage' || vType === 'electric' || variant.sideStorage || variant.electricOption) {
    return 'addon';
  }
  if (vType === 'size' || (variant.size && vType !== 'custom')) {
    return 'total';
  }
  if (vType === 'color' || ((variant.colorCode || variant.color) && vType !== 'custom')) {
    return 'total';
  }
  const vPrice = parsePriceNumber(variant.price);
  if (vPrice > 0 && (baseProductPrice <= 0 || vPrice >= baseProductPrice * 0.6)) {
    return 'total';
  }
  return 'addon';
};

export const EXECUTIVE_TABLE_STANDARD_SIZES = [
  '1500 x 600 x 750',
  '1800 x 750 x 750',
  '2100 x 750 x 750',
  '2400 x 900 x 750',
] as const;

export const EXECUTIVE_TABLE_RETURN_STORAGE_BY_SIZE: Record<string, string> = {
  '1500x600x750': '1500 x 450 x 650',
  '1800x750x750': '1800 x 450 x 650',
  '2100x750x750': '1800 x 450 x 650',
  '2400x900x750': '1800 x 450 x 650',
};

export const EXECUTIVE_TABLE_STANDARD_COLORS = [
  { name: 'Frosty White', colorCode: '#F8FAFC' },
  { name: 'Gray', colorCode: '#94A3B8' },
  { name: 'Teak', colorCode: '#9A6B42' },
] as const;

export const EXECUTIVE_TABLE_STANDARD_MATERIALS = [
  'PLPB',
  'MDF',
  'HDHMR',
  'PLY LAMINATE',
  'PVC',
] as const;

export const EXECUTIVE_TABLE_STANDARD_RETURN_STORAGES = [
  {
    key: '1_drawer_1_shutter_open_shelf',
    name: '1 Drawer, 1 Shutter & Open Shelf',
    imageData: '/assets/aistudio/Modern_Oak_and_Charcoal_Storage_Cabinet_a1e2a369.png',
  },
  {
    key: '2_drawer_1_shutter_open_shelf',
    name: '2 Drawer, 1 Shutter & Open Shelf',
    imageData: '/assets/aistudio/Modern_Charcoal_Credenza_with_Open_Shelving_7f6f29ff.png',
  },
  {
    key: '3_drawer_1_shutter_open_shelf',
    name: '3 Drawer, 1 Shutter & Open Shelf',
    imageData: '/assets/aistudio/Modern_Gray_and_Wood_Office_Credenza_0742926b.png',
  },
] as const;

export type ExecutiveTablePriceMatrix = Record<string, Record<string, number>>;
export type ProductPriceMatrixMap = Record<string, ExecutiveTablePriceMatrix>;

const PRODUCT_PRICE_MATRIX_STORAGE_KEY = 'srk_exec_table_prices_by_id_v1';
const PRODUCT_PRICE_MATRIX_EVENT = 'srk-product-price-matrix-updated';

export const normalizeExecutiveSizeKey = (val?: string): string =>
  String(val || '')
    .toLowerCase()
    .replace(/mm/g, '')
    .replace(/×/g, 'x')
    .replace(/[^0-9x]/g, '');

export const normalizeExecutiveMaterialKey = (val?: string): string =>
  String(val || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');

export const createEmptyExecutivePriceMatrix = (): ExecutiveTablePriceMatrix => {
  const out: ExecutiveTablePriceMatrix = {};
  for (const sizeLabel of EXECUTIVE_TABLE_STANDARD_SIZES) {
    const sKey = normalizeExecutiveSizeKey(sizeLabel);
    out[sKey] = {};
    for (const mat of EXECUTIVE_TABLE_STANDARD_MATERIALS) {
      const mKey = normalizeExecutiveMaterialKey(mat);
      out[sKey][mKey] = 0;
    }
  }
  return out;
};

export const cloneExecutivePriceMatrix = (
  source?: ExecutiveTablePriceMatrix | null
): ExecutiveTablePriceMatrix => {
  const out: ExecutiveTablePriceMatrix = {};
  for (const sizeLabel of EXECUTIVE_TABLE_STANDARD_SIZES) {
    const sKey = normalizeExecutiveSizeKey(sizeLabel);
    out[sKey] = {};
    for (const mat of EXECUTIVE_TABLE_STANDARD_MATERIALS) {
      const mKey = normalizeExecutiveMaterialKey(mat);
      const customVal = source?.[sKey]?.[mKey];
      out[sKey][mKey] =
        typeof customVal === 'number' && Number.isFinite(customVal) && customVal > 0
          ? Math.round(customVal)
          : 0;
    }
  }
  return out;
};

export const countPricedExecutiveCells = (
  matrix?: ExecutiveTablePriceMatrix | null
): number => {
  if (!matrix) return 0;
  let count = 0;
  for (const sizeLabel of EXECUTIVE_TABLE_STANDARD_SIZES) {
    const sKey = normalizeExecutiveSizeKey(sizeLabel);
    for (const mat of EXECUTIVE_TABLE_STANDARD_MATERIALS) {
      const mKey = normalizeExecutiveMaterialKey(mat);
      const val = matrix?.[sKey]?.[mKey];
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        count++;
      }
    }
  }
  return count;
};

export const getLocalProductPriceMatrixMap = (): ProductPriceMatrixMap => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(PRODUCT_PRICE_MATRIX_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const out: ProductPriceMatrixMap = {};
          for (const [docId, mat] of Object.entries(parsed)) {
            if (docId && mat && typeof mat === 'object') {
              out[docId] = cloneExecutivePriceMatrix(mat as ExecutiveTablePriceMatrix);
            }
          }
          return out;
        }
      }
    }
  } catch {}
  return {};
};

export const setLocalProductPriceMatrix = (
  docId: string,
  matrix: ExecutiveTablePriceMatrix
): ProductPriceMatrixMap => {
  const clean = cloneExecutivePriceMatrix(matrix);
  const current = getLocalProductPriceMatrixMap();
  const next: ProductPriceMatrixMap = { ...current, [docId]: clean };
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(PRODUCT_PRICE_MATRIX_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(PRODUCT_PRICE_MATRIX_EVENT, { detail: next }));
    }
  } catch {}
  return next;
};

const createSeededRng = (seedStr: string): (() => number) => {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = (h >>> 0) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const generateRandomExecutivePriceMatrix = (
  seedKey?: string
): ExecutiveTablePriceMatrix => {
  const rand = seedKey ? createSeededRng(`exec-table-price-v1:${seedKey}`) : Math.random;

  // Distinct base price per table between ₹18,500 and ₹38,500 (₹100 increments)
  const basePrice = Math.round((18500 + rand() * 20000) / 100) * 100;

  // Realistic size multipliers with slight per-table variation
  const sizeMultipliers = [
    1.0,
    1.22 + rand() * 0.1,
    1.42 + rand() * 0.14,
    1.68 + rand() * 0.2,
  ];

  // Realistic material multipliers (strictly increasing: PLPB < MDF < HDHMR < PLY LAMINATE < PVC)
  const matMultipliers = [
    1.0,
    1.12 + rand() * 0.08,
    1.26 + rand() * 0.1,
    1.44 + rand() * 0.12,
    1.6 + rand() * 0.14,
  ];

  const out: ExecutiveTablePriceMatrix = {};
  EXECUTIVE_TABLE_STANDARD_SIZES.forEach((sizeLabel, si) => {
    const sKey = normalizeExecutiveSizeKey(sizeLabel);
    out[sKey] = {};
    EXECUTIVE_TABLE_STANDARD_MATERIALS.forEach((mat, mi) => {
      const mKey = normalizeExecutiveMaterialKey(mat);
      const cellJitter = (rand() - 0.5) * 600; // ±₹300 per cell uniqueness
      const raw = basePrice * sizeMultipliers[si] * matMultipliers[mi] + cellJitter;
      out[sKey][mKey] = Math.max(1000, Math.round(raw / 100) * 100);
    });
  });

  return out;
};

export const getProductEffectivePriceMatrix = (
  product: Product | null | undefined,
  localMap?: ProductPriceMatrixMap | null
): ExecutiveTablePriceMatrix => {
  if (!product) return createEmptyExecutivePriceMatrix();
  const targetId = product.docId || product.id;
  const map = localMap ?? getLocalProductPriceMatrixMap();
  const localEntry = targetId ? map?.[targetId] : undefined;
  if (localEntry && countPricedExecutiveCells(localEntry) > 0) {
    return cloneExecutivePriceMatrix(localEntry);
  }
  if (product.sizeMaterialPrices && countPricedExecutiveCells(product.sizeMaterialPrices) > 0) {
    return cloneExecutivePriceMatrix(product.sizeMaterialPrices);
  }
  return createEmptyExecutivePriceMatrix();
};

export const computeLowestMatrixPrice = (
  matrix?: ExecutiveTablePriceMatrix | null
): number => {
  if (!matrix) return 0;
  let minPrice = Infinity;
  for (const sizeLabel of EXECUTIVE_TABLE_STANDARD_SIZES) {
    const sKey = normalizeExecutiveSizeKey(sizeLabel);
    for (const mat of EXECUTIVE_TABLE_STANDARD_MATERIALS) {
      const mKey = normalizeExecutiveMaterialKey(mat);
      const val = matrix?.[sKey]?.[mKey];
      if (typeof val === 'number' && Number.isFinite(val) && val > 0 && val < minPrice) {
        minPrice = val;
      }
    }
  }
  return Number.isFinite(minPrice) ? minPrice : 0;
};

export const saveProductSizeMaterialPrices = async (
  docId: string,
  matrix: ExecutiveTablePriceMatrix
): Promise<{ cloudSynced: boolean; matrix: ExecutiveTablePriceMatrix; lowestPrice: number }> => {
  const clean = cloneExecutivePriceMatrix(matrix);
  const lowestPrice = computeLowestMatrixPrice(clean);
  setLocalProductPriceMatrix(docId, clean);

  try {
    await updateDoc(doc(db, 'products', docId), {
      sizeMaterialPrices: clean,
      ...(lowestPrice > 0 ? { price: String(lowestPrice), salesRate: lowestPrice } : {}),
      updatedAt: new Date().toISOString(),
    });
    return { cloudSynced: true, matrix: clean, lowestPrice };
  } catch (err) {
    console.warn('Could not sync per-table price matrix to Firestore (saved locally):', err);
    return { cloudSynced: false, matrix: clean, lowestPrice };
  }
};

export const randomizeAllExecutiveTablePrices = async (
  tables: Product[]
): Promise<{ updatedMap: ProductPriceMatrixMap; cloudSyncedCount: number; totalCount: number }> => {
  const current = getLocalProductPriceMatrixMap();
  const next: ProductPriceMatrixMap = { ...current };
  const entries: { docId: string; matrix: ExecutiveTablePriceMatrix; lowestPrice: number }[] = [];

  for (const table of tables) {
    const docId = table.docId || table.id;
    if (!docId) continue;
    const matrix = generateRandomExecutivePriceMatrix();
    const lowestPrice = computeLowestMatrixPrice(matrix);
    next[docId] = matrix;
    entries.push({ docId, matrix, lowestPrice });
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(PRODUCT_PRICE_MATRIX_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(PRODUCT_PRICE_MATRIX_EVENT, { detail: next }));
    }
  } catch {}

  let cloudSyncedCount = 0;
  for (const entry of entries) {
    try {
      await updateDoc(doc(db, 'products', entry.docId), {
        sizeMaterialPrices: entry.matrix,
        ...(entry.lowestPrice > 0
          ? { price: String(entry.lowestPrice), salesRate: entry.lowestPrice }
          : {}),
        updatedAt: new Date().toISOString(),
      });
      cloudSyncedCount++;
    } catch (err) {
      console.warn('Stopping Firestore sync after quota/network error (all prices saved locally):', err);
      break;
    }
  }

  return { updatedMap: next, cloudSyncedCount, totalCount: entries.length };
};

export const subscribeToProductPriceMatrixOverrides = (
  callback: (map: ProductPriceMatrixMap) => void
) => {
  callback(getLocalProductPriceMatrixMap());

  const handleLocalEvent = (e: Event) => {
    const detail = (e as CustomEvent<ProductPriceMatrixMap>).detail;
    callback(detail || getLocalProductPriceMatrixMap());
  };
  const handleStorageEvent = (e: StorageEvent) => {
    if (e.key === PRODUCT_PRICE_MATRIX_STORAGE_KEY) {
      callback(getLocalProductPriceMatrixMap());
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener(PRODUCT_PRICE_MATRIX_EVENT, handleLocalEvent);
    window.addEventListener('storage', handleStorageEvent);
  }

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(PRODUCT_PRICE_MATRIX_EVENT, handleLocalEvent);
      window.removeEventListener('storage', handleStorageEvent);
    }
  };
};

export const resolveExecutiveTableMatrixPrice = (
  product: Product | null | undefined,
  sizeLabel?: string,
  materialLabel?: string,
  localMap?: ProductPriceMatrixMap | null
): number => {
  if (!product || !isExecutiveTableCategory(product.category || product.details?.category)) {
    return 0;
  }
  // Only apply Size × Material matrix pricing when the product actually has a selected size variant
  if (!sizeLabel || !sizeLabel.trim()) {
    return 0;
  }
  const sKey = normalizeExecutiveSizeKey(sizeLabel);
  const mKey = normalizeExecutiveMaterialKey(materialLabel || EXECUTIVE_TABLE_STANDARD_MATERIALS[0]);

  const effectiveMatrix = getProductEffectivePriceMatrix(product, localMap);
  const val = effectiveMatrix?.[sKey]?.[mKey];
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : 0;
};

export const getExecutiveTableLowestMatrixPrice = (
  product: Product | null | undefined,
  localMap?: ProductPriceMatrixMap | null
): number => {
  if (!product || !isExecutiveTableCategory(product.category || product.details?.category)) {
    return 0;
  }
  const sizeVariants = (product.variants || []).filter(
    (v) => v && (v.variantType === 'size' || Boolean(v.size))
  );
  // If no sizes are defined on this table, use its manual Base / Starting Price instead of matrix prices
  if (sizeVariants.length === 0) {
    return 0;
  }
  const effectiveMatrix = getProductEffectivePriceMatrix(product, localMap);
  const suppressedMats = new Set(
    (product.suppressedStandardVariants || [])
      .filter((k) => typeof k === 'string' && k.startsWith('material:'))
      .map((k) => normalizeExecutiveMaterialKey(k.slice('material:'.length)))
  );

  if (sizeVariants.length > 0 || suppressedMats.size > 0) {
    const activeSizeKeys = sizeVariants.length > 0
      ? new Set(sizeVariants.map((v) => normalizeExecutiveSizeKey(v.size || v.name)).filter(Boolean))
      : null;
    const filteredMatrix: ExecutiveTablePriceMatrix = {};
    for (const [sKey, matMap] of Object.entries(effectiveMatrix)) {
      if (activeSizeKeys && !activeSizeKeys.has(normalizeExecutiveSizeKey(sKey))) continue;
      const nextMatMap: Record<string, number> = {};
      for (const [mKey, price] of Object.entries(matMap || {})) {
        if (suppressedMats.has(normalizeExecutiveMaterialKey(mKey))) continue;
        nextMatMap[mKey] = price;
      }
      if (Object.keys(nextMatMap).length > 0) {
        filteredMatrix[sKey] = nextMatMap;
      }
    }
    const filteredLowest = computeLowestMatrixPrice(filteredMatrix);
    if (filteredLowest > 0) return filteredLowest;
  }
  return computeLowestMatrixPrice(effectiveMatrix);
};

export const isExecutiveTableCategory = (category?: string): boolean => {
  if (!category) return false;
  const norm = category.trim().toLowerCase().replace(/['’]/g, '');
  return norm === 'executive table' || norm === 'executive tables' || norm.includes('executive table');
};

export const isConferenceTableCategory = (category?: string): boolean => {
  if (!category) return false;
  const norm = category.trim().toLowerCase().replace(/['’]/g, '');
  return norm === 'conference table' || norm === 'conference tables' || norm.includes('conference table');
};

const normalizeSizeKey = (val?: string): string =>
  String(val || '')
    .toLowerCase()
    .replace(/mm/g, '')
    .replace(/×/g, 'x')
    .replace(/[^0-9x]/g, '');

export const getExecutiveTableReturnStorageSize = (sizeLabel?: string): string | null => {
  const key = normalizeSizeKey(sizeLabel);
  if (!key) return null;
  if (EXECUTIVE_TABLE_RETURN_STORAGE_BY_SIZE[key]) {
    return EXECUTIVE_TABLE_RETURN_STORAGE_BY_SIZE[key];
  }
  if (key.startsWith('1500x')) return '1500 x 450 x 650';
  if (key.startsWith('1800x') || key.startsWith('2100x') || key.startsWith('2400x')) {
    return '1800 x 450 x 650';
  }
  return null;
};

const normalizeColorKey = (val?: string): string =>
  String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\bgrey\b/g, 'gray');

const normalizeMaterialKey = (val?: string): string =>
  String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

const normalizeReturnStorageKey = (val?: string): string =>
  String(val || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export const computeSuppressedExecutiveStandardVariants = (
  variants: ProductVariant[] | undefined | null,
  category?: string,
  preserveSuppressed?: string[] | null
): string[] => {
  if (!isExecutiveTableCategory(category)) return [];
  const list = Array.isArray(variants) ? variants.filter(Boolean) : [];
  const suppressed: string[] = [];

  const presentColorKeys = new Set(
    list
      .filter((v) => v.variantType === 'color' || Boolean((v.color || v.colorCode) && !v.size && !v.sideStorage && !v.electricOption))
      .map((v) => normalizeColorKey(v.color || v.name))
      .filter(Boolean)
  );
  for (const col of EXECUTIVE_TABLE_STANDARD_COLORS) {
    const key = normalizeColorKey(col.name);
    if (!presentColorKeys.has(key)) {
      suppressed.push(`color:${key}`);
    }
  }

  const presentSizeKeys = new Set(
    list
      .filter((v) => v.variantType === 'size' || Boolean(v.size))
      .map((v) => normalizeSizeKey(v.size || v.name))
      .filter(Boolean)
  );
  for (const sizeLabel of EXECUTIVE_TABLE_STANDARD_SIZES) {
    const key = normalizeSizeKey(sizeLabel);
    if (!presentSizeKeys.has(key)) {
      suppressed.push(`size:${key}`);
    }
  }

  const presentReturnKeys = new Set(
    list
      .filter((v) => v.variantType === 'side_storage' || Boolean(v.sideStorage))
      .map((v) => normalizeReturnStorageKey(v.sideStorage || v.name))
      .filter(Boolean)
  );
  for (const ret of EXECUTIVE_TABLE_STANDARD_RETURN_STORAGES) {
    const key = normalizeReturnStorageKey(ret.name);
    if (!presentReturnKeys.has(key)) {
      suppressed.push(`side_storage:${key}`);
    }
  }

  if (Array.isArray(preserveSuppressed)) {
    for (const key of preserveSuppressed) {
      if (typeof key === 'string' && key.startsWith('material:') && !suppressed.includes(key)) {
        suppressed.push(key);
      }
    }
  }

  return suppressed;
};

export const ensureExecutiveTableStandardVariants = (
  existingVariants: ProductVariant[] | undefined | null,
  category?: string,
  productKey?: string,
  suppressedKeys?: string[] | null
): ProductVariant[] => {
  const base = Array.isArray(existingVariants) ? existingVariants.filter(Boolean) : [];
  if (!isExecutiveTableCategory(category)) {
    return base.filter((v) => !v?.id || !/^exec_(?:sz|col|mat|ret)_/i.test(v.id));
  }

  const suppressedSet = new Set(Array.isArray(suppressedKeys) ? suppressedKeys : []);
  const fallbackUniquePrefix = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const prefix = (productKey || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || fallbackUniquePrefix;
  const stdReturnByKey = new Map<string, (typeof EXECUTIVE_TABLE_STANDARD_RETURN_STORAGES)[number]>(
    EXECUTIVE_TABLE_STANDARD_RETURN_STORAGES.map((item) => [normalizeReturnStorageKey(item.name), item])
  );

  const isRemovedLegacyReturnStorage = (v: ProductVariant) => {
    if (v.variantType !== 'side_storage' && !v.sideStorage) return false;
    const rKey = normalizeReturnStorageKey(v.sideStorage || v.name);
    return (
      rKey === '1 drawer 1 shutter cpu return' ||
      String(v.id || '').includes('1_drawer_1_shutter_cpu_return') ||
      String(v.imageData || '').includes('WhatsApp_Image_2026-12-11_at_13.43.50_edc77180')
    );
  };

  const isExplicitlySuppressed = (v: ProductVariant) => {
    if (v.variantType === 'custom' && /material/i.test(v.groupName || '')) {
      return suppressedSet.has(`material:${normalizeMaterialKey(v.name)}`);
    }
    if (v.variantType === 'size' || Boolean(v.size)) {
      return suppressedSet.has(`size:${normalizeSizeKey(v.size || v.name)}`);
    }
    if (v.variantType === 'side_storage' || Boolean(v.sideStorage)) {
      return suppressedSet.has(`side_storage:${normalizeReturnStorageKey(v.sideStorage || v.name)}`);
    }
    if (v.variantType === 'color' || Boolean((v.color || v.colorCode) && !v.electricOption && v.variantType !== 'custom')) {
      return suppressedSet.has(`color:${normalizeColorKey(v.color || v.name)}`);
    }
    return false;
  };

  const result: ProductVariant[] = base
    .filter((v) => !isRemovedLegacyReturnStorage(v) && !isExplicitlySuppressed(v))
    .map((v) => {
      if (v.variantType === 'size' || Boolean(v.size)) {
        const mappedReturn = v.returnStorageSize || getExecutiveTableReturnStorageSize(v.size || v.name);
        return mappedReturn ? { ...v, returnStorageSize: mappedReturn } : v;
      }
      if (v.variantType === 'side_storage' || Boolean(v.sideStorage)) {
        const rKey = normalizeReturnStorageKey(v.sideStorage || v.name);
        const matchedStd = stdReturnByKey.get(rKey);
        if (matchedStd && !v.imageData) {
          return { ...v, imageData: matchedStd.imageData };
        }
      }
      return v;
    });

  // Note: Executive Table colours and sizes are entered manually — do NOT auto-inject
  // default colours (Frosty White/Gray/Teak) or default sizes (1500/1800/2100/2400).

  const existingMaterialKeys = new Set(
    result
      .filter((v) => v.variantType === 'custom' && /material/i.test(v.groupName || ''))
      .map((v) => normalizeMaterialKey(v.name))
      .filter(Boolean)
  );

  for (const mat of EXECUTIVE_TABLE_STANDARD_MATERIALS) {
    const key = normalizeMaterialKey(mat);
    if (!existingMaterialKeys.has(key) && !suppressedSet.has(`material:${key}`)) {
      const slug = key.replace(/[^a-z0-9]+/g, '_');
      result.push({
        id: `exec_mat_${prefix}_${slug}`,
        variantType: 'custom',
        groupName: 'Material',
        name: mat,
        price: '0',
        priceMode: 'addon',
      });
      existingMaterialKeys.add(key);
    }
  }

  return result;
};

export interface ProductSpecification {
  label: string;
  value: string;
}

export type TableFilterType = 'MD Table' | 'Manager Table' | '';
export type TableStyleOption = 'L-Shape' | 'Simple' | 'Metal Base';
export const TABLE_STYLE_OPTIONS: TableStyleOption[] = ['L-Shape', 'Simple', 'Metal Base'];
export type ChairFilterType = 'Executive Chair' | 'Staff Chair' | 'Visitor Chair' | '';
export const CHAIR_TYPE_OPTIONS: Array<Exclude<ChairFilterType, ''>> = [
  'Executive Chair',
  'Staff Chair',
  'Visitor Chair',
];

export interface ProductDetails {
  productName?: string;
  specification?: string;
  specifications?: ProductSpecification[];
  price?: string; // keeping for backwards compatibility, but we might use totalUnitPrice/perUnitPrice
  vendorName?: string;
  vendorId?: string;
  details?: string;
  description?: string;
  productImageName?: string;
  productImageData?: string;
  images?: string[];
  spin360Images?: string[];
  measuringMetric?: string;
  totalUnitPrice?: string;
  perUnitPrice?: string;
  category?: string;
  subCategory?: string;
  isBestSeller?: boolean;
  tableType?: TableFilterType;
  tableStyles?: TableStyleOption[];
  chairType?: ChairFilterType;
}

export interface Product {
  id: string;
  docId?: string;
  name: string;
  productName?: string;
  specification?: string;
  specifications?: ProductSpecification[];
  description?: string;
  price: string;
  salesRate?: number;
  vendorId: string;
  vendorName: string;
  details?: ProductDetails;
  category?: string;
  subCategory?: string;
  isBestSeller?: boolean;
  tableType?: TableFilterType;
  tableStyles?: TableStyleOption[];
  chairType?: ChairFilterType;
  variants?: ProductVariant[];
  suppressedStandardVariants?: string[];
  hasVariants?: boolean;
  sizeMaterialPrices?: ExecutiveTablePriceMatrix;
  productImageData?: string;
  thumbnailData?: string;
  imageHash?: string;
  mediaSyncedAt?: string;
  images?: string[];
  spin360Images?: string[];
  customizedProjectId?: string;
  customizedProjectName?: string;
  createdAt: any;
  updatedAt?: any;
}

export const resolveProductTableType = (p?: Partial<Product> | null): TableFilterType => {
  const raw = String(p?.tableType ?? (p?.details as any)?.tableType ?? '').trim().toLowerCase();
  if (raw === 'md table' || raw === 'md') return 'MD Table';
  if (raw === 'manager table' || raw === 'manager') return 'Manager Table';
  return '';
};

export const resolveProductChairType = (p?: Partial<Product> | null): ChairFilterType => {
  const raw = String(p?.chairType ?? (p?.details as any)?.chairType ?? '').trim().toLowerCase();
  if (raw === 'executive chair' || raw === 'executive') return 'Executive Chair';
  if (raw === 'staff chair' || raw === 'staff') return 'Staff Chair';
  if (raw === 'visitor chair' || raw === 'visitor') return 'Visitor Chair';
  return '';
};

export const resolveProductSubCategory = (p?: Partial<Product> | null): string => {
  const raw = String(p?.subCategory ?? (p?.details as any)?.subCategory ?? '').trim().replace(/\s+/g, ' ');
  return raw.slice(0, 80);
};

export const matchesChairTypeFilter = (
  p: Partial<Product> | null | undefined,
  targetType: Exclude<ChairFilterType, ''>
): boolean => {
  if (!p) return false;
  const explicit = resolveProductChairType(p);
  if (explicit) return explicit === targetType;

  const pName = p.name || p.productName || '';
  const pSpec = p.specification || '';
  const specText = (p.specifications || []).map((s) => `${s?.label || ''} ${s?.value || ''}`).join(' ');
  const fullText = `${pName} ${pSpec} ${p.description || ''} ${p.details?.details || ''} ${specText}`.toLowerCase();

  if (targetType === 'Executive Chair') {
    return fullText.includes('executive') || fullText.includes('boss') || fullText.includes('director') || fullText.includes('high back');
  }
  if (targetType === 'Staff Chair') {
    return fullText.includes('staff') || fullText.includes('task') || fullText.includes('workstation chair') || fullText.includes('mesh chair');
  }
  return fullText.includes('visitor') || fullText.includes('guest') || fullText.includes('cantilever');
};

export const resolveProductTableStyles = (p?: Partial<Product> | null): TableStyleOption[] => {
  const rawList =
    p?.tableStyles !== undefined
      ? p.tableStyles
      : (p?.details as any)?.tableStyles;
  if (!Array.isArray(rawList)) return [];
  const normalized = new Set<TableStyleOption>();
  rawList.forEach((item) => {
    const val = String(item || '').trim().toLowerCase();
    if (val === 'l-shape' || val === 'l shape') {
      normalized.delete('Simple');
      normalized.add('L-Shape');
    } else if (val === 'simple') {
      normalized.delete('L-Shape');
      normalized.add('Simple');
    } else if (val === 'metal base') {
      normalized.add('Metal Base');
    }
  });
  return Array.from(normalized);
};

export const toggleExclusiveTableStyle = (
  current: TableStyleOption[],
  styleOption: TableStyleOption
): TableStyleOption[] => {
  const exists = current.includes(styleOption);
  if (exists) {
    return current.filter((s) => s !== styleOption);
  }
  if (styleOption === 'L-Shape') {
    return [...current.filter((s) => s !== 'Simple'), 'L-Shape'];
  }
  if (styleOption === 'Simple') {
    return [...current.filter((s) => s !== 'L-Shape'), 'Simple'];
  }
  return [...current, styleOption];
};

export const matchesTableTypeFilter = (
  p: Partial<Product> | null | undefined,
  targetType: 'MD Table' | 'Manager Table'
): boolean => {
  if (!p) return false;
  const explicit = resolveProductTableType(p);
  if (explicit) return explicit === targetType;

  const pName = p.name || p.productName || '';
  const pSpec = p.specification || '';
  const specText = (p.specifications || []).map((s) => `${s?.label || ''} ${s?.value || ''}`).join(' ');
  const fullText = `${pName} ${pSpec} ${p.description || ''} ${p.details?.details || ''} ${specText}`.toLowerCase();

  if (targetType === 'MD Table') {
    return /\bmd\b/.test(fullText) || fullText.includes('md table') || fullText.includes('director') || fullText.includes('managing');
  }
  return fullText.includes('manager') || /\bmgr\b/.test(fullText);
};

export const matchesTableStyleFilter = (
  p: Partial<Product> | null | undefined,
  targetStyle: TableStyleOption
): boolean => {
  if (!p) return false;
  const explicitStyles = resolveProductTableStyles(p);
  if (explicitStyles.length > 0) {
    return explicitStyles.includes(targetStyle);
  }

  const pName = p.name || p.productName || '';
  const pSpec = p.specification || '';
  const specText = (p.specifications || []).map((s) => `${s?.label || ''} ${s?.value || ''}`).join(' ');
  const fullText = `${pName} ${pSpec} ${p.description || ''} ${p.details?.details || ''} ${specText}`.toLowerCase();

  const isLShape = /\bl[\s-]*shape\b/i.test(fullText);
  if (targetStyle === 'L-Shape') {
    return isLShape;
  }
  if (targetStyle === 'Metal Base') {
    return /\bmetal[\s-]*base\b/i.test(fullText);
  }
  return /\bsimple\b/i.test(fullText) && !isLShape;
};

const getProductsCollection = () => collection(db, 'products');

export interface LoadedProductMedia {
  primaryImage?: string;
  images: string[];
  spin360Images: string[];
  variantImages: Record<string, string>;
}

const productMediaCache = new Map<string, LoadedProductMedia>();
const productMediaInflight = new Map<string, Promise<LoadedProductMedia>>();
const syncedProductMediaIds = new Set<string>();
let latestProductsCache: Product[] = [];

const mapProductDocSnap = (docSnap: { id: string; data: () => any }): Product => {
  const data = docSnap.data() || {};
  const resolvedName = data.name || data.productName || 'Untitled Product';
  const resolvedCategory = data.category || data.details?.category || '';
  const resolvedDescription = data.description || data.details?.details || data.details?.description || '';
  const baseImages = Array.isArray(data.images) ? [...data.images] : [];
  const baseSpin360 = Array.isArray(data.spin360Images) ? [...data.spin360Images] : [];
  const primaryImg = data.productImageData || data.thumbnailData || baseImages[0] || undefined;
  const images = baseImages.length === 0 && primaryImg ? [primaryImg] : baseImages;
  const cachedMedia = productMediaCache.get(docSnap.id);
  const rawVariants = (data.variants || []).map((v: any) => {
    if (v && v.id && !v.imageData && cachedMedia?.variantImages?.[v.id]) {
      return { ...v, imageData: cachedMedia.variantImages[v.id] };
    }
    return v;
  });
  const variants = ensureExecutiveTableStandardVariants(
    rawVariants,
    resolvedCategory,
    docSnap.id,
    Array.isArray(data.suppressedStandardVariants) ? data.suppressedStandardVariants : undefined
  );

  return {
    ...data,
    id: data.id || docSnap.id,
    docId: docSnap.id,
    name: resolvedName,
    category: resolvedCategory,
    description: resolvedDescription,
    price: data.price || data.details?.price || data.totalUnitPrice || '0',
    vendorId: data.vendorId || '',
    vendorName: data.vendorName || '',
    createdAt: data.createdAt || null,
    productImageData: primaryImg,
    variants,
    hasVariants: Boolean(variants && variants.length > 0),
    images,
    spin360Images: baseSpin360,
    isBestSeller: Boolean(data.isBestSeller !== undefined ? data.isBestSeller : data.details?.isBestSeller),
    tableType: (data.tableType !== undefined ? data.tableType : (data.details?.tableType || '')) as TableFilterType,
    tableStyles: resolveProductTableStyles(data),
    chairType: resolveProductChairType(data),
    subCategory: resolveProductSubCategory(data),
  } as Product;
};

export const sortBestSellersFirst = <T extends { isBestSeller?: boolean; details?: { isBestSeller?: boolean } }>(
  list: T[]
): T[] => {
  if (!Array.isArray(list) || list.length <= 1) return list;
  return [...list].sort((a, b) => {
    const aBest = Boolean(a?.isBestSeller !== undefined ? a.isBestSeller : a?.details?.isBestSeller);
    const bBest = Boolean(b?.isBestSeller !== undefined ? b.isBestSeller : b?.details?.isBestSeller);
    return Number(bBest) - Number(aBest);
  });
};

export const isLikelyValidImageSrc = (src?: string | null): boolean => {
  if (!src || typeof src !== 'string') return false;
  const trimmed = src.trim();
  if (!trimmed) return false;
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/') || trimmed.startsWith('blob:')) {
    return true;
  }
  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(trimmed)) {
    // Reject base64 data URLs corrupted by legacy 350,000-character truncation
    if (trimmed.length >= 349_900 && trimmed.length <= 350_010) {
      return false;
    }
    return trimmed.length > 48;
  }
  return false;
};

let inflightCatalogSnapshot: Promise<Product[]> | null = null;

export const getCatalogProductsSnapshot = async (): Promise<Product[]> => {
  if (latestProductsCache.length > 0) {
    return latestProductsCache;
  }
  if (inflightCatalogSnapshot) {
    return inflightCatalogSnapshot;
  }

  inflightCatalogSnapshot = (async (): Promise<Product[]> => {
    // 1. Try IndexedDB local catalog cache first (instant & 0 Firestore reads)
    try {
      const idbCached = await idbGet<Product[]>(PRODUCTS_IDB_CACHE_KEY);
      if (Array.isArray(idbCached) && idbCached.length > 0) {
        const normalized = idbCached.map((p) => ({
          ...p,
          variants: ensureExecutiveTableStandardVariants(
            p.variants,
            p.category || p.details?.category,
            p.docId || p.id,
            p.suppressedStandardVariants
          ),
        }));
        latestProductsCache = normalized;
        return normalized;
      }
    } catch {}

    // 2. Try CDN-cached /api/catalog endpoint (works on mobile & Vercel with 0 per-user Firestore reads)
    try {
      const resp = await fetch('/api/catalog', { method: 'GET' });
      if (resp.ok) {
        const json = (await resp.json()) as { products?: any[] };
        if (Array.isArray(json?.products) && json.products.length > 0) {
          const mapped = json.products.map((raw) =>
            mapProductDocSnap({ id: raw.docId || raw.id, data: () => raw })
          );
          latestProductsCache = mapped;
          idbSet(PRODUCTS_IDB_CACHE_KEY, mapped).catch(() => {});
          return mapped;
        }
      }
    } catch {}

    // 3. Fallback to direct Firestore read
    try {
      const snap = await getDocs(query(getProductsCollection(), limit(500)));
      const mapped = snap.docs.map((d) => mapProductDocSnap(d));
      if (mapped.length > 0) {
        latestProductsCache = mapped;
        idbSet(PRODUCTS_IDB_CACHE_KEY, mapped).catch(() => {});
      }
      return mapped;
    } catch {
      return [];
    }
  })().finally(() => {
    inflightCatalogSnapshot = null;
  });

  return inflightCatalogSnapshot;
};

export const fetchProductById = async (productId: string): Promise<Product | null> => {
  const cleanId = String(productId || '').trim();
  if (!cleanId) return null;
  const cached = latestProductsCache.find(
    (p) => p && (p.docId === cleanId || p.id === cleanId)
  );
  if (cached) return cached;
  try {
    const snap = await getDoc(doc(db, 'products', cleanId));
    if (snap.exists()) return mapProductDocSnap(snap);
  } catch {
    // fall through to cached/CDN catalog snapshot
  }
  const allProducts = await getCatalogProductsSnapshot();
  const cleanUpper = cleanId.toUpperCase();
  const rtsMatch = cleanUpper.match(/^SRK-RTS-([A-Z0-9]{4,})(?:-U\d+)?$/);
  const rtsSuffix = rtsMatch ? rtsMatch[1] : '';
  return (
    allProducts.find((p) => {
      if (!p) return false;
      const pid = p.docId || p.id || '';
      if (pid === cleanId || p.id === cleanId) return true;
      if (rtsSuffix) {
        const cleaned = pid.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
        const tail = cleaned.slice(-6).padStart(6, '0');
        return tail === rtsSuffix || cleaned.endsWith(rtsSuffix);
      }
      return false;
    }) || null
  );
};

async function ensureFirestoreSafeDataUrl(
  dataUrl: string,
  maxWidth = 1080,
  quality = 0.82
): Promise<string | undefined> {
  if (!dataUrl || typeof dataUrl !== 'string') return undefined;
  let current = dataUrl;
  if (!current.startsWith('data:image')) {
    return current.length <= 2000 ? current : undefined;
  }
  if (current.length > 220_000) {
    current = await compressDataUrl(current, maxWidth, quality);
  }
  if (current.length > 260_000) {
    current = await compressDataUrl(current, Math.min(920, maxWidth), 0.74);
  }
  if (current.length > 340_000) {
    current = await compressDataUrl(current, 780, 0.66);
  }
  if (current.length > 480_000) {
    current = await compressDataUrl(current, 640, 0.58);
  }
  if (current.length > 620_000) {
    current = await compressDataUrl(current, 520, 0.5);
  }
  return current.length <= 680_000 ? current : undefined;
}

async function buildCompactThumbnail(source?: string, productId?: string): Promise<string | undefined> {
  if (!source || typeof source !== 'string') return undefined;
  if (!source.startsWith('data:image')) {
    return source.length <= 2000 ? source : undefined;
  }
  let thumb = await compressDataUrl(source, 320, 0.68);
  if (thumb.length > 28_000) {
    thumb = await compressDataUrl(thumb, 260, 0.58);
  }
  if (thumb.length > 36_000) {
    thumb = await compressDataUrl(thumb, 220, 0.5);
  }
  if (thumb.length > 55_000) {
    thumb = await compressDataUrl(thumb, 180, 0.44);
  }
  if (productId) {
    const cloudUrl = await uploadImageToCloudStorage(`products/${productId}/thumb_${Date.now()}.jpg`, thumb);
    if (cloudUrl) return cloudUrl;
  }
  return thumb.length <= 95_000 ? thumb : undefined;
}

interface CloudSyncResult {
  synced: boolean;
  quotaExceeded: boolean;
  timedOut: boolean;
  error?: any;
}

async function syncProductMediaToFirestore(
  productId: string,
  payload: {
    primaryImage?: string;
    images?: string[];
    spin360Images?: string[];
    variants?: ProductVariant[];
    clearAllImages?: boolean;
  }
): Promise<CloudSyncResult> {
  if (!productId) {
    return { synced: true, quotaExceeded: false, timedOut: false };
  }
  const mediaCol = collection(db, 'products', productId, 'media');
  const nowIso = new Date().toISOString();
  const stamp = Date.now();
  const writes: Promise<void>[] = [];

  if (payload.clearAllImages) {
    writes.push(
      setDoc(doc(mediaCol, 'primary'), {
        kind: 'primary',
        dataUrl: '',
        galleryCount: 0,
        updatedAt: nowIso
      })
    );
    writes.push(
      setDoc(doc(mediaCol, 'gallery_0'), {
        kind: 'gallery',
        index: 0,
        sameAsPrimary: true,
        dataUrl: '',
        updatedAt: nowIso
      })
    );
  } else {
    const firstNonStorageVariantImg = (payload.variants || []).find(
      v => v?.imageData && v.variantType !== 'side_storage'
    )?.imageData;
    const firstVariantImg = firstNonStorageVariantImg || (payload.variants || []).find(v => v?.imageData)?.imageData;
    const gallery = Array.from(new Set((payload.images || []).filter(Boolean))).slice(0, 40);
    const primaryCandidate = payload.primaryImage || gallery[0] || firstVariantImg;

    let storedPrimaryUrl: string | undefined;
    if (primaryCandidate) {
      const safePrimary = await ensureFirestoreSafeDataUrl(primaryCandidate, 1080, 0.82);
      if (safePrimary) {
        const storedPrimary =
          (await uploadImageToCloudStorage(`products/${productId}/primary_${stamp}.jpg`, safePrimary)) ||
          safePrimary;
        storedPrimaryUrl = storedPrimary;
        writes.push(
          setDoc(doc(mediaCol, 'primary'), {
            kind: 'primary',
            dataUrl: storedPrimary,
            galleryCount: gallery.length > 0 ? gallery.length : 1,
            updatedAt: nowIso
          })
        );
      }
    }

    for (let idx = 0; idx < gallery.length; idx++) {
      // Avoid double-writing the exact same primary image payload into gallery_0 (saves 50% Firestore write units),
      // while writing a tiny marker to overwrite any stale legacy gallery_0 blob.
      if (idx === 0 && storedPrimaryUrl && gallery[idx] === primaryCandidate) {
        writes.push(
          setDoc(doc(mediaCol, 'gallery_0'), {
            kind: 'gallery',
            index: 0,
            sameAsPrimary: true,
            dataUrl: '',
            updatedAt: nowIso
          })
        );
        continue;
      }

      const safeImg = await ensureFirestoreSafeDataUrl(gallery[idx], 1080, 0.8);
      if (!safeImg) continue;
      const storedImg =
        (await uploadImageToCloudStorage(`products/${productId}/gallery_${idx}_${stamp}.jpg`, safeImg)) ||
        safeImg;
      if (storedImg) {
        writes.push(
          setDoc(doc(mediaCol, `gallery_${idx}`), {
            kind: 'gallery',
            index: idx,
            dataUrl: storedImg,
            updatedAt: nowIso
          })
        );
      }
    }

    for (const v of payload.variants || []) {
      if (!v?.id) continue;
      const isLegacySharedKey = /^exec_(?:sz|col|ret|mat)_exec_/i.test(v.id);
      if (v.imageData && !isLegacySharedKey) {
        const isStaticLocalAsset = typeof v.imageData === 'string' && v.imageData.startsWith('/assets/');
        if (isStaticLocalAsset) {
          continue;
        }
        const safeVarImg = await ensureFirestoreSafeDataUrl(v.imageData, 960, 0.78);
        if (safeVarImg) {
          const cleanVid = String(v.id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'var';
          const storedVar =
            (await uploadImageToCloudStorage(`products/${productId}/variant_${cleanVid}_${stamp}.jpg`, safeVarImg)) ||
            safeVarImg;
          writes.push(
            setDoc(doc(mediaCol, `variant_${v.id}`), {
              kind: 'variant',
              variantId: v.id,
              dataUrl: storedVar,
              updatedAt: nowIso
            })
          );
        }
      } else {
        // Variant image was explicitly cleared/deleted — remove stale variant media doc & IndexedDB entry
        deleteVariantFile(v.id).catch(() => {});
        writes.push(
          deleteDoc(doc(mediaCol, `variant_${v.id}`)).catch(() => {
            return setDoc(doc(mediaCol, `variant_${v.id}`), {
              kind: 'variant',
              variantId: v.id,
              dataUrl: '',
              updatedAt: nowIso
            });
          })
        );
      }
    }

    const spin = Array.from(new Set((payload.spin360Images || []).filter(Boolean))).slice(0, 24);
    for (let idx = 0; idx < spin.length; idx++) {
      const safeSpin = await ensureFirestoreSafeDataUrl(spin[idx], 720, 0.7);
      if (safeSpin) {
        const storedSpin =
          (await uploadImageToCloudStorage(`products/${productId}/spin_${idx}_${stamp}.jpg`, safeSpin)) ||
          safeSpin;
        writes.push(
          setDoc(doc(mediaCol, `spin_${idx}`), {
            kind: 'spin360',
            index: idx,
            dataUrl: storedSpin,
            updatedAt: nowIso
          })
        );
      }
    }
  }

  let syncResult: CloudSyncResult = { synced: true, quotaExceeded: false, timedOut: false };

  if (writes.length > 0) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const settled = await Promise.race([
        Promise.allSettled(writes),
        new Promise<'timeout'>((resolve) => {
          timer = setTimeout(() => resolve('timeout'), 20000);
        }),
      ]);
      if (settled === 'timeout') {
        console.warn(`Product media subcollection writes timed out waiting for cloud ack (${productId})`);
        syncResult = {
          synced: false,
          quotaExceeded: false,
          timedOut: true,
          error: new Error('Cloud media sync timed out'),
        };
      } else {
        const failedWrites = settled.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
        if (failedWrites.length > 0) {
          const firstReason = failedWrites[0].reason;
          const quotaHit = failedWrites.some((f) => isQuotaError(f.reason));
          console.warn(`Product media docs failed to write (${failedWrites.length}):`, firstReason);
          syncResult = {
            synced: false,
            quotaExceeded: quotaHit,
            timedOut: false,
            error: firstReason,
          };
        }
      }
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  // Update cached memory map immediately, preserving unpassed sections on partial updates
  const existingCached = productMediaCache.get(productId);
  if (payload.clearAllImages) {
    productMediaCache.set(productId, {
      primaryImage: undefined,
      images: [],
      spin360Images: existingCached?.spin360Images || [],
      variantImages: existingCached?.variantImages || {},
    });
  } else {
    const gallery = Array.from(new Set((payload.images || []).filter(Boolean))).slice(0, 40);
    const spin = Array.from(new Set((payload.spin360Images || []).filter(Boolean))).slice(0, 24);
    const primaryCandidate = payload.primaryImage || gallery[0] || existingCached?.primaryImage;
    const variantMap: Record<string, string> =
      payload.variants !== undefined ? {} : { ...(existingCached?.variantImages || {}) };
    for (const v of payload.variants || []) {
      if (v?.id && v.imageData && !/^exec_(?:sz|col|ret|mat)_exec_/i.test(v.id)) {
        variantMap[v.id] = v.imageData;
      }
    }
    const mergedGallery = gallery.length > 0 ? gallery : (primaryCandidate ? [primaryCandidate] : (existingCached?.images || []));
    productMediaCache.set(productId, {
      primaryImage: primaryCandidate,
      images: mergedGallery,
      spin360Images: spin.length > 0 ? spin : (existingCached?.spin360Images || []),
      variantImages: variantMap
    });
  }

  return syncResult;
}

export async function saveProductSpin360Frames(
  productId: string,
  frames: string[],
  syncToCloud = true
): Promise<CloudSyncResult> {
  const cleanFrames = (frames || []).filter(Boolean).slice(0, 24);
  if (!productId || cleanFrames.length === 0) {
    return { synced: false, quotaExceeded: false, timedOut: false };
  }
  try {
    await saveProduct360(productId, cleanFrames);
  } catch (e) {
    console.warn('Could not save 360° frames to local IndexedDB:', e);
  }

  const existingCached = productMediaCache.get(productId);
  productMediaCache.set(productId, {
    primaryImage: existingCached?.primaryImage,
    images: existingCached?.images || [],
    spin360Images: cleanFrames,
    variantImages: existingCached?.variantImages || {},
  });

  if (!syncToCloud) {
    return { synced: false, quotaExceeded: false, timedOut: false };
  }

  const res = await syncProductMediaToFirestore(productId, {
    spin360Images: cleanFrames,
  });
  if (res.synced) {
    notifyServerCatalogInvalidated(productId);
  }
  return res;
}

export async function loadProductMediaFromFirestore(
  productId?: string,
  forceRefresh = false
): Promise<LoadedProductMedia> {
  const empty: LoadedProductMedia = { images: [], spin360Images: [], variantImages: {} };
  if (!productId) return empty;
  if (!forceRefresh && productMediaCache.has(productId)) {
    return productMediaCache.get(productId)!;
  }
  if (!forceRefresh && productMediaInflight.has(productId)) {
    return productMediaInflight.get(productId)!;
  }

  const task = (async (): Promise<LoadedProductMedia> => {
    const warmLocalAndReturn = (rawResult: LoadedProductMedia): LoadedProductMedia => {
      const cleanedVariantImages: Record<string, string> = {};
      for (const [vid, dataUrl] of Object.entries(rawResult.variantImages || {})) {
        if (vid && dataUrl && !/^exec_(?:sz|col|ret|mat)_exec_/i.test(vid)) {
          cleanedVariantImages[vid] = dataUrl;
        }
      }
      const result: LoadedProductMedia = {
        ...rawResult,
        variantImages: cleanedVariantImages,
      };
      if (!isProductPendingCloudSync(productId)) {
        if (result.primaryImage) {
          saveProductFile(productId, result.primaryImage).catch(() => {});
        }
        if (result.images.length > 0) {
          saveProductImages(productId, result.images).catch(() => {});
        }
        if (result.spin360Images.length > 0) {
          saveProduct360(productId, result.spin360Images).catch(() => {});
        }
        for (const [vid, dataUrl] of Object.entries(result.variantImages)) {
          saveVariantFile(vid, dataUrl).catch(() => {});
        }
      }
      if (
        result.primaryImage ||
        result.images.length > 0 ||
        result.spin360Images.length > 0 ||
        Object.keys(result.variantImages).length > 0
      ) {
        if (productMediaCache.size >= 20) {
          const oldestKey = productMediaCache.keys().next().value;
          if (oldestKey) productMediaCache.delete(oldestKey);
        }
        productMediaCache.set(productId, result);
      }
      return result;
    };

    const loadLocalIdbFallback = async (): Promise<LoadedProductMedia> => {
      try {
        const [localPrimary, localGallery, localSpin] = await Promise.all([
          getProductFile(productId).catch(() => undefined),
          getProductImages(productId).catch(() => [] as string[]),
          getProduct360(productId).catch(() => [] as string[]),
        ]);
        const validGallery = (Array.isArray(localGallery) ? localGallery : []).filter(isLikelyValidImageSrc);
        const validPrimary = isLikelyValidImageSrc(localPrimary) ? localPrimary : validGallery[0];
        if (validPrimary || validGallery.length > 0 || (Array.isArray(localSpin) && localSpin.length > 0)) {
          const images = validGallery.length > 0
            ? (validPrimary && !validGallery.includes(validPrimary) ? [validPrimary, ...validGallery] : validGallery)
            : (validPrimary ? [validPrimary] : []);
          return {
            primaryImage: validPrimary,
            images,
            spin360Images: Array.isArray(localSpin) ? localSpin : [],
            variantImages: {},
          };
        }
      } catch {}
      return empty;
    };

    // If this product has unsynced local photo changes waiting for Firestore quota/network recovery,
    // serve the local IndexedDB photos first so older cloud images don't overwrite them.
    if (isProductPendingCloudSync(productId)) {
      const localPending = await loadLocalIdbFallback();
      if (localPending.primaryImage || localPending.images.length > 0) {
        productMediaCache.set(productId, localPending);
        return localPending;
      }
    }

    try {
      // 1. Prefer versioned CDN-cached /api/product-media endpoint for reads (avoids per-visitor Firestore reads)
      if (/^[a-zA-Z0-9_-]{1,128}$/.test(productId)) {
        try {
          const cachedProd = latestProductsCache.find((p) => (p.docId || p.id) === productId);
          const versionToken = String(cachedProd?.mediaSyncedAt || cachedProd?.updatedAt || '').trim();
          const params = new URLSearchParams({ id: productId });
          if (versionToken) params.set('v', versionToken);
          if (forceRefresh) params.set('force', '1');
          const resp = await fetch(`/api/product-media?${params.toString()}`, {
            method: 'GET',
          });
          const respCt = resp.headers.get('content-type') || '';
          if (resp.ok && respCt.includes('application/json')) {
            const json = (await resp.json()) as { media?: LoadedProductMedia };
            if (json?.media) {
              const vImgs =
                json.media.variantImages && typeof json.media.variantImages === 'object'
                  ? json.media.variantImages
                  : {};
              const imgs = Array.isArray(json.media.images)
                ? json.media.images.filter(isLikelyValidImageSrc)
                : [];
              const firstVar = Object.values(vImgs).find((u) => isLikelyValidImageSrc(u));
              const resolvedPrimary = isLikelyValidImageSrc(json.media.primaryImage)
                ? json.media.primaryImage
                : imgs[0] || firstVar;
              const combinedImages = resolvedPrimary && !imgs.includes(resolvedPrimary)
                ? [resolvedPrimary, ...imgs]
                : (imgs.length > 0 ? imgs : (resolvedPrimary ? [resolvedPrimary] : []));
              const resolvedResult: LoadedProductMedia = {
                primaryImage: resolvedPrimary,
                images: combinedImages,
                spin360Images: Array.isArray(json.media.spin360Images) ? json.media.spin360Images : [],
                variantImages: vImgs,
              };
              if (
                resolvedResult.primaryImage ||
                resolvedResult.images.length > 0 ||
                resolvedResult.spin360Images.length > 0 ||
                Object.keys(resolvedResult.variantImages).length > 0
              ) {
                return warmLocalAndReturn(resolvedResult);
              }
            }
          }
          if (resp.status === 429) {
            return await loadLocalIdbFallback();
          }
        } catch {
          // Fall through to direct Firestore read
        }
      }

      // 2. Fallback to direct Firestore subcollection read
      const snap = await getDocs(collection(db, 'products', productId, 'media'));
      let primaryImage: string | undefined;
      let galleryCountLimit: number | null = null;
      const galleryEntries: { index: number; dataUrl: string }[] = [];
      const spinEntries: { index: number; dataUrl: string }[] = [];
      const variantImages: Record<string, string> = {};

      snap.forEach((d) => {
        const data = d.data() as any;
        if (data?.kind === 'primary' || d.id === 'primary') {
          if (typeof data?.galleryCount === 'number' && Number.isFinite(data.galleryCount)) {
            galleryCountLimit = data.galleryCount;
          }
          if (data?.dataUrl && isLikelyValidImageSrc(data.dataUrl)) {
            primaryImage = data.dataUrl;
          }
          return;
        }
        if (!data?.dataUrl || !isLikelyValidImageSrc(data.dataUrl)) return;
        if (data.kind === 'gallery' || d.id.startsWith('gallery_')) {
          const idx = typeof data.index === 'number' ? data.index : parseInt(d.id.replace('gallery_', ''), 10) || 0;
          galleryEntries.push({ index: idx, dataUrl: data.dataUrl });
        } else if (data.kind === 'variant' || d.id.startsWith('variant_')) {
          const vid = data.variantId || d.id.replace('variant_', '');
          if (vid) {
            variantImages[vid] = data.dataUrl;
          }
        } else if (data.kind === 'spin360' || d.id.startsWith('spin_')) {
          const idx = typeof data.index === 'number' ? data.index : parseInt(d.id.replace('spin_', ''), 10) || 0;
          spinEntries.push({ index: idx, dataUrl: data.dataUrl });
        }
      });

      galleryEntries.sort((a, b) => a.index - b.index);
      spinEntries.sort((a, b) => a.index - b.index);
      const boundedGallery =
        galleryCountLimit !== null
          ? galleryEntries.filter((g) => g.index < galleryCountLimit!)
          : galleryEntries;
      const images = boundedGallery.map(g => g.dataUrl);
      if (primaryImage && !images.includes(primaryImage)) {
        images.unshift(primaryImage);
      }
      const spin360Images = spinEntries.map(s => s.dataUrl);

      if (!primaryImage) {
        primaryImage = images[0] || Object.values(variantImages)[0];
      }

      if (primaryImage || images.length > 0 || spin360Images.length > 0 || Object.keys(variantImages).length > 0) {
        return warmLocalAndReturn({
          primaryImage,
          images: images.length > 0 ? images : (primaryImage ? [primaryImage] : []),
          spin360Images,
          variantImages
        });
      }

      return await loadLocalIdbFallback();
    } catch (err) {
      console.warn('Could not load product media from Firestore:', err);
      return await loadLocalIdbFallback();
    } finally {
      productMediaInflight.delete(productId);
    }
  })();

  productMediaInflight.set(productId, task);
  return task;
}

export const normalizeCategory = (cat?: string): string => {
  if (!cat) return '';
  return cat.trim().toLowerCase().replace(/['’]/g, '');
};

export const deduplicateCategories = (catList: (string | undefined | null)[]): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const cat of catList) {
    if (!cat) continue;
    const trimmed = cat.trim();
    const norm = normalizeCategory(trimmed);
    if (!seen.has(norm)) {
      seen.add(norm);
      result.push(trimmed);
    }
  }
  return result;
};

export const isCategoryMatch = (productCategory?: string, targetCategory?: string): boolean => {
  if (!targetCategory || targetCategory === 'All') return true;
  if (!productCategory) return false;
  if (productCategory === targetCategory) return true;
  
  const normProduct = normalizeCategory(productCategory);
  const normTarget = normalizeCategory(targetCategory);
  
  if (normProduct === normTarget) return true;

  // Workstation flexible matching: workstation, workstations, workstation's
  if (normTarget.includes('workstation') && normProduct.includes('workstation')) return true;

  // Reception flexible matching: reception, receptions, reception table, reception's
  if (normTarget.includes('reception') && normProduct.includes('reception')) return true;

  // Seating flexible matching: seating, sitting, seating series, sitting series
  if ((normTarget.includes('seating') || normTarget.includes('sitting')) && 
      (normProduct.includes('seating') || normProduct.includes('sitting'))) return true;

  // Ready to Ship flexible matching
  const compactTarget = normTarget.replace(/[^a-z0-9]/g, '');
  const compactProduct = normProduct.replace(/[^a-z0-9]/g, '');
  if (compactTarget === 'readytoship' && compactProduct === 'readytoship') return true;

  // Domestic Almirah flexible matching (Almirah / Almera)
  if (
    (normTarget.includes('domestic almirah') || normTarget.includes('domestic almera')) &&
    (normProduct.includes('domestic almirah') || normProduct.includes('domestic almera'))
  ) {
    return true;
  }

  return false;
};

const removeUndefined = (obj: any): any => {
  if (Array.isArray(obj)) {
    return obj.map(removeUndefined);
  }
  if (obj !== null && typeof obj === 'object') {
    const newObj: any = {};
    for (const key in obj) {
      if (obj[key] !== undefined) {
        newObj[key] = removeUndefined(obj[key]);
      }
    }
    return newObj;
  }
  return obj;
};

export interface ProductPrivateMeta {
  productId: string;
  vendorId?: string;
  vendorName?: string;
  costPrice?: number;
  buyingPrice?: number;
  purchasePrice?: number;
  createdBy?: string;
  updatedBy?: string;
  updatedAt?: any;
}

const PRIVATE_PRODUCT_FIELDS = [
  'vendorId',
  'vendorName',
  'costPrice',
  'buyingPrice',
  'purchasePrice',
  'createdBy',
  'updatedBy',
] as const;

function extractPrivateProductMeta(raw: Record<string, any>): Omit<ProductPrivateMeta, 'productId'> {
  const details = raw?.details && typeof raw.details === 'object' ? raw.details : {};
  const meta: Record<string, any> = {};
  for (const key of PRIVATE_PRODUCT_FIELDS) {
    const val = raw?.[key] !== undefined ? raw[key] : details?.[key];
    if (val !== undefined && val !== '') {
      meta[key] = val;
    }
  }
  return meta;
}

function stripPrivateProductFields<T extends Record<string, any>>(obj: T): T {
  const copy: Record<string, any> = { ...obj };
  for (const key of PRIVATE_PRODUCT_FIELDS) {
    delete copy[key];
  }
  if (copy.details && typeof copy.details === 'object') {
    const cleanDetails: Record<string, any> = { ...copy.details };
    for (const key of PRIVATE_PRODUCT_FIELDS) {
      delete cleanDetails[key];
    }
    copy.details = cleanDetails;
  }
  return copy as T;
}

export const saveProductPrivateMeta = async (
  productId: string,
  meta: Omit<ProductPrivateMeta, 'productId'>
): Promise<void> => {
  if (!productId || !meta || Object.keys(meta).length === 0) return;
  try {
    await setDoc(
      doc(db, 'product_private_meta', productId),
      {
        ...meta,
        productId,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn(`[Products] Could not save product_private_meta/${productId}:`, err);
  }
};

export const getProductPrivateMeta = async (
  productId: string
): Promise<ProductPrivateMeta | null> => {
  if (!productId) return null;
  try {
    const snap = await getDoc(doc(db, 'product_private_meta', productId));
    return snap.exists() ? ({ productId, ...(snap.data() as any) } as ProductPrivateMeta) : null;
  } catch {
    return null;
  }
};

export const saveProduct = async (productData: Partial<Product> & { productName?: string, productImageData?: string }) => {
  const finalData = removeUndefined(productData);
  const privateMeta = extractPrivateProductMeta(finalData);
  const resolvedName = finalData.name || finalData.productName || 'Untitled Product';
  const resolvedCategory = finalData.category || finalData.details?.category || '';
  const resolvedDescription = finalData.description || finalData.details?.details || finalData.details?.description || '';

  const effectiveSuppressed = Array.isArray(finalData.suppressedStandardVariants)
    ? finalData.suppressedStandardVariants
    : Array.isArray(finalData.variants) && finalData.variants.length > 0 && isExecutiveTableCategory(resolvedCategory)
    ? computeSuppressedExecutiveStandardVariants(finalData.variants, resolvedCategory)
    : [];

  const enrichedVariants = ensureExecutiveTableStandardVariants(
    finalData.variants || [],
    resolvedCategory,
    undefined,
    effectiveSuppressed
  );

  // 1. Save variant images to IndexedDB and create lightweight variants for Firestore
  const cleanVariants = await Promise.all(enrichedVariants.map(async (v: any) => {
    const isStaticAssetUrl = typeof v.imageData === 'string' && v.imageData.startsWith('/assets/') && v.imageData.length <= 400;
    if (v.id && v.imageData && !isStaticAssetUrl) {
      try {
        await saveVariantFile(v.id, v.imageData);
      } catch (err) {
        console.warn("Error saving variant file to IndexedDB:", err);
      }
    }
    if (isStaticAssetUrl) {
      return v;
    }
    const { imageData, ...lightweightVariant } = v;
    return lightweightVariant;
  }));

  // 2. Extract heavy image data
  const multiImages = finalData.images || [];
  const spin360Frames = finalData.spin360Images || [];
  const primaryImage = finalData.productImageData;

  // 3. Omit heavy Base64 images AND internal vendor/cost/staff metadata from public Firestore product docs
  const {
    productImageData,
    images,
    spin360Images,
    variants,
    ...rawDocPayload
  } = finalData;
  const docPayload = stripPrivateProductFields(rawDocPayload);

  const cleanDetails = stripPrivateProductFields({ ...(finalData.details || {}) });
  delete cleanDetails.productImageData;
  delete cleanDetails.images;
  const cleanSpecs: ProductSpecification[] = Array.isArray(finalData.specifications)
    ? finalData.specifications
        .filter((s: any) => s && (String(s.label || '').trim() || String(s.value || '').trim()))
        .map((s: any) => ({
          label: String(s.label || '').trim(),
          value: String(s.value || '').trim(),
        }))
    : [];

  const firstVariantImage =
    (finalData.variants || []).find((v: any) => v?.imageData && v.variantType !== 'side_storage')?.imageData ||
    (finalData.variants || []).find((v: any) => v?.imageData)?.imageData;
  const docRef = doc(getProductsCollection());
  const thumbnailData = await buildCompactThumbnail(primaryImage || multiImages[0] || firstVariantImage, docRef.id);
  const hasAnyMedia = Boolean(primaryImage || multiImages.length > 0 || spin360Frames.length > 0 || (finalData.variants || []).some((v: any) => v?.imageData && !(typeof v.imageData === 'string' && v.imageData.startsWith('/assets/'))));

  // 4. Save heavy images to IndexedDB + Firestore media subcollection FIRST so onSnapshot consumers see them immediately
  if (primaryImage) {
    try {
      await saveProductFile(docRef.id, primaryImage);
    } catch (err) {
      console.warn("Error saving product file to IndexedDB:", err);
    }
  }

  if (multiImages.length > 0) {
    try {
      await saveProductImages(docRef.id, multiImages);
    } catch (err) {
      console.warn("Error saving product images to IndexedDB:", err);
    }
  }

  if (spin360Frames.length > 0) {
    try {
      await saveProduct360(docRef.id, spin360Frames);
    } catch (err) {
      console.warn("Error saving 360 frames to IndexedDB:", err);
    }
  }

  let mediaSyncResult: CloudSyncResult = { synced: true, quotaExceeded: false, timedOut: false };
  if (hasAnyMedia) {
    syncedProductMediaIds.add(docRef.id);
    mediaSyncResult = await syncProductMediaToFirestore(docRef.id, {
      primaryImage,
      images: multiImages,
      spin360Images: spin360Frames,
      variants: finalData.variants || []
    });
  }

  const docPayloadFinal = {
    ...docPayload,
    name: resolvedName,
    productName: resolvedName,
    category: resolvedCategory,
    description: resolvedDescription,
    specifications: cleanSpecs,
    variants: cleanVariants,
    ...(effectiveSuppressed.length > 0 ? { suppressedStandardVariants: effectiveSuppressed } : {}),
    hasVariants: cleanVariants.length > 0,
    ...(thumbnailData ? { thumbnailData } : {}),
    ...(hasAnyMedia ? { mediaSyncedAt: new Date().toISOString() } : {}),
    details: {
      ...cleanDetails,
      productName: resolvedName,
      category: resolvedCategory,
      details: resolvedDescription,
      description: resolvedDescription,
      specifications: cleanSpecs,
    },
    imageCount: multiImages.length,
    hasSpin360: spin360Frames.length > 0,
    createdAt: serverTimestamp()
  };

  const docSyncResult = await awaitFirestoreWriteWithTimeout(
    setDoc(docRef, docPayloadFinal),
    `saveProduct(${docRef.id})`
  );

  // Immediately reflect saved product in local cache & subscribers so UI updates without waiting on server/CDN
  const localProductEntry = mapProductDocSnap({
    id: docRef.id,
    data: () => ({
      ...docPayloadFinal,
      id: docRef.id,
      docId: docRef.id,
      productImageData: primaryImage || thumbnailData,
      images: multiImages.length > 0 ? multiImages : (primaryImage ? [primaryImage] : []),
      variants: finalData.variants || cleanVariants,
      createdAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 },
    }),
  });
  upsertLocalProductCache(localProductEntry);

  const cloudOk = mediaSyncResult.synced && docSyncResult.synced;
  const hitQuota = mediaSyncResult.quotaExceeded || docSyncResult.quotaExceeded;
  if (cloudOk) {
    await markProductCloudSynced(docRef.id);
    await notifyServerCatalogInvalidated(docRef.id);
  } else {
    const { createdAt: _ts, ...serializableDocPayload } = docPayloadFinal;
    await queuePendingCloudSync({
      docId: docRef.id,
      isNew: true,
      docUpdates: { ...serializableDocPayload, updatedAt: new Date().toISOString() },
      hasMedia: hasAnyMedia,
      variantIdsWithImages: (finalData.variants || []).filter((v: any) => v?.id && v?.imageData).map((v: any) => v.id),
      queuedAt: new Date().toISOString(),
    });
    if (hitQuota) {
      throw new Error(
        'Saved locally on this device, but Firestore daily cloud quota is currently full. Your product & photos are queued to sync to the cloud once quota resets or is upgraded.'
      );
    }
  }

  if (Object.keys(privateMeta).length > 0) {
    await saveProductPrivateMeta(docRef.id, privateMeta);
  }

  return docRef.id;
};

export const deleteProduct = async (docId: string, variants?: ProductVariant[]) => {
  try {
    const mediaSnap = await getDocs(collection(db, 'products', docId, 'media'));
    await Promise.allSettled(mediaSnap.docs.map(d => deleteDoc(d.ref)));
  } catch (err) {
    console.warn("Could not clean up product media subcollection:", err);
  }
  try {
    await deleteDoc(doc(db, 'product_private_meta', docId));
  } catch {
    // Ignore if no private metadata doc existed
  }
  productMediaCache.delete(docId);
  await deleteDoc(doc(db, 'products', docId));
  removeLocalProductCache(docId);
  await deleteProductFile(docId);
  await deleteProductImages(docId);
  await deleteProduct360(docId);
  await notifyServerCatalogInvalidated(docId);
  if (variants && Array.isArray(variants)) {
    for (const v of variants) {
      if (v.id) {
        await deleteVariantFile(v.id);
      }
    }
  }
};

export const isReadyToShipProduct = (product: Product): boolean => {
  const cat = product.category || product.details?.category || '';
  return isCategoryMatch(cat, 'Ready to Ship');
};

export const deleteProductsBulk = async (
  targetProducts: Product[],
  onProgress?: (completed: number, total: number) => void
): Promise<{ deletedCount: number; failedCount: number; deletedDocIds: string[] }> => {
  const validTargets = targetProducts.filter(
    (p): p is Product & { docId: string } => Boolean(p.docId) && p.docId !== 'alfa_workstation_default'
  );
  const total = validTargets.length;
  let completed = 0;
  let deletedCount = 0;
  let failedCount = 0;
  const deletedDocIds: string[] = [];

  if (onProgress) onProgress(0, total);

  const CONCURRENCY = 5;
  for (let i = 0; i < validTargets.length; i += CONCURRENCY) {
    const chunk = validTargets.slice(i, i + CONCURRENCY);
    await Promise.all(
      chunk.map(async (product) => {
        try {
          await deleteProduct(product.docId, product.variants);
          deletedCount += 1;
          deletedDocIds.push(product.docId);
        } catch (err) {
          console.error(`Failed to delete product ${product.docId}:`, err);
          failedCount += 1;
        } finally {
          completed += 1;
          if (onProgress) onProgress(completed, total);
        }
      })
    );
  }

  return { deletedCount, failedCount, deletedDocIds };
};

const PRODUCTS_IDB_CACHE_KEY = 'srk_products_catalog_cache_v1';
const PRODUCTS_LAST_SYNC_KEY = 'srk_products_last_sync_at_v1';
const PRODUCTS_MUTATION_VERSION_KEY = 'srk_products_mutation_version_v1';
const PRODUCTS_LOCAL_MUTATED_EVENT = 'srk-products-local-mutated';
const PENDING_CLOUD_SYNC_IDB_KEY = 'srk_pending_product_cloud_sync_v1';
const PENDING_CLOUD_SYNC_EVENT = 'srk-pending-cloud-sync-changed';
const PRODUCTS_PUBLIC_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes local IndexedDB freshness TTL to minimize bandwidth
const PRODUCTS_QUERY_LIMIT = 800;
let hasSyncedCatalogThisPageLoad = false;
let hasSyncedLiveCatalogThisPageLoad = false;

interface PendingCloudSyncEntry {
  docId: string;
  isNew?: boolean;
  docUpdates: Record<string, any>;
  hasMedia?: boolean;
  clearAllImages?: boolean;
  variantIdsWithImages?: string[];
  queuedAt: string;
}

let pendingCloudSyncMap: Record<string, PendingCloudSyncEntry> = {};
let pendingCloudSyncLoaded = false;

const broadcastPendingSyncCount = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(PENDING_CLOUD_SYNC_EVENT, {
        detail: Object.keys(pendingCloudSyncMap).length,
      })
    );
  }
};

const ensurePendingCloudSyncLoaded = async (): Promise<void> => {
  if (pendingCloudSyncLoaded) return;
  pendingCloudSyncLoaded = true;
  try {
    const saved = await idbGet<Record<string, PendingCloudSyncEntry>>(PENDING_CLOUD_SYNC_IDB_KEY);
    if (saved && typeof saved === 'object') {
      pendingCloudSyncMap = { ...saved, ...pendingCloudSyncMap };
      broadcastPendingSyncCount();
    }
  } catch {}
};

if (typeof window !== 'undefined') {
  void ensurePendingCloudSyncLoaded();
}

export const isProductPendingCloudSync = (docId?: string): boolean => {
  if (!docId) return false;
  return Boolean(pendingCloudSyncMap[docId]);
};

export const getPendingCloudSyncCount = (): number => Object.keys(pendingCloudSyncMap).length;

export const subscribeToPendingCloudSyncCount = (
  callback: (count: number) => void
): (() => void) => {
  void ensurePendingCloudSyncLoaded().then(() => {
    callback(Object.keys(pendingCloudSyncMap).length);
  });
  callback(Object.keys(pendingCloudSyncMap).length);
  const handler = (e: Event) => {
    const detail = (e as CustomEvent<number>)?.detail;
    callback(typeof detail === 'number' ? detail : Object.keys(pendingCloudSyncMap).length);
  };
  if (typeof window !== 'undefined') {
    window.addEventListener(PENDING_CLOUD_SYNC_EVENT, handler);
  }
  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(PENDING_CLOUD_SYNC_EVENT, handler);
    }
  };
};

const queuePendingCloudSync = async (entry: PendingCloudSyncEntry): Promise<void> => {
  await ensurePendingCloudSyncLoaded();
  const prev = pendingCloudSyncMap[entry.docId];
  pendingCloudSyncMap = {
    ...pendingCloudSyncMap,
    [entry.docId]: {
      ...prev,
      ...entry,
      isNew: prev?.isNew || entry.isNew,
      docUpdates: { ...(prev?.docUpdates || {}), ...(entry.docUpdates || {}) },
      hasMedia: Boolean(prev?.hasMedia || entry.hasMedia),
      clearAllImages: entry.clearAllImages ?? prev?.clearAllImages,
    },
  };
  try {
    await idbSet(PENDING_CLOUD_SYNC_IDB_KEY, pendingCloudSyncMap);
  } catch {}
  broadcastPendingSyncCount();
};

const markProductCloudSynced = async (docId: string): Promise<void> => {
  await ensurePendingCloudSyncLoaded();
  if (!pendingCloudSyncMap[docId]) return;
  const next = { ...pendingCloudSyncMap };
  delete next[docId];
  pendingCloudSyncMap = next;
  try {
    await idbSet(PENDING_CLOUD_SYNC_IDB_KEY, pendingCloudSyncMap);
  } catch {}
  broadcastPendingSyncCount();
};

const notifyServerCatalogInvalidated = async (productId?: string): Promise<void> => {
  if (typeof window === 'undefined') return;
  try {
    const authHeaders = await getFirebaseBearerHeaders({ 'Content-Type': 'application/json' });
    if (!authHeaders) return;
    await Promise.race([
      fetch('/api/catalog/invalidate', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(productId ? { productId } : {}),
      }).catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 2500)),
    ]);
  } catch {}
};

export const retryPendingCloudSync = async (
  onProgress?: (done: number, total: number) => void
): Promise<{ synced: number; failed: number; quotaExceeded: boolean }> => {
  await ensurePendingCloudSyncLoaded();
  const entries = Object.values(pendingCloudSyncMap);
  const total = entries.length;
  if (total === 0) {
    return { synced: 0, failed: 0, quotaExceeded: false };
  }

  let synced = 0;
  let failed = 0;
  let quotaExceeded = false;
  let done = 0;
  onProgress?.(0, total);

  for (const entry of entries) {
    try {
      let mediaRes: CloudSyncResult = { synced: true, quotaExceeded: false, timedOut: false };
      let refreshedThumb: string | undefined;

      if (entry.clearAllImages) {
        mediaRes = await syncProductMediaToFirestore(entry.docId, { clearAllImages: true });
      } else if (entry.hasMedia) {
        const [localPrimary, localGallery, localSpin] = await Promise.all([
          getProductFile(entry.docId).catch(() => undefined),
          getProductImages(entry.docId).catch(() => [] as string[]),
          getProduct360(entry.docId).catch(() => [] as string[]),
        ]);
        const variantObjs: ProductVariant[] = [];
        for (const vid of entry.variantIdsWithImages || []) {
          const vImg = await getVariantFile(vid).catch(() => undefined);
          if (vImg) {
            variantObjs.push({ id: vid, name: vid, price: '0', imageData: vImg });
          }
        }
        refreshedThumb = await buildCompactThumbnail(
          localPrimary || localGallery[0] || variantObjs[0]?.imageData,
          entry.docId
        );
        mediaRes = await syncProductMediaToFirestore(entry.docId, {
          primaryImage: localPrimary,
          images: localGallery,
          spin360Images: localSpin,
          variants: variantObjs,
        });
      }

      if (!mediaRes.synced) {
        failed += 1;
        if (mediaRes.quotaExceeded) {
          quotaExceeded = true;
          break;
        }
        continue;
      }

      const nowIso = new Date().toISOString();
      const payloadToWrite: Record<string, any> = {
        ...entry.docUpdates,
        ...(refreshedThumb ? { thumbnailData: refreshedThumb } : {}),
        ...(entry.hasMedia || entry.clearAllImages ? { mediaSyncedAt: nowIso } : {}),
        updatedAt: nowIso,
      };

      const writeOp = entry.isNew
        ? setDoc(doc(db, 'products', entry.docId), { ...payloadToWrite, createdAt: serverTimestamp() }, { merge: true })
        : setDoc(doc(db, 'products', entry.docId), payloadToWrite, { merge: true });
      const docRes = await awaitFirestoreWriteWithTimeout(writeOp, `retryPendingCloudSync(${entry.docId})`);

      if (docRes.synced) {
        await markProductCloudSynced(entry.docId);
        notifyServerCatalogInvalidated(entry.docId);
        synced += 1;
      } else {
        failed += 1;
        if (docRes.quotaExceeded) {
          quotaExceeded = true;
          break;
        }
      }
    } catch (err) {
      failed += 1;
      if (isQuotaError(err)) {
        quotaExceeded = true;
        break;
      }
    } finally {
      done += 1;
      onProgress?.(done, total);
    }
  }

  return { synced, failed, quotaExceeded };
};

export const getLocalSavedProductPhotoIds = listLocalSavedProductPhotoIds;

export const recoverLocalSavedPhotosToQueue = async (
  currentProducts: Product[]
): Promise<{
  recoveredCount: number;
  productIds: string[];
  updatedProducts: Product[];
}> => {
  await ensurePendingCloudSyncLoaded();
  const [localIds, localVariantIds] = await Promise.all([
    listLocalSavedProductPhotoIds(),
    listLocalSavedVariantPhotoIds(),
  ]);
  if (localIds.length === 0) {
    return { recoveredCount: 0, productIds: [], updatedProducts: currentProducts };
  }

  const productById = new Map<string, Product>();
  for (const p of currentProducts) {
    const id = p.docId || p.id;
    if (id) productById.set(id, p);
  }

  // Keep ONLY tiny compact thumbnails in memory (<= 28 KB each) so recovering hundreds of products never crashes browser RAM.
  const recoveredThumbById = new Map<string, string>();
  const recoveredIds: string[] = [];

  for (let i = 0; i < localIds.length; i++) {
    const prodId = localIds[i];
    if (i > 0 && i % 5 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    try {
      const localPrimary = await getProductFile(prodId).catch(() => undefined);
      let candidatePrimary = isLikelyValidImageSrc(localPrimary) ? localPrimary : undefined;
      if (!candidatePrimary) {
        const localGallery = await getProductImages(prodId).catch(() => [] as string[]);
        candidatePrimary = (Array.isArray(localGallery) ? localGallery : []).find(
          isLikelyValidImageSrc
        );
      }

      const matched = productById.get(prodId);
      const variantIdsWithImages = (matched?.variants || [])
        .map((v) => v?.id)
        .filter((vid): vid is string => Boolean(vid && localVariantIds.has(vid)));

      if (!candidatePrimary && variantIdsWithImages.length === 0) {
        continue;
      }

      const compactThumb = candidatePrimary
        ? await buildCompactThumbnail(candidatePrimary, prodId).catch(() => undefined)
        : undefined;

      await queuePendingCloudSync({
        docId: prodId,
        docUpdates: compactThumb ? { thumbnailData: compactThumb } : {},
        hasMedia: true,
        variantIdsWithImages,
        queuedAt: new Date().toISOString(),
      });

      productMediaCache.delete(prodId);
      recoveredIds.push(prodId);
      if (compactThumb) {
        recoveredThumbById.set(prodId, compactThumb);
      }
    } catch {}
  }

  const updatedProducts = currentProducts.map((p) => {
    const id = p.docId || p.id;
    const compactThumb = id ? recoveredThumbById.get(id) : undefined;
    if (!compactThumb) return p;
    return {
      ...p,
      thumbnailData: compactThumb,
      productImageData: compactThumb,
    };
  });

  if (recoveredIds.length > 0 && updatedProducts.length > 0) {
    latestProductsCache = sortBestSellersFirst(updatedProducts);
    persistProductsIdbCache(latestProductsCache);
  }

  return {
    recoveredCount: recoveredIds.length,
    productIds: recoveredIds,
    updatedProducts,
  };
};

async function awaitFirestoreWriteWithTimeout(
  writePromise: Promise<void>,
  label: string
): Promise<CloudSyncResult> {
  const timeoutMs = 20000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const res = await Promise.race([
      writePromise
        .then(() => ({ synced: true, quotaExceeded: false, timedOut: false }) as CloudSyncResult)
        .catch((err) => ({
          synced: false,
          quotaExceeded: isQuotaError(err),
          timedOut: false,
          error: err,
        }) as CloudSyncResult),
      new Promise<CloudSyncResult>((resolve) => {
        timer = setTimeout(
          () =>
            resolve({
              synced: false,
              quotaExceeded: false,
              timedOut: true,
              error: new Error(`${label} timed out waiting for cloud confirmation`),
            }),
          timeoutMs
        );
      }),
    ]);
    if (!res.synced) {
      console.warn(`[Firestore] ${label} did not finish cloud sync:`, res.error || (res.timedOut ? 'timeout' : 'error'));
    }
    return res;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const upsertLocalProductCache = (product: Product) => {
  const pid = product.docId || product.id;
  if (!pid) return;
  const idx = latestProductsCache.findIndex((p) => (p.docId || p.id) === pid);
  if (idx >= 0) {
    const next = [...latestProductsCache];
    next[idx] = { ...next[idx], ...product };
    latestProductsCache = next;
  } else {
    latestProductsCache = [product, ...latestProductsCache];
  }
  persistProductsIdbCache(latestProductsCache);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage?.setItem(PRODUCTS_MUTATION_VERSION_KEY, String(Date.now()));
    } catch {}
    window.dispatchEvent(new CustomEvent(PRODUCTS_LOCAL_MUTATED_EVENT, { detail: latestProductsCache }));
  }
};

const removeLocalProductCache = (docId: string) => {
  if (!docId) return;
  latestProductsCache = latestProductsCache.filter((p) => (p.docId || p.id) !== docId);
  persistProductsIdbCache(latestProductsCache);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage?.setItem(PRODUCTS_MUTATION_VERSION_KEY, String(Date.now()));
    } catch {}
    window.dispatchEvent(new CustomEvent(PRODUCTS_LOCAL_MUTATED_EVENT, { detail: latestProductsCache }));
  }
};

export type ProductLoadErrorKind = 'quota' | 'network' | null;

export interface SubscribeProductsOptions {
  live?: boolean;
  forceRefresh?: boolean;
  onStatus?: (status: { loading: boolean; error: ProductLoadErrorKind }) => void;
}

const isQuotaError = (err: any): boolean => {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    code.includes('resource-exhausted') ||
    msg.includes('quota') ||
    msg.includes('resource_exhausted') ||
    msg.includes('429')
  );
};

const isOversizedBase64Image = (val: unknown, maxChars: number): boolean =>
  typeof val === 'string' && val.startsWith('data:image') && val.length > maxChars;

const stripHeavyBlobsForListCache = (p: Product): Product => {
  const { spin360Images, images, ...rest } = p;
  const safeThumb = isOversizedBase64Image(rest.thumbnailData, 95_000)
    ? undefined
    : rest.thumbnailData;
  const safePrimary = isOversizedBase64Image(rest.productImageData, 95_000)
    ? safeThumb
    : rest.productImageData;
  const safeVariants = Array.isArray(rest.variants)
    ? rest.variants.map((v) =>
        v && isOversizedBase64Image(v.imageData, 45_000)
          ? { ...v, imageData: undefined }
          : v
      )
    : rest.variants;

  return {
    ...rest,
    thumbnailData: safeThumb,
    productImageData: safePrimary,
    variants: safeVariants,
  } as Product;
};

const persistProductsIdbCache = (products: Product[]) => {
  if (!Array.isArray(products) || products.length === 0) return;
  try {
    const compact = products.map(stripHeavyBlobsForListCache);
    void idbSet(PRODUCTS_IDB_CACHE_KEY, compact).catch(() => {});
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(PRODUCTS_LAST_SYNC_KEY, String(Date.now()));
    }
  } catch {}
};

// Shared singleton live listener so switching between Storefront, Showroom, Products, and Quotations
// does NOT re-read the entire products collection on every tab mount (saves ~80% Firestore read units).
type SharedLiveSubscriber = {
  emit: (products: Product[]) => void;
  onStatus?: (status: { loading: boolean; error: ProductLoadErrorKind }) => void;
  onError: (err: any) => void;
};

let sharedLiveUnsubscribe: (() => void) | null = null;
let sharedLiveIdleTimer: ReturnType<typeof setTimeout> | null = null;
const sharedLiveSubscribers = new Set<SharedLiveSubscriber>();

const hydrateSnapshotAndEmit = async (
  snapshot: any,
  onImmediate: (list: Product[]) => void,
  onHydrated: (list: Product[]) => void
) => {
  await ensurePendingCloudSyncLoaded();

  // Keep product list lightweight in React memory (compact thumbnails only).
  // Full-res gallery, 360 frames, and variant photos load lazily on demand per visible card or opened product
  // so 300-500+ products never trigger an Out-Of-Memory ("Aw, Snap!") browser crash.
  const immediateProducts: Product[] = snapshot.docs.map((docSnap: any) => {
    const mapped = mapProductDocSnap(docSnap);
    const pendingEntry = pendingCloudSyncMap[docSnap.id];
    const pendingThumb = pendingEntry?.docUpdates?.thumbnailData;
    if (typeof pendingThumb === 'string' && pendingThumb.length > 0 && !isOversizedBase64Image(pendingThumb, 95_000)) {
      return {
        ...mapped,
        thumbnailData: pendingThumb,
        productImageData: pendingThumb,
      };
    }
    return mapped;
  });

  onImmediate(immediateProducts);
  persistProductsIdbCache(immediateProducts);
  void onHydrated;
};

const ensureSharedLiveListener = () => {
  if (sharedLiveIdleTimer !== null) {
    clearTimeout(sharedLiveIdleTimer);
    sharedLiveIdleTimer = null;
  }
  if (sharedLiveUnsubscribe) return;

  const orderedQuery = query(
    getProductsCollection(),
    orderBy('createdAt', 'desc'),
    limit(PRODUCTS_QUERY_LIMIT)
  );
  const unorderedQuery = query(getProductsCollection(), limit(PRODUCTS_QUERY_LIMIT));

  const dispatchSnapshot = (snapshot: any) => {
    void hydrateSnapshotAndEmit(
      snapshot,
      (immediate) => {
        const sorted = sortBestSellersFirst(immediate);
        if (sorted.length > 0) latestProductsCache = sorted;
        sharedLiveSubscribers.forEach((sub) => {
          sub.emit(sorted);
          sub.onStatus?.({ loading: false, error: null });
        });
      },
      (hydrated) => {
        const sorted = sortBestSellersFirst(hydrated);
        if (sorted.length > 0) latestProductsCache = sorted;
        sharedLiveSubscribers.forEach((sub) => sub.emit(sorted));
      }
    );
  };

  sharedLiveUnsubscribe = onSnapshot(
    orderedQuery,
    dispatchSnapshot,
    (error) => {
      if (sharedLiveUnsubscribe) {
        sharedLiveUnsubscribe();
        sharedLiveUnsubscribe = null;
      }
      if (isQuotaError(error)) {
        sharedLiveSubscribers.forEach((sub) => sub.onError(error));
        return;
      }
      console.warn('Ordered products query error, retrying without orderBy:', error);
      sharedLiveUnsubscribe = onSnapshot(
        unorderedQuery,
        dispatchSnapshot,
        (fallbackErr) => {
          if (sharedLiveUnsubscribe) {
            sharedLiveUnsubscribe();
            sharedLiveUnsubscribe = null;
          }
          sharedLiveSubscribers.forEach((sub) => sub.onError(fallbackErr));
        }
      );
    }
  );
};

export const subscribeToProducts = (
  callback: (products: Product[]) => void,
  options?: SubscribeProductsOptions
) => {
  let active = true;
  let registeredLiveSub: SharedLiveSubscriber | null = null;
  let hasEmittedProducts = false;

  const emitProducts = (list: Product[]) => {
    if (!active) return;
    const sorted = sortBestSellersFirst(list);
    if (sorted.length > 0) {
      hasEmittedProducts = true;
      latestProductsCache = sorted;
    }
    callback(sorted);
  };

  // 1. Immediately emit in-memory cache if available (0ms SPA route switch)
  if (latestProductsCache.length > 0) {
    emitProducts(latestProductsCache);
    options?.onStatus?.({ loading: false, error: null });
  } else {
    options?.onStatus?.({ loading: true, error: null });
  }

  const processSnapshot = async (snapshot: any) => {
    await hydrateSnapshotAndEmit(
      snapshot,
      (immediate) => {
        emitProducts(immediate);
        options?.onStatus?.({ loading: false, error: null });
      },
      (hydrated) => {
        if (active) emitProducts(hydrated);
      }
    );
  };

  const handleLoadError = async (err: any) => {
    const quota = isQuotaError(err);
    console.warn(
      quota
        ? 'Firestore daily read quota exceeded while loading products:'
        : 'Error loading products from Firestore:',
      err
    );

    // Try Firestore local IndexedDB cache as fallback before showing an error
    if (!hasEmittedProducts) {
      try {
        const cachedSnap = await getDocsFromCache(
          query(getProductsCollection(), limit(PRODUCTS_QUERY_LIMIT))
        );
        if (cachedSnap && !cachedSnap.empty) {
          await processSnapshot(cachedSnap);
          return;
        }
      } catch {}
    }

    if (active) {
      options?.onStatus?.({
        loading: false,
        error: hasEmittedProducts ? null : quota ? 'quota' : 'network',
      });
    }
  };

  const start = async () => {
    await ensurePendingCloudSyncLoaded();

    // 2. Load persistent IndexedDB catalog cache first so mobile repeat loads are instant & free
    let loadedFromIdb = false;
    if (!hasEmittedProducts) {
      try {
        const idbCached = await idbGet<Product[]>(PRODUCTS_IDB_CACHE_KEY);
        if (active && Array.isArray(idbCached) && idbCached.length > 0) {
          const normalized = idbCached.map((p) => ({
            ...p,
            variants: ensureExecutiveTableStandardVariants(
              p.variants,
              p.category || p.details?.category,
              p.docId || p.id,
              p.suppressedStandardVariants
            ),
          }));
          emitProducts(normalized);
          loadedFromIdb = true;
          options?.onStatus?.({ loading: false, error: null });
        }
      } catch {}
    }

    if (!active) return;

    const orderedQuery = query(
      getProductsCollection(),
      orderBy('createdAt', 'desc'),
      limit(PRODUCTS_QUERY_LIMIT)
    );
    const unorderedQuery = query(getProductsCollection(), limit(PRODUCTS_QUERY_LIMIT));

    // 3. Use CDN/server-cached /api/catalog for BOTH public visitors & staff sessions
    // (avoids expensive continuous full-collection onSnapshot scans; local saves emit PRODUCTS_LOCAL_MUTATED_EVENT immediately)
    let lastSync = 0;
    let lastMutationVersion = 0;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        lastSync = Number(window.localStorage.getItem(PRODUCTS_LAST_SYNC_KEY) || 0);
        lastMutationVersion = Number(window.localStorage.getItem(PRODUCTS_MUTATION_VERSION_KEY) || 0);
      }
    } catch {
      lastSync = 0;
      lastMutationVersion = 0;
    }
    const effectiveTtl = options?.live ? 60 * 1000 : PRODUCTS_PUBLIC_CACHE_TTL_MS;
    const isInitialPageSync = !hasSyncedCatalogThisPageLoad || (Boolean(options?.live) && !hasSyncedLiveCatalogThisPageLoad);
    const hasNewerCrossTabMutation = lastMutationVersion > lastSync;
    const cacheFresh =
      !isInitialPageSync &&
      !hasNewerCrossTabMutation &&
      (loadedFromIdb || hasEmittedProducts) &&
      !options?.forceRefresh &&
      lastSync > 0 &&
      Date.now() - lastSync < effectiveTtl;

    if (cacheFresh) {
      options?.onStatus?.({ loading: false, error: null });
      return;
    }

    // For signed-in staff, read directly from Firestore instead of pulling 7MB through Vercel /api/catalog?force=1
    // (saves ~95% of Vercel Fast Origin Transfer while giving instant fresh reads after every upload)
    if (auth.currentUser) {
      try {
        const snap = await getDocs(orderedQuery);
        if (active) {
          hasSyncedCatalogThisPageLoad = true;
          if (options?.live) hasSyncedLiveCatalogThisPageLoad = true;
          await processSnapshot(snap);
          return;
        }
      } catch (staffErr: any) {
        if (isQuotaError(staffErr)) {
          await handleLoadError(staffErr);
          return;
        }
        try {
          const fallbackSnap = await getDocs(unorderedQuery);
          if (active) {
            hasSyncedCatalogThisPageLoad = true;
            if (options?.live) hasSyncedLiveCatalogThisPageLoad = true;
            await processSnapshot(fallbackSnap);
            return;
          }
        } catch {
          // Fall through to /api/catalog below
        }
      }
    }

    try {
      const resp = await fetch('/api/catalog', { method: 'GET' });
      const respCt = resp.headers.get('content-type') || '';
      if (resp.ok && respCt.includes('application/json')) {
        const json = (await resp.json()) as { products?: any[] };
        if (active && Array.isArray(json?.products)) {
          hasSyncedCatalogThisPageLoad = true;
          if (options?.live) hasSyncedLiveCatalogThisPageLoad = true;
          const mapped = json.products.map((raw) =>
            mapProductDocSnap({ id: raw.docId || raw.id, data: () => raw })
          );
          emitProducts(mapped);
          persistProductsIdbCache(mapped);
          options?.onStatus?.({ loading: false, error: null });
          return;
        }
      }
      if (resp.status === 429) {
        await handleLoadError({ code: 'resource-exhausted', message: 'Quota exceeded' });
        return;
      }
    } catch (cdnErr) {
      console.warn('CDN /api/catalog unavailable, falling back to direct Firestore:', cdnErr);
    }

    // Fallback to one-time bounded getDocs only if /api/catalog is unreachable
    try {
      const snap = await getDocs(orderedQuery);
      if (active) await processSnapshot(snap);
    } catch (err: any) {
      if (isQuotaError(err)) {
        await handleLoadError(err);
        return;
      }
      try {
        const fallbackSnap = await getDocs(unorderedQuery);
        if (active) await processSnapshot(fallbackSnap);
      } catch (fallbackErr) {
        await handleLoadError(fallbackErr);
      }
    }
  };

  const onLocalMutated = (evt: Event) => {
    const detail = (evt as CustomEvent<Product[]>)?.detail;
    if (Array.isArray(detail)) {
      emitProducts(detail);
    }
  };
  const onCrossTabStorage = (evt: StorageEvent) => {
    if (evt.key !== PRODUCTS_MUTATION_VERSION_KEY || !active) return;
    void (async () => {
      try {
        const idbCached = await idbGet<Product[]>(PRODUCTS_IDB_CACHE_KEY);
        if (active && Array.isArray(idbCached)) {
          emitProducts(idbCached);
        }
      } catch {}
    })();
  };
  const onTabVisible = () => {
    if (!active || document.visibilityState !== 'visible') return;
    try {
      const lastSync = Number(window.localStorage?.getItem(PRODUCTS_LAST_SYNC_KEY) || 0);
      const mutVer = Number(window.localStorage?.getItem(PRODUCTS_MUTATION_VERSION_KEY) || 0);
      if (mutVer > lastSync) {
        void start();
      }
    } catch {}
  };
  if (typeof window !== 'undefined') {
    window.addEventListener(PRODUCTS_LOCAL_MUTATED_EVENT, onLocalMutated);
    window.addEventListener('storage', onCrossTabStorage);
    document.addEventListener('visibilitychange', onTabVisible);
  }

  void start();

  return () => {
    active = false;
    if (typeof window !== 'undefined') {
      window.removeEventListener(PRODUCTS_LOCAL_MUTATED_EVENT, onLocalMutated);
      window.removeEventListener('storage', onCrossTabStorage);
      document.removeEventListener('visibilitychange', onTabVisible);
    }
    if (registeredLiveSub) {
      sharedLiveSubscribers.delete(registeredLiveSub);
      registeredLiveSub = null;
      if (sharedLiveSubscribers.size === 0 && sharedLiveUnsubscribe) {
        // Keep the live listener warm for 90s while navigating between admin tabs to avoid repeat full-collection reads
        if (sharedLiveIdleTimer !== null) clearTimeout(sharedLiveIdleTimer);
        sharedLiveIdleTimer = setTimeout(() => {
          if (sharedLiveSubscribers.size === 0 && sharedLiveUnsubscribe) {
            sharedLiveUnsubscribe();
            sharedLiveUnsubscribe = null;
          }
          sharedLiveIdleTimer = null;
        }, 90_000);
      }
    }
  };
};

export const updateProductData = async (docId: string, productData: Partial<Product> & { productName?: string, productImageData?: string }) => {
  const finalData = removeUndefined(productData);
  const resolvedName = finalData.name || finalData.productName;
  const resolvedCategory = finalData.category || finalData.details?.category;
  const resolvedDescription = finalData.description || finalData.details?.details || finalData.details?.description;
  
  // 1. Save variant images to IndexedDB and create clean variants for Firestore
  let cleanVariants: any[] | undefined = undefined;
  if (Array.isArray(finalData.variants)) {
    cleanVariants = await Promise.all(finalData.variants.map(async (v: any) => {
      const isStaticAssetUrl = typeof v.imageData === 'string' && v.imageData.startsWith('/assets/') && v.imageData.length <= 400;
      if (v.id && v.imageData && !isStaticAssetUrl) {
        try {
          await saveVariantFile(v.id, v.imageData);
        } catch (err) {
          console.warn("Error saving variant file to IndexedDB:", err);
        }
      }
      if (isStaticAssetUrl) {
        return v;
      }
      const { imageData, ...lightweightVariant } = v;
      return lightweightVariant;
    }));
  }

  const multiImages = finalData.images || [];
  const spin360Frames = finalData.spin360Images || [];
  const primaryImage = finalData.productImageData;
  const explicitlyClearedAllImages =
    Array.isArray(finalData.images) &&
    multiImages.length === 0 &&
    !primaryImage;

  const privateMetaForUpdate = extractPrivateProductMeta(finalData);
  const {
    productImageData,
    images,
    spin360Images,
    variants,
    ...rawUpdates
  } = finalData;
  const updates = stripPrivateProductFields(rawUpdates);

  if (resolvedName) {
    updates.name = resolvedName;
    updates.productName = resolvedName;
  }
  if (resolvedCategory) {
    updates.category = resolvedCategory;
  }
  if (resolvedDescription !== undefined) {
    updates.description = resolvedDescription;
  }
  if (cleanVariants !== undefined) {
    const existingCachedForSuppressed = latestProductsCache.find((p) => (p.docId || p.id) === docId);
    const resolvedSuppressed = Array.isArray(finalData.suppressedStandardVariants)
      ? finalData.suppressedStandardVariants
      : isExecutiveTableCategory(resolvedCategory)
      ? computeSuppressedExecutiveStandardVariants(
          finalData.variants,
          resolvedCategory,
          existingCachedForSuppressed?.suppressedStandardVariants
        )
      : undefined;
    updates.variants = cleanVariants;
    updates.hasVariants = cleanVariants.length > 0;
    if (resolvedSuppressed !== undefined) {
      updates.suppressedStandardVariants = resolvedSuppressed;
    }
  }
  if (Array.isArray(finalData.specifications)) {
    updates.specifications = finalData.specifications
      .filter((s: any) => s && (String(s.label || '').trim() || String(s.value || '').trim()))
      .map((s: any) => ({
        label: String(s.label || '').trim(),
        value: String(s.value || '').trim(),
      }));
  }
  if (updates.details) {
    const cleanDetails = stripPrivateProductFields({ ...updates.details });
    delete cleanDetails.productImageData;
    delete cleanDetails.images;
    updates.details = {
      ...cleanDetails,
      ...(resolvedName ? { productName: resolvedName } : {}),
      ...(resolvedCategory ? { category: resolvedCategory } : {}),
      ...(resolvedDescription !== undefined ? { details: resolvedDescription, description: resolvedDescription } : {}),
      ...(Array.isArray(updates.specifications) ? { specifications: updates.specifications } : {}),
    };
  }
  
  const firstVariantImage =
    (finalData.variants || []).find((v: any) => v?.imageData && v.variantType !== 'side_storage')?.imageData ||
    (finalData.variants || []).find((v: any) => v?.imageData)?.imageData;
  const thumbnailData = explicitlyClearedAllImages
    ? ''
    : await buildCompactThumbnail(primaryImage || multiImages[0] || firstVariantImage, docId);
  const hasAnyMedia = Boolean(
    primaryImage ||
    multiImages.length > 0 ||
    spin360Frames.length > 0 ||
    (finalData.variants || []).some((v: any) => v?.imageData && !(typeof v.imageData === 'string' && v.imageData.startsWith('/assets/')))
  );

  if (explicitlyClearedAllImages) {
    updates.thumbnailData = '';
    updates.mediaSyncedAt = new Date().toISOString();
  } else if (thumbnailData) {
    updates.thumbnailData = thumbnailData;
  }
  if (hasAnyMedia) {
    updates.mediaSyncedAt = new Date().toISOString();
  }
  if (finalData.images !== undefined) {
    updates.imageCount = multiImages.length;
  }

  // Persist locally in IndexedDB first so this browser always retains updated photos even if cloud quota is hit
  if (explicitlyClearedAllImages) {
    try {
      await deleteProductFile(docId);
      await deleteProductImages(docId);
    } catch {}
  } else {
    if (primaryImage) {
      try {
        await saveProductFile(docId, primaryImage);
      } catch (err) {}
    }

    if (multiImages.length > 0) {
      try {
        await saveProductImages(docId, multiImages);
      } catch (err) {}
    }
  }

  if (spin360Frames.length > 0) {
    try {
      await saveProduct360(docId, spin360Frames);
    } catch (err) {}
  }

  let mediaSyncResult: CloudSyncResult = { synced: true, quotaExceeded: false, timedOut: false };
  if (explicitlyClearedAllImages) {
    syncedProductMediaIds.add(docId);
    mediaSyncResult = await syncProductMediaToFirestore(docId, {
      clearAllImages: true,
      variants: finalData.variants,
    });
  } else if (hasAnyMedia || finalData.variants !== undefined) {
    syncedProductMediaIds.add(docId);
    mediaSyncResult = await syncProductMediaToFirestore(docId, {
      primaryImage,
      images: multiImages,
      spin360Images: spin360Frames,
      variants: finalData.variants
    });
  }

  updates.updatedAt = new Date().toISOString();

  const docSyncResult = await awaitFirestoreWriteWithTimeout(
    updateDoc(doc(db, 'products', docId), updates),
    `updateProductData(${docId})`
  );

  const existingCached = latestProductsCache.find((p) => (p.docId || p.id) === docId);
  const nextSuppressed = updates.suppressedStandardVariants ?? existingCached?.suppressedStandardVariants;
  const nextVariantsRaw = finalData.variants || cleanVariants || existingCached?.variants || [];
  const nextCategory =
    resolvedCategory || existingCached?.category || existingCached?.details?.category || '';
  const mergedLocalProduct: Product = mapProductDocSnap({
    id: docId,
    data: () => ({
      ...(existingCached || {}),
      ...updates,
      id: existingCached?.id || docId,
      docId,
      name: resolvedName || existingCached?.name || 'Untitled Product',
      productName: resolvedName || existingCached?.name || 'Untitled Product',
      category: nextCategory,
      suppressedStandardVariants: nextSuppressed,
      variants: ensureExecutiveTableStandardVariants(
        nextVariantsRaw,
        nextCategory,
        docId,
        nextSuppressed
      ),
      ...(explicitlyClearedAllImages
        ? { productImageData: undefined, thumbnailData: '', images: [] }
        : {
            ...(primaryImage ? { productImageData: primaryImage } : {}),
            ...(multiImages.length > 0 ? { images: multiImages } : {}),
          }),
    }),
  });
  upsertLocalProductCache(mergedLocalProduct);

  const cloudOk = mediaSyncResult.synced && docSyncResult.synced;
  const hitQuota = mediaSyncResult.quotaExceeded || docSyncResult.quotaExceeded;
  if (cloudOk) {
    await markProductCloudSynced(docId);
    if (Object.keys(privateMetaForUpdate).length > 0) {
      await saveProductPrivateMeta(docId, privateMetaForUpdate);
    }
    await notifyServerCatalogInvalidated(docId);
  } else {
    await queuePendingCloudSync({
      docId,
      isNew: false,
      docUpdates: updates,
      hasMedia: hasAnyMedia,
      clearAllImages: explicitlyClearedAllImages,
      variantIdsWithImages: (finalData.variants || []).filter((v: any) => v?.id && v?.imageData).map((v: any) => v.id),
      queuedAt: new Date().toISOString(),
    });
    if (hitQuota) {
      throw new Error(
        'Saved locally on this device, but Firestore daily cloud quota is currently full. Your photos are queued to sync to the cloud once quota resets or is upgraded.'
      );
    }
  }

  return docId;
};

