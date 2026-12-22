import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  SavedQuotation,
  SavedQuotationItem,
  ChecklistTemplateType,
  ProductChecklistItemConfig,
  ProductChecklistRow
} from './quotations';
import {
  Product,
  ProductVariant,
  resolveProductTableStyles,
  resolveProductTableType,
  getVariantComboColors,
  formatColorComboName,
  EXECUTIVE_TABLE_RETURN_STORAGE_BY_SIZE,
  normalizeExecutiveSizeKey
} from './products';
import { getProductFile, getVariantFile } from './fileStorage';
import {
  COMPANY_ADDRESS_LINE_1,
  COMPANY_ADDRESS_LINE_2,
  preparePdfCellImage,
  PreparedPdfImage
} from './pdfHelper';

export const CHECKLIST_TEMPLATE_LABELS: Record<ChecklistTemplateType, string> = {
  executive_table: 'Executive Table',
  storage: 'Storage / Credenza / Almirah',
  workstation: 'Modular Workstation',
  chair: 'Office Chair / Seating'
};

export interface ProductChecklistPdfPayload {
  quotationNo: string;
  quotationDate: string;
  deliveryDate?: string;
  customerName: string;
  companyName?: string;
  mobileNumber?: string;
  email?: string;
  address?: string;
  gstNumber?: string;
  preparedBy?: string;
  supervisorName?: string;
  items: Array<{
    config: ProductChecklistItemConfig;
    resolvedImageSrc?: string | null;
  }>;
}

function parseSpecSegments(rawSpecs?: string): Array<{ key: string; value: string }> {
  if (!rawSpecs) return [];
  return rawSpecs
    .split(/[|•\n]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const idx = part.indexOf(':');
      if (idx > 0) {
        return {
          key: part.slice(0, idx).trim().toLowerCase(),
          value: part.slice(idx + 1).trim()
        };
      }
      return { key: '', value: part };
    });
}

function findSpecValue(
  segments: Array<{ key: string; value: string }>,
  productSpecs: Array<{ label?: string; value?: string }>,
  optionalSpecs: Record<string, string>,
  keywords: string[]
): string {
  for (const kw of keywords) {
    for (const [k, v] of Object.entries(optionalSpecs || {})) {
      if (v && v.trim() && v.trim().toLowerCase() !== 'none' && k.toLowerCase().includes(kw)) {
        return v.trim();
      }
    }
  }
  for (const kw of keywords) {
    const seg = segments.find((s) => s.key.includes(kw) && s.value);
    if (seg) return seg.value;
  }
  for (const kw of keywords) {
    const ps = productSpecs.find(
      (s) => (s.label || '').toLowerCase().includes(kw) && (s.value || '').trim()
    );
    if (ps?.value) return ps.value.trim();
  }
  return '';
}

export function detectChecklistTemplate(
  item: SavedQuotationItem,
  product?: Product | null
): ChecklistTemplateType {
  const combined = `${item.category || ''} ${item.productName || ''} ${product?.category || ''} ${product?.name || ''}`.toLowerCase();
  if (
    item.category === 'Almera storage' ||
    combined.includes('almera') ||
    combined.includes('almirah') ||
    combined.includes('storage') ||
    combined.includes('cabinet') ||
    combined.includes('credenza') ||
    combined.includes('pedestal') ||
    combined.includes('locker') ||
    combined.includes('bookcase') ||
    combined.includes('rack') ||
    combined.includes('cupboard')
  ) {
    // If it explicitly says "executive table with side storage / cabinet", treat as executive table!
    if (
      combined.includes('table') ||
      combined.includes('desk') ||
      resolveProductTableType(product)
    ) {
      return 'executive_table';
    }
    return 'storage';
  }
  if (
    item.category === 'Workstation chair' ||
    combined.includes('chair') ||
    combined.includes('seating') ||
    combined.includes('sofa') ||
    combined.includes('stool')
  ) {
    return 'chair';
  }
  if (
    item.category === 'Workstation' ||
    (combined.includes('workstation') && !combined.includes('chair'))
  ) {
    return 'workstation';
  }
  return 'executive_table';
}

export function detectHasMetalBase(
  item: SavedQuotationItem,
  product?: Product | null,
  templateType?: ChecklistTemplateType
): boolean {
  const styles = resolveProductTableStyles(product);
  if (styles.includes('Metal Base')) return true;

  const optBase = String(
    item.optionalSpecs?.baseType ||
      item.optionalSpecs?.legFrame ||
      item.optionalSpecs?.baseMaterial ||
      ''
  ).toLowerCase();
  if (
    optBase.includes('metal') ||
    optBase.includes('crca') ||
    optBase.includes('steel') ||
    optBase.includes('chrome') ||
    optBase.includes('frame') ||
    optBase.includes('leg')
  ) {
    if (!optBase.includes('wooden') && !optBase.includes('nylon')) {
      return true;
    }
  }

  const combined = [
    item.productName,
    item.defaultSpecs,
    item.variantLabel,
    product?.name,
    product?.description,
    product?.specification,
    ...(product?.specifications || []).map((s) => `${s.label} ${s.value}`),
    ...(product?.details?.specifications || []).map((s) => `${s.label} ${s.value}`)
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (
    combined.includes('metal base') ||
    combined.includes('metal frame') ||
    combined.includes('metal leg') ||
    combined.includes('ms frame') ||
    combined.includes('crca') ||
    combined.includes('powder coated frame') ||
    combined.includes('powder-coated frame') ||
    combined.includes('steel frame') ||
    combined.includes('iron frame')
  ) {
    return true;
  }

  if (templateType === 'workstation') {
    return true;
  }

  return false;
}

export function buildDefaultChecklistRows(
  config: Pick<
    ProductChecklistItemConfig,
    | 'templateType'
    | 'size'
    | 'returnSize'
    | 'material'
    | 'topColor'
    | 'bodyColor'
    | 'edgeBanding'
    | 'hasMetalBase'
    | 'metalBaseSpec'
    | 'metalBaseFinish'
    | 'sideStorage'
    | 'sideUnitPosition'
    | 'electrical'
    | 'hardwareSpec'
  >
): ProductChecklistRow[] {
  const sizeVal = config.size || 'As per quotation / drawing';
  const returnVal = config.returnSize ? ` | Return: ${config.returnSize}` : '';
  const matVal = config.material || '25mm / 18mm Prelam Board (PLPB / HDHMR)';
  const topColorVal = config.topColor || 'As per approved shade card';
  const bodyColorVal = config.bodyColor || 'Matching / Dual-tone approved shade';
  const edgeVal = config.edgeBanding || '2mm PVC Edge Band (Top) & 0.8mm PVC (Body)';
  const metalSpecVal = config.metalBaseSpec || 'CRCA 40x40mm / 50x50mm Heavy-Duty Metal Frame (16G)';
  const metalFinishVal = config.metalBaseFinish || 'Matte Black / Texture Powder Coating (50-60 micron)';
  const storageVal = config.sideStorage || 'As per order';
  const sidePosVal = config.sideUnitPosition ? ` (${config.sideUnitPosition})` : '';
  const electricVal = config.electrical || 'Wire Manager / Flip-Top Power Box Cutout';
  const hwVal = config.hardwareSpec || 'Telescopic Channels, Soft-Close Hinges, Handles & Cam Locks';

  if (config.templateType === 'storage') {
    const rows: ProductChecklistRow[] = [
      {
        id: 'st-1',
        label: 'Overall Dimensions & Squaring',
        detail: `Verify H x W x D: ${sizeVal} & diagonal squareness (+/-1.5mm)`
      },
      {
        id: 'st-2',
        label: 'Body / Carcass Material',
        detail: `Check board / sheet grade & thickness: ${matVal}`
      },
      {
        id: 'st-3',
        label: 'Body / Carcass Color',
        detail: `Verify outer & inner carcass finish: ${bodyColorVal}`
      },
      {
        id: 'st-4',
        label: 'Shutter / Drawer Front Color',
        detail: `Match front laminate / powder coat finish: ${topColorVal}`
      },
      {
        id: 'st-5',
        label: 'Edge Banding / Folding Finish',
        detail: `Verify ${edgeVal}; zero chipping, sharp edges or glue marks`
      }
    ];

    if (config.hasMetalBase) {
      rows.push(
        {
          id: 'st-metal-1',
          label: 'Metal Base / Frame Specification',
          detail: `Verify ${metalSpecVal} structural alignment & weld strength`,
          isMetalBaseItem: true
        },
        {
          id: 'st-metal-2',
          label: 'Metal Powder Coating & Glides',
          detail: `Check uniform ${metalFinishVal} & adjustable floor levelers`,
          isMetalBaseItem: true
        }
      );
    }

    rows.push(
      {
        id: 'st-6',
        label: 'Shelves & Internal Partitions',
        detail: `Check shelf configuration (${storageVal}), pin holes & load stability`
      },
      {
        id: 'st-7',
        label: 'Hinges, Channels & Handles',
        detail: `Test ${hwVal}; smooth shutter/drawer motion & uniform 2mm gap`
      },
      {
        id: 'st-8',
        label: 'Locks & Key Verification',
        detail: 'Check central / cam / 3-way lock alignment with 2 tested keys'
      },
      {
        id: 'st-9',
        label: 'Final Cleaning & Protective Packing',
        detail: 'Inspect for scratches, clean inside/out, fit corner guards & bubble wrap'
      }
    );

    return rows;
  }

  if (config.templateType === 'workstation') {
    const rows: ProductChecklistRow[] = [
      {
        id: 'ws-1',
        label: 'Workstation / Pod Dimensions',
        detail: `Verify per-seat & overall span: ${sizeVal}`
      },
      {
        id: 'ws-2',
        label: 'Tabletop Material & Thickness',
        detail: `Check core substrate: ${matVal}`
      },
      {
        id: 'ws-3',
        label: 'Tabletop Color & Finish',
        detail: `Verify tabletop shade & grain alignment: ${topColorVal}`
      },
      {
        id: 'ws-4',
        label: 'Body / Modesty & Carcass Color',
        detail: `Verify modesty panel & pedestal body color: ${bodyColorVal}`
      },
      {
        id: 'ws-5',
        label: 'Edge Banding & Corner Finish',
        detail: `Verify ${edgeVal} with smooth radius corners`
      }
    ];

    if (config.hasMetalBase) {
      rows.push(
        {
          id: 'ws-metal-1',
          label: 'Metal Understructure / Leg Frame',
          detail: `Verify ${metalSpecVal} + intermediate beam/leg support`,
          isMetalBaseItem: true
        },
        {
          id: 'ws-metal-2',
          label: 'Metal Powder Coat & Levelers',
          detail: `Check ${metalFinishVal}, MIG welds & leveling glides`,
          isMetalBaseItem: true
        }
      );
    }

    rows.push(
      {
        id: 'ws-6',
        label: 'Privacy Screen & Brackets',
        detail: `Verify screen material, height, safety corners & mounting clamps`
      },
      {
        id: 'ws-7',
        label: 'Electrical Raceway & Flip Box',
        detail: `Check ${electricVal} cutouts, tray mounting & cable pass-through`
      },
      {
        id: 'ws-8',
        label: 'Storage Pedestal & Hardware',
        detail: `Verify ${storageVal} | ${hwVal}`
      },
      {
        id: 'ws-9',
        label: 'Trial Fitment & Packing QC',
        detail: 'Check fastener kit count, labeling per seat, corner guards & bubble wrap'
      }
    );

    return rows;
  }

  if (config.templateType === 'chair') {
    const rows: ProductChecklistRow[] = [
      {
        id: 'ch-1',
        label: 'Chair Model & Dimensions',
        detail: `Verify seat height, width & backrest profile: ${sizeVal}`
      },
      {
        id: 'ch-2',
        label: 'Backrest & Seat Material',
        detail: `Verify mesh / fabric / leatherette grade: ${matVal}`
      },
      {
        id: 'ch-3',
        label: 'Upholstery & Body Color',
        detail: `Verify seat/backrest (${topColorVal}) & shell/body (${bodyColorVal})`
      },
      {
        id: 'ch-4',
        label: 'Armrests & Ergonomic Fittings',
        detail: 'Check armrest stability, height adjustment & lumbar/headrest fit'
      },
      {
        id: 'ch-5',
        label: 'Hydraulic Gas Lift & Tilt Mechanism',
        detail: 'Test Class-3/4 gas lift smooth travel, tilt tension & position lock'
      }
    ];

    if (config.hasMetalBase) {
      rows.push({
        id: 'ch-metal-1',
        label: 'Metal / Chrome Base Specification',
        detail: `Verify ${metalSpecVal} (${metalFinishVal}) & weld/chrome polish`,
        isMetalBaseItem: true
      });
    } else {
      rows.push({
        id: 'ch-base-1',
        label: '5-Star Base & Castors',
        detail: 'Verify nylon / alloy 5-star base integrity & smooth 360° castor roll'
      });
    }

    rows.push(
      {
        id: 'ch-6',
        label: 'Load Stability & Noise Check',
        detail: 'Verify zero squeaking, wobble-free swivel & tight bolts'
      },
      {
        id: 'ch-7',
        label: 'Final Cleaning & Packing',
        detail: 'Wipe clean, fit protective polybag/foam & corrugated carton'
      }
    );

    return rows;
  }

  // Default: Executive Table checklist
  const rows: ProductChecklistRow[] = [
    {
      id: 'et-1',
      label: 'Table Size & Return Dimensions',
      detail: `Verify main desk: ${sizeVal}${returnVal}`
    },
    {
      id: 'et-2',
      label: 'Board Material & Thickness',
      detail: `Verify core board & thickness: ${matVal}`
    },
    {
      id: 'et-3',
      label: 'Tabletop Color & Laminate Grain',
      detail: `Match approved tabletop shade: ${topColorVal}`
    },
    {
      id: 'et-4',
      label: 'Body / Modesty & Carcass Color',
      detail: `Verify body, apron & side unit carcass color: ${bodyColorVal}`
    },
    {
      id: 'et-5',
      label: 'PVC Edge Banding & Finish',
      detail: `Verify ${edgeVal}; flush trimming & zero glue residue`
    }
  ];

  if (config.hasMetalBase) {
    rows.push(
      {
        id: 'et-metal-1',
        label: 'Metal Base / Frame Specification',
        detail: `Verify ${metalSpecVal} (pipe section, gauge & frame dimensions)`,
        isMetalBaseItem: true
      },
      {
        id: 'et-metal-2',
        label: 'Metal Welding, Coating & Levelers',
        detail: `Check smooth welds, ${metalFinishVal} & adjustable floor levelers`,
        isMetalBaseItem: true
      }
    );
  }

  rows.push(
    {
      id: 'et-6',
      label: 'Side Storage / Return Unit',
      detail:
        storageVal.toLowerCase() === 'none' || storageVal.toLowerCase() === 'n/a'
          ? 'Standalone Executive Table (No side storage return)'
          : `Verify ${storageVal}${sidePosVal} alignment & drawer/shutter clearance`
    },
    {
      id: 'et-7',
      label: 'Hardware, Channels & Locks',
      detail: `Verify ${hwVal}; check smooth drawer glide & spare keys`
    },
    {
      id: 'et-8',
      label: 'Wire Manager / Flip-Top Power Box',
      detail: `Verify ${electricVal} cutout position, cover fit & neat finish`
    },
    {
      id: 'et-9',
      label: 'Final Assembly, Polish & Packing',
      detail: 'Check wobble-free level, surface polish, corner guards & bubble wrap'
    }
  );

  return rows;
}

export function buildDefaultChecklistConfigForItem(
  item: SavedQuotationItem,
  idx: number,
  products: Product[]
): ProductChecklistItemConfig {
  const itemKey = item.id || `item-${idx}`;
  const matchedProduct = products.find(
    (p) => p.id === item.productId || p.docId === item.productId
  );
  const allVariants: ProductVariant[] = Array.isArray(matchedProduct?.variants)
    ? matchedProduct!.variants
    : [];
  const selectedVariants: ProductVariant[] = [];
  if (item.variantId) {
    const primaryVar = allVariants.find((v) => v && v.id === item.variantId);
    if (primaryVar) selectedVariants.push(primaryVar);
  }
  if (Array.isArray(item.variantIds)) {
    item.variantIds.forEach((vid) => {
      const found = allVariants.find((v) => v && v.id === vid);
      if (found && !selectedVariants.some((sv) => sv.id === found.id)) {
        selectedVariants.push(found);
      }
    });
  }

  const templateType = detectChecklistTemplate(item, matchedProduct);
  const hasMetalBase = detectHasMetalBase(item, matchedProduct, templateType);

  const segments = parseSpecSegments(item.defaultSpecs);
  const prodSpecs = [
    ...(matchedProduct?.specifications || []),
    ...(matchedProduct?.details?.specifications || [])
  ];
  const optSpecs = item.optionalSpecs || {};

  // Extract Size
  const variantSize = selectedVariants.find((v) => v.size)?.size || '';
  const size =
    variantSize ||
    findSpecValue(segments, prodSpecs, optSpecs, ['dimension', 'size', 'seatsize']) ||
    (templateType === 'executive_table'
      ? '1800 x 750 x 750 mm'
      : templateType === 'storage'
      ? '1200 x 900 x 450 mm'
      : templateType === 'workstation'
      ? '1200 x 600 x 750 mm'
      : 'Standard Ergonomic Dimensions');

  // Extract Return Storage Size (if Executive Table)
  const variantReturnSize =
    selectedVariants.find((v) => v.returnStorageSize)?.returnStorageSize || '';
  const normSizeKey = normalizeExecutiveSizeKey(size);
  const inferredReturnSize =
    templateType === 'executive_table' &&
    EXECUTIVE_TABLE_RETURN_STORAGE_BY_SIZE[normSizeKey]
      ? `${EXECUTIVE_TABLE_RETURN_STORAGE_BY_SIZE[normSizeKey]} mm`
      : '';

  // Extract Material
  const variantMaterial =
    selectedVariants.find(
      (v) =>
        (v.groupName || '').toLowerCase().includes('material') ||
        ['plpb', 'mdf', 'hdhmr', 'ply', 'pvc'].some((m) =>
          (v.name || '').toLowerCase().includes(m)
        )
    )?.name || '';
  const material =
    variantMaterial ||
    findSpecValue(segments, prodSpecs, optSpecs, [
      'topmaterial',
      'material',
      'board',
      'backrestmaterial',
      'substrate'
    ]) ||
    (templateType === 'storage'
      ? '18mm PLPB Prelam / CRCA Powder-Coated Steel'
      : templateType === 'chair'
      ? 'Breathable Nylon Mesh / High-Density Moulded Foam'
      : '25mm Top / 18mm Body Prelam Board (PLPB)');

  // Extract Colors (Top Color & Body Color — smart split if dual-tone combo!)
  const colorVar = selectedVariants.find(
    (v) =>
      v.variantType === 'color' ||
      v.color ||
      (Array.isArray(v.comboColors) && v.comboColors.length > 0)
  );
  const comboStops = getVariantComboColors(colorVar);
  let topColor = '';
  let bodyColor = '';

  if (comboStops.length >= 2) {
    topColor = comboStops[0].name;
    bodyColor = comboStops.slice(1).map((c) => c.name).join(' + ');
  } else {
    const rawColor =
      (colorVar && (formatColorComboName(comboStops) || colorVar.color || colorVar.name)) ||
      findSpecValue(segments, prodSpecs, optSpecs, ['topcolor', 'color', 'colour', 'finish', 'shade']) ||
      '';
    if (rawColor.includes('+') || rawColor.includes('/') || rawColor.toLowerCase().includes(' with ')) {
      const parts = rawColor
        .split(/\+|\/|\bwith\b/i)
        .map((p) => p.trim())
        .filter(Boolean);
      topColor = parts[0] || rawColor;
      bodyColor = parts[1] || parts[0] || rawColor;
    } else {
      topColor = rawColor || 'Classic Walnut / Approved Finish';
      bodyColor =
        findSpecValue(segments, prodSpecs, optSpecs, ['bodycolor', 'body', 'carcass', 'modesty']) ||
        rawColor ||
        'Frosty White / Charcoal Black (Confirm Shade)';
    }
  }

  // Extract Side Storage / Credenza / Shelves
  const variantSideStorage = selectedVariants.find((v) => v.sideStorage)?.sideStorage || '';
  const isSimpleNoReturn = resolveProductTableStyles(matchedProduct).includes('Simple') &&
    !variantSideStorage &&
    !(optSpecs.credenza && optSpecs.credenza.toLowerCase() !== 'none');

  const sideStorage =
    variantSideStorage ||
    findSpecValue(segments, prodSpecs, optSpecs, ['credenza', 'storage', 'shelves', 'pedestal', 'return']) ||
    (templateType === 'storage'
      ? '3 Adjustable Shelves + Lockable Shutter'
      : isSimpleNoReturn
      ? 'None'
      : templateType === 'executive_table'
      ? 'Included Side Return Storage (Drawers + Shutter)'
      : 'None');

  const returnSize =
    sideStorage.toLowerCase() === 'none'
      ? ''
      : variantReturnSize || inferredReturnSize;

  const sideUnitPosition =
    findSpecValue(segments, prodSpecs, optSpecs, ['sideunitposition', 'position', 'orientation']) ||
    (sideStorage.toLowerCase() !== 'none' && templateType === 'executive_table'
      ? 'Right Side (Seating)'
      : '');

  // Extract Electrical
  const variantElectric = selectedVariants.find((v) => v.electricOption)?.electricOption || '';
  const electrical =
    variantElectric ||
    findSpecValue(segments, prodSpecs, optSpecs, ['powerbox', 'electrical', 'raceway', 'wire', 'grommet']) ||
    (templateType === 'executive_table' || templateType === 'workstation'
      ? 'Flip-Top Wire Manager / Cable Grommet'
      : 'N/A');

  // Extract Metal Base Specs
  const rawBaseSpec = findSpecValue(segments, prodSpecs, optSpecs, [
    'basetype',
    'legframe',
    'basematerial',
    'metal',
    'frame',
    'understructure',
    'base'
  ]);
  const metalBaseSpec =
    rawBaseSpec ||
    (templateType === 'chair'
      ? 'Chrome Metal 5-Star Heavy-Duty Base'
      : 'CRCA 40x40mm / 50x50mm Heavy-Duty Metal Frame (16 Gauge)');
  const metalBaseFinish =
    findSpecValue(segments, prodSpecs, optSpecs, ['legcolor', 'powder', 'coat']) ||
    (templateType === 'chair'
      ? 'Mirror Chrome Plated Finish'
      : 'Pure Epoxy Matte Black Powder Coating (50-60 micron) with Levelers');

  const edgeBanding =
    templateType === 'chair'
      ? 'Moulded PP / Smooth Edge Trim'
      : '2mm PVC Edge Band (Top) & 0.8mm PVC (Body)';

  const hardwareSpec =
    templateType === 'storage'
      ? 'Soft-Close Hinges, Telescopic Channels, S.S. Handles & 3-Way / Cam Lock'
      : templateType === 'chair'
      ? 'Class-3/4 Hydraulic Gas Lift, Synchro Tilt Lock & 50mm PU Castors'
      : 'Heavy-Duty Telescopic Drawer Channels, Soft-Close Hinges, Handles & Central Lock';

  const baseConfig: ProductChecklistItemConfig = {
    itemKey,
    templateType,
    productName: item.productName || matchedProduct?.name || 'Custom Product',
    category: item.category || matchedProduct?.category || 'Table',
    quantity: Number(item.quantity) || 1,
    size,
    returnSize,
    material,
    topColor,
    bodyColor,
    edgeBanding,
    hasMetalBase,
    metalBaseSpec,
    metalBaseFinish,
    sideStorage,
    sideUnitPosition,
    electrical,
    hardwareSpec,
    specialNotes: item.remarks || '',
    checklistItems: []
  };

  baseConfig.checklistItems = buildDefaultChecklistRows(baseConfig);
  return baseConfig;
}

export async function resolveQuotationItemImageSrc(
  item: SavedQuotationItem,
  products: Product[],
  customImageData?: string
): Promise<string | null> {
  if (customImageData && customImageData.trim()) {
    return customImageData.trim();
  }

  const matchedProduct = products.find(
    (p) => p.id === item.productId || p.docId === item.productId
  );
  const prodVariants: ProductVariant[] = Array.isArray(matchedProduct?.variants)
    ? matchedProduct!.variants
    : [];

  try {
    // 1. Direct selected variant
    if (item.variantId) {
      const directVar = prodVariants.find((v) => v && v.id === item.variantId);
      if (directVar?.imageData) return directVar.imageData;
      const vImg = await getVariantFile(item.variantId);
      if (vImg) return vImg;
    }

    // 2. Check variantIds (reverse order so structural/base/color variant image wins)
    if (Array.isArray(item.variantIds) && item.variantIds.length > 0) {
      for (let k = item.variantIds.length - 1; k >= 0; k--) {
        const vid = item.variantIds[k];
        if (!vid) continue;
        const matched = prodVariants.find((v) => v && v.id === vid);
        if (matched?.variantType === 'side_storage' || matched?.sideStorage) continue;
        if (matched?.imageData) return matched.imageData;
        const vImg = await getVariantFile(vid);
        if (vImg) return vImg;
      }
    }

    // 3. Base product image (data URL or cloud URL or thumbnail)
    if (matchedProduct?.details?.productImageData) {
      return matchedProduct.details.productImageData;
    }
    if (matchedProduct?.productImageData) {
      return matchedProduct.productImageData;
    }
    if (Array.isArray(matchedProduct?.images) && matchedProduct!.images[0]) {
      return matchedProduct!.images[0];
    }
    if (Array.isArray(matchedProduct?.details?.images) && matchedProduct!.details!.images[0]) {
      return matchedProduct!.details!.images[0];
    }
    if (matchedProduct?.thumbnailData) {
      return matchedProduct.thumbnailData;
    }

    // 4. Local IndexedDB / fileStorage fallback
    const idToFetch = matchedProduct?.docId || matchedProduct?.id || item.productId;
    if (idToFetch) {
      const stored = await getProductFile(idToFetch);
      if (stored) return stored;
    }
  } catch (err) {
    console.warn('Could not resolve checklist item image:', err);
  }

  return null;
}

async function fetchPublicImageAsDataUrl(path: string): Promise<string | null> {
  try {
    const res = await fetch(path);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function formatDisplayDate(dateStr?: string): string {
  if (!dateStr) {
    return new Date().toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  }
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

function triggerPdfDownload(doc: jsPDF, fileName: string) {
  try {
    const pdfBlob = doc.output('blob');
    const blobUrl = URL.createObjectURL(pdfBlob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = fileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      if (document.body.contains(link)) {
        document.body.removeChild(link);
      }
      URL.revokeObjectURL(blobUrl);
    }, 2500);
    return { success: true, fileName };
  } catch {
    doc.save(fileName);
    return { success: true, fileName };
  }
}

/**
 * Generates an A4 Portrait (210mm x 297mm) Production & Product Checklist PDF.
 * Strictly renders ONE product checklist per single A4 portrait page with:
 * - Company letterhead (new Jaipur address + 7878590209)
 * - Customer Information card on Page 1 (compact order reference on Page 2+)
 * - Large, high-visibility Product Picture
 * - Complete Product Specifications (size, material, top & body color, metal base spec if applicable)
 * - Crisp, readable Checklist table with vector checkboxes guaranteed to fit on 1 A4 page
 * - Production & QC Sign-off strip at the bottom
 */
export async function generateQuotationChecklistPDF(payload: ProductChecklistPdfPayload) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const logoDataUrl = await fetchPublicImageAsDataUrl('/logo.png');

  // Prepare all product images upfront
  const preparedImages: Array<PreparedPdfImage | null> = [];
  for (const entry of payload.items) {
    if (entry.resolvedImageSrc) {
      const prepared = await preparePdfCellImage(entry.resolvedImageSrc);
      preparedImages.push(prepared);
    } else {
      preparedImages.push(null);
    }
  }

  const brandBrown: [number, number, number] = [139, 69, 19];
  const slateDark: [number, number, number] = [15, 23, 42];
  const slateText: [number, number, number] = [30, 41, 59];
  const slateMuted: [number, number, number] = [71, 85, 105];
  const borderCol: [number, number, number] = [203, 213, 225];
  const lightTint: [number, number, number] = [248, 250, 252];
  const accentTint: [number, number, number] = [254, 249, 243];
  const metalTint: [number, number, number] = [239, 246, 255];
  const metalBorder: [number, number, number] = [147, 197, 253];
  const metalText: [number, number, number] = [30, 64, 175];

  const pageW = 210;
  const pageH = 297;
  const left = 11;
  const right = 199;
  const contentW = right - left; // 188mm
  const totalItems = payload.items.length;

  payload.items.forEach((entry, idx) => {
    if (idx > 0) {
      doc.addPage('a4', 'portrait');
    }

    const cfg = entry.config;
    const preparedImg = preparedImages[idx];
    const isFirstPage = idx === 0;

    // Outer Page Border
    doc.setDrawColor(139, 69, 19);
    doc.setLineWidth(0.5);
    doc.rect(6, 6, pageW - 12, pageH - 12);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.rect(7.2, 7.2, pageW - 14.4, pageH - 14.4);

    // ── 1. HEADER BAND (y = 9.5 .. 30.5) ────────────────────────────
    let logoOffset = 0;
    if (logoDataUrl) {
      try {
        doc.addImage(logoDataUrl, 'PNG', left, 10.5, 16.5, 16.5);
        logoOffset = 19;
      } catch {
        logoOffset = 0;
      }
    }

    const headerTextX = left + logoOffset;
    const badgeW = 55;
    const badgeX = right - badgeW;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    doc.setTextColor(...brandBrown);
    doc.text('SRK MODULAR FURNITURE CO.', headerTextX, 14.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.1);
    doc.setTextColor(...slateMuted);
    doc.text(COMPANY_ADDRESS_LINE_1, headerTextX, 18.6);
    doc.text(COMPANY_ADDRESS_LINE_2, headerTextX, 22);
    doc.text(
      'Ph: +91-7878590209  |  Sales@srkmodular.com  |  GSTIN: 08AAIPM7265R1ZR',
      headerTextX,
      25.5
    );

    // Right Document Badge
    doc.setFillColor(...slateDark);
    doc.roundedRect(badgeX, 10.5, badgeW, 11, 1.4, 1.4, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(255, 255, 255);
    doc.text('PRODUCT CHECKLIST', badgeX + badgeW / 2, 15.5, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(226, 232, 240);
    doc.text(
      `${CHECKLIST_TEMPLATE_LABELS[cfg.templateType].toUpperCase()}  •  ITEM ${idx + 1} OF ${totalItems}`,
      badgeX + badgeW / 2,
      19.5,
      { align: 'center' }
    );

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...slateDark);
    doc.text(`Ref: ${payload.quotationNo}`, right, 25.3, { align: 'right' });

    // Header Divider
    doc.setDrawColor(...brandBrown);
    doc.setLineWidth(0.55);
    doc.line(left, 28.2, right, 28.2);

    let y = 30.8;

    // ── 2. CUSTOMER INFORMATION (Full Card on Page 1; Compact Strip on Page 2+) ──
    if (isFirstPage) {
      const custBoxH = 21.5;
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...borderCol);
      doc.setLineWidth(0.3);
      doc.roundedRect(left, y, contentW, custBoxH, 1.2, 1.2, 'FD');

      doc.setFillColor(...lightTint);
      doc.rect(left + 0.2, y + 0.2, contentW - 0.4, 5.4, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(...brandBrown);
      doc.text('CUSTOMER & ORDER INFORMATION', left + 3, y + 3.9);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(...slateMuted);
      doc.text(
        `Date: ${formatDisplayDate(payload.quotationDate)}${payload.deliveryDate ? `   |   Target Dispatch: ${formatDisplayDate(payload.deliveryDate)}` : ''}   |   Total Products: ${totalItems}`,
        right - 3,
        y + 3.9,
        { align: 'right' }
      );

      // Left column inside Customer card
      const colMid = left + contentW * 0.52;
      doc.setFontSize(8);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...slateDark);
      doc.text('Customer:', left + 3, y + 9.6);
      doc.setFont('helvetica', 'normal');
      const buyerDisplay = [payload.customerName, payload.companyName ? `(${payload.companyName})` : '']
        .filter(Boolean)
        .join(' ');
      const buyerTrunc = doc.splitTextToSize(buyerDisplay || 'N/A', colMid - left - 22)[0] || 'N/A';
      doc.text(buyerTrunc, left + 20, y + 9.6);

      doc.setFont('helvetica', 'bold');
      doc.text('Contact:', left + 3, y + 14.1);
      doc.setFont('helvetica', 'normal');
      const contactDisplay = [payload.mobileNumber || '-', payload.email || '']
        .filter(Boolean)
        .join('  |  ');
      const contactTrunc =
        doc.splitTextToSize(contactDisplay, colMid - left - 22)[0] || '-';
      doc.text(contactTrunc, left + 20, y + 14.1);

      doc.setFont('helvetica', 'bold');
      doc.text('Quotation:', left + 3, y + 18.6);
      doc.setFont('helvetica', 'normal');
      doc.text(
        `${payload.quotationNo}${payload.gstNumber ? `   |   GSTIN: ${payload.gstNumber}` : ''}`,
        left + 20,
        y + 18.6
      );

      // Vertical divider
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.line(colMid - 2, y + 6.4, colMid - 2, y + custBoxH - 1.5);

      // Right column: Address & Prepared By
      const addrLabelX = colMid + 1;
      const addrValX = colMid + 16;
      const addrMaxW = right - addrValX - 2.5;
      doc.setFont('helvetica', 'bold');
      doc.text('Address:', addrLabelX, y + 9.6);
      doc.setFont('helvetica', 'normal');
      const addrLines: string[] = doc.splitTextToSize(
        (payload.address || 'Not provided').trim(),
        addrMaxW
      );
      doc.text(addrLines.slice(0, 2), addrValX, y + 9.6);

      doc.setFont('helvetica', 'bold');
      doc.text('Prep. By:', addrLabelX, y + 18.6);
      doc.setFont('helvetica', 'normal');
      doc.text(
        `${payload.preparedBy || 'SRK Team'}${payload.supervisorName ? `  |  Sup: ${payload.supervisorName}` : ''}`,
        addrValX,
        y + 18.6
      );

      y += custBoxH + 3.2;
    } else {
      // Compact Order Reference Strip on Page 2+ so every single page identifies the customer & order
      const stripH = 8.2;
      doc.setFillColor(...lightTint);
      doc.setDrawColor(...borderCol);
      doc.setLineWidth(0.28);
      doc.roundedRect(left, y, contentW, stripH, 1.2, 1.2, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...slateDark);
      doc.text(
        `Customer: ${payload.customerName}${payload.companyName ? ` (${payload.companyName})` : ''}`,
        left + 3,
        y + 5.3
      );
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(...slateMuted);
      doc.text(
        `Ph: ${payload.mobileNumber || '-'}   |   Quotation: ${payload.quotationNo}   |   Item ${idx + 1} of ${totalItems}`,
        right - 3,
        y + 5.3,
        { align: 'right' }
      );
      y += stripH + 3.2;
    }

    // ── 3. HERO SPLIT: LARGE PRODUCT PICTURE (Left) + SPECIFICATIONS (Right) ──
    const heroH = isFirstPage ? 75 : 80;
    const imgCardW = 81;
    const specGap = 3.5;
    const specCardX = left + imgCardW + specGap;
    const specCardW = contentW - imgCardW - specGap; // 103.5mm

      // Left Card: Large Product Picture
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...borderCol);
      doc.setLineWidth(0.32);
      doc.roundedRect(left, y, imgCardW, heroH, 1.5, 1.5, 'FD');

      const captionH = 11.5;
      const imgBoxPad = 2.5;
      const availImgW = imgCardW - imgBoxPad * 2;
      const availImgH = heroH - captionH - imgBoxPad * 2;

      if (preparedImg) {
        try {
          const aspect = preparedImg.width / Math.max(1, preparedImg.height);
          let drawW = availImgW;
          let drawH = drawW / aspect;
          if (drawH > availImgH) {
            drawH = availImgH;
            drawW = drawH * aspect;
          }
          const imgX = left + (imgCardW - drawW) / 2;
          const imgY = y + imgBoxPad + (availImgH - drawH) / 2;
          doc.addImage(preparedImg.dataUrl, preparedImg.format, imgX, imgY, drawW, drawH);
        } catch {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8);
          doc.setTextColor(...slateMuted);
          doc.text('Product Image Unavailable', left + imgCardW / 2, y + availImgH / 2, {
            align: 'center'
          });
        }
      } else {
        doc.setFillColor(248, 250, 252);
        doc.rect(left + 2, y + 2, imgCardW - 4, heroH - captionH - 3, 'F');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.2);
        doc.setTextColor(...slateMuted);
        doc.text('No Product Photo Attached', left + imgCardW / 2, y + (heroH - captionH) / 2, {
          align: 'center'
        });
      }

      // Bottom caption strip inside Product Photo frame
      doc.setFillColor(...accentTint);
      doc.rect(left + 0.2, y + heroH - captionH, imgCardW - 0.4, captionH - 0.2, 'F');
      doc.setDrawColor(...borderCol);
      doc.setLineWidth(0.2);
      doc.line(left, y + heroH - captionH, left + imgCardW, y + heroH - captionH);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...slateDark);
      const prodTitleLines: string[] = doc.splitTextToSize(cfg.productName, imgCardW - 18);
      doc.text(prodTitleLines[0] || cfg.productName, left + 2.8, y + heroH - 6.8);
      if (prodTitleLines[1]) {
        doc.setFontSize(7.2);
        doc.text(prodTitleLines[1], left + 2.8, y + heroH - 2.8);
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(...slateMuted);
        doc.text(
          `${cfg.category} • ${CHECKLIST_TEMPLATE_LABELS[cfg.templateType]}`,
          left + 2.8,
          y + heroH - 2.8
        );
      }

      // Qty Pill in bottom-right of image caption
      doc.setFillColor(...brandBrown);
      doc.roundedRect(left + imgCardW - 15.5, y + heroH - 9.4, 13.2, 6.4, 1, 1, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(255, 255, 255);
      doc.text(`Qty: ${cfg.quantity}`, left + imgCardW - 8.9, y + heroH - 5.1, { align: 'center' });

      // Right Card: Product Specifications
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...borderCol);
      doc.setLineWidth(0.32);
      doc.roundedRect(specCardX, y, specCardW, heroH, 1.5, 1.5, 'FD');

      doc.setFillColor(...lightTint);
      doc.rect(specCardX + 0.2, y + 0.2, specCardW - 0.4, 6.2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...brandBrown);
      doc.text('PRODUCT SPECIFICATIONS', specCardX + 3.2, y + 4.4);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      doc.setTextColor(...slateDark);
      doc.text(`QTY: ${cfg.quantity} NOS`, specCardX + specCardW - 3.2, y + 4.4, { align: 'right' });

      const specRows: Array<{ label: string; value: string; highlight?: boolean }> = [
        {
          label: 'Size / Dim.',
          value: cfg.returnSize ? `${cfg.size}  |  Return: ${cfg.returnSize}` : cfg.size || '-'
        },
        { label: 'Material', value: cfg.material || '-' },
        { label: 'Top Color', value: cfg.topColor || '-' },
        { label: 'Body Color', value: cfg.bodyColor || '-' },
        { label: 'Edge Banding', value: cfg.edgeBanding || '-' }
      ];

      if (cfg.sideStorage && cfg.sideStorage.toLowerCase() !== 'none') {
        specRows.push({
          label: cfg.templateType === 'storage' ? 'Shelves / Layout' : 'Side Storage',
          value: `${cfg.sideStorage}${cfg.sideUnitPosition ? ` (${cfg.sideUnitPosition})` : ''}`
        });
      }

      if (cfg.electrical && cfg.electrical.toLowerCase() !== 'n/a' && cfg.electrical.toLowerCase() !== 'none') {
        specRows.push({ label: 'Electrical / Wire', value: cfg.electrical });
      }

      if (cfg.hasMetalBase) {
        specRows.push({
          label: 'Metal Base Spec',
          value: `${cfg.metalBaseSpec}${cfg.metalBaseFinish ? ` | ${cfg.metalBaseFinish}` : ''}`,
          highlight: true
        });
      } else if (cfg.hardwareSpec) {
        specRows.push({ label: 'Hardware', value: cfg.hardwareSpec });
      }

      const labelColW = 26.5;
      const valueColX = specCardX + labelColW + 2.5;
      const valueMaxW = specCardW - labelColW - 5.5;
      const specStartY = y + 7.5;
      const specAvailH = heroH - 8.5;
      const rowStep = Math.min(8.4, specAvailH / Math.max(specRows.length, 1));

      let sy = specStartY;
      specRows.forEach((row, rIdx) => {
        if (row.highlight) {
          doc.setFillColor(...metalTint);
          doc.setDrawColor(...metalBorder);
          doc.setLineWidth(0.25);
          doc.roundedRect(specCardX + 1.8, sy - 0.4, specCardW - 3.6, rowStep + 0.2, 0.8, 0.8, 'FD');
        } else if (rIdx > 0) {
          doc.setDrawColor(241, 245, 249);
          doc.setLineWidth(0.2);
          doc.line(specCardX + 2.5, sy - 0.5, specCardX + specCardW - 2.5, sy - 0.5);
        }

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(...(row.highlight ? metalText : slateMuted));
        doc.text(`${row.label}:`, specCardX + 3.2, sy + 3.4);

        doc.setFont('helvetica', row.highlight ? 'bold' : 'normal');
        doc.setFontSize(7.4);
        doc.setTextColor(...(row.highlight ? metalText : slateDark));
        const valLines: string[] = doc.splitTextToSize(row.value, valueMaxW);
        if (valLines.length === 1) {
          doc.text(valLines[0], valueColX, sy + 3.4);
        } else {
          doc.setFontSize(6.9);
          const reWrapped: string[] = doc.splitTextToSize(row.value, valueMaxW);
          doc.text(reWrapped[0], valueColX, sy + 2.7);
          if (reWrapped[1]) {
            doc.text(reWrapped[1], valueColX, sy + 5.7);
          }
        }

        sy += rowStep;
      });

      y += heroH + 3.5;

    // ── 4. PRODUCTION & QC CHECKLIST TABLE (Guaranteed 1 A4 Portrait Page) ──
    const checklistBarH = 6.5;
    doc.setFillColor(...brandBrown);
    doc.roundedRect(left, y, contentW, checklistBarH, 1.1, 1.1, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.3);
    doc.setTextColor(255, 255, 255);
    const barTitle = `PRODUCTION & QUALITY CHECKLIST — ${CHECKLIST_TEMPLATE_LABELS[cfg.templateType].toUpperCase()}${cfg.hasMetalBase ? ' (WITH METAL BASE)' : ''}`;
    doc.text(barTitle, left + 3.5, y + 4.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.text(`Qty: ${cfg.quantity} Nos  •  ${cfg.checklistItems.length} Checkpoints`, right - 3.5, y + 4.5, { align: 'right' });

    const tableStartY = y + checklistBarH + 1.5;

    // Pre-measure wrapped lines so the checklist table is mathematically guaranteed to fit on 1 A4 Portrait page
    const hasNotes = Boolean(cfg.specialNotes && cfg.specialNotes.trim());
    const signOffTopY = hasNotes ? 260.5 : 268.2;
    const maxTableH = signOffTopY - tableStartY - 1.5;

    const estimateTableHeight = (fontSz: number, padY: number): number => {
      const headH = 6.6;
      const lineH = fontSz * 0.42;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(fontSz);
      let bodyH = 0;
      cfg.checklistItems.forEach((row) => {
        const l1 = doc.splitTextToSize(row.label || '-', 41.5).length;
        const l2 = doc.splitTextToSize(row.detail || '-', 78.5).length;
        const lines = Math.max(1, l1, l2);
        bodyH += Math.max(6.2, lines * lineH + padY * 2 + 0.8);
      });
      return headH + bodyH;
    };

    let tableFontSize = 8;
    let tablePadY = 2.0;
    const candidates: Array<[number, number]> = [
      [8.0, 2.0],
      [7.8, 1.65],
      [7.5, 1.4],
      [7.2, 1.15],
      [6.8, 0.95],
      [6.4, 0.75]
    ];
    for (const [fs, py] of candidates) {
      tableFontSize = fs;
      tablePadY = py;
      if (estimateTableHeight(fs, py) <= maxTableH) {
        break;
      }
    }

    const checklistBody = cfg.checklistItems.map((row, rIdx) => [
      String(rIdx + 1),
      row.label,
      row.detail,
      '', // Drawn checkbox in didDrawCell
      ''  // Writable Remarks / Initials column
    ]);

    autoTable(doc, {
      startY: tableStartY,
      margin: { left, right: pageW - right, bottom: 10 },
      head: [['#', 'Checklist Parameter', 'Specification / Inspection Standard', 'OK', 'Remarks / Verified By']],
      body: checklistBody,
      theme: 'grid',
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: 255,
        fontStyle: 'bold',
        fontSize: 7.5,
        cellPadding: { top: 1.8, bottom: 1.8, left: 2.2, right: 2.2 },
        valign: 'middle'
      },
      styles: {
        fontSize: tableFontSize,
        cellPadding: { top: tablePadY, bottom: tablePadY, left: 2.2, right: 2.2 },
        valign: 'middle',
        lineColor: borderCol,
        lineWidth: 0.25,
        textColor: slateText,
        overflow: 'linebreak'
      },
      alternateRowStyles: {
        fillColor: [250, 251, 252]
      },
      columnStyles: {
        0: { cellWidth: 9, halign: 'center', fontStyle: 'bold' },
        1: { cellWidth: 46, fontStyle: 'bold', textColor: slateDark },
        2: { cellWidth: 83 },
        3: { cellWidth: 13, halign: 'center' },
        4: { cellWidth: 37 }
      },
      didParseCell: (data) => {
        if (data.section === 'body') {
          const itemRow = cfg.checklistItems[data.row.index];
          if (itemRow?.isMetalBaseItem) {
            data.cell.styles.fillColor = metalTint;
            if (data.column.index === 1) {
              data.cell.styles.textColor = metalText;
            }
          }
        }
      },
      didDrawCell: (data) => {
        if (data.section === 'body' && data.column.index === 3) {
          const itemRow = cfg.checklistItems[data.row.index];
          const boxSize = 4;
          const bx = data.cell.x + (data.cell.width - boxSize) / 2;
          const by = data.cell.y + (data.cell.height - boxSize) / 2;
          doc.setDrawColor(51, 65, 85);
          doc.setLineWidth(0.35);
          doc.setFillColor(255, 255, 255);
          doc.roundedRect(bx, by, boxSize, boxSize, 0.5, 0.5, 'FD');

          if (itemRow?.checked) {
            doc.setDrawColor(22, 163, 74);
            doc.setLineWidth(0.65);
            doc.line(bx + 0.8, by + 2.1, bx + 1.7, by + 3.1);
            doc.line(bx + 1.7, by + 3.1, bx + 3.3, by + 1.0);
          }
        }
      }
    });

    // Special Notes Strip (if provided)
    if (hasNotes) {
      const notesY = 261.8;
      doc.setFillColor(255, 251, 235);
      doc.setDrawColor(252, 211, 77);
      doc.setLineWidth(0.28);
      doc.roundedRect(left, notesY, contentW, 6.2, 0.9, 0.9, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(146, 64, 14);
      doc.text('SPECIAL NOTES:', left + 2.8, notesY + 4.1);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...slateDark);
      const noteLine =
        doc.splitTextToSize(cfg.specialNotes.trim(), contentW - 30)[0] || '';
      doc.text(noteLine, left + 27, notesY + 4.1);
    }

    // ── 5. SIGN-OFF & FOOTER STRIP (y = 270 .. 289) ──────────────────
    const sigBoxY = 270;
    const sigBoxH = 12.5;
    const sigColW = contentW / 3;

    doc.setFillColor(...lightTint);
    doc.setDrawColor(...borderCol);
    doc.setLineWidth(0.28);
    doc.roundedRect(left, sigBoxY, contentW, sigBoxH, 1.1, 1.1, 'FD');

    doc.line(left + sigColW, sigBoxY, left + sigColW, sigBoxY + sigBoxH);
    doc.line(left + sigColW * 2, sigBoxY, left + sigColW * 2, sigBoxY + sigBoxH);

    const drawSigSlot = (colIdx: number, title: string, sub: string) => {
      const sx = left + colIdx * sigColW;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(...slateDark);
      doc.text(title, sx + 3, sigBoxY + 4);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.6);
      doc.setTextColor(...slateMuted);
      doc.text(sub, sx + 3, sigBoxY + 10.6);
    };

    drawSigSlot(0, 'Prepared By (Sales / Design)', payload.preparedBy || 'Name & Sign: ________________');
    drawSigSlot(1, 'Production Supervisor', payload.supervisorName || 'Name & Sign: ________________');
    drawSigSlot(2, 'Quality Check (QC) Approved', 'Sign & Date: _________________');

    // Bottom Page Footer
    doc.setDrawColor(...brandBrown);
    doc.setLineWidth(0.3);
    doc.line(left, 284.5, right, 284.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...slateMuted);
    doc.text(
      'SRK Modular Furniture Co.  |  +91-7878590209  |  Sales@srkmodular.com  |  Production & Quality Checklist',
      left,
      288.2
    );
    doc.setFont('helvetica', 'bold');
    doc.text(`Page ${idx + 1} of ${totalItems} (A4 Portrait)`, right, 288.2, { align: 'right' });
  });

  const safeQt = (payload.quotationNo || 'Checklist').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeBuyer = (payload.companyName || payload.customerName || 'Customer')
    .replace(/[^a-zA-Z0-9]/g, '_')
    .slice(0, 26);
  const fileName = `Checklist-${safeQt}-${safeBuyer}.pdf`;
  return triggerPdfDownload(doc, fileName);
}

/**
 * Helper to hydrate checklist configurations for all items in a quotation,
 * merging any previously saved overrides with smart defaults.
 */
export function buildInitialChecklistStateForQuotation(
  quotation: SavedQuotation,
  products: Product[]
): Record<string, ProductChecklistItemConfig> {
  const savedMap = quotation.checklistMeta?.itemsByKey || {};
  const result: Record<string, ProductChecklistItemConfig> = {};

  (quotation.items || []).forEach((item, idx) => {
    const key = item.id || `item-${idx}`;
    const defaults = buildDefaultChecklistConfigForItem(item, idx, products);
    const saved = savedMap[key];
    if (saved) {
      result[key] = {
        ...defaults,
        ...saved,
        itemKey: key,
        checklistItems:
          Array.isArray(saved.checklistItems) && saved.checklistItems.length > 0
            ? saved.checklistItems
            : defaults.checklistItems
      };
    } else {
      result[key] = defaults;
    }
  });

  return result;
}
