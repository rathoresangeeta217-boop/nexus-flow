/**
 * Workstation Cost Master Sheet Pricing Engine
 * Implements the exact component rate card & 8-step manufacturing formula
 * from "Workstation Calculator - Cost Master Sheet" (Page 15 Reference):
 *
 * 1) Board Area (sq.ft) = (W x D mm) / 90,000
 * 2) Material Waste = 15% of Board & Edge Banding Cost
 * 3) Labor & Making = 20% of (Board + Waste + Hardware + Screen + Modesty)
 * 4) Packing = Rs. 100 per person
 * 5) Tooling = Rs. 100 per person
 * 6) Direct Cost + Packing + Tooling = Subtotal
 * 7) Profit Margin = 25% of Subtotal
 * 8) Final Price = Subtotal + Profit (Excl. GST)
 */

export type BoardGrade = 'STANDARD' | 'AFFORDABLE';

export interface WorkstationCostInput {
  workstationStructure: 'wall-facing' | 'face-to-face';
  widthMm: number;
  depthMm: number;
  heightMm?: number; // Default 750 mm
  personQuantity: number;
  boardGrade?: BoardGrade; // Default 'STANDARD'
  material: string; // 'PLPB' | 'MDF' | 'HDHMR' | 'Plywood' | 'PLY Century 1mm' | etc.
  thicknessMm: number; // 18 | 25 | 36
  laminateFront: boolean; // Outer Mica 1.0 mm (Rs. 56/sq.ft) - N/A for PLPB & pre-laminated Century
  laminateBack: boolean; // Inner Mica 0.8 mm (Rs. 35/sq.ft) - N/A for PLPB & pre-laminated Century
  understructureType?: 'metal-pipe' | 'wooden-legs'; // Alfa uses 'metal-pipe'; 'wooden-legs' matches PDF pages 1-14 preset
  metalPipeThickness: '40x40' | '50x50' | string;
  legStyle: string; // 'Straight legs' | 'U-shaped leg' | 'Angular leg'
  includeMiddleLeg?: boolean; // Optional center support leg for 1800 mm single-bay width (default true)
  includeModesty: boolean;
  includeCncSheet: boolean;
  frontScreen: string; // 'Acrylic sheet' | 'Pin up board' | 'Wooden partition' | 'Magnetic glass' | 'Aluminum framing' | '6 mm lacquer glass' | 'No Screen'
  screenHeightMm: number; // 300 | 400 | 450
  wireManagement: boolean; // PVC Grommet (Rs. 100/person)
  wireRaceway: boolean; // Metal Raceway (Rs. 600/person)
  racewaySwitches: '1 switch' | '2 switches' | '3 switches' | 'None' | string; // Flap Box (Rs. 300-2,400)
  pedestal3Drawer: boolean; // Fixed 3-Drawer Pedestal (Rs. 3,500/unit)
  drawer: boolean; // Single lockable under-desk drawer
  condrawer: boolean; // Concealed slim stationary drawer
}

export interface WorkstationCostBreakdown {
  boardGrade: BoardGrade;
  boardRatePerSqft: number;
  boardRate18mm: number;
  topAreaSqft: number; // Total tabletop area across all seats
  totalBoardAreaSqft: number; // Tabletop (+ wooden legs/apron if wooden-legs mode)
  edgeBandingRm: number;
  edgeBandingRatePerRm: number;

  // Step 1: Board, Mica & Edge Banding
  boardCost: number;
  micaFrontCost: number;
  micaBackCost: number;
  totalMicaCost: number;
  edgeBandingCost: number;
  boardAndEbCost: number;

  // Step 2: Material Waste (15%)
  wasteCost: number;

  // Understructure, Legs, Hardware & Wiring
  legPipeRft: number;
  beamPipeRft: number;
  pipeRftTotal: number;
  legCount: number;
  legPipeCost: number;
  beamPipeCost: number;
  powderCoatingCost: number;
  legAccessoriesCost: number;
  fastenersCost: number;
  wireManagementCost: number;
  wireRacewayCost: number;
  switchesCost: number;
  totalWiringCost: number;
  hardwareAndLegsCost: number; // Pipe + Coating + Leg Acc + Fasteners + Wiring

  // Modesty & Side CNC Sheet
  frontModestyAreaSqft: number;
  frontModestyCost: number;
  sideCncAreaSqft: number;
  sideCncCost: number;
  modestyTotalCost: number;

  // Front Screen & Brackets
  screenCount: number;
  screenAreaSqft: number;
  screenRatePerSqft: number;
  screenMaterialCost: number;
  screenBracketsCount: number;
  screenBracketsCost: number;
  screenTotalCost: number;

  // Storage & Pedestal Add-ons
  pedestalCost: number;
  drawerCost: number;
  condrawerCost: number;
  totalStorageCost: number;

  // Steps 3-8: Overheads, Subtotal, Profit & Final Price
  laborCost: number; // 20%
  packingCost: number; // Rs. 100/person
  toolingCost: number; // Rs. 100/person
  packAndToolCost: number;
  subtotal: number;
  profitCost: number; // 25% of Subtotal
  totalPrice: number; // Final Price (Excl. GST)
  perPersonPrice: number;
}

export const MASTER_SHEET_RATES = {
  // Board & Surface Rates (Rs/sq.ft) — Page 15 Rate Card
  board: {
    STANDARD: {
      PLPB: { 18: 49, 25: 63, 36: 98 },
      MDF: { 18: 61, 25: 83, 36: 122 },
      HDHMR: { 18: 74, 25: 108, 36: 148 }, // 36mm = 2x18mm bonded
      Plywood: { 18: 130, 25: 180, 36: 260 }, // PLY Laminate 18mm = 130
      'PLY Laminate': { 18: 130, 25: 180, 36: 260 },
      'HDHMR Laminate': { 18: 130, 25: 180, 36: 260 },
      'PLY Century 1mm': { 18: 230, 25: 319, 36: 460 },
    },
    AFFORDABLE: {
      PLPB: { 18: 34, 25: 42, 36: 68 },
      MDF: { 18: 60, 25: 80, 36: 112 },
      HDHMR: { 18: 99, 25: 135, 36: 198 },
      Plywood: { 18: 55, 25: 76, 36: 110 },
      'PLY Laminate': { 18: 55, 25: 76, 36: 110 },
      'HDHMR Laminate': { 18: 130, 25: 180, 36: 260 },
      'PLY Century 1mm': { 18: 230, 25: 319, 36: 460 },
    },
  } as Record<BoardGrade, Record<string, Record<number, number>>>,

  // Mica / Laminate (Rs/sq.ft)
  innerMica08mm: 35,
  outerMica10mm: 56,

  // Edge Banding (Rs per r.m.)
  edgeBanding: {
    upTo18mm: 13,
    mm25: 28,
    over25mm: 48,
  },

  // Partition Screens (Rs/sq.ft) & Brackets (Rs/pc)
  screenPerSqft: {
    pinUpBoard: 150,
    acrylic: 350,
    aluminiumFraming: 450,
    magneticGlass: 750,
    lacquerGlass: 750,
  },
  screenBracketPerPc: 80,

  // Metal Pipe Legs & Powder Coating (Rs/rft & Rs/leg)
  msPipePerRft: {
    '40x20': 19.6,
    '40x40': 27,
    '50x50': 35,
  },
  pipePowderCoatingPerRft: 30,
  metalLegAccessoriesPerLeg: 57,

  // Modesty & CNC Sheet (Rs/sq.ft)
  metalModestyPlainPerSqft: 100,
  metalModestyCncPerSqft: 163,
  woodCncAddonPerSqft: 150,

  // Wiring & Electrical (Rs/pc or set)
  pvcGrommet: 100,
  metalRaceway: 600,
  flapBoxBySwitches: {
    '1 switch': 300,
    '2 switches': 600,
    '3 switches': 900,
  } as Record<string, number>,

  // Storage & Hardware Add-ons (Rs/unit, pair, pc)
  fixed3DrawerPedestal: 3500,
  cpuTrolley: 800,
  cpuMountBracket: 550,
  drawerChannelPair: 235,
  drawerHandle: 50,
  drawerLock: 90,

  // Overheads & Margin
  wastePercent: 0.15,
  laborPercent: 0.20,
  packingPerPerson: 100,
  toolingPerPerson: 100,
  profitPercent: 0.25,
};

export function parseMm(value: string | number | undefined, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string') {
    const parsed = parseInt(value.replace(/[^0-9]/g, ''), 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return fallback;
}

export function normalizeMaterialKey(material: string): string {
  const m = (material || 'PLPB').trim().toLowerCase();
  if (m.includes('century')) return 'PLY Century 1mm';
  if (m.includes('hdhmr') && m.includes('lam')) return 'HDHMR Laminate';
  if (m.includes('hdhmr') || m.includes('hdfm')) return 'HDHMR';
  if (m.includes('ply')) return 'Plywood';
  if (m.includes('mdf')) return 'MDF';
  return 'PLPB';
}

export function isLaminateSelectable(material: string): boolean {
  const key = normalizeMaterialKey(material);
  return key !== 'PLPB' && key !== 'PLY Century 1mm' && key !== 'HDHMR Laminate';
}

export function getBoardRate(material: string, thicknessMm: number, grade: BoardGrade = 'STANDARD'): number {
  const key = normalizeMaterialKey(material);
  const gradeTable = MASTER_SHEET_RATES.board[grade] || MASTER_SHEET_RATES.board.STANDARD;
  const matTable = gradeTable[key] || gradeTable.PLPB;
  if (thicknessMm <= 18) return matTable[18] ?? 49;
  if (thicknessMm <= 25) return matTable[25] ?? matTable[18] ?? 63;
  return matTable[36] ?? matTable[25] ?? 98;
}

export function getEdgeBandingRate(thicknessMm: number): number {
  if (thicknessMm <= 18) return MASTER_SHEET_RATES.edgeBanding.upTo18mm;
  if (thicknessMm <= 25) return MASTER_SHEET_RATES.edgeBanding.mm25;
  return MASTER_SHEET_RATES.edgeBanding.over25mm;
}

export function getScreenRatePerSqft(
  frontScreen: string,
  boardRate18mm: number,
  micaRatePerSqft: number
): number {
  const s = (frontScreen || '').trim().toLowerCase();
  if (!s || s === 'no screen' || s === 'none') return 0;
  if (s.includes('pin')) return MASTER_SHEET_RATES.screenPerSqft.pinUpBoard;
  if (s.includes('acrylic')) return MASTER_SHEET_RATES.screenPerSqft.acrylic;
  if (s.includes('alumin')) return MASTER_SHEET_RATES.screenPerSqft.aluminiumFraming;
  if (s.includes('magnetic')) return MASTER_SHEET_RATES.screenPerSqft.magneticGlass;
  if (s.includes('lacquer') || s.includes('glass')) return MASTER_SHEET_RATES.screenPerSqft.lacquerGlass;
  if (s.includes('wood')) return boardRate18mm + micaRatePerSqft;
  return MASTER_SHEET_RATES.screenPerSqft.acrylic;
}

export function calculateWorkstationCost(input: WorkstationCostInput): WorkstationCostBreakdown {
  const W = Math.max(400, input.widthMm || 1200);
  const D = Math.max(400, input.depthMm || 600);
  const H = Math.max(600, input.heightMm || 750);
  const N = Math.max(1, Math.round(input.personQuantity || 1));
  const grade: BoardGrade = input.boardGrade || 'STANDARD';
  const isCluster = input.workstationStructure === 'face-to-face';
  const bays = isCluster ? Math.ceil(N / 2) : N;
  const hasCenterMiddleLeg =
    bays === 1 &&
    W >= 1800 &&
    (W === 1800 ? input.includeMiddleLeg !== false : true);
  const legFrames = bays + 1 + (hasCenterMiddleLeg ? 1 : 0);
  const frameDepthMm = isCluster ? D * 2 : D;

  const boardRatePerSqft = getBoardRate(input.material, input.thicknessMm, grade);
  const boardRate18mm = getBoardRate(input.material, 18, grade);
  const edgeBandingRatePerRm = getEdgeBandingRate(input.thicknessMm);

  // 1) Board Area (sq.ft) = (W x D mm) / 90,000
  const topAreaPerPerson = (W * D) / 90000;
  const topAreaSqft = topAreaPerPerson * N;

  // Mica / Laminate on board (N/A for PLPB and pre-laminated Century / HDHMR Laminate)
  const canApplyMica = isLaminateSelectable(input.material);
  const outerMicaRate = canApplyMica && input.laminateFront ? MASTER_SHEET_RATES.outerMica10mm : 0;
  const innerMicaRate = canApplyMica && input.laminateBack ? MASTER_SHEET_RATES.innerMica08mm : 0;
  const micaRatePerSqft = outerMicaRate + innerMicaRate;

  // Edge banding running meters per person: perimeter * 1.2 allowance (verified across all 300 PDF rows)
  const topEbRmPerPerson = ((2 * (W + D)) / 1000) * 1.2;

  let totalBoardAreaSqft = topAreaSqft;
  let boardCost = topAreaSqft * boardRatePerSqft;
  let edgeBandingRm = topEbRmPerPerson * N;
  let edgeBandingCost = edgeBandingRm * edgeBandingRatePerRm;

  // Wooden-legs mode (matches PDF pages 1-14 preset when requested for verification)
  const isWoodenLegs = input.understructureType === 'wooden-legs';
  if (isWoodenLegs) {
    const legBoardAreaPerPerson = (2 * (D * H)) / 90000;
    const structuralBackAreaPerPerson = ((W - 20) * 716) / 90000;
    const extra18mmArea = (legBoardAreaPerPerson + structuralBackAreaPerPerson) * N;
    totalBoardAreaSqft += extra18mmArea;
    boardCost += extra18mmArea * boardRate18mm;

    const legsEbRmPerPerson = ((2 * (2 * (D + H)) + 2 * ((W - 20) + 716)) / 1000) * 0.85;
    edgeBandingRm += legsEbRmPerPerson * N;
    edgeBandingCost += legsEbRmPerPerson * N * MASTER_SHEET_RATES.edgeBanding.upTo18mm;
  }

  const micaFrontCost = totalBoardAreaSqft * outerMicaRate;
  const micaBackCost = totalBoardAreaSqft * innerMicaRate;
  const totalMicaCost = micaFrontCost + micaBackCost;
  const boardAndEbCost = boardCost + totalMicaCost + edgeBandingCost;

  // 2) Material Waste = 15% of Board & Edge Banding Cost
  const wasteCost = boardAndEbCost * MASTER_SHEET_RATES.wastePercent;

  // Understructure: Metal MS Pipe Legs (40x40 / 50x50) + Metal Frame (40x20) + Powder Coating + Accessories
  let legPipeRft = 0;
  let beamPipeRft = 0;
  let pipeRftTotal = 0;
  let legPipeCost = 0;
  let beamPipeCost = 0;
  let powderCoatingCost = 0;
  let legAccessoriesCost = 0;
  let legCount = 0;

  if (!isWoodenLegs) {
    const pipeNorm = (input.metalPipeThickness || '50x50').replace(/\s+/g, '');
    const legPipeRate = pipeNorm === '40x40'
      ? MASTER_SHEET_RATES.msPipePerRft['40x40']
      : MASTER_SHEET_RATES.msPipePerRft['50x50'];
    const beamPipeRate = MASTER_SHEET_RATES.msPipePerRft['40x20'];

    const legStyleLower = (input.legStyle || 'Straight legs').toLowerCase();
    // Straight legs: 2 vertical posts per leg frame (e.g. 1P: 2 frames x 2 x 750mm = 3000mm = 9.84 rft)
    let legPipeMmPerFrame = 2 * H;
    if (legStyleLower.includes('u-shape') || legStyleLower.includes('u shape')) {
      // Closed U-loop: 2 vertical posts + bottom horizontal runner bar
      legPipeMmPerFrame = 2 * H + Math.max(300, frameDepthMm - 80);
    } else if (legStyleLower.includes('angular')) {
      // Slanted A-frame: 2 angled posts + top A-frame rail
      legPipeMmPerFrame = 2 * (H * 1.04) + Math.max(300, frameDepthMm - 80);
    }

    legPipeRft = (legFrames * legPipeMmPerFrame) / 304.8;

    // Metal Frame 40x20:
    // Longitudinal bars: (W - 140) mm (e.g. 900W -> 760W, x2 for linear, x3 for face-to-face)
    // Side depth cross-bars: (frameDepthMm - 180) mm per leg frame (e.g. 600D -> 420 x 2 frames = 840D)
    const frameW = Math.max(300, W - 140);
    const frameDPerSide = Math.max(200, frameDepthMm - 180);
    const beamPipeMm = bays * (isCluster ? 3 : 2) * frameW + legFrames * frameDPerSide;
    beamPipeRft = beamPipeMm / 304.8;

    pipeRftTotal = legPipeRft + beamPipeRft;
    legPipeCost = legPipeRft * legPipeRate;
    beamPipeCost = beamPipeRft * beamPipeRate;
    powderCoatingCost = pipeRftTotal * MASTER_SHEET_RATES.pipePowderCoatingPerRft;

    // Metal Leg Accessories Set (Buffer, Nut, Butterfly, Clamp: Rs. 57 / leg)
    legCount = legFrames * 2;
    legAccessoriesCost = legCount * MASTER_SHEET_RATES.metalLegAccessoriesPerLeg;
  }

  // Fasteners apply to wooden-legs mode (metal legs already include Leg Accessories: Buffer, Nut, Butterfly, Clamp)
  const fastenersPerPerson = isWoodenLegs
    ? Math.round((100 + Math.max(0, (W + D - 1300) / 1300) * 200) / 10) * 10
    : 0;
  const fastenersCost = fastenersPerPerson * N;

  // Wiring & Electrical (PVC Grommet Rs. 100, Metal Raceway Rs. 600, Optional Flap Box Rs. 300-900)
  const wireManagementCost = input.wireManagement ? MASTER_SHEET_RATES.pvcGrommet * N : 0;
  const wireRacewayCost = input.wireRaceway ? MASTER_SHEET_RATES.metalRaceway * N : 0;
  const switchesCost = input.wireRaceway
    ? (MASTER_SHEET_RATES.flapBoxBySwitches[input.racewaySwitches] ?? 0) * N
    : 0;
  const totalWiringCost = wireManagementCost + wireRacewayCost + switchesCost;

  // Modesty Panel & Side CNC Sheet (Page 15: Metal Plain Rs. 100/sq.ft, Metal CNC Rs. 163/sq.ft)
  let frontModestyAreaSqft = 0;
  let frontModestyCost = 0;
  if (input.includeModesty) {
    if (isWoodenLegs) {
      frontModestyAreaSqft = (((W - 20) * 716) / 90000) * N;
      frontModestyCost = frontModestyAreaSqft * boardRate18mm;
    } else {
      const modestyPanels = isCluster ? bays : N;
      frontModestyAreaSqft = ((W * 450) / 90000) * modestyPanels;
      const modestyRate = input.includeCncSheet
        ? MASTER_SHEET_RATES.metalModestyCncPerSqft
        : MASTER_SHEET_RATES.metalModestyPlainPerSqft;
      frontModestyCost = frontModestyAreaSqft * modestyRate;
    }
  }

  let sideCncAreaSqft = 0;
  let sideCncCost = 0;
  if (input.includeCncSheet && !isWoodenLegs) {
    const sideCncSpanMm = Math.max(300, frameDepthMm - 120);
    sideCncAreaSqft = ((sideCncSpanMm * 420) / 90000) * legFrames;
    sideCncCost = sideCncAreaSqft * MASTER_SHEET_RATES.metalModestyCncPerSqft;
  }
  const modestyTotalCost = frontModestyCost + sideCncCost;

  // Front Screen & Screen Brackets (Page 15)
  // Screen width is inset 100mm (50mm each side for corner clearance/clamps: e.g. 900W -> 800x300 = 2.67 sq.ft)
  const screenRatePerSqft = getScreenRatePerSqft(input.frontScreen, boardRate18mm, micaRatePerSqft);
  const hasScreen = screenRatePerSqft > 0;
  const screenCount = hasScreen ? (isCluster ? bays : N) : 0;
  const screenWidthMm = Math.max(300, W - 100);
  const screenHeightMm = Math.max(200, input.screenHeightMm || 300);
  const screenAreaSqft = hasScreen ? ((screenWidthMm * screenHeightMm) / 90000) * screenCount : 0;
  const screenMaterialCost = screenAreaSqft * screenRatePerSqft;
  const bracketsPerScreen = W > 1200 ? 3 : 2;
  const screenBracketsCount = hasScreen ? screenCount * bracketsPerScreen : 0;
  const screenBracketsCost = screenBracketsCount * MASTER_SHEET_RATES.screenBracketPerPc;
  const screenTotalCost = screenMaterialCost;

  // Hardware & Fittings includes Pipe, Coating, Leg Accessories, Fasteners, Screen Brackets & Wiring
  const hardwareAndLegsCost =
    legPipeCost +
    beamPipeCost +
    powderCoatingCost +
    legAccessoriesCost +
    fastenersCost +
    screenBracketsCost +
    totalWiringCost;

  // Storage & Pedestal Add-ons (Page 15)
  const pedestalCost = input.pedestal3Drawer ? MASTER_SHEET_RATES.fixed3DrawerPedestal * N : 0;
  // Single Drawer: ~5 sq.ft 18mm board + Channel (235) + Handle (50) + Lock (90)
  const drawerUnitCost =
    5 * (boardRate18mm + micaRatePerSqft) +
    MASTER_SHEET_RATES.drawerChannelPair +
    MASTER_SHEET_RATES.drawerHandle +
    MASTER_SHEET_RATES.drawerLock;
  const drawerCost = input.drawer ? drawerUnitCost * N : 0;
  // Condrawer: ~3.5 sq.ft 18mm board + Channel (235) + Handle (50)
  const condrawerUnitCost =
    3.5 * (boardRate18mm + micaRatePerSqft) +
    MASTER_SHEET_RATES.drawerChannelPair +
    MASTER_SHEET_RATES.drawerHandle;
  const condrawerCost = input.condrawer ? condrawerUnitCost * N : 0;
  const customDrawerStorageCost = drawerCost + condrawerCost;
  const totalStorageCost = pedestalCost + customDrawerStorageCost;

  // 3) Labor & Making = 20% of (Board + Waste + Hardware + Screen + Modesty + Custom Drawers)
  const laborBase =
    boardAndEbCost + wasteCost + hardwareAndLegsCost + screenTotalCost + modestyTotalCost + customDrawerStorageCost;
  const laborCost = laborBase * MASTER_SHEET_RATES.laborPercent;

  // 4) Packing = Rs. 100 per person & 5) Tooling = Rs. 100 per person
  const packingCost = MASTER_SHEET_RATES.packingPerPerson * N;
  const toolingCost = MASTER_SHEET_RATES.toolingPerPerson * N;
  const packAndToolCost = packingCost + toolingCost;

  // 6) Subtotal = Direct Cost + Packing + Tooling
  const subtotal =
    boardAndEbCost +
    wasteCost +
    hardwareAndLegsCost +
    screenTotalCost +
    modestyTotalCost +
    totalStorageCost +
    laborCost +
    packAndToolCost;

  // 7) Profit Margin = 25% of Subtotal
  const roundedSubtotal = Math.round(subtotal);
  const roundedProfit = Math.round(roundedSubtotal * MASTER_SHEET_RATES.profitPercent);

  // 8) Final Price = Subtotal + Profit (Excl. GST)
  const totalPrice = roundedSubtotal + roundedProfit;
  const perPersonPrice = Math.round(totalPrice / N);

  return {
    boardGrade: grade,
    boardRatePerSqft,
    boardRate18mm,
    topAreaSqft,
    totalBoardAreaSqft,
    edgeBandingRm,
    edgeBandingRatePerRm,
    boardCost: Math.round(boardCost),
    micaFrontCost: Math.round(micaFrontCost),
    micaBackCost: Math.round(micaBackCost),
    totalMicaCost: Math.round(totalMicaCost),
    edgeBandingCost: Math.round(edgeBandingCost),
    boardAndEbCost: Math.round(boardAndEbCost),
    wasteCost: Math.round(wasteCost),
    legPipeRft,
    beamPipeRft,
    pipeRftTotal,
    legCount,
    legPipeCost: Math.round(legPipeCost),
    beamPipeCost: Math.round(beamPipeCost),
    powderCoatingCost: Math.round(powderCoatingCost),
    legAccessoriesCost: Math.round(legAccessoriesCost),
    fastenersCost: Math.round(fastenersCost),
    wireManagementCost: Math.round(wireManagementCost),
    wireRacewayCost: Math.round(wireRacewayCost),
    switchesCost: Math.round(switchesCost),
    totalWiringCost: Math.round(totalWiringCost),
    hardwareAndLegsCost: Math.round(hardwareAndLegsCost),
    frontModestyAreaSqft,
    frontModestyCost: Math.round(frontModestyCost),
    sideCncAreaSqft,
    sideCncCost: Math.round(sideCncCost),
    modestyTotalCost: Math.round(modestyTotalCost),
    screenCount,
    screenAreaSqft,
    screenRatePerSqft,
    screenMaterialCost: Math.round(screenMaterialCost),
    screenBracketsCount,
    screenBracketsCost: Math.round(screenBracketsCost),
    screenTotalCost: Math.round(screenTotalCost),
    pedestalCost: Math.round(pedestalCost),
    drawerCost: Math.round(drawerCost),
    condrawerCost: Math.round(condrawerCost),
    totalStorageCost: Math.round(totalStorageCost),
    laborCost: Math.round(laborCost),
    packingCost,
    toolingCost,
    packAndToolCost,
    subtotal: roundedSubtotal,
    profitCost: roundedProfit,
    totalPrice,
    perPersonPrice,
  };
}
