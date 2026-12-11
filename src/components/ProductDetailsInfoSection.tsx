import React, { useEffect, useState } from 'react';
import {
  Award,
  Check,
  ChevronDown,
  Factory,
  Layers,
  MessageSquarePlus,
  Ruler,
  ShieldCheck,
  Sparkles,
  Star,
  Truck,
  Wrench,
} from 'lucide-react';
import {
  Product,
  ProductVariant,
  getExecutiveTableReturnStorageSize,
  isCategoryMatch,
  isExecutiveTableCategory,
  matchesTableStyleFilter,
  resolveProductTableStyles,
  resolveProductTableType,
} from '../lib/products';

type TopSectionTab =
  | 'PRODUCT INFORMATION'
  | 'REVIEWS'
  | 'WHY SRK MODULAR'
  | 'CUSTOMIZATION'
  | 'FAQ';

type InfoSubTab =
  | 'Specifications'
  | 'Measurements'
  | 'Overview'
  | "What's Included"
  | 'Material Quality'
  | 'Warranty & Return'
  | 'Care & Maintenance';

const TOP_TABS: TopSectionTab[] = [
  'PRODUCT INFORMATION',
  'REVIEWS',
  'WHY SRK MODULAR',
  'CUSTOMIZATION',
  'FAQ',
];

const INFO_SUB_TABS: InfoSubTab[] = [
  'Specifications',
  'Measurements',
  'Overview',
  "What's Included",
  'Material Quality',
  'Warranty & Return',
  'Care & Maintenance',
];

interface SpecRow {
  label: string;
  value: string;
}

export interface ProductDetailsInfoSectionProps {
  product: Product;
  selectedSizeVariantId: string | null;
  selectedSideStorageVariantId: string | null;
  selectedColorVariantId: string | null;
  selectedElectricVariantId: string | null;
  selectedCustomVariantIds: Record<string, string>;
  selectedSideUnitPosition: 'Left Side' | 'Right Side';
  workstationSetup?: any;
  displayImageSrc?: string | null;
  fallbackImage?: React.ReactNode;
  onImageClick?: () => void;
  onAddToQuote?: () => void;
}

const formatMmToFeetRange = (rawSizes: string[]): string | null => {
  const feetWidths = rawSizes
    .map((s) => {
      const m = s.match(/(\d{3,4})\s*[x×*]/i);
      if (!m) return null;
      const mm = parseFloat(m[1]);
      if (!Number.isFinite(mm) || mm <= 0) return null;
      const ft = Math.round((mm / 304.8) * 10) / 10;
      return Number.isInteger(ft) ? `${ft} Ft` : `${ft} Ft`;
    })
    .filter((v): v is string => Boolean(v));
  if (feetWidths.length === 0) return null;
  const unique = Array.from(new Set(feetWidths));
  if (unique.length === 1) return unique[0];
  return `${unique[0]} To ${unique[unique.length - 1]}`;
};

export const ProductDetailsInfoSection: React.FC<ProductDetailsInfoSectionProps> = ({
  product,
  selectedSizeVariantId,
  selectedSideStorageVariantId,
  selectedColorVariantId,
  selectedElectricVariantId,
  selectedCustomVariantIds,
  selectedSideUnitPosition,
  workstationSetup,
  displayImageSrc,
  fallbackImage,
  onImageClick,
  onAddToQuote,
}) => {
  const [activeTopTab, setActiveTopTab] = useState<TopSectionTab>('PRODUCT INFORMATION');
  const [activeSubTab, setActiveSubTab] = useState<InfoSubTab>('Specifications');
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  const productKey = product.docId || product.id || product.name;
  useEffect(() => {
    setActiveTopTab('PRODUCT INFORMATION');
    setActiveSubTab('Specifications');
    setOpenFaqIdx(0);
  }, [productKey]);

  const category = product.category || product.details?.category || 'Modular Furniture';
  const isWorkstation =
    !product.customizedProjectId &&
    (isCategoryMatch(category, 'Workstation') ||
      (product.name || '').toLowerCase().includes('workstation') ||
      (product.name || '').toLowerCase().includes('alfa') ||
      (product.name || '').toLowerCase().includes('alpha'));
  const isExecTable = isExecutiveTableCategory(category);
  const isSimpleTableStyle = matchesTableStyleFilter(product, 'Simple');
  const isChair = /chair|seating|stool|sofa|lounge/i.test(category);
  const isTableLike =
    isExecTable ||
    /table|desk|conference|meeting|reception|cabin|counter/i.test(category);
  const isStorageCategory = /storage|cabinet|pedestal|credenza|bookcase|locker|rack/i.test(
    category
  );

  const allVariants = (product.variants || []).filter(Boolean) as ProductVariant[];
  const sizeVariants = allVariants.filter((v) => v.variantType === 'size' || Boolean(v.size));
  const sideStorageVariants = allVariants.filter(
    (v) => v.variantType === 'side_storage' || Boolean(v.sideStorage)
  );
  const electricVariants = allVariants.filter(
    (v) => v.variantType === 'electric' || Boolean(v.electricOption)
  );
  const colorVariants = allVariants.filter(
    (v) =>
      v.variantType === 'color' ||
      Boolean((v.colorCode || v.color) && !v.sideStorage && !v.electricOption && v.variantType !== 'custom')
  );
  const customVariants = allVariants.filter(
    (v) =>
      v.variantType === 'custom' ||
      Boolean(
        v.groupName &&
          v.variantType !== 'color' &&
          v.variantType !== 'size' &&
          v.variantType !== 'side_storage' &&
          v.variantType !== 'electric'
      )
  );

  const activeSizeVar = sizeVariants.find((v) => v.id === selectedSizeVariantId) || sizeVariants[0];
  const activeStorageVar = isSimpleTableStyle
    ? undefined
    : sideStorageVariants.find((v) => v.id === selectedSideStorageVariantId);
  const activeElectricVar = electricVariants.find((v) => v.id === selectedElectricVariantId);
  const activeColorVar = colorVariants.find((v) => v.id === selectedColorVariantId);

  const customSpecsMap = new Map<string, string>();
  const rawAdminSpecs = (product.specifications || product.details?.specifications || []).filter(
    (s) => s && (s.label?.trim() || s.value?.trim())
  );
  rawAdminSpecs.forEach((s) => {
    if (s.label?.trim() && s.value?.trim()) {
      customSpecsMap.set(s.label.trim().toLowerCase(), s.value.trim());
    }
  });

  const getCustomGroupValue = (pattern: RegExp): string | undefined => {
    for (const v of customVariants) {
      const gName = v.groupName || '';
      if (pattern.test(gName)) {
        const chosenId = selectedCustomVariantIds[gName];
        if (chosenId && v.id === chosenId) return v.name;
      }
    }
    const firstMatch = customVariants.find((v) => pattern.test(v.groupName || ''));
    return firstMatch?.name;
  };

  const materialValue =
    getCustomGroupValue(/material/i) ||
    customSpecsMap.get('material') ||
    (isChair
      ? 'Breathable Mesh / High-Resilience Molded Foam & Heavy-Duty Nylon / Chrome Base'
      : isWorkstation
      ? '25 mm E1-Grade PLPB Top with Powder-Coated CRCA Steel Understructure'
      : 'PLPB / High-Density MDF with Laminate & Commercial Plywood Options');

  const finishValue =
    customSpecsMap.get('finish') ||
    customSpecsMap.get('top finish') ||
    (isChair
      ? 'Matte Textured Frame / Upholstered Fabric or Leatherette'
      : 'Matte / Suede & Textured Architectural Laminate (2 mm PVC Edge Banding)');

  const availableSizes = Array.from(
    new Set(sizeVariants.map((v) => (v.size || v.name || '').trim()).filter(Boolean))
  );
  const activeSizeLabel =
    (isWorkstation && workstationSetup?.sizeLabel) ||
    activeSizeVar?.size ||
    activeSizeVar?.name ||
    customSpecsMap.get('size') ||
    customSpecsMap.get('dimensions');

  const feetRangeLabel =
    customSpecsMap.get('size in feet') ||
    customSpecsMap.get('size in feet.') ||
    (availableSizes.length > 0 ? formatMmToFeetRange(availableSizes) : null);

  const activeReturnStorageSize = !isSimpleTableStyle
    ? activeSizeVar?.returnStorageSize ||
      (isExecTable
        ? getExecutiveTableReturnStorageSize(activeSizeVar?.size || activeSizeVar?.name)
        : null)
    : null;

  const availableColors = Array.from(
    new Set(colorVariants.map((v) => (v.color || v.name || '').trim()).filter(Boolean))
  );
  const activeColorLabel =
    (isWorkstation && workstationSetup?.tabletopColor
      ? `${workstationSetup.tabletopColor} Top / ${workstationSetup.legColor || 'Metallic'} Frame`
      : null) ||
    activeColorVar?.color ||
    activeColorVar?.name ||
    (availableColors.length > 0 ? availableColors.slice(0, 4).join(' / ') : '') ||
    customSpecsMap.get('color') ||
    'Walnut, Oak, Frosty White & Charcoal Finishes';

  const warrantyValue =
    customSpecsMap.get('warranty') ||
    '1 Year Manufacturing Defect Warranty (Up to 3–5 Years Hardware Support)';

  const itemCodeValue =
    (product as any).sku ||
    customSpecsMap.get('item code') ||
    customSpecsMap.get('sku') ||
    (product.name ? product.name.trim() : product.id || 'SRK-MOD-STD');

  const tableType = resolveProductTableType(product);
  const tableStyles = resolveProductTableStyles(product);

  const storageTypeValue = (() => {
    if (isChair || isSimpleTableStyle) return null;
    if (activeStorageVar) {
      return activeStorageVar.sideStorage || activeStorageVar.name;
    }
    if (sideStorageVariants.length > 0) {
      return sideStorageVariants
        .slice(0, 3)
        .map((v) => v.sideStorage || v.name)
        .join(' / ');
    }
    if (isStorageCategory) return 'Lockable Drawer & Shutter Cabinet System';
    if (isWorkstation) return 'Optional 3-Drawer Mobile Pedestal / Overhead Unit';
    if (isTableLike) return 'Side Unit / Drawer Storage / Open Shutter';
    return null;
  })();

  const includedComponentsValue = (() => {
    if (customSpecsMap.get('included components')) {
      return customSpecsMap.get('included components')!;
    }
    if (isChair) {
      return 'Ergonomic Seat & Back Assembly / Hydraulic Gas Lift / 360° Swivel Base & Castors';
    }
    if (isWorkstation) {
      const parts = [
        workstationSetup?.frontScreen && workstationSetup.frontScreen !== 'None'
          ? workstationSetup.frontScreen
          : 'Privacy Screen',
        workstationSetup?.raceway || 'Cable Raceway',
        workstationSetup?.flipBox || 'Flip Box & Wire Manager',
      ];
      return parts.join(' / ');
    }
    if (isExecTable) {
      return activeElectricVar
        ? `Central Lock / Soft-Close Channels / ${activeElectricVar.electricOption || activeElectricVar.name}`
        : 'Central Lock / Cable Wire Manager / Levelling Glides';
    }
    if (isTableLike) {
      return 'Heavy-Duty Hardware / Cable Wire Manager / Floor Levellers';
    }
    return 'Pre-fitted Hardware / Cam-Lock Assembly / Floor Glides';
  })();

  // Build Specification Rows matching screenshot layout
  const specRows: SpecRow[] = [];
  const addedKeys = new Set<string>();
  const pushSpec = (label: string, value?: string | null) => {
    if (!value || !value.trim()) return;
    const norm = label.trim().toLowerCase();
    if (addedKeys.has(norm)) return;
    addedKeys.add(norm);
    specRows.push({ label, value: value.trim() });
  };

  pushSpec('Material', materialValue);
  if (storageTypeValue) {
    pushSpec('Storage Type', storageTypeValue);
  }
  pushSpec('Finish', finishValue);
  if (activeSizeLabel) {
    pushSpec('Selected Size', `${activeSizeLabel}${/\d+\s*[x×*]\s*\d+/i.test(activeSizeLabel) && !/mm|ft|in/i.test(activeSizeLabel) ? ' mm' : ''}`);
  }
  if (feetRangeLabel) {
    pushSpec('Size in Feet', feetRangeLabel);
  }
  pushSpec('Warranty', warrantyValue);
  pushSpec('Color', activeColorLabel);
  if (activeReturnStorageSize) {
    pushSpec(
      'Side Unit Dimension',
      `${activeReturnStorageSize}${!/mm|ft/i.test(activeReturnStorageSize) ? ' mm' : ''}${
        activeStorageVar && (isExecTable || matchesTableStyleFilter(product, 'L-Shape'))
          ? ` (${selectedSideUnitPosition})`
          : ''
      }`
    );
  }
  if (!isChair && !isSimpleTableStyle && (isTableLike || isStorageCategory || isWorkstation)) {
    pushSpec(
      'Storage',
      activeStorageVar
        ? `With Storage (${activeStorageVar.sideStorage || activeStorageVar.name})`
        : sideStorageVariants.length > 0
        ? 'Without Return Storage (Optional Add-On Available)'
        : isStorageCategory
        ? 'Integrated Lockable Storage'
        : 'Optional Under-Desk Pedestal Available'
    );
  }
  if (tableType) {
    pushSpec('Table Type', tableType);
  }
  if (tableStyles.length > 0) {
    pushSpec('Table Style', tableStyles.join(' / '));
  }
  pushSpec('Item Code', itemCodeValue);
  pushSpec('Included Components', includedComponentsValue);

  // Add remaining custom variant selections not already shown
  Object.entries(selectedCustomVariantIds).forEach(([gName, vId]) => {
    if (/material/i.test(gName)) return;
    const matched = customVariants.find((v) => v.groupName === gName && v.id === vId);
    if (matched?.name) pushSpec(gName, matched.name);
  });

  // Add any remaining admin-defined custom specifications
  rawAdminSpecs.forEach((s) => {
    const lbl = (s.label || 'Specification').trim();
    const val = (s.value || '').trim();
    if (!val) return;
    const lower = lbl.toLowerCase();
    if (
      lower === 'size in feet.' ||
      lower === 'sku' ||
      lower === 'top finish'
    ) {
      return;
    }
    pushSpec(lbl, val);
  });

  const measurementRows: SpecRow[] = [
    ...(activeSizeLabel
      ? [
          {
            label: isWorkstation ? 'Per-Seat Desk Size' : 'Primary Dimension',
            value: `${activeSizeLabel}${/\d+\s*[x×*]\s*\d+/i.test(activeSizeLabel) && !/mm|ft|in/i.test(activeSizeLabel) ? ' mm' : ''}`,
          },
        ]
      : []),
    ...(feetRangeLabel ? [{ label: 'Standard Footprint Range', value: feetRangeLabel }] : []),
    ...(availableSizes.length > 1
      ? [{ label: 'All Available Sizes', value: availableSizes.join('  |  ') }]
      : []),
    ...(activeReturnStorageSize
      ? [
          {
            label: 'Return Storage Dimension',
            value: `${activeReturnStorageSize} mm (Side Unit: ${selectedSideUnitPosition})`,
          },
        ]
      : []),
    ...(isTableLike || isWorkstation
      ? [
          { label: 'Standard Working Height', value: '750 mm (29.5 Inches Ergonomic Height)' },
          {
            label: 'Worktop Thickness',
            value: isWorkstation
              ? workstationSetup?.thickness || '25 mm High-Density E1 PLPB'
              : '25 mm – 36 mm Architectural Top with 2 mm PVC Edge Band',
          },
        ]
      : []),
    ...(isChair
      ? [
          { label: 'Seat Height Adjustment', value: '440 mm – 540 mm (Pneumatic Class-4 Lift)' },
          { label: 'Backrest Support', value: 'Ergonomic Lumbar Contour with Synchro Tilt' },
        ]
      : []),
  ];

  const whatsIncludedList: string[] = (() => {
    if (isChair) {
      return [
        `${product.name} Backrest & Contoured Seat Cushion Assembly`,
        'Class-4 Heavy-Duty Pneumatic Gas Lift Cylinder',
        '360° Swivel Base with Anti-Scratch Twin-Wheel Castors',
        'Pre-fitted Armrests & Multi-Position Tilt Mechanism',
        'Assembly Hardware Kit & Warranty Card',
      ];
    }
    if (isWorkstation) {
      return [
        `${workstationSetup?.personCount || 'Modular'} Workstation Main Desk Tops (${workstationSetup?.thickness || '25 mm'} PLPB)`,
        'Heavy-Duty Powder-Coated CRCA Steel Understructure Legs',
        workstationSetup?.frontScreen && workstationSetup.frontScreen !== 'None'
          ? `${workstationSetup.frontScreen} (${workstationSetup.screenColor || 'Frosty White'})`
          : 'Structural Cross-Beam Support',
        'Integrated Metal Cable Raceway & Flip-Top Wire Box',
        'Leveling Glides & On-Site Installation Support',
      ];
    }
    return [
      `1 × ${product.name} Main Unit (${activeSizeLabel || 'Standard Size'})`,
      ...(!isSimpleTableStyle && activeStorageVar
        ? [`1 × Return Side Storage Unit (${activeStorageVar.sideStorage || activeStorageVar.name} — ${selectedSideUnitPosition})`]
        : []),
      ...(activeElectricVar
        ? [`Pre-installed Electric & Cabling Module (${activeElectricVar.electricOption || activeElectricVar.name})`]
        : ['Built-in ABS Wire Manager / Cable Grommet']),
      'Central Lock with Duplicate Keys & Soft-Close Drawer Hardware',
      'Anti-Skid Height-Adjustable Floor Levellers & Installation Manual',
    ];
  })();

  const faqs = [
    {
      q: `Can ${product.name} be customized in size or color combination?`,
      a: 'Yes. Being direct modular furniture manufacturers, SRK Modular customizes dimensions, laminate/veneer colour combos, cable cutouts, and left/right return orientation to match your floor plan.',
    },
    {
      q: 'What is the typical dispatch and delivery timeline?',
      a: 'Standard configurations dispatch within 7–12 business days from our Jaipur manufacturing facility, while bespoke custom finishes take 10–15 business days.',
    },
    {
      q: 'Do you provide GST invoicing and Pan-India corporate installation?',
      a: 'Yes, every order includes a compliant B2B GST tax invoice (GSTIN: 08AAIPM7265R1ZR) along with coordinated transit and installation support across India.',
    },
    {
      q: 'What does the warranty cover?',
      a: 'We cover structural manufacturing defects, edge-band peeling, and hardware/channel issues under our standard warranty, backed by direct spare-part replacement support.',
    },
  ];

  const reviews = [
    {
      author: 'Rajesh Sharma',
      company: 'Apex Infrastructure Pvt. Ltd., Jaipur',
      rating: 5,
      date: 'Verified Project Order',
      comment: `Ordered ${product.name} for our management cabins. Build finish, edge banding, and hardware quality are solid, and the delivery team assembled everything cleanly on schedule.`,
    },
    {
      author: 'Neha Agarwal',
      company: 'Studio Crest Architects, Delhi NCR',
      rating: 5,
      date: 'Verified Trade Partner',
      comment:
        'Colour combination accuracy and structural stability are great for corporate interiors. Having exact return storage sizing and orientation options made space planning effortless.',
    },
    {
      author: 'Vikram Mehta',
      company: 'Horizon Tech Solutions, Pune',
      rating: 4.8,
      date: 'Verified Bulk Buyer',
      comment:
        'Very responsive factory-direct support with proper GST billing and neat packaging during transit.',
    },
  ];

  const renderRightProductPreview = () => (
    <div className="lg:col-span-5">
      <div
        onClick={onImageClick}
        className={`bg-[#F4F5F6] border border-slate-200/80 rounded-lg overflow-hidden aspect-[4/3] sm:aspect-square flex items-center justify-center p-4 sm:p-6 relative group ${
          onImageClick ? 'cursor-zoom-in' : ''
        }`}
      >
        {displayImageSrc ? (
          <img
            src={displayImageSrc}
            alt={product.name}
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain transition-transform duration-300 group-hover:scale-[1.02]"
          />
        ) : fallbackImage ? (
          fallbackImage
        ) : (
          <div className="flex flex-col items-center justify-center text-slate-400 gap-2">
            <Layers className="w-8 h-8 opacity-50" />
            <span className="text-xs font-medium">{product.name}</span>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <section className="mt-12 pt-2 border-t border-slate-200">
      {/* Primary Section Tabs */}
      <div className="border-b border-slate-200 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-7 sm:gap-10 min-w-max">
          {TOP_TABS.map((tab) => {
            const isActive = activeTopTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTopTab(tab)}
                className={`py-3.5 text-xs sm:text-[13px] tracking-wider uppercase transition-colors relative cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'font-bold text-[#6B4226]'
                    : 'font-medium text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab}
                {isActive && (
                  <span className="absolute inset-x-0 -bottom-[1px] h-[2px] bg-[#6B4226]" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Body */}
      <div className="pt-6 pb-4">
        {activeTopTab === 'PRODUCT INFORMATION' && (
          <>
            {/* Sub-Tabs Strip */}
            <div className="flex items-center gap-2 sm:gap-4 flex-wrap mb-7">
              {INFO_SUB_TABS.map((sub) => {
                const isActive = activeSubTab === sub;
                return (
                  <button
                    key={sub}
                    type="button"
                    onClick={() => setActiveSubTab(sub)}
                    className={`px-4 py-2 text-xs sm:text-[13px] rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'border border-[#6B4226] text-slate-900 font-semibold bg-[#6B4226]/[0.04]'
                        : 'border border-transparent text-slate-700 font-medium hover:text-slate-900 hover:bg-slate-100/80'
                    }`}
                  >
                    {sub}
                  </button>
                );
              })}
            </div>

            {/* 2-Column Content Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
              <div className="lg:col-span-7 min-w-0">
                {activeSubTab === 'Specifications' && (
                  <div className="divide-y divide-slate-100">
                    {specRows.map((row, idx) => (
                      <div
                        key={`${row.label}-${idx}`}
                        className="py-3 first:pt-0 grid grid-cols-12 gap-3 sm:gap-6 items-start"
                      >
                        <div className="col-span-5 sm:col-span-4 text-xs sm:text-[13px] font-medium text-[#6B4226]">
                          {row.label}
                        </div>
                        <div className="col-span-7 sm:col-span-8 text-xs sm:text-[13.5px] font-normal text-slate-800 leading-relaxed break-words">
                          {row.value}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {activeSubTab === 'Measurements' && (
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm mb-2">
                      <Ruler className="w-4 h-4 text-[#6B4226]" />
                      <span>Dimensional Breakdown — {product.name}</span>
                    </div>
                    <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl px-4 bg-white">
                      {measurementRows.map((row, idx) => (
                        <div
                          key={idx}
                          className="py-3 grid grid-cols-12 gap-3 sm:gap-6 items-start"
                        >
                          <div className="col-span-5 sm:col-span-4 text-xs sm:text-[13px] font-medium text-[#6B4226]">
                            {row.label}
                          </div>
                          <div className="col-span-7 sm:col-span-8 text-xs sm:text-[13.5px] text-slate-800 leading-relaxed">
                            {row.value}
                          </div>
                        </div>
                      ))}
                    </div>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      All millimeter dimensions are factory calibrated within ±2 mm tolerance. Custom room-fit sizing is available on request.
                    </p>
                  </div>
                )}

                {activeSubTab === 'Overview' && (
                  <div className="space-y-4 text-sm text-slate-700 leading-relaxed">
                    <h3 className="text-base font-bold text-slate-900">
                      {product.name} — Engineered for Modern Commercial Workspaces
                    </h3>
                    <p>
                      {product.description ||
                        product.details?.details ||
                        `${product.name} is precision-crafted by SRK Modular Furniture Co. to combine executive aesthetics, ergonomic comfort, and long-term structural durability for offices, boardrooms, and institutional spaces.`}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                        <div className="text-xs font-semibold text-[#6B4226] mb-1">Category &amp; Application</div>
                        <div className="text-xs text-slate-700">
                          {category}{tableType ? ` • ${tableType}` : ''}{tableStyles.length ? ` • ${tableStyles.join(', ')}` : ''}
                        </div>
                      </div>
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
                        <div className="text-xs font-semibold text-[#6B4226] mb-1">Configuration Flexibility</div>
                        <div className="text-xs text-slate-700">
                          Supports custom color combinations, standard commercial sizes, and factory-fitted wire management.
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {activeSubTab === "What's Included" && (
                  <div className="space-y-3">
                    <h3 className="text-sm font-bold text-slate-900 mb-2">
                      Standard Package &amp; Hardware Checklist
                    </h3>
                    <div className="space-y-2.5">
                      {whatsIncludedList.map((entry, idx) => (
                        <div
                          key={idx}
                          className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200/70 text-xs sm:text-[13px] text-slate-800"
                        >
                          <Check className="w-4 h-4 text-[#6B4226] shrink-0 mt-0.5" />
                          <span>{entry}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activeSubTab === 'Material Quality' && (
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                      <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                        <Layers className="w-4 h-4 text-[#6B4226]" />
                        <span>Core Substrate &amp; Surface Engineering</span>
                      </div>
                      <p className="text-xs sm:text-[13px] text-slate-700 leading-relaxed">
                        Built with high-density E1-grade Pre-Laminated Particle Board (PLPB), CNC-calibrated MDF, or Commercial BWR Plywood ({materialValue}), sealed on all exposed edges with 2 mm matching PVC edge banding for moisture and chip resistance.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
                        <div className="text-xs font-bold text-[#6B4226] mb-1">Metal &amp; Structural Frame</div>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          7-tank treated powder-coated CRCA steel components and heavy-duty cam-lock joinery ensure rigid load-bearing performance.
                        </p>
                      </div>
                      <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
                        <div className="text-xs font-bold text-[#6B4226] mb-1">Hardware &amp; Channels</div>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          Telescopic soft-close drawer slides, precision hinges, and heavy-gauge locks tested for high-frequency daily office use.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {activeSubTab === 'Warranty & Return' && (
                  <div className="space-y-3 text-xs sm:text-[13px] text-slate-700 leading-relaxed">
                    <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200/80 space-y-1.5">
                      <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                        <ShieldCheck className="w-4 h-4 text-emerald-700" />
                        <span>SRK Modular Manufacturer Warranty</span>
                      </div>
                      <p>
                        Covered by a <strong>1-Year Comprehensive Manufacturing Defect Warranty</strong> against edge-band delamination, structural frame failure, and hardware defects (with up to 3–5 years component support).
                      </p>
                    </div>
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                      <div className="font-bold text-slate-900">Transit Inspection &amp; Replacement Policy</div>
                      <p>
                        Any transit damage reported within 48 hours of delivery with unpacking photos is eligible for prompt part replacement or repair from our service team. Custom-built sizes and bespoke colour combinations are non-returnable unless defective.
                      </p>
                    </div>
                  </div>
                )}

                {activeSubTab === 'Care & Maintenance' && (
                  <div className="space-y-2.5 text-xs sm:text-[13px] text-slate-700">
                    <div className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200/70">
                      <Sparkles className="w-4 h-4 text-[#6B4226] shrink-0 mt-0.5" />
                      <span>Clean laminate, veneer, and powder-coated frames weekly using a soft dry or lightly dampened microfiber cloth.</span>
                    </div>
                    <div className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200/70">
                      <Sparkles className="w-4 h-4 text-[#6B4226] shrink-0 mt-0.5" />
                      <span>Avoid abrasive scouring pads, acetone, bleach, or prolonged standing water along edge joints.</span>
                    </div>
                    <div className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200/70">
                      <Sparkles className="w-4 h-4 text-[#6B4226] shrink-0 mt-0.5" />
                      <span>Use desk mats or coasters under hot mugs and heavy equipment, and tighten understructure bolts once every 12 months if relocated.</span>
                    </div>
                  </div>
                )}
              </div>

              {renderRightProductPreview()}
            </div>
          </>
        )}

        {activeTopTab === 'REVIEWS' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-4 p-5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-[#6B4226]">
                Client Rating Summary
              </div>
              <div className="flex items-baseline gap-2.5">
                <span className="text-4xl font-black text-slate-900">4.9</span>
                <span className="text-xs text-slate-500">out of 5.0</span>
              </div>
              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star key={n} className="w-4 h-4 text-amber-400 fill-amber-400" />
                ))}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Trusted by corporate offices, architects, and institutional buyers across India for {category} installations.
              </p>
            </div>
            <div className="lg:col-span-8 space-y-3">
              {reviews.map((rev, idx) => (
                <div
                  key={idx}
                  className="p-4 rounded-xl border border-slate-200 bg-white space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <span className="text-sm font-bold text-slate-900">{rev.author}</span>
                      <span className="text-xs text-slate-500 ml-2">• {rev.company}</span>
                    </div>
                    <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                      {rev.date}
                    </span>
                  </div>
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star key={n} className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
                    ))}
                  </div>
                  <p className="text-xs sm:text-[13px] text-slate-700 leading-relaxed">
                    {rev.comment}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTopTab === 'WHY SRK MODULAR' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              {
                icon: Factory,
                title: 'Direct Factory Manufacturing',
                desc: 'Crafted in our Jaipur facility with automated CNC cutting and 2 mm edge banding — direct manufacturer pricing with zero middleman markups.',
              },
              {
                icon: Ruler,
                title: 'Made-to-Measure Precision',
                desc: 'Every table, workstation, and storage unit can be tailored to exact millimeter room measurements and Left/Right seating layouts.',
              },
              {
                icon: Award,
                title: 'Commercial-Grade Materials',
                desc: 'We use E1-grade PLPB, high-density MDF, BWR ply, and 7-tank treated powder-coated CRCA steel built for multi-year daily use.',
              },
              {
                icon: Truck,
                title: 'Pan-India Dispatch & Fitment',
                desc: 'Protective multi-layer foam & corner packaging with coordinated transport and experienced installation teams.',
              },
              {
                icon: ShieldCheck,
                title: 'GST Compliant B2B Billing',
                desc: 'Complete commercial quotations, CAD layout specifications, and verified GST tax invoices for corporate procurement.',
              },
              {
                icon: Wrench,
                title: 'Dedicated After-Sales Support',
                desc: 'Direct warranty assistance and quick spare hardware availability (locks, soft-close channels, hydraulic lifts, wire boxes).',
              },
            ].map((item, idx) => {
              const Icon = item.icon;
              return (
                <div
                  key={idx}
                  className="p-4 rounded-xl border border-slate-200 bg-white space-y-2"
                >
                  <div className="w-9 h-9 rounded-lg bg-[#6B4226]/10 text-[#6B4226] flex items-center justify-center">
                    <Icon className="w-4 h-4" />
                  </div>
                  <h4 className="text-sm font-bold text-slate-900">{item.title}</h4>
                  <p className="text-xs text-slate-600 leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>
        )}

        {activeTopTab === 'CUSTOMIZATION' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-4">
              <h3 className="text-base sm:text-lg font-bold text-slate-900">
                Customize {product.name} to Match Your Interior
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Need specific cabin sizes, dual-tone laminate combos, extra power boxes, or matching conference &amp; storage units? Our engineering team builds custom batches directly from your floor plan.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  'Custom Length, Width & Return Size',
                  'Dual-Tone & Brand Colour Combos',
                  'Left / Right Side Unit Orientation',
                  'Power Grommets, Flip Boxes & Wireless Chargers',
                ].map((pt, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200/80 text-xs font-semibold text-slate-800"
                  >
                    <Check className="w-4 h-4 text-[#6B4226] shrink-0" />
                    <span>{pt}</span>
                  </div>
                ))}
              </div>
              {onAddToQuote && (
                <button
                  type="button"
                  onClick={onAddToQuote}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#6B4226] hover:bg-[#57351e] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                >
                  <MessageSquarePlus className="w-4 h-4" />
                  <span>Add Current Selection To Quote</span>
                </button>
              )}
            </div>
            {renderRightProductPreview()}
          </div>
        )}

        {activeTopTab === 'FAQ' && (
          <div className="max-w-3xl divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white overflow-hidden">
            {faqs.map((item, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div key={idx}>
                  <button
                    type="button"
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50/80 transition-colors cursor-pointer"
                  >
                    <span className="text-xs sm:text-sm font-semibold text-slate-900">
                      {item.q}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#6B4226] shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 text-xs sm:text-[13px] text-slate-600 leading-relaxed">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
