import * as XLSX from 'xlsx';
import {
  EXECUTIVE_TABLE_RETURN_STORAGE_BY_SIZE,
  EXECUTIVE_TABLE_STANDARD_MATERIALS,
  EXECUTIVE_TABLE_STANDARD_SIZES,
  ExecutiveTablePriceMatrix,
  normalizeExecutiveMaterialKey,
  normalizeExecutiveSizeKey,
} from './products';

export interface ExecutiveCostSheetInput {
  modelName: string;
  sizeLabel?: string;
  materialLabel?: string;
  sellingPriceExGst?: number;
  priceMatrix?: ExecutiveTablePriceMatrix | null;
  gstRate?: number;
}

const SQFT_PER_8X4_SHEET = 32;

const SIZE_FT_LABELS: Record<string, string> = {
  '1500x600x750': '5 x 2 feet (1500 x 600 x 750 mm)',
  '1800x750x750': '6 x 2.5 feet (1800 x 750 x 750 mm)',
  '2100x750x750': '7 x 2.5 feet (2100 x 750 x 750 mm)',
  '2400x900x750': '8 x 3 feet (2400 x 900 x 750 mm)',
};

const SIZE_COST_MULTIPLIERS: Record<
  string,
  { boardScale: number; edgeScale: number; hwScale: number; frameAdd: number; labourScale: number; packAdd: number }
> = {
  '1500x600x750': { boardScale: 1.0, edgeScale: 1.0, hwScale: 1.0, frameAdd: 0, labourScale: 1.0, packAdd: 0 },
  '1800x750x750': { boardScale: 1.28, edgeScale: 1.2, hwScale: 1.15, frameAdd: 450, labourScale: 1.15, packAdd: 150 },
  '2100x750x750': { boardScale: 1.52, edgeScale: 1.35, hwScale: 1.25, frameAdd: 850, labourScale: 1.3, packAdd: 300 },
  '2400x900x750': { boardScale: 1.84, edgeScale: 1.55, hwScale: 1.4, frameAdd: 1350, labourScale: 1.48, packAdd: 500 },
};

const MATERIAL_CONFIG: Record<
  string,
  {
    displayName: string;
    sheetRate25mm: number;
    sheetRate18mm: number;
    sheetRate9mm: number;
    sqftRate25mm: number;
    sqftRate18mm: number;
    sqftRate9mm: number;
    needsLaminate: boolean;
    laminateSheetRate: number;
    laminateSqftRate: number;
    costAddonBase5x2: number;
  }
> = {
  PLPB: {
    displayName: 'PLPB (Pre-Laminated Particle Board)',
    sheetRate25mm: 2650,
    sheetRate18mm: 1950,
    sheetRate9mm: 950,
    sqftRate25mm: 82.81,
    sqftRate18mm: 60.94,
    sqftRate9mm: 29.69,
    needsLaminate: false,
    laminateSheetRate: 0,
    laminateSqftRate: 0,
    costAddonBase5x2: 0,
  },
  MDF: {
    displayName: 'MDF + 1mm Decorative Laminate',
    sheetRate25mm: 2550,
    sheetRate18mm: 1850,
    sheetRate9mm: 950,
    sqftRate25mm: 79.69,
    sqftRate18mm: 57.81,
    sqftRate9mm: 29.69,
    needsLaminate: true,
    laminateSheetRate: 860,
    laminateSqftRate: 26.88,
    costAddonBase5x2: 3100,
  },
  HDHMR: {
    displayName: 'HDHMR + 1mm Decorative Laminate',
    sheetRate25mm: 3450,
    sheetRate18mm: 2550,
    sheetRate9mm: 1250,
    sqftRate25mm: 107.81,
    sqftRate18mm: 79.69,
    sqftRate9mm: 39.06,
    needsLaminate: true,
    laminateSheetRate: 860,
    laminateSqftRate: 26.88,
    costAddonBase5x2: 5800,
  },
  'PLY LAMINATE': {
    displayName: 'Commercial / BWR Plywood + 1mm Laminate',
    sheetRate25mm: 4350,
    sheetRate18mm: 3450,
    sheetRate9mm: 1650,
    sqftRate25mm: 135.94,
    sqftRate18mm: 107.81,
    sqftRate9mm: 51.56,
    needsLaminate: true,
    laminateSheetRate: 920,
    laminateSqftRate: 28.75,
    costAddonBase5x2: 9400,
  },
  PVC: {
    displayName: 'PVC / WPC High-Density Board',
    sheetRate25mm: 5750,
    sheetRate18mm: 4650,
    sheetRate9mm: 2250,
    sqftRate25mm: 179.69,
    sqftRate18mm: 145.31,
    sqftRate9mm: 70.31,
    needsLaminate: false,
    laminateSheetRate: 0,
    laminateSqftRate: 0,
    costAddonBase5x2: 12600,
  },
};

export interface RawMaterialBaseRateEntry {
  category: string;
  material: string;
  spec: string;
  baseUnit: 'Sq.Ft.' | 'Rmt' | 'Nos' | 'Pair' | 'Set' | 'Kg' | 'Ltr';
  baseRate: number;
  packEquivalent: string;
}

export const RAW_MATERIAL_MASTER_BASE_RATES: RawMaterialBaseRateEntry[] = [
  // Boards (Per Sq.Ft. based on 8x4 = 32 Sq.Ft. sheet)
  { category: 'Board', material: '25mm PLPB Board (Pre-Laminated)', spec: '8x4 ft (32 Sq.Ft.)', baseUnit: 'Sq.Ft.', baseRate: 82.81, packEquivalent: 'Rs 2,650 / Sheet' },
  { category: 'Board', material: '18mm PLPB Board (Pre-Laminated)', spec: '8x4 ft (32 Sq.Ft.)', baseUnit: 'Sq.Ft.', baseRate: 60.94, packEquivalent: 'Rs 1,950 / Sheet' },
  { category: 'Board', material: '9mm PLPB Back Sheet', spec: '8x4 ft (32 Sq.Ft.)', baseUnit: 'Sq.Ft.', baseRate: 29.69, packEquivalent: 'Rs 950 / Sheet' },
  { category: 'Board', material: '25mm MDF Plain Board', spec: '8x4 ft (32 Sq.Ft.)', baseUnit: 'Sq.Ft.', baseRate: 79.69, packEquivalent: 'Rs 2,550 / Sheet' },
  { category: 'Board', material: '18mm MDF Plain Board', spec: '8x4 ft (32 Sq.Ft.)', baseUnit: 'Sq.Ft.', baseRate: 57.81, packEquivalent: 'Rs 1,850 / Sheet' },
  { category: 'Board', material: '9mm MDF Plain Board', spec: '8x4 ft (32 Sq.Ft.)', baseUnit: 'Sq.Ft.', baseRate: 29.69, packEquivalent: 'Rs 950 / Sheet' },
  { category: 'Board', material: '25mm HDHMR Plain Board', spec: '8x4 ft (32 Sq.Ft.)', baseUnit: 'Sq.Ft.', baseRate: 107.81, packEquivalent: 'Rs 3,450 / Sheet' },
  { category: 'Board', material: '18mm HDHMR Plain Board', spec: '8x4 ft (32 Sq.Ft.)', baseUnit: 'Sq.Ft.', baseRate: 79.69, packEquivalent: 'Rs 2,550 / Sheet' },
  { category: 'Board', material: '9mm HDHMR Plain Board', spec: '8x4 ft (32 Sq.Ft.)', baseUnit: 'Sq.Ft.', baseRate: 39.06, packEquivalent: 'Rs 1,250 / Sheet' },
  { category: 'Board', material: '25mm Commercial/BWR Plywood', spec: '8x4 ft (32 Sq.Ft.)', baseUnit: 'Sq.Ft.', baseRate: 135.94, packEquivalent: 'Rs 4,350 / Sheet' },
  { category: 'Board', material: '18mm Commercial/BWR Plywood', spec: '8x4 ft (32 Sq.Ft.)', baseUnit: 'Sq.Ft.', baseRate: 107.81, packEquivalent: 'Rs 3,450 / Sheet' },
  { category: 'Board', material: '9mm Commercial/BWR Plywood', spec: '8x4 ft (32 Sq.Ft.)', baseUnit: 'Sq.Ft.', baseRate: 51.56, packEquivalent: 'Rs 1,650 / Sheet' },
  { category: 'Board', material: '25mm PVC / WPC Board', spec: '8x4 ft (32 Sq.Ft.)', baseUnit: 'Sq.Ft.', baseRate: 179.69, packEquivalent: 'Rs 5,750 / Sheet' },
  { category: 'Board', material: '18mm PVC / WPC Board', spec: '8x4 ft (32 Sq.Ft.)', baseUnit: 'Sq.Ft.', baseRate: 145.31, packEquivalent: 'Rs 4,650 / Sheet' },
  { category: 'Board', material: '9mm PVC / WPC Board', spec: '8x4 ft (32 Sq.Ft.)', baseUnit: 'Sq.Ft.', baseRate: 70.31, packEquivalent: 'Rs 2,250 / Sheet' },

  // Laminates & Edge Banding
  { category: 'Laminate', material: '1mm Decorative Laminate (Standard)', spec: '8x4 ft (32 Sq.Ft.)', baseUnit: 'Sq.Ft.', baseRate: 26.88, packEquivalent: 'Rs 860 / Sheet' },
  { category: 'Laminate', material: '1mm Decorative Laminate (Ply Grade)', spec: '8x4 ft (32 Sq.Ft.)', baseUnit: 'Sq.Ft.', baseRate: 28.75, packEquivalent: 'Rs 920 / Sheet' },
  { category: 'Laminate', material: '0.8mm Balancer / Inner Liner Laminate', spec: '8x4 ft (32 Sq.Ft.)', baseUnit: 'Sq.Ft.', baseRate: 15.0, packEquivalent: 'Rs 480 / Sheet' },
  { category: 'Edge Banding', material: '2mm PVC Edge Banding Tape', spec: '22mm / 28mm width', baseUnit: 'Rmt', baseRate: 28.0, packEquivalent: 'Rs 1,400 / 50m Roll' },
  { category: 'Edge Banding', material: '0.8mm PVC Edge Banding Tape', spec: '22mm width', baseUnit: 'Rmt', baseRate: 12.0, packEquivalent: 'Rs 1,200 / 100m Roll' },

  // Metal & Functional Hardware (Per Nos / Pair / Set)
  { category: 'Metal Frame', material: 'MS Powder-Coated Leg Frame (16G CRCA)', spec: 'Angled executive leg + base plate', baseUnit: 'Set', baseRate: 2450.0, packEquivalent: 'Rs 2,450 / Set' },
  { category: 'Metal Frame', material: 'MS Under-Table Cross Beam / Support', spec: 'Powder-coated steel channel', baseUnit: 'Nos', baseRate: 200.0, packEquivalent: 'Rs 200 / Pc' },
  { category: 'Hardware', material: 'Telescopic Drawer Channel (18" HD)', spec: 'Ball-bearing soft/smooth slide', baseUnit: 'Pair', baseRate: 320.0, packEquivalent: 'Rs 160 / Single Rail' },
  { category: 'Hardware', material: 'Hydraulic Soft-Close Hinge', spec: 'Full/Half overlay 35mm cup', baseUnit: 'Nos', baseRate: 110.0, packEquivalent: 'Rs 220 / Pair' },
  { category: 'Hardware', material: 'Central Multi-Drawer Pedestal Lock', spec: 'With locking bar & 2 keys', baseUnit: 'Nos', baseRate: 290.0, packEquivalent: 'Rs 290 / Pc' },
  { category: 'Hardware', material: 'Cabinet / Shutter Cam Lock', spec: 'Standard 22mm cylinder', baseUnit: 'Nos', baseRate: 120.0, packEquivalent: 'Rs 120 / Pc' },
  { category: 'Hardware', material: 'SS / Aluminum Profile Handle (160mm)', spec: 'Brushed satin finish', baseUnit: 'Nos', baseRate: 60.0, packEquivalent: 'Rs 60 / Pc' },
  { category: 'Hardware', material: 'Aluminum Flip-Box / Cable Grommet', spec: 'Soft-close brush entry', baseUnit: 'Nos', baseRate: 450.0, packEquivalent: 'Rs 450 / Pc' },

  // Fasteners, Connectors & Every Screw (Per Nos)
  { category: 'Fasteners', material: 'Minifix Cam + Connecting Bolt (15mm)', spec: 'Zinc alloy cam + steel dowel', baseUnit: 'Nos', baseRate: 7.0, packEquivalent: 'Rs 700 / 100 Sets' },
  { category: 'Fasteners', material: 'Confirmat Screw (5x50mm / 7x50mm)', spec: 'Carcass KD joining screw', baseUnit: 'Nos', baseRate: 4.0, packEquivalent: 'Rs 400 / 100 Nos' },
  { category: 'Fasteners', material: 'Fluted Hardwood Dowel (8x35mm)', spec: 'Panel alignment dowel', baseUnit: 'Nos', baseRate: 1.0, packEquivalent: 'Rs 500 / 500 Nos' },
  { category: 'Fasteners', material: 'Heavy Metal L-Bracket / Corner Angle', spec: '2mm galvanized bracket', baseUnit: 'Nos', baseRate: 10.0, packEquivalent: 'Rs 1,000 / 100 Nos' },
  { category: 'Fasteners', material: 'Adjustable Nylon Leveling Glide (M8)', spec: 'With T-nut floor leveler', baseUnit: 'Nos', baseRate: 12.0, packEquivalent: 'Rs 1,200 / 100 Nos' },
  { category: 'Fasteners', material: 'Metal Shelf Support Pin / Stud (5mm)', spec: 'Nickel-plated shelf pin', baseUnit: 'Nos', baseRate: 3.0, packEquivalent: 'Rs 300 / 100 Nos' },
  { category: 'Screws', material: 'Chipboard Screw 4 x 16mm (CSK)', spec: 'Hinges, channels & L-brackets', baseUnit: 'Nos', baseRate: 0.8, packEquivalent: 'Rs 400 / Box of 500' },
  { category: 'Screws', material: 'Chipboard Screw 4 x 30mm / 35mm', spec: 'Modesty, top brackets & cleats', baseUnit: 'Nos', baseRate: 1.25, packEquivalent: 'Rs 375 / Box of 300' },
  { category: 'Screws', material: 'Chipboard / Black Screw 4 x 50mm', spec: 'Heavy carcass & frame joint', baseUnit: 'Nos', baseRate: 1.75, packEquivalent: 'Rs 350 / Box of 200' },
  { category: 'Screws', material: 'M6 x 25mm Machine Bolt + Washer', spec: 'Leg frame & cross-beam bolting', baseUnit: 'Nos', baseRate: 2.5, packEquivalent: 'Rs 250 / 100 Nos' },
  { category: 'Screws', material: 'Wire-Box / Lock Screw 3.5 x 16mm', spec: 'Grommet, lock plate & handle back', baseUnit: 'Nos', baseRate: 0.75, packEquivalent: 'Rs 375 / Box of 500' },
  { category: 'Consumable', material: 'PVC Screw Cap Cover Sticker (14mm)', spec: 'Color-matched hole cap', baseUnit: 'Nos', baseRate: 0.5, packEquivalent: 'Rs 250 / Sheet of 500' },

  // Adhesives & Finishing
  { category: 'Adhesive', material: 'EVA Hot-Melt Edge-Band Glue', spec: 'Through-feed granule adhesive', baseUnit: 'Kg', baseRate: 420.0, packEquivalent: 'Rs 10,500 / 25 Kg Bag' },
  { category: 'Adhesive', material: 'Fevicol SH / D3 Wood Adhesive', spec: 'Dowel & laminate bonding', baseUnit: 'Kg', baseRate: 320.0, packEquivalent: 'Rs 1,600 / 5 Kg Bucket' },
  { category: 'Consumable', material: 'NC Thinner / Board Cleaner', spec: 'Glue mark removal & QC clean', baseUnit: 'Ltr', baseRate: 220.0, packEquivalent: 'Rs 1,100 / 5 Ltr Can' },
];

const roundTo50 = (n: number) => Math.round(n / 50) * 50;

export function estimateExecutiveTableCost(sizeKey: string, matKey: string): number {
  const sizeBaseCosts: Record<string, number> = {
    '1500x600x750': 22450,
    '1800x750x750': 27350,
    '2100x750x750': 31850,
    '2400x900x750': 37650,
  };
  const baseForSize = sizeBaseCosts[sizeKey] ?? 22450;
  const matCfg = MATERIAL_CONFIG[matKey] ?? MATERIAL_CONFIG.PLPB;
  const sizeScale = SIZE_COST_MULTIPLIERS[sizeKey]?.boardScale ?? 1.0;
  return roundTo50(baseForSize + matCfg.costAddonBase5x2 * sizeScale);
}

export function buildExecutiveTableCostSheetWorkbook(
  input: ExecutiveCostSheetInput
): XLSX.WorkBook {
  const modelName = (input.modelName || 'SRK-ET-32').trim();
  const normalizedSizeKey =
    normalizeExecutiveSizeKey(input.sizeLabel || '1500 x 600 x 750') || '1500x600x750';
  const normalizedMatKey =
    normalizeExecutiveMaterialKey(input.materialLabel || 'PLPB') || 'PLPB';

  const sizeCfg = SIZE_COST_MULTIPLIERS[normalizedSizeKey] ?? SIZE_COST_MULTIPLIERS['1500x600x750'];
  const matCfg = MATERIAL_CONFIG[normalizedMatKey] ?? MATERIAL_CONFIG.PLPB;
  const mainSizeDisplay =
    SIZE_FT_LABELS[normalizedSizeKey] || input.sizeLabel || '5 x 2 feet (1500 x 600 x 750 mm)';
  const returnSizeDisplay =
    (EXECUTIVE_TABLE_RETURN_STORAGE_BY_SIZE[normalizedSizeKey] || '1500 x 450 x 650') + ' mm';
  const gstRate = typeof input.gstRate === 'number' && input.gstRate > 0 ? input.gstRate : 18;
  const dateStr = new Date().toISOString().slice(0, 10);

  const matrixSelling = input.priceMatrix?.[normalizedSizeKey]?.[normalizedMatKey];
  const defaultSellingBySize: Record<string, number> = {
    '1500x600x750': 32800,
    '1800x750x750': 41000,
    '2100x750x750': 47600,
    '2400x900x750': 56400,
  };
  const sellingPriceExGst =
    input.sellingPriceExGst && input.sellingPriceExGst > 0
      ? Math.round(input.sellingPriceExGst)
      : matrixSelling && matrixSelling > 0
      ? Math.round(matrixSelling)
      : roundTo50(
          (defaultSellingBySize[normalizedSizeKey] ?? 32800) +
            matCfg.costAddonBase5x2 * sizeCfg.boardScale * 1.45
        );

  const roundSqft = (n: number) => Math.round(n * 10) / 10;
  const sqft25 = roundSqft(1.0 * SQFT_PER_8X4_SHEET * sizeCfg.boardScale);
  const sqft18 = roundSqft(2.5 * SQFT_PER_8X4_SHEET * sizeCfg.boardScale);
  const sqft9 = roundSqft(0.5 * SQFT_PER_8X4_SHEET * sizeCfg.boardScale);
  const edge2mmQty = Math.round(16 * sizeCfg.edgeScale);
  const edge08mmQty = Math.round(34 * sizeCfg.edgeScale);
  const hwScale = sizeCfg.hwScale;
  const scaleNos = (base: number) => Math.max(1, Math.round(base * hwScale));

  const bomItems: Array<{
    name: string;
    spec: string;
    qty: number;
    unit: string;
    rate: number;
  }> = [
    {
      name: `25mm ${normalizedMatKey} Board (8x4 = 32 Sq.Ft.)`,
      spec: `Main tabletop & side return top (${(sqft25 / SQFT_PER_8X4_SHEET).toFixed(2)} Sheet)`,
      qty: sqft25,
      unit: 'Sq.Ft.',
      rate: matCfg.sqftRate25mm,
    },
    {
      name: `18mm ${normalizedMatKey} Board (8x4 = 32 Sq.Ft.)`,
      spec: `Modesty panel, credenza carcass, shutters & drawers (${(sqft18 / SQFT_PER_8X4_SHEET).toFixed(2)} Sheet)`,
      qty: sqft18,
      unit: 'Sq.Ft.',
      rate: matCfg.sqftRate18mm,
    },
    {
      name: `9mm ${normalizedMatKey} Back Sheet (8x4 = 32 Sq.Ft.)`,
      spec: `Storage back & drawer bottoms (${(sqft9 / SQFT_PER_8X4_SHEET).toFixed(2)} Sheet)`,
      qty: sqft9,
      unit: 'Sq.Ft.',
      rate: matCfg.sqftRate9mm,
    },
  ];

  if (matCfg.needsLaminate) {
    const lamSqft = roundSqft((sqft25 + sqft18) * 1.2);
    bomItems.push({
      name: '1mm Decorative Laminate (8x4 = 32 Sq.Ft.)',
      spec: `Exposed top, modesty, shutter & credenza surfaces (${(lamSqft / SQFT_PER_8X4_SHEET).toFixed(2)} Sheet)`,
      qty: lamSqft,
      unit: 'Sq.Ft.',
      rate: matCfg.laminateSqftRate,
    });
  }

  bomItems.push(
    {
      name: '2mm PVC Edge Banding',
      spec: 'Tabletop & exposed return edges',
      qty: edge2mmQty,
      unit: 'Rmt',
      rate: 28,
    },
    {
      name: '0.8mm PVC Edge Banding',
      spec: 'Carcass, shelves & internal panels',
      qty: edge08mmQty,
      unit: 'Rmt',
      rate: 12,
    },
    {
      name: 'MS Powder-Coated Leg Frame (16G CRCA)',
      spec: 'Angled left executive leg frame & mounting plate',
      qty: 1,
      unit: 'Set',
      rate: 2450 + sizeCfg.frameAdd,
    },
    {
      name: 'MS Under-Table Support Beam / Channels',
      spec: 'Powder-coated steel under-top support rails',
      qty: 2,
      unit: 'Nos',
      rate: 200,
    },
    {
      name: 'Telescopic Drawer Channels (18" HD)',
      spec: 'Ball-bearing slides for 3 return drawers',
      qty: 3,
      unit: 'Pair',
      rate: 320,
    },
    {
      name: 'Hydraulic Soft-Close Hinges (35mm)',
      spec: 'Side storage shutters (2 doors)',
      qty: 4,
      unit: 'Nos',
      rate: 110,
    },
    {
      name: 'Central Multi-Drawer Pedestal Lock',
      spec: '3-drawer central locking unit + 2 keys',
      qty: 1,
      unit: 'Nos',
      rate: 290,
    },
    {
      name: 'Cabinet / Storage Shutter Cam Lock',
      spec: '22mm cylinder lock for side shutter',
      qty: 1,
      unit: 'Nos',
      rate: 120,
    },
    {
      name: 'SS / Aluminum Profile Handles (160mm)',
      spec: 'Drawers & side cabinet shutter handles',
      qty: 4,
      unit: 'Nos',
      rate: 60,
    },
    {
      name: 'Aluminum Flip-Box / Cable Grommet',
      spec: 'Tabletop power & cable pass-through',
      qty: 1,
      unit: 'Nos',
      rate: 450,
    },
    // Individual Fasteners & Screws per Nos
    {
      name: 'Minifix Cam + Connecting Bolt (15mm)',
      spec: 'KD carcass & modesty panel joinery',
      qty: scaleNos(24),
      unit: 'Nos',
      rate: 7,
    },
    {
      name: 'Confirmat Screws (5 x 50mm)',
      spec: 'Carcass structural joints & return box',
      qty: scaleNos(16),
      unit: 'Nos',
      rate: 4,
    },
    {
      name: 'Fluted Hardwood Dowels (8 x 35mm)',
      spec: 'Panel alignment & corner strength',
      qty: scaleNos(32),
      unit: 'Nos',
      rate: 1,
    },
    {
      name: 'Heavy Metal L-Brackets (Corner Angle)',
      spec: 'Top-to-carcass & modesty anchoring',
      qty: scaleNos(8),
      unit: 'Nos',
      rate: 10,
    },
    {
      name: 'Adjustable Nylon Leveling Glides (M8)',
      spec: 'Base floor levelers with T-nuts',
      qty: scaleNos(6),
      unit: 'Nos',
      rate: 12,
    },
    {
      name: 'Nickel Shelf Support Pins / Studs (5mm)',
      spec: 'Internal storage shelf pegs',
      qty: 8,
      unit: 'Nos',
      rate: 3,
    },
    {
      name: 'Chipboard Screws 4 x 16mm (CSK)',
      spec: 'Hinges, drawer channels & L-brackets',
      qty: scaleNos(44),
      unit: 'Nos',
      rate: 0.8,
    },
    {
      name: 'Chipboard Screws 4 x 30mm / 35mm',
      spec: 'Double-thick cleats, top fixing & return lock',
      qty: scaleNos(24),
      unit: 'Nos',
      rate: 1.25,
    },
    {
      name: 'Chipboard / Black Screws 4 x 50mm',
      spec: 'Carcass end panels & heavy frame cleats',
      qty: scaleNos(18),
      unit: 'Nos',
      rate: 1.75,
    },
    {
      name: 'M6 x 25mm Machine Bolts + Washers',
      spec: 'MS leg frame & cross-beam bolting',
      qty: 10,
      unit: 'Nos',
      rate: 2.5,
    },
    {
      name: 'Lock / Grommet Fixing Screws (3.5 x 16mm)',
      spec: 'Central lock bar, cam plate & wire grommet',
      qty: 4,
      unit: 'Nos',
      rate: 0.75,
    },
    {
      name: 'PVC Screw Cap Stickers (14mm)',
      spec: 'Color-matched visible fastener caps',
      qty: scaleNos(24),
      unit: 'Nos',
      rate: 0.5,
    },
    {
      name: 'EVA Hot-Melt Edge-Band Glue',
      spec: 'Through-feed edge-banding adhesive',
      qty: Number((0.6 * sizeCfg.edgeScale).toFixed(2)),
      unit: 'Kg',
      rate: 420,
    },
    {
      name: 'Fevicol SH / D3 Wood Adhesive',
      spec: 'Dowel & laminate bonding',
      qty: Number((0.4 * sizeCfg.boardScale).toFixed(2)),
      unit: 'Kg',
      rate: 320,
    },
    {
      name: 'NC Thinner / Board Cleaner',
      spec: 'Edge glue cleanup & final QC wipe',
      qty: 0.5,
      unit: 'Ltr',
      rate: 220,
    }
  );

  // Sheet 1 rows (live Excel formulas)
  const aoa: Array<Array<string | number | XLSX.CellObject>> = [];
  const inrFmt = '#,##0';
  const rateFmt = '#,##0.00';
  const pctFmt = '0.0%';

  aoa.push([`SRK MODULAR FURNITURE CO. — MANUFACTURING COST SHEET (1 UNIT)`]);
  aoa.push(['Khasra No. 503/651, Balti Factory Compound, Near Prem Nagar Puliya, Agra Road Highway, Jaipur, Rajasthan, PIN 302031']);
  aoa.push(['Model / Product Code', modelName, '', 'Date', dateStr, '', '']);
  aoa.push(['Main Desk Size', mainSizeDisplay, '', 'Side Return Storage', returnSizeDisplay, '', '']);
  aoa.push(['Board Material', matCfg.displayName, '', 'Quantity', 1, 'Unit', '']);
  aoa.push([]);

  // Section A
  aoa.push(['A. DIRECT RAW MATERIALS — EVERY ITEM IN SQ.FT. / RMT / NOS / KG']);
  aoa.push(['Sr.', 'Component / Raw Material', 'Specification', 'Qty', 'Unit', 'Base Rate (₹)', 'Amount (₹)']);
  const matStartRow = aoa.length + 1;
  let matSubtotalVal = 0;
  bomItems.forEach((item, idx) => {
    const r = aoa.length + 1;
    const amt = Math.round(item.qty * item.rate);
    matSubtotalVal += amt;
    aoa.push([
      idx + 1,
      item.name,
      item.spec,
      item.qty,
      item.unit,
      { t: 'n', v: item.rate, z: rateFmt },
      { t: 'n', f: `ROUND(D${r}*F${r},0)`, v: amt, z: inrFmt },
    ]);
  });
  const matEndRow = aoa.length;
  const subARow = aoa.length + 1;
  aoa.push([
    '',
    'Subtotal A — Direct Raw Materials',
    '',
    '',
    '',
    '',
    { t: 'n', f: `SUM(G${matStartRow}:G${matEndRow})`, v: matSubtotalVal, z: inrFmt },
  ]);

  aoa.push([]);

  // Section B
  aoa.push(['B. DIRECT LABOUR & MACHINING']);
  aoa.push(['Sr.', 'Process', 'Details', 'Qty', 'Unit', 'Rate (₹)', 'Amount (₹)']);
  const labStartRow = aoa.length + 1;
  const labourItems = [
    {
      name: 'Panel Saw / CNC Cutting & Multi-Boring',
      spec: 'Precision panel sizing & minifix/dowel drilling',
      rate: Math.round((950 * sizeCfg.labourScale) / 10) * 10,
    },
    {
      name: 'Through-Feed Edge Banding & Finishing',
      spec: '2mm & 0.8mm PVC edge banding + trimming/cleaning',
      rate: Math.round((650 * sizeCfg.labourScale) / 10) * 10,
    },
    {
      name: 'Carcass Assembly, Hardware Fitting & QC',
      spec: 'Frame mounting, drawer/shutter alignment & inspection',
      rate: Math.round((1650 * sizeCfg.labourScale) / 10) * 10,
    },
  ];
  let labSubtotalVal = 0;
  labourItems.forEach((item, idx) => {
    const r = aoa.length + 1;
    labSubtotalVal += item.rate;
    aoa.push([
      idx + 1,
      item.name,
      item.spec,
      1,
      'Job',
      { t: 'n', v: item.rate, z: rateFmt },
      { t: 'n', f: `ROUND(D${r}*F${r},0)`, v: item.rate, z: inrFmt },
    ]);
  });
  const labEndRow = aoa.length;
  const subBRow = aoa.length + 1;
  aoa.push([
    '',
    'Subtotal B — Direct Labour & Machining',
    '',
    '',
    '',
    '',
    { t: 'n', f: `SUM(G${labStartRow}:G${labEndRow})`, v: labSubtotalVal, z: inrFmt },
  ]);

  aoa.push([]);

  // Section C
  aoa.push(['C. FACTORY OVERHEADS, PACKAGING & LOGISTICS']);
  aoa.push(['Sr.', 'Cost Head', 'Basis / Notes', 'Qty', 'Unit', 'Rate (₹)', 'Amount (₹)']);
  const ovhStartRow = aoa.length + 1;
  const factoryOvhVal = Math.round((matSubtotalVal + labSubtotalVal) * 0.1);
  const packagingVal = 850 + sizeCfg.packAdd;
  const deliveryVal = 1200;
  const subCVal = factoryOvhVal + packagingVal + deliveryVal;

  aoa.push([
    1,
    'Factory Overheads (10% of Prime Cost)',
    'Power, factory rent, machinery depreciation',
    0.1,
    '%',
    { t: 'n', f: `G${subARow}+G${subBRow}`, v: matSubtotalVal + labSubtotalVal, z: rateFmt },
    { t: 'n', f: `ROUND((G${subARow}+G${subBRow})*D${ovhStartRow},0)`, v: factoryOvhVal, z: inrFmt },
  ]);
  const packRow = aoa.length + 1;
  aoa.push([
    2,
    'Packaging Materials',
    'Corrugated sheet, bubble wrap, corner guards, stretch film',
    1,
    'Lot',
    { t: 'n', v: packagingVal, z: rateFmt },
    { t: 'n', f: `ROUND(D${packRow}*F${packRow},0)`, v: packagingVal, z: inrFmt },
  ]);
  const delRow = aoa.length + 1;
  aoa.push([
    3,
    'Local Delivery & On-Site Installation',
    'Standard local transport & assembly team allowance',
    1,
    'Job',
    { t: 'n', v: deliveryVal, z: rateFmt },
    { t: 'n', f: `ROUND(D${delRow}*F${delRow},0)`, v: deliveryVal, z: inrFmt },
  ]);
  const ovhEndRow = aoa.length;
  const subCRow = aoa.length + 1;
  aoa.push([
    '',
    'Subtotal C — Overheads, Packaging & Installation',
    '',
    '',
    '',
    '',
    { t: 'n', f: `SUM(G${ovhStartRow}:G${ovhEndRow})`, v: subCVal, z: inrFmt },
  ]);

  aoa.push([]);

  // Section D: Summary
  aoa.push(['D. COST & MARGIN SUMMARY (1 UNIT)']);
  const primeCostVal = matSubtotalVal + labSubtotalVal;
  const totalCostVal = primeCostVal + subCVal;
  const grossProfitVal = sellingPriceExGst - totalCostVal;
  const marginPct = sellingPriceExGst > 0 ? grossProfitVal / sellingPriceExGst : 0;
  const markupPct = totalCostVal > 0 ? grossProfitVal / totalCostVal : 0;
  const gstAmtVal = Math.round(sellingPriceExGst * (gstRate / 100));
  const finalPriceVal = sellingPriceExGst + gstAmtVal;

  const primeRow = aoa.length + 1;
  aoa.push([
    '',
    'Prime Cost (A + B)',
    'Direct Materials + Direct Labour',
    '',
    '',
    '',
    { t: 'n', f: `G${subARow}+G${subBRow}`, v: primeCostVal, z: inrFmt },
  ]);
  const totalCostRow = aoa.length + 1;
  aoa.push([
    '',
    'Total Manufacturing & Landed Cost (A + B + C)',
    'Complete landed factory cost per unit',
    '',
    '',
    '',
    { t: 'n', f: `G${primeRow}+G${subCRow}`, v: totalCostVal, z: inrFmt },
  ]);
  const sellingRow = aoa.length + 1;
  aoa.push([
    '',
    'Catalog Selling Price (Ex-GST)',
    'Editable selling price before tax',
    '',
    '',
    '',
    { t: 'n', v: sellingPriceExGst, z: inrFmt },
  ]);
  const profitRow = aoa.length + 1;
  aoa.push([
    '',
    'Gross Profit (Ex-GST)',
    'Selling Price minus Total Cost',
    '',
    '',
    '',
    { t: 'n', f: `G${sellingRow}-G${totalCostRow}`, v: grossProfitVal, z: inrFmt },
  ]);
  aoa.push([
    '',
    'Gross Margin (%)',
    'Gross Profit / Selling Price',
    '',
    '',
    '',
    { t: 'n', f: `IF(G${sellingRow}>0,G${profitRow}/G${sellingRow},0)`, v: marginPct, z: pctFmt },
  ]);
  aoa.push([
    '',
    'Markup on Cost (%)',
    'Gross Profit / Total Cost',
    '',
    '',
    '',
    { t: 'n', f: `IF(G${totalCostRow}>0,G${profitRow}/G${totalCostRow},0)`, v: markupPct, z: pctFmt },
  ]);
  const gstRow = aoa.length + 1;
  aoa.push([
    '',
    `GST @ ${gstRate}%`,
    'Applicable Goods & Services Tax',
    gstRate / 100,
    '%',
    '',
    { t: 'n', f: `ROUND(G${sellingRow}*D${gstRow},0)`, v: gstAmtVal, z: inrFmt },
  ]);
  aoa.push([
    '',
    `Final Customer Invoice Price (Incl. ${gstRate}% GST)`,
    'Total payable by customer',
    '',
    '',
    '',
    { t: 'n', f: `G${sellingRow}+G${gstRow}`, v: finalPriceVal, z: inrFmt },
  ]);

  const ws1 = XLSX.utils.aoa_to_sheet(aoa);
  ws1['!cols'] = [
    { wch: 6 },
    { wch: 42 },
    { wch: 48 },
    { wch: 9 },
    { wch: 9 },
    { wch: 15 },
    { wch: 16 },
  ];
  ws1['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 6 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 6 } },
  ];

  // Sheet 2: Size x Material Cost & Pricing Matrix
  const aoa2: Array<Array<string | number | XLSX.CellObject>> = [];
  aoa2.push([`${modelName} — ALL SIZES & MATERIALS COST / PRICING MATRIX`]);
  aoa2.push(['Khasra No. 503/651, Balti Factory Compound, Near Prem Nagar Puliya, Agra Road Highway, Jaipur, Rajasthan, PIN 302031']);
  aoa2.push([]);
  aoa2.push([
    'Size (Feet & mm)',
    'Side Return Size',
    'Board Material',
    'Est. Total Cost (₹)',
    'Selling Price Ex-GST (₹)',
    'Gross Profit (₹)',
    'Gross Margin (%)',
    `GST @ ${gstRate}% (₹)`,
    `Customer Price Incl. GST (₹)`,
  ]);

  for (const sLabel of EXECUTIVE_TABLE_STANDARD_SIZES) {
    const sKey = normalizeExecutiveSizeKey(sLabel);
    const sDisplay = SIZE_FT_LABELS[sKey] || sLabel;
    const rDisplay = (EXECUTIVE_TABLE_RETURN_STORAGE_BY_SIZE[sKey] || '1500 x 450 x 650') + ' mm';
    for (const mLabel of EXECUTIVE_TABLE_STANDARD_MATERIALS) {
      const mKey = normalizeExecutiveMaterialKey(mLabel);
      const r = aoa2.length + 1;
      const estCost = estimateExecutiveTableCost(sKey, mKey);
      const matrixSell = input.priceMatrix?.[sKey]?.[mKey];
      const baseSell =
        sKey === normalizedSizeKey && mKey === normalizedMatKey
          ? sellingPriceExGst
          : matrixSell && matrixSell > 0
          ? Math.round(matrixSell)
          : roundTo50(
              (defaultSellingBySize[sKey] ?? 32800) +
                (MATERIAL_CONFIG[mKey]?.costAddonBase5x2 ?? 0) *
                  (SIZE_COST_MULTIPLIERS[sKey]?.boardScale ?? 1.0) *
                  1.45
            );
      const profit = baseSell - estCost;
      const margin = baseSell > 0 ? profit / baseSell : 0;
      const gst = Math.round(baseSell * (gstRate / 100));
      const incl = baseSell + gst;

      aoa2.push([
        sDisplay,
        rDisplay,
        mLabel,
        { t: 'n', v: estCost, z: inrFmt },
        { t: 'n', v: baseSell, z: inrFmt },
        { t: 'n', f: `E${r}-D${r}`, v: profit, z: inrFmt },
        { t: 'n', f: `IF(E${r}>0,F${r}/E${r},0)`, v: margin, z: pctFmt },
        { t: 'n', f: `ROUND(E${r}*${gstRate / 100},0)`, v: gst, z: inrFmt },
        { t: 'n', f: `E${r}+H${r}`, v: incl, z: inrFmt },
      ]);
    }
  }

  const ws2 = XLSX.utils.aoa_to_sheet(aoa2);
  ws2['!cols'] = [
    { wch: 32 },
    { wch: 20 },
    { wch: 15 },
    { wch: 18 },
    { wch: 21 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 24 },
  ];
  ws2['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 8 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 8 } },
  ];

  // Sheet 3: Raw Material Base Rates Master (Per Sq.Ft., Per Rmt, Per Nos)
  const aoa3: Array<Array<string | number | XLSX.CellObject>> = [];
  aoa3.push(['SRK MODULAR FURNITURE CO. — RAW MATERIAL BASE RATES (PER SQ.FT. & PER NOS)']);
  aoa3.push(['Khasra No. 503/651, Balti Factory Compound, Near Prem Nagar Puliya, Agra Road Highway, Jaipur, Rajasthan, PIN 302031']);
  aoa3.push([]);
  aoa3.push(['Sr.', 'Category', 'Raw Material Name', 'Standard Size / Spec', 'Base Unit', 'Base Rate (₹)', 'Pack / Sheet Equivalent']);
  RAW_MATERIAL_MASTER_BASE_RATES.forEach((entry, idx) => {
    aoa3.push([
      idx + 1,
      entry.category,
      entry.material,
      entry.spec,
      entry.baseUnit,
      { t: 'n', v: entry.baseRate, z: rateFmt },
      entry.packEquivalent,
    ]);
  });

  const ws3 = XLSX.utils.aoa_to_sheet(aoa3);
  ws3['!cols'] = [
    { wch: 6 },
    { wch: 15 },
    { wch: 38 },
    { wch: 28 },
    { wch: 11 },
    { wch: 15 },
    { wch: 24 },
  ];
  ws3['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 6 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 6 } },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws1, 'Cost Sheet (1 Unit)');
  XLSX.utils.book_append_sheet(wb, ws2, 'Size & Material Matrix');
  XLSX.utils.book_append_sheet(wb, ws3, 'Base Rates (SqFt & Nos)');
  return wb;
}

export function downloadExecutiveTableCostSheetExcel(input: ExecutiveCostSheetInput): void {
  const wb = buildExecutiveTableCostSheetWorkbook(input);
  const safeName = (input.modelName || 'SRK-ET-32')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_');
  const fileName = `${safeName}_Cost_Sheet.xlsx`;
  XLSX.writeFile(wb, fileName);
}
