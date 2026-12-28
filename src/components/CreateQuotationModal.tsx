import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  FileText,
  Download,
  Plus,
  Trash2,
  CheckCircle2,
  Building,
  User,
  Phone,
  MapPin,
  Hash,
  Calendar,
  Mail,
  Save,
  ChevronDown,
  ChevronUp,
  Layers,
  Armchair,
  Archive,
  Table2,
  Image as ImageIcon,
  Edit3,
  ShieldCheck,
  Sparkles,
  Search,
  FolderKanban,
  Package,
  Minus,
  Check,
  Upload,
  Camera
} from 'lucide-react';
import {
  Product,
  ProductVariant,
  parsePriceNumber,
  resolveVariantPriceMode,
  loadProductMediaFromFirestore,
  subscribeToProducts,
  matchesTableStyleFilter
} from '../lib/products';
import {
  CustomizedProject,
  CustomizedProjectProduct,
  subscribeToCustomizedProjects,
  subscribeToCustomizedProjectProducts
} from '../lib/customizedProjects';
import { generateQuotationPDF, QuotationData } from '../lib/pdfHelper';
import { getProductFile, getVariantFile, compressImageFile, compressDataUrl } from '../lib/fileStorage';
import { useAuth } from '../contexts/AuthContext';
import { getAppCheckHeader } from '../lib/firebase';
import {
  QUOTATION_CATEGORIES,
  QuotationCategory,
  QuotationStatus,
  SavedQuotation,
  SavedQuotationItem,
  resolveSignerInfo,
  saveQuotation,
  updateQuotation,
  QuotationRevisionSnapshot,
  QuotationClientPrefill,
  getQuotationRevisionNo,
  getQuotationRevisionDate,
  snapshotQuotation,
  hasQuotationContentChanged,
  formatQuotationDisplayDate,
  groupQuotationsByClient,
  findMatchingClientGroup
} from '../lib/quotations';

interface PreUploadedOption {
  key: string;
  id: string;
  name: string;
  rawCategory: string;
  quotationCategory: QuotationCategory;
  unitPrice: number;
  defaultQuantity: number;
  specsSummary: string;
  thumbnailSrc?: string;
  isCollection: boolean;
  projectId?: string;
  projectName?: string;
  fullProduct?: Product;
  legacyProduct?: CustomizedProjectProduct;
}

export interface QuotationCheckoutCartItem {
  product: Product;
  quantity: number;
  selectedVariant?: ProductVariant | null;
  selectedVariantIds?: string[];
  imageSrc?: string;
  configuredPrice?: number;
  selectedOptionsSummary?: string;
  workstationSetup?: any;
}

export interface CreateQuotationModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialProduct?: Product | null;
  initialVariant?: ProductVariant | null;
  initialImageSrc?: string | null;
  initialVariantIds?: string[];
  initialCartItems?: QuotationCheckoutCartItem[] | null;
  allProducts?: Product[];
  editingQuotation?: SavedQuotation | null;
  duplicatingQuotation?: SavedQuotation | null;
  prefillClient?: QuotationClientPrefill | null;
  existingQuotations?: SavedQuotation[];
  defaultCustomized?: boolean;
  onSaved?: (quotationId: string) => void;
}

interface QuotationItemState {
  id: string;
  category: QuotationCategory;
  productName: string;
  product?: Product | null;
  productId?: string;
  selectedVariant?: ProductVariant | null;
  variantIds?: string[];
  selectedOptionsSummary: string;
  optionalSpecs: Record<string, string>;
  remarks: string;
  unitPrice: number;
  quantity: number;
  discountPct: number;
  imageSrc?: string;
  hasCustomImage?: boolean;
  imageRemoved?: boolean;
}

interface EditableSpecLine {
  id: string;
  label: string;
  value: string;
}

interface CategoryFieldDef {
  key: string;
  label: string;
  type: 'select' | 'text';
  options?: string[];
  placeholder?: string;
  defaultValue?: string;
}

const CATEGORY_META: Record<
  QuotationCategory,
  {
    label: string;
    subtitle: string;
    defaultName: string;
    defaultPrice: number;
    optionalFields: CategoryFieldDef[];
  }
> = {
  Workstation: {
    label: 'Workstation',
    subtitle: 'Modular linear / face-to-face desks',
    defaultName: 'Alfa Modular Workstation',
    defaultPrice: 14500,
    optionalFields: [
      { key: 'structure', label: 'Seating Structure', type: 'select', options: ['Wall-Facing (Linear Row)', 'Face-to-Face (Cluster Pod)'] },
      { key: 'capacity', label: 'Seating Capacity', type: 'select', options: ['1 Person', '2 Person', '4 Person', '6 Person', '8 Person'] },
      { key: 'seatSize', label: 'Size per Seat', type: 'select', options: ['1200 × 600 mm', '1200 × 750 mm', '1500 × 600 mm', '1500 × 750 mm', '1800 × 750 mm'] },
      { key: 'topMaterial', label: 'Tabletop Material', type: 'select', options: ['25mm PLPB', '18mm PLPB', '25mm HDHMR', '18mm HDHMR'] },
      { key: 'topColor', label: 'Tabletop Color', type: 'select', options: ['Frosty White', 'Classic Walnut', 'Natural Teak', 'Slate Grey', 'Charcoal Black'] },
      { key: 'legFrame', label: 'Leg Frame & Size', type: 'select', options: ['Straight Legs (40×40mm)', 'Straight Legs (50×50mm)', 'U-Shape Loop Frame', 'Angular A-Frame'] },
      { key: 'frontScreen', label: 'Privacy Screen', type: 'select', options: ['None', 'Pin up board', 'Acrylic sheet', 'Frosty Glass', 'Metal Perforated'] },
      { key: 'modesty', label: 'Modesty Panel', type: 'select', options: ['None', 'Included'] },
      { key: 'electrical', label: 'Electrical / Raceway', type: 'select', options: ['None', 'Flip Box', 'Wire Raceway', 'Flip Box + Wire Raceway'] },
      { key: 'storageAddon', label: 'Storage Add-on', type: 'select', options: ['None', '3-Drawer Pedestal', 'Hanging Drawer'] }
    ]
  },
  'Workstation chair': {
    label: 'Workstation chair',
    subtitle: 'Ergonomic task, mesh & executive seating',
    defaultName: 'Ergonomic Workstation Chair',
    defaultPrice: 5500,
    optionalFields: [
      { key: 'chairType', label: 'Chair Type', type: 'select', options: ['Mid Back Mesh Chair', 'High Back Ergonomic Chair', 'Executive Leatherette Chair', 'Visitor Cantilever Chair'] },
      { key: 'backrestMaterial', label: 'Backrest Material', type: 'select', options: ['Breathable Nylon Mesh', 'Cushioned Fabric', 'PU Leatherette'] },
      { key: 'armrest', label: 'Armrest Style', type: 'select', options: ['Adjustable T-Armrest', '3D Adjustable Armrest', 'Fixed PP Armrest', 'Armless'] },
      { key: 'baseMaterial', label: 'Base Type', type: 'select', options: ['Chrome Metal 5-Star Base', 'Heavy Duty Nylon Base', 'Die-Cast Alloy Base'] },
      { key: 'mechanism', label: 'Tilt Mechanism', type: 'select', options: ['Synchro Tilt Lock', 'Push-Back Tilt', 'Single Position Lock'] },
      { key: 'headrest', label: 'Headrest', type: 'select', options: ['Without Headrest', 'Adjustable Headrest'] },
      { key: 'color', label: 'Color Finish', type: 'select', options: ['Black', 'Grey', 'Blue', 'Tan Brown'] }
    ]
  },
  'Almera storage': {
    label: 'Almera storage',
    subtitle: 'Steel almirahs, lockers & filing cabinets',
    defaultName: 'Office Almera Storage Unit',
    defaultPrice: 12500,
    optionalFields: [
      { key: 'storageType', label: 'Storage Type', type: 'select', options: ['2-Door Office Almirah', 'Sliding Door Almirah', 'Glass Door Display Cabinet', '4-Drawer Filing Cabinet', 'Multi-Locker Cabinet'] },
      { key: 'material', label: 'Body Material', type: 'select', options: ['CRCA Steel (Powder Coated)', '18mm PLPB Prelam', '25mm HDHMR Board'] },
      { key: 'dimensions', label: 'Dimensions (H × W × D)', type: 'select', options: ['1980 × 900 × 450 mm', '1800 × 900 × 450 mm', '1200 × 900 × 450 mm', '1320 × 470 × 620 mm (4-Drawer)'] },
      { key: 'shelves', label: 'Shelves / Compartments', type: 'select', options: ['4 Adjustable Shelves', '3 Adjustable Shelves', '5 Shelves', 'With Internal Safe Locker'] },
      { key: 'lockType', label: 'Locking System', type: 'select', options: ['3-Way Key Lock', 'Cam Lock', 'Digital Keypad Lock'] },
      { key: 'color', label: 'Color / Finish', type: 'select', options: ['Light Grey', 'Matt Black', 'Ivory Beige', 'Walnut Dual-Tone'] }
    ]
  },
  Table: {
    label: 'Table',
    subtitle: 'Conference, cabin, MD & meeting tables',
    defaultName: 'Modular Office / Conference Table',
    defaultPrice: 18500,
    optionalFields: [
      { key: 'tableType', label: 'Table Type', type: 'select', options: ['Executive Office Table', 'MD Cabin Table', 'Conference Table', 'Meeting / Cafe Table', 'Reception Desk'] },
      { key: 'dimensions', label: 'Size (L × W × H)', type: 'select', options: ['1500 × 750 × 750 mm', '1800 × 900 × 750 mm', '2400 × 1200 × 750 mm', '3000 × 1200 × 750 mm', '3600 × 1200 × 750 mm'] },
      { key: 'topMaterial', label: 'Top Material & Thickness', type: 'select', options: ['25mm PLPB', '25mm HDHMR', '36mm Double-Thick Top', 'Tempered Glass Top'] },
      { key: 'baseType', label: 'Understructure / Base', type: 'select', options: ['CRCA Metal Powder-Coated Frame', 'Wooden Gable End Legs', 'Pedestal + Side Runner'] },
      { key: 'powerBox', label: 'Flip / Power Box', type: 'select', options: ['None', 'Single Flip Box', 'Dual Pop-Up Power Box'] },
      { key: 'credenza', label: 'Side Return / Credenza', type: 'select', options: ['None', 'Included (Side Storage Return)'] },
      { key: 'sideUnitPosition', label: 'Side Unit (Seating Position)', type: 'select', options: ['Right Side', 'Left Side'] },
      { key: 'color', label: 'Finish / Color', type: 'select', options: ['Classic Walnut', 'Natural Teak', 'Frosty White', 'Charcoal Black'] }
    ]
  }
};

function mapProductCategoryToQuotationCategory(raw?: string): QuotationCategory {
  const s = (raw || '').toLowerCase();
  if (s.includes('chair') || s.includes('seating')) return 'Workstation chair';
  if (s.includes('almera') || s.includes('almirah') || s.includes('storage') || s.includes('locker') || s.includes('cabinet')) {
    return 'Almera storage';
  }
  if (s.includes('table') || s.includes('conference') || s.includes('cabin') || s.includes('desk') && !s.includes('workstation')) {
    return 'Table';
  }
  return 'Workstation';
}

function getCategoryIcon(category: QuotationCategory) {
  switch (category) {
    case 'Workstation':
      return <Layers className="w-4 h-4" />;
    case 'Workstation chair':
      return <Armchair className="w-4 h-4" />;
    case 'Almera storage':
      return <Archive className="w-4 h-4" />;
    case 'Table':
      return <Table2 className="w-4 h-4" />;
  }
}

function formatOptionalSpecsSummary(category: QuotationCategory, specs: Record<string, string>): string {
  const meta = CATEGORY_META[category];
  const parts: string[] = [];
  meta.optionalFields.forEach((f) => {
    const val = specs[f.key];
    if (val && val !== 'None') {
      parts.push(`${f.label}: ${val}`);
    }
  });
  return parts.join(' • ');
}

function createSpecLineId(): string {
  return `spec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Parses an item's existing PDF specifications into editable Label + Value rows
 * using the exact same splitting rules as `pdfHelper.ts`.
 */
function parseSpecsForPdfEditor(
  summary?: string,
  remarks?: string,
  optionalSpecs?: Record<string, string>,
  category?: QuotationCategory
): EditableSpecLine[] {
  const sources: string[] = [];
  const trimmedSummary = (summary || '').trim();
  const trimmedRemarks = (remarks || '').trim();

  if (trimmedSummary && trimmedSummary.toLowerCase() !== 'standard specification') {
    sources.push(trimmedSummary);
  }
  if (trimmedRemarks && trimmedRemarks.toLowerCase() !== 'standard specification') {
    sources.push(trimmedRemarks);
  }
  if (sources.length === 0 && optionalSpecs && category) {
    const optStr = formatOptionalSpecsSummary(category, optionalSpecs);
    if (optStr) sources.push(optStr);
  }

  const seen = new Set<string>();
  const parsed: EditableSpecLine[] = [];

  for (const rawInput of sources) {
    const cleaned = rawInput.replace(/^\[[^\]]+\]\s*/g, '').trim();
    if (!cleaned || cleaned === '-') continue;

    const rawParts = cleaned
      .split(/\s*\|\s*|\r?\n+|\s*;\s*|\s*[•·]\s*|,\s*(?=[A-Za-z][A-Za-z0-9\s/&().-]{1,24}:\s)/)
      .map((s) => s.trim())
      .filter((s) => s && s !== '-' && s.toLowerCase() !== 'n/a' && s.toLowerCase() !== 'standard specification');

    for (const part of rawParts) {
      const dedupeKey = part.toLowerCase();
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const kvMatch = part.match(/^(?!https?:)([A-Za-z0-9][A-Za-z0-9\s/&().-]{1,26}):\s*(.+)$/);
      if (kvMatch) {
        const label = kvMatch[1].trim();
        const value = kvMatch[2].trim();
        if (value && value !== '-') {
          parsed.push({ id: createSpecLineId(), label, value });
        }
      } else {
        parsed.push({ id: createSpecLineId(), label: '', value: part });
      }
    }
  }

  return parsed;
}

function serializeSpecLinesForPdf(lines: EditableSpecLine[]): string {
  return lines
    .map((line) => {
      const label = line.label.trim();
      const value = line.value.trim();
      if (label && value) return `${label}: ${value}`;
      if (value) return value;
      if (label) return label;
      return '';
    })
    .filter(Boolean)
    .join(' | ');
}

/**
 * Compresses an uploaded product image so it prints crisply in the Quotation PDF
 * while staying comfortably within Firestore's document size limit.
 */
async function compressQuotationItemImage(file: File): Promise<string> {
  let dataUrl = await compressImageFile(file, 900, 0.82);
  if (dataUrl.length > 210_000) {
    dataUrl = await compressDataUrl(dataUrl, 700, 0.72);
  }
  if (dataUrl.length > 210_000) {
    dataUrl = await compressDataUrl(dataUrl, 520, 0.65);
  }
  return dataUrl;
}

const EMPTY_QUOTATIONS: SavedQuotation[] = [];

const DEFAULT_QUOTATION_NOTES =
  '1. Prices are valid until expiry date.\n2. Standard GST applicable as quoted.\n3. Delivery timeframe: 10-15 business days from order confirmation & advance.\n4. Warranty: 1 Year Manufacturing Defect Warranty.\n5. Images are for reference only.';

export function CreateQuotationModal({
  isOpen,
  onClose,
  initialProduct,
  initialVariant,
  initialImageSrc,
  initialVariantIds,
  initialCartItems,
  allProducts = [],
  editingQuotation = null,
  duplicatingQuotation = null,
  prefillClient = null,
  existingQuotations = EMPTY_QUOTATIONS,
  defaultCustomized = false,
  onSaved
}: CreateQuotationModalProps) {
  const { user, profile } = useAuth();
  const isStaffQuotationUser = Boolean(
    user &&
    profile &&
    profile.isActive !== false &&
    (profile.role === 'super_admin' ||
      profile.role === 'admin' ||
      profile.role === 'sales_executive')
  );
  const signer = resolveSignerInfo(profile, user);
  // Buyer Details (Required: buyerName, mobileNumber; Optional: companyName, email, gstNumber, address)
  const [buyerName, setBuyerName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [email, setEmail] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [address, setAddress] = useState('');

  // Quotation Meta
  const [quotationNo, setQuotationNo] = useState('');
  // Revision created during the current edit session (so repeated saves don't create R3, R4...)
  const revisionSessionRef = useRef<{
    revisionNo: number;
    revisionDate: string;
    revisions: QuotationRevisionSnapshot[];
  } | null>(null);
  // Doc id of a quotation created in this session (so repeated saves don't create duplicates)
  const createdDocIdRef = useRef<string | null>(null);
  const [quotationDate, setQuotationDate] = useState('');
  const [validTillDate, setValidTillDate] = useState('');
  const [gstRate, setGstRate] = useState<number>(18);
  const [transportationCharges, setTransportationCharges] = useState<number>(0);
  const [loadingUnloadingCharges, setLoadingUnloadingCharges] = useState<number>(0);
  const [installationCharges, setInstallationCharges] = useState<number>(0);
  const [overallDiscountType, setOverallDiscountType] = useState<'amount' | 'percent'>('amount');
  const [overallDiscountValue, setOverallDiscountValue] = useState<number>(0);
  const [status, setStatus] = useState<QuotationStatus>('sent');
  const [isCustomized, setIsCustomized] = useState<boolean>(false);
  const [notes, setNotes] = useState(DEFAULT_QUOTATION_NOTES);
  const [paymentTerms, setPaymentTerms] = useState('50% Advance, 50% Before Dispatch');

  // Quotation Items
  const [items, setItems] = useState<QuotationItemState[]>([]);

  // Live products & collection customized projects for pre-uploaded product picker
  const [liveProducts, setLiveProducts] = useState<Product[]>([]);
  const [customProjects, setCustomProjects] = useState<CustomizedProject[]>([]);
  const [legacyCustomProducts, setLegacyCustomProducts] = useState<CustomizedProjectProduct[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    const unsubProducts = subscribeToProducts(setLiveProducts);
    // Customized projects hold client PII (names & phone numbers) — only load for authenticated staff.
    const unsubProjects = isStaffQuotationUser ? subscribeToCustomizedProjects(setCustomProjects) : () => {};
    const unsubLegacy = isStaffQuotationUser ? subscribeToCustomizedProjectProducts(setLegacyCustomProducts) : () => {};
    if (!isStaffQuotationUser) {
      setCustomProjects([]);
      setLegacyCustomProducts([]);
    }
    return () => {
      unsubProducts();
      unsubProjects();
      unsubLegacy();
    };
  }, [isOpen, isStaffQuotationUser]);

  const effectiveProducts = useMemo(() => {
    const byId = new Map<string, Product>();
    (allProducts || []).forEach((p) => {
      if (!p) return;
      const key = p.docId || p.id;
      if (key) byId.set(key, p);
    });
    liveProducts.forEach((p) => {
      if (!p) return;
      const key = p.docId || p.id;
      if (key) byId.set(key, p);
    });
    return Array.from(byId.values());
  }, [allProducts, liveProducts]);

  const projectNameById = useMemo(() => {
    const map: Record<string, string> = {};
    customProjects.forEach((proj) => {
      const pid = proj.docId || proj.id;
      if (pid) map[pid] = proj.projectName;
    });
    return map;
  }, [customProjects]);

  const preUploadedOptions = useMemo<PreUploadedOption[]>(() => {
    const list: PreUploadedOption[] = [];

    effectiveProducts.forEach((p) => {
      const pid = p.docId || p.id;
      if (!pid) return;
      const rawCat = (p.category || p.details?.category || 'General').trim() || 'General';
      const directPrice =
        (typeof p.salesRate === 'number' && p.salesRate > 0 ? p.salesRate : 0) ||
        parsePriceNumber(p.price) ||
        parsePriceNumber(p.details?.totalUnitPrice) ||
        parsePriceNumber(p.details?.perUnitPrice);
      const variantPrices = (p.variants || [])
        .map((v) => parsePriceNumber(v?.price))
        .filter((n) => n > 0);
      const unitPrice = directPrice > 0 ? directPrice : variantPrices.length > 0 ? Math.min(...variantPrices) : 0;

      const structuredSpecs = (p.specifications || p.details?.specifications || [])
        .filter((s) => s && (s.label?.trim() || s.value?.trim()))
        .map((s) => `${s.label ? `${s.label}: ` : ''}${s.value}`.trim())
        .join(' | ');
      const specsSummary =
        structuredSpecs ||
        p.specification ||
        p.description ||
        p.details?.description ||
        '';

      const isCollection = Boolean(p.customizedProjectId);
      const projName = isCollection
        ? projectNameById[p.customizedProjectId!] || p.customizedProjectName || 'Collection Project'
        : undefined;

      list.push({
        key: `prod:${pid}`,
        id: pid,
        name: p.name || p.productName || 'Untitled Product',
        rawCategory: rawCat,
        quotationCategory: mapProductCategoryToQuotationCategory(rawCat),
        unitPrice,
        defaultQuantity: 1,
        specsSummary,
        thumbnailSrc:
          p.thumbnailData ||
          p.productImageData ||
          p.details?.productImageData ||
          p.images?.[0] ||
          p.details?.images?.[0],
        isCollection,
        projectId: p.customizedProjectId,
        projectName: projName,
        fullProduct: p
      });
    });

    legacyCustomProducts.forEach((cp) => {
      const cid = cp.docId || cp.id;
      if (!cid) return;
      const parts = [
        cp.dimensions ? `Size: ${cp.dimensions}` : '',
        cp.materialFinish ? `Material: ${cp.materialFinish}` : '',
        cp.color ? `Color: ${cp.color}` : '',
        cp.specifications || ''
      ].filter(Boolean);

      list.push({
        key: `legacy:${cid}`,
        id: cid,
        name: cp.productName || 'Custom Product',
        rawCategory: cp.category || 'Custom Furniture',
        quotationCategory: mapProductCategoryToQuotationCategory(cp.category),
        unitPrice: Number(cp.unitPrice) || 0,
        defaultQuantity: Math.max(1, Number(cp.quantity) || 1),
        specsSummary: parts.join(' | '),
        thumbnailSrc: cp.imageData,
        isCollection: true,
        projectId: cp.projectId,
        projectName: projectNameById[cp.projectId] || 'Collection Project',
        legacyProduct: cp
      });
    });

    return list;
  }, [effectiveProducts, legacyCustomProducts, projectNameById]);

  // Inline "Add Product" Builder State
  const [isAddProductOpen, setIsAddProductOpen] = useState(false);
  const [addProductMode, setAddProductMode] = useState<'preuploaded' | 'manual'>('preuploaded');
  const [catalogSearchQuery, setCatalogSearchQuery] = useState('');
  const [selectedSourceCategory, setSelectedSourceCategory] = useState<string>('ALL');
  const [selectedCollectionProjectId, setSelectedCollectionProjectId] = useState<string>('ALL');
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [draftCategory, setDraftCategory] = useState<QuotationCategory>('Workstation');
  const [draftProductId, setDraftProductId] = useState<string>('');
  const [draftSelectedOptionKey, setDraftSelectedOptionKey] = useState<string>('');
  const [draftVariantId, setDraftVariantId] = useState<string>('');
  const [draftCustomImageSrc, setDraftCustomImageSrc] = useState<string | undefined>(undefined);
  const [draftProductName, setDraftProductName] = useState<string>(CATEGORY_META.Workstation.defaultName);
  const [draftQuantity, setDraftQuantity] = useState<number>(1);
  const [draftUnitPrice, setDraftUnitPrice] = useState<number>(CATEGORY_META.Workstation.defaultPrice);
  const [draftDiscountPct, setDraftDiscountPct] = useState<number>(0);
  const [draftRemarks, setDraftRemarks] = useState<string>('');
  const [draftOptionalSpecs, setDraftOptionalSpecs] = useState<Record<string, string>>({});
  const [draftSpecLines, setDraftSpecLines] = useState<EditableSpecLine[]>([]);
  const [draftImageChanged, setDraftImageChanged] = useState(false);
  const [draftImageRemoved, setDraftImageRemoved] = useState(false);
  const [isUploadingDraftImage, setIsUploadingDraftImage] = useState(false);
  const [showOptionalCategoryFields, setShowOptionalCategoryFields] = useState(false);
  const draftImageInputRef = useRef<HTMLInputElement>(null);
  const quickItemImageInputRef = useRef<HTMLInputElement>(null);
  const quickImageTargetItemIdRef = useRef<string | null>(null);

  const [isSaving, setIsSaving] = useState(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [lastAddedItemId, setLastAddedItemId] = useState<string | null>(null);

  const resetDraftForCategory = (
    category: QuotationCategory,
    preserveOpen = true,
    mode: 'preuploaded' | 'manual' = 'preuploaded'
  ) => {
    const meta = CATEGORY_META[category];
    setAddProductMode(mode);
    setDraftCategory(category);
    setDraftProductId('');
    setDraftSelectedOptionKey('');
    setDraftVariantId('');
    setDraftCustomImageSrc(undefined);
    setDraftImageChanged(false);
    setDraftImageRemoved(false);
    setDraftProductName(mode === 'manual' ? meta.defaultName : '');
    setDraftQuantity(1);
    setDraftUnitPrice(mode === 'manual' ? meta.defaultPrice : 0);
    setDraftDiscountPct(0);
    setDraftRemarks('');
    setDraftOptionalSpecs({});
    setDraftSpecLines([]);
    setEditingItemId(null);
    setShowOptionalCategoryFields(false);
    if (preserveOpen) setIsAddProductOpen(true);
  };

  const resolveBestItemImage = async (
    prod?: Product | null,
    variant?: ProductVariant | null,
    variantIds?: string[],
    explicitSrc?: string | null
  ): Promise<string | undefined> => {
    if (explicitSrc) return explicitSrc;
    if (variant?.imageData) return variant.imageData;
    if (variant?.id) {
      const vImg = await getVariantFile(variant.id);
      if (vImg) return vImg;
    }
    if (Array.isArray(variantIds) && variantIds.length > 0) {
      for (let k = variantIds.length - 1; k >= 0; k--) {
        const vid = variantIds[k];
        if (!vid) continue;
        const inlineMatch = prod?.variants?.find((pv) => pv && pv.id === vid && pv.imageData);
        if (inlineMatch?.imageData) return inlineMatch.imageData;
        const vImg = await getVariantFile(vid);
        if (vImg) return vImg;
      }
    }
    if (prod?.productImageData) return prod.productImageData;
    if (prod?.details?.productImageData) return prod.details.productImageData;
    const prodLookupId = prod?.docId || prod?.id;
    if (prodLookupId) {
      const pImg = await getProductFile(prodLookupId);
      if (pImg) return pImg;
      const cloud = await loadProductMediaFromFirestore(prodLookupId);
      if (variant?.id && cloud.variantImages[variant.id]) return cloud.variantImages[variant.id];
      if (Array.isArray(variantIds)) {
        for (let k = variantIds.length - 1; k >= 0; k--) {
          const vid = variantIds[k];
          if (vid && cloud.variantImages[vid]) return cloud.variantImages[vid];
        }
      }
      if (cloud.primaryImage) return cloud.primaryImage;
      if (cloud.images[0]) return cloud.images[0];
    }
    if (prod?.thumbnailData) return prod.thumbnailData;
    return undefined;
  };

  // Initialize modal state whenever opened
  useEffect(() => {
    if (!isOpen) return;

    setErrorMessage('');
    setSuccessMessage('');
    revisionSessionRef.current = null;
    createdDocIdRef.current = null;

    if (editingQuotation) {
      setBuyerName(editingQuotation.buyerName || '');
      setMobileNumber(editingQuotation.mobileNumber || '');
      setCompanyName(editingQuotation.companyName || '');
      setEmail(editingQuotation.email || '');
      setGstNumber(editingQuotation.gstNumber || '');
      setAddress(editingQuotation.address || '');
      setQuotationNo(editingQuotation.quotationNo || '');
      setQuotationDate(editingQuotation.quotationDate || new Date().toISOString().split('T')[0]);
      setValidTillDate(editingQuotation.validTillDate || '');
      setGstRate(typeof editingQuotation.gstRate === 'number' ? editingQuotation.gstRate : 18);
      setTransportationCharges(Number(editingQuotation.transportationCharges) || 0);
      setLoadingUnloadingCharges(Number(editingQuotation.loadingUnloadingCharges) || 0);
      setInstallationCharges(Number(editingQuotation.installationCharges) || 0);
      setOverallDiscountType(editingQuotation.overallDiscountType === 'percent' ? 'percent' : 'amount');
      setOverallDiscountValue(
        Number(editingQuotation.overallDiscountValue ?? editingQuotation.overallDiscountAmount) || 0
      );
      setStatus(editingQuotation.status || 'sent');
      setIsCustomized(Boolean(editingQuotation.isCustomized) || editingQuotation.status === 'customized');
      setPaymentTerms(editingQuotation.paymentTerms || '50% Advance, 50% Before Dispatch');
      setNotes(editingQuotation.notes || DEFAULT_QUOTATION_NOTES);
      const hydrateEditingItems = async () => {
        const hydrated = await Promise.all(
          (editingQuotation.items || []).map(async (it) => {
            const matchedProd =
              allProducts.find((p) => p.id === it.productId || p.docId === it.productId) || null;
            const matchedVariant =
              matchedProd?.variants?.find((v) => v && v.id === it.variantId) || null;
            const imgData = it.imageRemoved
              ? undefined
              : await resolveBestItemImage(
                  matchedProd,
                  matchedVariant,
                  it.variantIds,
                  it.imageSrc
                );
            return {
              id: it.id || `item_${Date.now()}_${Math.random()}`,
              category: it.category || 'Workstation',
              productName: it.productName,
              productId: it.productId,
              product: matchedProd,
              selectedVariant: matchedVariant,
              variantIds: it.variantIds,
              selectedOptionsSummary: it.defaultSpecs || '',
              optionalSpecs: it.optionalSpecs || {},
              remarks: it.remarks || '',
              unitPrice: it.unitPrice || 0,
              quantity: it.quantity || 1,
              discountPct: it.discountPct || 0,
              imageSrc: imgData,
              hasCustomImage: Boolean(it.hasCustomImage || (it.imageSrc && !it.imageRemoved)),
              imageRemoved: Boolean(it.imageRemoved)
            } as QuotationItemState;
          })
        );
        setItems(hydrated);
      };
      hydrateEditingItems();
      setIsAddProductOpen(false);
      return;
    }

    // Fresh quotation dates (used by Duplicate, Prefill Client, and New Quotation)
    const today = new Date();
    const validUntil = new Date();
    validUntil.setDate(today.getDate() + 15);
    const todayStr = today.toISOString().split('T')[0];
    const validUntilStr = validUntil.toISOString().split('T')[0];

    if (duplicatingQuotation) {
      setBuyerName(duplicatingQuotation.buyerName || '');
      setMobileNumber(duplicatingQuotation.mobileNumber || '');
      setCompanyName(duplicatingQuotation.companyName || '');
      setEmail(duplicatingQuotation.email || '');
      setGstNumber(duplicatingQuotation.gstNumber || '');
      setAddress(duplicatingQuotation.address || '');
      setQuotationNo(`QT-SRK-${Math.floor(100000 + Math.random() * 900000)}`);
      setQuotationDate(todayStr);
      setValidTillDate(validUntilStr);
      setGstRate(typeof duplicatingQuotation.gstRate === 'number' ? duplicatingQuotation.gstRate : 18);
      setTransportationCharges(Number(duplicatingQuotation.transportationCharges) || 0);
      setLoadingUnloadingCharges(Number(duplicatingQuotation.loadingUnloadingCharges) || 0);
      setInstallationCharges(Number(duplicatingQuotation.installationCharges) || 0);
      setOverallDiscountType(duplicatingQuotation.overallDiscountType === 'percent' ? 'percent' : 'amount');
      setOverallDiscountValue(
        Number(duplicatingQuotation.overallDiscountValue ?? duplicatingQuotation.overallDiscountAmount) || 0
      );
      const dupCustomized =
        Boolean(duplicatingQuotation.isCustomized) || duplicatingQuotation.status === 'customized';
      setStatus(dupCustomized ? 'customized' : 'sent');
      setIsCustomized(dupCustomized);
      setPaymentTerms(duplicatingQuotation.paymentTerms || '50% Advance, 50% Before Dispatch');
      setNotes(duplicatingQuotation.notes || DEFAULT_QUOTATION_NOTES);
      const hydrateDuplicateItems = async () => {
        const hydrated = await Promise.all(
          (duplicatingQuotation.items || []).map(async (it, idx) => {
            const matchedProd =
              allProducts.find((p) => p.id === it.productId || p.docId === it.productId) || null;
            const matchedVariant =
              matchedProd?.variants?.find((v) => v && v.id === it.variantId) || null;
            const imgData = it.imageRemoved
              ? undefined
              : await resolveBestItemImage(
                  matchedProd,
                  matchedVariant,
                  it.variantIds,
                  it.imageSrc
                );
            return {
              id: `dup_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
              category: it.category || 'Workstation',
              productName: it.productName,
              productId: it.productId,
              product: matchedProd,
              selectedVariant: matchedVariant,
              variantIds: it.variantIds,
              selectedOptionsSummary: it.defaultSpecs || '',
              optionalSpecs: it.optionalSpecs ? { ...it.optionalSpecs } : {},
              remarks: it.remarks || '',
              unitPrice: it.unitPrice || 0,
              quantity: it.quantity || 1,
              discountPct: it.discountPct || 0,
              imageSrc: imgData,
              hasCustomImage: Boolean(it.hasCustomImage || (it.imageSrc && !it.imageRemoved)),
              imageRemoved: Boolean(it.imageRemoved)
            } as QuotationItemState;
          })
        );
        setItems(hydrated);
      };
      hydrateDuplicateItems();
      setIsAddProductOpen(false);
      return;
    }

    // Fresh quotation defaults (optionally pre-filled with an existing client)
    setBuyerName(prefillClient?.buyerName || '');
    setMobileNumber(prefillClient?.mobileNumber || '');
    setCompanyName(prefillClient?.companyName || '');
    setEmail(prefillClient?.email || '');
    setGstNumber(prefillClient?.gstNumber || '');
    setAddress(prefillClient?.address || '');
    setQuotationNo(`QT-SRK-${Math.floor(100000 + Math.random() * 900000)}`);
    setQuotationDate(todayStr);
    setValidTillDate(validUntilStr);
    setGstRate(18);
    setTransportationCharges(0);
    setLoadingUnloadingCharges(0);
    setInstallationCharges(0);
    setOverallDiscountType('amount');
    setOverallDiscountValue(0);
    setStatus(defaultCustomized ? 'customized' : 'sent');
    setIsCustomized(Boolean(defaultCustomized));
    setPaymentTerms('50% Advance, 50% Before Dispatch');
    setNotes(DEFAULT_QUOTATION_NOTES);

    if (initialCartItems && initialCartItems.length > 0) {
      setupInitialCartItems(initialCartItems);
      setIsAddProductOpen(false);
    } else if (initialProduct) {
      setupInitialProductItem(initialProduct, initialVariant, initialImageSrc, initialVariantIds);
      setIsAddProductOpen(false);
    } else {
      setItems([]);
      resetDraftForCategory('Workstation', true);
    }
  }, [isOpen, initialProduct, initialVariant, initialImageSrc, initialVariantIds, initialCartItems, editingQuotation, duplicatingQuotation, prefillClient, defaultCustomized]);

  const setupInitialCartItems = async (cartItems: QuotationCheckoutCartItem[]) => {
    const builtItems = await Promise.all(
      cartItems.map(async (ci, idx) => {
        const prod = ci.product;
        const variant = ci.selectedVariant || null;
        const baseProdPrice =
          prod.salesRate ||
          parsePriceNumber(prod.price || prod.details?.perUnitPrice || prod.details?.totalUnitPrice) ||
          14500;

        let unitPrice = baseProdPrice;
        if (ci.configuredPrice !== undefined && ci.configuredPrice !== null) {
          unitPrice = ci.configuredPrice;
        } else if (ci.workstationSetup?.calculatedPrice) {
          unitPrice = ci.workstationSetup.calculatedPrice;
        } else if (variant) {
          const varNum = parsePriceNumber(variant.price);
          if (varNum > 0) {
            const mode = resolveVariantPriceMode(variant, baseProdPrice);
            unitPrice = mode === 'addon' && variant.priceMode === 'addon' ? baseProdPrice + varNum : varNum;
          }
        }

        const wsSummary = ci.workstationSetup
          ? [
              ci.workstationSetup.dimensions,
              ci.workstationSetup.material,
              ci.workstationSetup.tableTopColor ? `Top: ${ci.workstationSetup.tableTopColor}` : '',
              ci.workstationSetup.legColor ? `Legs: ${ci.workstationSetup.legColor}` : ''
            ]
              .filter(Boolean)
              .join(' | ')
          : '';

        const summary =
          ci.selectedOptionsSummary ||
          wsSummary ||
          (variant
            ? [
                variant.size ? `Size: ${variant.size}` : '',
                variant.color ? `Color: ${variant.color}` : ''
              ]
                .filter(Boolean)
                .join(' | ') || variant.name
            : prod.specification || 'Standard Spec');

        const imgData = await resolveBestItemImage(
          prod,
          variant,
          ci.selectedVariantIds,
          ci.imageSrc
        );

        return {
          id: `item_${Date.now()}_${idx + 1}`,
          category: mapProductCategoryToQuotationCategory(prod.category),
          productName: prod.name || prod.productName || 'Modular Product',
          product: prod,
          productId: prod.docId || prod.id,
          selectedVariant: variant,
          variantIds: ci.selectedVariantIds,
          selectedOptionsSummary: summary,
          optionalSpecs: {},
          remarks: '',
          unitPrice,
          quantity: Math.max(1, ci.quantity || 1),
          discountPct: 0,
          imageSrc: imgData
        } as QuotationItemState;
      })
    );

    setItems(builtItems);
  };

  const setupInitialProductItem = async (
    prod: Product,
    variant?: ProductVariant | null,
    explicitImgSrc?: string | null,
    variantIds?: string[]
  ) => {
    const baseProdPrice =
      prod.salesRate ||
      parsePriceNumber(prod.price || prod.details?.perUnitPrice || prod.details?.totalUnitPrice) ||
      14500;
    let unitPrice = baseProdPrice;
    if (variant) {
      const varNum = parsePriceNumber(variant.price);
      if (varNum > 0) {
        const mode = resolveVariantPriceMode(variant, baseProdPrice);
        unitPrice = mode === 'addon' && variant.priceMode === 'addon' ? baseProdPrice + varNum : varNum;
      }
    }

    const summary = variant
      ? [
          variant.size ? `Size: ${variant.size}` : '',
          variant.color ? `Color: ${variant.color}` : ''
        ]
          .filter(Boolean)
          .join(' | ') || variant.name
      : prod.specification || 'Standard Spec';

    const imgData = await resolveBestItemImage(prod, variant, variantIds, explicitImgSrc);

    setItems([
      {
        id: `item_${Date.now()}_1`,
        category: mapProductCategoryToQuotationCategory(prod.category),
        productName: prod.name || prod.productName || 'Modular Product',
        product: prod,
        productId: prod.docId || prod.id,
        selectedVariant: variant || null,
        variantIds,
        selectedOptionsSummary: summary,
        optionalSpecs: {},
        remarks: '',
        unitPrice,
        quantity: 1,
        discountPct: 0,
        imageSrc: imgData
      }
    ]);
  };

  const applyPreUploadedOptionToDraft = (opt: PreUploadedOption) => {
    setDraftSelectedOptionKey(opt.key);
    setDraftCategory(opt.quotationCategory);
    setDraftProductId(opt.fullProduct ? opt.id : '');
    setDraftProductName(opt.name);
    setDraftUnitPrice(opt.unitPrice);
    setDraftQuantity(opt.defaultQuantity || 1);
    setDraftDiscountPct(0);
    setDraftCustomImageSrc(opt.thumbnailSrc);

    const firstVariant = opt.fullProduct?.variants?.find(Boolean) || null;
    setDraftVariantId(firstVariant?.id || '');

    const remarksPrefix = opt.isCollection && opt.projectName ? `Collection: ${opt.projectName}` : '';
    const combinedRemarks = [remarksPrefix, opt.specsSummary].filter(Boolean).join(' | ');
    setDraftRemarks(combinedRemarks);
    setDraftOptionalSpecs({});
    setErrorMessage('');
  };

  const findMatchingItemForOption = (opt: PreUploadedOption) =>
    items.find(
      (it) =>
        (opt.fullProduct && it.productId === opt.id) ||
        (!opt.fullProduct && it.productName === opt.name)
    );

  const handleQuickAddPreUploadedOption = async (opt: PreUploadedOption) => {
    const existing = findMatchingItemForOption(opt);
    if (existing) {
      setItems((prev) =>
        prev.map((it) => (it.id === existing.id ? { ...it, quantity: it.quantity + 1 } : it))
      );
      setLastAddedItemId(existing.id);
      setErrorMessage('');
      return;
    }

    const matchedProd = opt.fullProduct || null;
    const firstVariant = matchedProd?.variants?.find(Boolean) || null;
    const imgData = matchedProd
      ? await resolveBestItemImage(matchedProd, firstVariant, undefined, opt.thumbnailSrc)
      : opt.thumbnailSrc;

    const remarksPrefix = opt.isCollection && opt.projectName ? `Collection: ${opt.projectName}` : '';
    const summary =
      [remarksPrefix, opt.specsSummary].filter(Boolean).join(' | ') ||
      (firstVariant ? firstVariant.name : '') ||
      'Standard Specification';

    const newItemId = `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setItems((prev) => [
      ...prev,
      {
        id: newItemId,
        category: opt.quotationCategory,
        productName: opt.name,
        product: matchedProd,
        productId: matchedProd ? opt.id : undefined,
        selectedVariant: firstVariant,
        selectedOptionsSummary: summary,
        optionalSpecs: {},
        remarks: summary === 'Standard Specification' ? '' : summary,
        unitPrice: opt.unitPrice,
        quantity: opt.defaultQuantity || 1,
        discountPct: 0,
        imageSrc: imgData
      }
    ]);
    setLastAddedItemId(newItemId);
    setErrorMessage('');
  };

  const handleDecrementPreUploadedOption = (opt: PreUploadedOption) => {
    const existing = findMatchingItemForOption(opt);
    if (!existing) return;
    if (existing.quantity <= 1) {
      removeItem(existing.id);
    } else {
      updateItem(existing.id, 'quantity', existing.quantity - 1);
    }
  };

  const handleDraftVariantChange = (variantId: string) => {
    setDraftVariantId(variantId);
    const matchedProd = draftProductId
      ? effectiveProducts.find((p) => p.id === draftProductId || p.docId === draftProductId) || null
      : null;
    if (!matchedProd) return;
    const baseProdPrice =
      matchedProd.salesRate ||
      parsePriceNumber(matchedProd.price || matchedProd.details?.perUnitPrice || matchedProd.details?.totalUnitPrice) ||
      0;
    const variant = matchedProd.variants?.find((v) => v && v.id === variantId) || null;
    if (variant) {
      const vNum = parsePriceNumber(variant.price);
      if (vNum > 0) {
        const mode = resolveVariantPriceMode(variant, baseProdPrice);
        setDraftUnitPrice(mode === 'addon' && variant.priceMode === 'addon' ? baseProdPrice + vNum : vNum);
      }
    } else if (baseProdPrice > 0) {
      setDraftUnitPrice(baseProdPrice);
    }
  };

  const handleCatalogPrefillChange = async (prodId: string) => {
    setDraftProductId(prodId);
    if (!prodId) return;
    const matchedOpt = preUploadedOptions.find((o) => o.id === prodId || o.key === prodId);
    if (matchedOpt) {
      applyPreUploadedOptionToDraft(matchedOpt);
      return;
    }
    const prod = effectiveProducts.find((p) => p.id === prodId || p.docId === prodId);
    if (!prod) return;
    setDraftProductName(prod.name || prod.productName || CATEGORY_META[draftCategory].defaultName);
    const rawPrice =
      prod.salesRate ||
      (typeof prod.price === 'string' ? parseFloat(prod.price.replace(/[^0-9.]/g, '')) : prod.price) ||
      CATEGORY_META[draftCategory].defaultPrice;
    const parsedPrice =
      typeof rawPrice === 'number' ? rawPrice : parseFloat(String(rawPrice).replace(/[^0-9.]/g, ''));
    if (parsedPrice > 0) setDraftUnitPrice(parsedPrice);
    if (prod.specification) setDraftRemarks(prod.specification);
  };

  const handleConfirmDraftProduct = async (): Promise<QuotationItemState[] | null> => {
    if (!draftProductName.trim()) {
      setErrorMessage('Please select a pre-uploaded product or enter a Product Name before adding the item.');
      return null;
    }
    if (draftQuantity < 1) {
      setErrorMessage('Quantity must be at least 1.');
      return null;
    }
    if (draftUnitPrice < 0) {
      setErrorMessage('Unit price cannot be negative.');
      return null;
    }

    const matchedProd = draftProductId
      ? effectiveProducts.find((p) => p.id === draftProductId || p.docId === draftProductId) || null
      : null;

    const selectedVariant =
      (draftVariantId && matchedProd?.variants?.find((v) => v && v.id === draftVariantId)) ||
      matchedProd?.variants?.[0] ||
      null;

    let nextItems: QuotationItemState[];
    if (editingItemId) {
      const serializedPdfSpecs = serializeSpecLinesForPdf(draftSpecLines);
      nextItems = items.map((it) => {
        if (it.id !== editingItemId) return it;
        const resolvedImg = draftImageRemoved
          ? undefined
          : draftImageChanged
            ? draftCustomImageSrc
            : (draftCustomImageSrc ?? it.imageSrc);
        return {
          ...it,
          category: draftCategory,
          productName: draftProductName.trim(),
          product: matchedProd || it.product,
          productId: matchedProd ? matchedProd.docId || matchedProd.id : it.productId,
          selectedVariant: selectedVariant || it.selectedVariant,
          selectedOptionsSummary: serializedPdfSpecs || 'Standard Specification',
          optionalSpecs: {},
          remarks: serializedPdfSpecs,
          unitPrice: draftUnitPrice,
          quantity: draftQuantity,
          discountPct: draftDiscountPct,
          imageSrc: resolvedImg,
          hasCustomImage: draftImageRemoved ? false : draftImageChanged ? true : it.hasCustomImage,
          imageRemoved: draftImageRemoved
        };
      });
    } else {
      const imgData = draftImageRemoved
        ? undefined
        : draftImageChanged && draftCustomImageSrc
          ? draftCustomImageSrc
          : matchedProd
            ? await resolveBestItemImage(matchedProd, selectedVariant, undefined, draftCustomImageSrc)
            : draftCustomImageSrc;

      const optionalSummary = formatOptionalSpecsSummary(draftCategory, draftOptionalSpecs);
      const variantLabel = selectedVariant
        ? [
            selectedVariant.size ? `Size: ${selectedVariant.size}` : '',
            selectedVariant.color ? `Color: ${selectedVariant.color}` : '',
            selectedVariant.sideStorage ? `Storage: ${selectedVariant.sideStorage}` : '',
            selectedVariant.electricOption ? `Electric: ${selectedVariant.electricOption}` : ''
          ]
            .filter(Boolean)
            .join(', ') || selectedVariant.name
        : '';
      const manualSpecText =
        draftSpecLines.length > 0 ? serializeSpecLinesForPdf(draftSpecLines) : draftRemarks.trim();
      const combinedSummary =
        [variantLabel, optionalSummary, manualSpecText].filter(Boolean).join(' | ') ||
        'Standard Specification';

      const cleanSpecs: Record<string, string> = {};
      Object.entries(draftOptionalSpecs).forEach(([k, v]) => {
        if (v && v !== 'None') cleanSpecs[k] = v;
      });

      nextItems = [
        ...items,
        {
          id: `item_${Date.now()}_${items.length + 1}`,
          category: draftCategory,
          productName: draftProductName.trim(),
          product: matchedProd,
          productId: matchedProd ? matchedProd.docId || matchedProd.id : undefined,
          selectedVariant,
          selectedOptionsSummary: combinedSummary,
          optionalSpecs: cleanSpecs,
          remarks: manualSpecText,
          unitPrice: draftUnitPrice,
          quantity: draftQuantity,
          discountPct: draftDiscountPct,
          imageSrc: imgData,
          hasCustomImage: Boolean(draftImageChanged && imgData && !draftImageRemoved),
          imageRemoved: draftImageRemoved
        }
      ];
    }
    setItems(nextItems);

    setErrorMessage('');
    setIsAddProductOpen(false);
    setEditingItemId(null);
    setDraftImageChanged(false);
    setDraftImageRemoved(false);
    return nextItems;
  };

  const handleDraftImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMessage('Please select a valid image file (JPG, PNG, or WebP).');
      return;
    }
    setIsUploadingDraftImage(true);
    setErrorMessage('');
    try {
      const compressed = await compressQuotationItemImage(file);
      setDraftCustomImageSrc(compressed);
      setDraftImageChanged(true);
      setDraftImageRemoved(false);
    } catch (err) {
      console.error('Failed to process uploaded product image:', err);
      setErrorMessage('Could not load the selected image. Please try another image file.');
    } finally {
      setIsUploadingDraftImage(false);
    }
  };

  const handleQuickItemImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = quickImageTargetItemIdRef.current;
    e.target.value = '';
    if (!file || !targetId) return;
    if (!file.type.startsWith('image/')) {
      setErrorMessage('Please select a valid image file (JPG, PNG, or WebP).');
      return;
    }
    setErrorMessage('');
    try {
      const compressed = await compressQuotationItemImage(file);
      setItems((prev) =>
        prev.map((it) =>
          it.id === targetId
            ? { ...it, imageSrc: compressed, hasCustomImage: true, imageRemoved: false }
            : it
        )
      );
      if (editingItemId === targetId) {
        setDraftCustomImageSrc(compressed);
        setDraftImageChanged(true);
        setDraftImageRemoved(false);
      }
    } catch (err) {
      console.error('Failed to update item image:', err);
      setErrorMessage('Could not update the product image. Please try another image file.');
    }
  };

  const triggerQuickItemImageUpload = (itemId: string) => {
    quickImageTargetItemIdRef.current = itemId;
    quickItemImageInputRef.current?.click();
  };

  const handleAddSpecLine = () => {
    setDraftSpecLines((prev) => [...prev, { id: createSpecLineId(), label: '', value: '' }]);
  };

  const handleUpdateSpecLine = (lineId: string, field: 'label' | 'value', val: string) => {
    setDraftSpecLines((prev) =>
      prev.map((line) => (line.id === lineId ? { ...line, [field]: val } : line))
    );
  };

  const handleRemoveSpecLine = (lineId: string) => {
    setDraftSpecLines((prev) => prev.filter((line) => line.id !== lineId));
  };

  const handleEditItem = (item: QuotationItemState) => {
    setEditingItemId(item.id);
    setAddProductMode('manual');
    setDraftCategory(item.category);
    setDraftProductId(item.productId || '');
    setDraftSelectedOptionKey(item.productId ? `prod:${item.productId}` : '');
    setDraftVariantId(item.selectedVariant?.id || '');
    setDraftCustomImageSrc(item.imageRemoved ? undefined : item.imageSrc);
    setDraftImageChanged(false);
    setDraftImageRemoved(Boolean(item.imageRemoved));
    setDraftProductName(item.productName);
    setDraftQuantity(item.quantity);
    setDraftUnitPrice(item.unitPrice);
    setDraftDiscountPct(item.discountPct);
    setDraftRemarks(item.remarks || '');
    setDraftOptionalSpecs({ ...(item.optionalSpecs || {}) });
    setDraftSpecLines(
      parseSpecsForPdfEditor(
        item.selectedOptionsSummary,
        item.remarks,
        item.optionalSpecs,
        item.category
      )
    );
    setShowOptionalCategoryFields(false);
    setIsAddProductOpen(true);
  };

  const removeItem = (itemId: string) => {
    setItems((prev) => prev.filter((i) => i.id !== itemId));
  };

  const updateItem = (itemId: string, field: keyof QuotationItemState, value: any) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.id === itemId) {
          return { ...item, [field]: value };
        }
        return item;
      })
    );
  };

  const calculateTotals = (list: QuotationItemState[] = items) => {
    let subtotal = 0;
    let discountTotal = 0;

    list.forEach((item) => {
      const lineBase = item.unitPrice * item.quantity;
      const lineDisc = lineBase * (item.discountPct / 100);
      subtotal += lineBase - lineDisc;
      discountTotal += lineDisc;
    });

    const transportAmt = Math.max(0, Number(transportationCharges) || 0);
    const loadingAmt = Math.max(0, Number(loadingUnloadingCharges) || 0);
    const installAmt = Math.max(0, Number(installationCharges) || 0);
    const preDiscountTotal = subtotal + transportAmt + loadingAmt + installAmt;
    const rawOverallDiscVal = Math.max(0, Number(overallDiscountValue) || 0);
    const overallDiscountAmount =
      overallDiscountType === 'percent'
        ? Math.min(preDiscountTotal, preDiscountTotal * (Math.min(100, rawOverallDiscVal) / 100))
        : Math.min(preDiscountTotal, rawOverallDiscVal);
    const taxableTotal = Math.max(0, preDiscountTotal - overallDiscountAmount);
    const gstAmount = taxableTotal * (gstRate / 100);
    const grandTotal = taxableTotal + gstAmount;
    return {
      subtotal,
      discountTotal,
      overallDiscountType,
      overallDiscountValue: overallDiscountType === 'percent' ? Math.min(100, rawOverallDiscVal) : rawOverallDiscVal,
      overallDiscountAmount,
      transportationCharges: transportAmt,
      loadingUnloadingCharges: loadingAmt,
      installationCharges: installAmt,
      gstRate,
      gstAmount,
      grandTotal
    };
  };

  const totals = calculateTotals();

  const validateQuotationForm = (list: QuotationItemState[] = items): boolean => {
    if (!buyerName.trim()) {
      setErrorMessage("Buyer's Name is mandatory. Please enter the buyer's name.");
      return false;
    }
    if (!mobileNumber.trim()) {
      setErrorMessage('Mobile Number is mandatory. Please enter a valid mobile number.');
      return false;
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErrorMessage('Please enter a valid Email address or leave the optional Email field blank.');
      return false;
    }
    if (list.length === 0) {
      setErrorMessage('Please add at least one product using the "+ Add Product" button.');
      return false;
    }
    setErrorMessage('');
    return true;
  };

  const buildFirestorePayload = (
    signedTimestamp: string,
    list: QuotationItemState[]
  ): Omit<SavedQuotation, 'id' | 'docId' | 'createdAt' | 'updatedAt'> => {
    const totals = calculateTotals(list);
    const savedItems: SavedQuotationItem[] = list.map((i) => {
      // Persist compact snapshots (e.g. 3D workstation captures or custom uploaded images) so re-downloading
      // saved quotations and revisions always includes the item's image.
      const shouldPersistImg =
        !i.imageRemoved &&
        typeof i.imageSrc === 'string' &&
        i.imageSrc.length > 0 &&
        i.imageSrc.length <= 250_000 &&
        (i.hasCustomImage ||
          i.category === 'Workstation' ||
          i.productId === 'alfa_workstation_default' ||
          !i.productId ||
          /^https?:\/\//i.test(i.imageSrc));
      return {
        id: i.id,
        category: i.category,
        productName: i.productName,
        ...(i.productId ? { productId: i.productId } : {}),
        ...(i.selectedVariant?.id ? { variantId: i.selectedVariant.id } : {}),
        ...(i.variantIds && i.variantIds.length > 0 ? { variantIds: i.variantIds } : {}),
        defaultSpecs: i.selectedOptionsSummary || 'Standard Specification',
        optionalSpecs: i.optionalSpecs || {},
        ...(i.remarks ? { remarks: i.remarks } : {}),
        ...(shouldPersistImg ? { imageSrc: i.imageSrc } : {}),
        ...(i.hasCustomImage && shouldPersistImg ? { hasCustomImage: true } : {}),
        ...(i.imageRemoved ? { imageRemoved: true } : {}),
        unitPrice: i.unitPrice,
        quantity: i.quantity,
        discountPct: i.discountPct,
        amount: i.unitPrice * i.quantity * (1 - i.discountPct / 100)
      };
    });

    return {
      quotationNo: quotationNo.trim() || `QT-SRK-${Math.floor(100000 + Math.random() * 900000)}`,
      quotationDate,
      validTillDate,
      buyerName: buyerName.trim(),
      mobileNumber: mobileNumber.trim(),
      companyName: companyName.trim(),
      email: email.trim(),
      gstNumber: gstNumber.trim(),
      address: address.trim(),
      items: savedItems,
      subtotal: totals.subtotal,
      discountTotal: totals.discountTotal,
      overallDiscountType: totals.overallDiscountType,
      overallDiscountValue: totals.overallDiscountValue,
      overallDiscountAmount: totals.overallDiscountAmount,
      ...(totals.transportationCharges > 0 ? { transportationCharges: totals.transportationCharges } : { transportationCharges: 0 }),
      ...(totals.loadingUnloadingCharges > 0 ? { loadingUnloadingCharges: totals.loadingUnloadingCharges } : { loadingUnloadingCharges: 0 }),
      ...(totals.installationCharges > 0 ? { installationCharges: totals.installationCharges } : { installationCharges: 0 }),
      gstRate: totals.gstRate,
      gstAmount: totals.gstAmount,
      grandTotal: totals.grandTotal,
      paymentTerms: paymentTerms.trim(),
      notes: notes.trim(),
      status,
      isCustomized: isCustomized || status === 'customized',
      signedByName: signer.name,
      signedByEmail: signer.email,
      signedByRole: signer.role,
      signedAt: signedTimestamp
    };
  };

  const persistQuotationToFirestore = async (
    signedTimestamp: string,
    list: QuotationItemState[]
  ): Promise<{ id: string | null; revisionNo: number; revisionDate?: string; isNewRevision: boolean }> => {
    const payload = buildFirestorePayload(signedTimestamp, list);

    if (editingQuotation?.docId || editingQuotation?.id) {
      const targetId = editingQuotation.docId || editingQuotation.id;
      // Editing keeps the same quotation number; a content change creates the next revision.
      // Only one revision is created per edit session, even if the user saves several times.
      let session = revisionSessionRef.current;
      if (!session && hasQuotationContentChanged(editingQuotation, payload)) {
        session = {
          revisionNo: getQuotationRevisionNo(editingQuotation) + 1,
          revisionDate: new Date().toISOString(),
          revisions: [...(editingQuotation.revisions || []), snapshotQuotation(editingQuotation)]
        };
        revisionSessionRef.current = session;
      }
      const finalPayload = session
        ? {
            ...payload,
            revisionNo: session.revisionNo,
            revisionDate: session.revisionDate,
            revisions: session.revisions
          }
        : payload;
      await updateQuotation(targetId, finalPayload);
      return {
        id: targetId,
        revisionNo: session ? session.revisionNo : getQuotationRevisionNo(editingQuotation),
        revisionDate: session ? session.revisionDate : getQuotationRevisionDate(editingQuotation),
        isNewRevision: Boolean(session)
      };
    }

    // Public storefront visitors submit quote requests through the validated, rate-limited server endpoint
    // so Firestore `quotations` remains strictly staff-only and prices are re-verified server-side.
    if (!isStaffQuotationUser) {
      const appCheckHeader = await getAppCheckHeader();
      const resp = await fetch('/api/public/quote-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...appCheckHeader },
        body: JSON.stringify({
          buyerName: buyerName.trim(),
          mobileNumber: mobileNumber.trim(),
          companyName: companyName.trim(),
          email: email.trim(),
          gstNumber: gstNumber.trim().toUpperCase(),
          address: address.trim(),
          notes: notes.trim(),
          items: list.map((it) => ({
            productId: it.productId,
            productName: it.productName,
            category: it.category,
            quantity: it.quantity,
            variantId: it.selectedVariant?.id,
            selectedOptionsSummary: it.selectedOptionsSummary,
            remarks: it.remarks,
          })),
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json?.id) {
        throw new Error(json?.error || 'Could not submit quote request. Please try again.');
      }
      createdDocIdRef.current = json.id;
      return { id: json.id, revisionNo: 1, isNewRevision: false };
    }

    // New quotation: saving again from the same modal updates it instead of creating a duplicate.
    if (createdDocIdRef.current) {
      await updateQuotation(createdDocIdRef.current, payload);
      return { id: createdDocIdRef.current, revisionNo: 1, isNewRevision: false };
    }
    const newId = await saveQuotation(payload);
    createdDocIdRef.current = newId;
    return { id: newId, revisionNo: 1, isNewRevision: false };
  };

  /**
   * Items to save. If an item's edit panel is still open (e.g. the rate was changed
   * there but "Update Item" wasn't clicked), apply that edit first so it isn't lost.
   */
  const resolveItemsForSave = async (): Promise<QuotationItemState[] | null> => {
    if (isAddProductOpen && editingItemId) {
      return await handleConfirmDraftProduct();
    }
    return items;
  };

  const handleSaveOnly = async () => {
    const list = await resolveItemsForSave();
    if (!list || !validateQuotationForm(list)) return;
    setIsSaving(true);
    try {
      const signedTimestamp = new Date().toISOString();
      const saved = await persistQuotationToFirestore(signedTimestamp, list);
      const savedId = saved.id;
      setSuccessMessage(
        saved.isNewRevision
          ? `Saved as Revision ${saved.revisionNo} & e-signed by ${signer.name}!`
          : `Quotation saved & e-signed by ${signer.name}!`
      );
      if (savedId && onSaved) onSaved(savedId);
      setTimeout(() => {
        onClose();
      }, 700);
    } catch (err: any) {
      console.error('Error saving quotation:', err);
      const rawMsg = typeof err?.message === 'string' ? err.message : '';
      let readable = 'Failed to save quotation to database. Please try again.';
      if (rawMsg && !rawMsg.startsWith('{')) {
        readable = rawMsg;
      } else if (rawMsg.startsWith('{')) {
        try {
          const parsed = JSON.parse(rawMsg);
          if (parsed?.error) readable = `Failed to save quotation: ${parsed.error}`;
        } catch {}
      }
      setErrorMessage(readable);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveAndDownloadPDF = async () => {
    const list = await resolveItemsForSave();
    if (!list || !validateQuotationForm(list)) return;
    const listTotals = calculateTotals(list);
    setIsGeneratingPdf(true);
    try {
      const signedTimestamp = new Date().toISOString();
      const saved = await persistQuotationToFirestore(signedTimestamp, list);
      const savedId = saved.id;

      const quotationPdfData: QuotationData = {
        revisionNo: saved.revisionNo,
        revisionDate: formatQuotationDisplayDate(saved.revisionDate),
        quotationNo: quotationNo.trim(),
        quotationDate: quotationDate
          ? new Date(quotationDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
          : new Date().toLocaleDateString('en-GB'),
        validTillDate: validTillDate
          ? new Date(validTillDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
          : '',
        customerName: buyerName.trim(),
        companyName: companyName.trim(),
        gstNumber: gstNumber.trim(),
        customerAddress: address.trim(),
        customerMobile: mobileNumber.trim(),
        customerEmail: email.trim(),
        signedByName: signer.name,
        signedByEmail: signer.email,
        signedAt: signedTimestamp,
        items: list.map((i) => ({
          product: i.product
            ? { ...i.product, name: i.productName, productName: i.productName }
            : { name: i.productName, category: i.category },
          selectedVariant: i.selectedVariant,
          variantIds: i.variantIds,
          selectedOptionsSummary: (i.selectedOptionsSummary || '').trim(),
          imageSrc: i.imageRemoved ? undefined : i.imageSrc,
          ...(i.imageRemoved ? { skipImage: true } : {}),
          unitPrice: i.unitPrice,
          quantity: i.quantity,
          discountPct: i.discountPct,
          amount: i.unitPrice * i.quantity * (1 - i.discountPct / 100)
        })),
        subtotal: listTotals.subtotal,
        discountTotal: listTotals.discountTotal,
        overallDiscountType: listTotals.overallDiscountType,
        overallDiscountValue: listTotals.overallDiscountValue,
        overallDiscountAmount: listTotals.overallDiscountAmount,
        transportationCharges: listTotals.transportationCharges,
        loadingUnloadingCharges: listTotals.loadingUnloadingCharges,
        installationCharges: listTotals.installationCharges,
        gstRate: listTotals.gstRate,
        gstAmount: listTotals.gstAmount,
        grandTotal: listTotals.grandTotal,
        notes,
        paymentTerms
      };

      await generateQuotationPDF(quotationPdfData);
      setSuccessMessage(
        saved.revisionNo > 1
          ? `Revision ${saved.revisionNo} saved, e-signed by ${signer.name} & PDF downloaded!`
          : `Quotation saved, e-signed by ${signer.name} & PDF downloaded!`
      );
      if (savedId && onSaved) onSaved(savedId);
    } catch (err: any) {
      console.error('Error saving or generating PDF:', err);
      const rawMsg = typeof err?.message === 'string' ? err.message : '';
      let readable = 'Failed to save or generate PDF. Please try again.';
      if (rawMsg && !rawMsg.startsWith('{')) {
        readable = rawMsg;
      } else if (rawMsg.startsWith('{')) {
        try {
          const parsed = JSON.parse(rawMsg);
          if (parsed?.error) readable = `Failed to save quotation: ${parsed.error}`;
        } catch {}
      }
      setErrorMessage(readable);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const existingClientGroups = useMemo(
    () => groupQuotationsByClient(existingQuotations),
    [existingQuotations]
  );

  const matchedClientGroup = useMemo(() => {
    if (!isOpen || editingQuotation || existingClientGroups.length === 0) return null;
    return findMatchingClientGroup(existingClientGroups, {
      mobileNumber,
      buyerName,
      companyName,
      quotationNo
    });
  }, [isOpen, editingQuotation, existingClientGroups, mobileNumber, buyerName, companyName, quotationNo]);

  const handleAutofillMatchedClient = () => {
    if (!matchedClientGroup) return;
    if (!buyerName.trim() && matchedClientGroup.displayName) setBuyerName(matchedClientGroup.displayName);
    if (!mobileNumber.trim() && matchedClientGroup.primaryMobile) {
      setMobileNumber(matchedClientGroup.primaryMobile);
    }
    if (!companyName.trim() && matchedClientGroup.companyName) {
      setCompanyName(matchedClientGroup.companyName);
    }
    if (!email.trim() && matchedClientGroup.email) setEmail(matchedClientGroup.email);
    if (!gstNumber.trim() && matchedClientGroup.gstNumber) setGstNumber(matchedClientGroup.gstNumber);
    if (!address.trim() && matchedClientGroup.address) setAddress(matchedClientGroup.address);
  };

  if (!isOpen) return null;

  const collectionOptions = preUploadedOptions.filter((o) => o.isCollection);
  const catalogCategoryCounts = preUploadedOptions.reduce<Record<string, number>>((acc, opt) => {
    if (opt.isCollection) return acc;
    acc[opt.rawCategory] = (acc[opt.rawCategory] || 0) + 1;
    return acc;
  }, {});
  const allDynamicCategories = Object.keys(catalogCategoryCounts).sort((a, b) => a.localeCompare(b));

  const collectionProjectsWithCounts = customProjects
    .map((proj) => {
      const pid = proj.docId || proj.id;
      const count = collectionOptions.filter((o) => o.projectId === pid).length;
      return { id: pid, name: proj.projectName, count };
    })
    .filter((p) => p.count > 0);

  const filteredPreUploadedOptions = preUploadedOptions.filter((opt) => {
    if (selectedSourceCategory === 'COLLECTION') {
      if (!opt.isCollection) return false;
      if (selectedCollectionProjectId !== 'ALL' && opt.projectId !== selectedCollectionProjectId) {
        return false;
      }
    } else if (selectedSourceCategory !== 'ALL') {
      if (opt.isCollection || opt.rawCategory !== selectedSourceCategory) return false;
    }
    const q = catalogSearchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      opt.name.toLowerCase().includes(q) ||
      opt.rawCategory.toLowerCase().includes(q) ||
      (opt.projectName || '').toLowerCase().includes(q) ||
      opt.specsSummary.toLowerCase().includes(q)
    );
  });

  const selectedFullProductForDraft = draftProductId
    ? effectiveProducts.find((p) => p.id === draftProductId || p.docId === draftProductId) || null
    : null;
  const isDraftSimpleTable = matchesTableStyleFilter(selectedFullProductForDraft, 'Simple');
  const draftProductVariants = (selectedFullProductForDraft?.variants || []).filter(
    (v) => v && !(isDraftSimpleTable && (v.variantType === 'side_storage' || Boolean(v.sideStorage)))
  );

  const activeCategoryMeta = CATEGORY_META[draftCategory];

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[80] flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div
        className={`bg-white rounded-2xl shadow-2xl w-full ${
          isAddProductOpen && addProductMode === 'preuploaded' ? 'max-w-6xl' : 'max-w-5xl'
        } max-h-[93vh] flex flex-col overflow-hidden border border-slate-200 my-auto transition-all duration-200`}
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-200 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center font-bold">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold tracking-tight">
                {editingQuotation
                  ? `Edit Quotation (${editingQuotation.quotationNo} · R${getQuotationRevisionNo(editingQuotation)})`
                  : duplicatingQuotation
                  ? `Duplicate Quotation (from ${duplicatingQuotation.quotationNo})`
                  : prefillClient?.buyerName
                  ? `New Quotation for ${prefillClient.buyerName}`
                  : 'Create Commercial Quotation'}
              </h2>
              <p className="text-xs text-slate-400">
                {editingQuotation
                  ? `Any change will be saved as Revision ${getQuotationRevisionNo(editingQuotation) + 1} under the same quotation number. Older revisions stay downloadable.`
                  : duplicatingQuotation
                  ? 'Pre-filled with all items & buyer details under a fresh Quotation No. Edit rates or items before saving.'
                  : 'Enter buyer details, add category products, save to Quotations & export A4 PDF'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 custom-scrollbar bg-slate-50/60">
          {errorMessage && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 font-semibold flex items-center justify-between">
              <span>{errorMessage}</span>
              <button
                type="button"
                onClick={() => setErrorMessage('')}
                className="text-red-500 hover:text-red-800 font-bold ml-3 cursor-pointer"
              >
                ×
              </button>
            </div>
          )}

          {successMessage && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-800 font-semibold flex items-center justify-between shadow-xs">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <span>{successMessage}</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="text-xs bg-emerald-600 text-white px-3 py-1.5 rounded-lg hover:bg-emerald-700 transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          )}

          {/* 1. Buyer Details Form Section */}
          <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                <User className="w-4 h-4 text-amber-600" /> Buyer Details
              </h3>
              <span className="text-[11px] text-slate-500 font-medium">
                Mandatory fields marked <span className="text-rose-600 font-bold">Required</span> • Others are optional
              </span>
            </div>

            {matchedClientGroup && (
              <div className="p-3 bg-indigo-50/90 border border-indigo-200 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs text-indigo-900">
                <div className="space-y-0.5 min-w-0">
                  <div className="font-bold">
                    Existing Client Found: {matchedClientGroup.displayName}
                    {matchedClientGroup.companyName ? ` (${matchedClientGroup.companyName})` : ''}
                  </div>
                  <div className="text-[11px] text-indigo-700">
                    This client already has{' '}
                    <strong>
                      {matchedClientGroup.quotations.length}{' '}
                      {matchedClientGroup.quotations.length === 1 ? 'quotation' : 'quotations'}
                    </strong>{' '}
                    — this new quotation will automatically be centralized under the same client tab.
                  </div>
                </div>
                {((!buyerName.trim() && matchedClientGroup.displayName) ||
                  (!mobileNumber.trim() && matchedClientGroup.primaryMobile) ||
                  (!companyName.trim() && matchedClientGroup.companyName) ||
                  (!email.trim() && matchedClientGroup.email) ||
                  (!gstNumber.trim() && matchedClientGroup.gstNumber) ||
                  (!address.trim() && matchedClientGroup.address)) && (
                  <button
                    type="button"
                    onClick={handleAutofillMatchedClient}
                    className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold transition-colors cursor-pointer shrink-0"
                  >
                    Auto-fill Client Details
                  </button>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Buyer's Name (Required) */}
              <div>
                <label className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-1">
                  <span>Buyer's Name *</span>
                  <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-rose-50 text-rose-600 border border-rose-200">
                    Required
                  </span>
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    placeholder="e.g. Rahul Sharma"
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all"
                  />
                </div>
              </div>

              {/* Mobile Number (Required) */}
              <div>
                <label className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-1">
                  <span>Mobile Number *</span>
                  <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-rose-50 text-rose-600 border border-rose-200">
                    Required
                  </span>
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="tel"
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value)}
                    placeholder="e.g. +91 9876543210"
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all"
                  />
                </div>
              </div>

              {/* Company Name (Optional) */}
              <div>
                <label className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-1">
                  <span>Company Name</span>
                  <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200">
                    Optional
                  </span>
                </label>
                <div className="relative">
                  <Building className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="e.g. Acme Tech Solutions Pvt Ltd"
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all"
                  />
                </div>
              </div>

              {/* Email (Optional) */}
              <div>
                <label className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-1">
                  <span>Email Address</span>
                  <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200">
                    Optional
                  </span>
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="e.g. procurement@company.com"
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all"
                  />
                </div>
              </div>

              {/* GST Number (Optional) */}
              <div>
                <label className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-1">
                  <span>GST Number (GSTIN)</span>
                  <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200">
                    Optional
                  </span>
                </label>
                <div className="relative">
                  <Hash className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={gstNumber}
                    onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
                    placeholder="e.g. 08ABCDE1234F1Z5"
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm uppercase font-mono text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all"
                  />
                </div>
              </div>

              {/* Address (Optional) */}
              <div>
                <label className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-1">
                  <span>Billing / Delivery Address</span>
                  <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 border border-slate-200">
                    Optional
                  </span>
                </label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="e.g. Plot 42, Knowledge Park III, Jaipur"
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* 2. Quotation Metadata Section */}
          <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
            <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2 border-b border-slate-100 pb-2">
              <Calendar className="w-4 h-4 text-amber-600" /> Quotation Meta, Tax & Validity
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Quotation No</label>
                <input
                  type="text"
                  value={quotationNo}
                  onChange={(e) => setQuotationNo(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Quotation Date</label>
                <input
                  type="date"
                  value={quotationDate}
                  onChange={(e) => setQuotationDate(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Valid Till Date</label>
                <input
                  type="date"
                  value={validTillDate}
                  onChange={(e) => setValidTillDate(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">GST Rate</label>
                <select
                  value={gstRate}
                  onChange={(e) => setGstRate(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800"
                >
                  <option value={18}>18% (Standard)</option>
                  <option value={12}>12% GST</option>
                  <option value={5}>5% GST</option>
                  <option value={28}>28% GST</option>
                  <option value={0}>0% (Tax Exempt)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                <select
                  value={status}
                  onChange={(e) => {
                    const nextStatus = e.target.value as QuotationStatus;
                    setStatus(nextStatus);
                    if (nextStatus === 'customized') {
                      setIsCustomized(true);
                    }
                  }}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800"
                >
                  <option value="sent">Sent</option>
                  <option value="draft">Draft</option>
                  <option value="customized">Customized</option>
                  <option value="approved">Approved</option>
                  <option value="converted">Converted</option>
                </select>
              </div>
            </div>
          </div>

          {/* 3. Products & Category-Based Add Product Flow */}
          <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                  <FileText className="w-4 h-4 text-amber-600" /> Products ({items.length})
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Click Add Product and pick a category to configure default & optional specifications
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (isAddProductOpen && !editingItemId) {
                    setIsAddProductOpen(false);
                  } else {
                    setCatalogSearchQuery('');
                    setSelectedSourceCategory('ALL');
                    setSelectedCollectionProjectId('ALL');
                    resetDraftForCategory(draftCategory, true, 'preuploaded');
                  }
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition-colors shadow-xs cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Product</span>
              </button>
            </div>

            {/* Hidden file inputs for product image uploads */}
            <input
              ref={draftImageInputRef}
              type="file"
              accept="image/*"
              onChange={handleDraftImageFileChange}
              className="hidden"
            />
            <input
              ref={quickItemImageInputRef}
              type="file"
              accept="image/*"
              onChange={handleQuickItemImageChange}
              className="hidden"
            />

            {/* Category-Driven & Pre-Uploaded Add/Edit Product Panel */}
            {isAddProductOpen && (
              <div className="pt-1 space-y-4">
                {!editingItemId && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                    <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingItemId(null);
                          setAddProductMode('preuploaded');
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          addProductMode === 'preuploaded'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Package className="w-3.5 h-3.5" />
                        <span>Pre-Uploaded Catalog ({preUploadedOptions.length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAddProductMode('manual');
                          if (!draftProductName.trim()) {
                            setDraftProductName(CATEGORY_META[draftCategory].defaultName);
                            setDraftUnitPrice(CATEGORY_META[draftCategory].defaultPrice);
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          addProductMode === 'manual'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Manual / Category Entry</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setIsAddProductOpen(false);
                        setEditingItemId(null);
                      }}
                      className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                )}

                {addProductMode === 'preuploaded' && !editingItemId ? (
                  /* 2-Column Split Workspace: Left = Browse Catalog | Right = Live Added Products */
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                    {/* Left Column: Pre-Uploaded Product Catalog */}
                    <div className="lg:col-span-7 space-y-3 min-w-0">
                      {/* Search + Category Select Row */}
                      <div className="flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1">
                          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                          <input
                            type="text"
                            value={catalogSearchQuery}
                            onChange={(e) => setCatalogSearchQuery(e.target.value)}
                            placeholder="Search products, categories, or collection projects..."
                            className="w-full pl-9 pr-8 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                          />
                          {catalogSearchQuery && (
                            <button
                              type="button"
                              onClick={() => setCatalogSearchQuery('')}
                              className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                              aria-label="Clear search"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <select
                          value={selectedSourceCategory}
                          onChange={(e) => {
                            setSelectedSourceCategory(e.target.value);
                            setSelectedCollectionProjectId('ALL');
                          }}
                          className="sm:w-52 px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                        >
                          <option value="ALL">All Categories ({preUploadedOptions.length})</option>
                          <option value="COLLECTION">Collection Pages ({collectionOptions.length})</option>
                          {allDynamicCategories.map((catName) => (
                            <option key={catName} value={catName}>
                              {catName} ({catalogCategoryCounts[catName]})
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Single-line Quick Filter Bar */}
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSourceCategory('ALL');
                            setSelectedCollectionProjectId('ALL');
                          }}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                            selectedSourceCategory === 'ALL'
                              ? 'bg-slate-900 text-white'
                              : 'bg-slate-100 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'
                          }`}
                        >
                          All ({preUploadedOptions.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSourceCategory('COLLECTION');
                            setSelectedCollectionProjectId('ALL');
                          }}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                            selectedSourceCategory === 'COLLECTION'
                              ? 'bg-purple-700 text-white'
                              : 'bg-purple-50 text-purple-700 hover:bg-purple-100'
                          }`}
                        >
                          <FolderKanban className="w-3.5 h-3.5" />
                          <span>Collection ({collectionOptions.length})</span>
                        </button>
                        {allDynamicCategories.slice(0, 6).map((catName) => (
                          <button
                            key={catName}
                            type="button"
                            onClick={() => {
                              setSelectedSourceCategory(catName);
                              setSelectedCollectionProjectId('ALL');
                            }}
                            className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                              selectedSourceCategory === catName
                                ? 'bg-indigo-600 text-white'
                                : 'bg-slate-100 text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'
                            }`}
                          >
                            {catName} ({catalogCategoryCounts[catName]})
                          </button>
                        ))}
                      </div>

                      {/* Collection Project Sub-Filter */}
                      {selectedSourceCategory === 'COLLECTION' && collectionProjectsWithCounts.length > 0 && (
                        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                          <span className="text-[11px] font-medium text-slate-500 shrink-0 mr-1">Project:</span>
                          <button
                            type="button"
                            onClick={() => setSelectedCollectionProjectId('ALL')}
                            className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                              selectedCollectionProjectId === 'ALL'
                                ? 'bg-purple-700 text-white'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                            }`}
                          >
                            All Projects ({collectionOptions.length})
                          </button>
                          {collectionProjectsWithCounts.map((proj) => (
                            <button
                              key={proj.id}
                              type="button"
                              onClick={() => setSelectedCollectionProjectId(proj.id)}
                              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                                selectedCollectionProjectId === proj.id
                                  ? 'bg-purple-700 text-white'
                                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                              }`}
                            >
                              {proj.name} ({proj.count})
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Clean Hairline-Divided Catalog List */}
                      <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
                        <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[11px] font-medium text-slate-500">
                          <span>
                            Showing <strong className="text-slate-800 tabular-nums">{filteredPreUploadedOptions.length}</strong>{' '}
                            {filteredPreUploadedOptions.length === 1 ? 'product' : 'products'}
                          </span>
                          <span>Click Add to include in quotation</span>
                        </div>

                        {filteredPreUploadedOptions.length === 0 ? (
                          <div className="p-8 text-center text-xs text-slate-500">
                            No pre-uploaded products match your search or category filter.
                          </div>
                        ) : (
                          <div className="divide-y divide-slate-100 max-h-[380px] overflow-y-auto custom-scrollbar">
                            {filteredPreUploadedOptions.map((opt) => {
                              const matchedInQuotation = findMatchingItemForOption(opt);
                              return (
                                <div
                                  key={opt.key}
                                  className={`px-3.5 py-3 flex items-center gap-3.5 transition-colors ${
                                    matchedInQuotation
                                      ? 'bg-emerald-50/40'
                                      : 'hover:bg-slate-50'
                                  }`}
                                >
                                  <div className="w-16 h-16 rounded-lg bg-slate-50 border border-slate-200/80 flex items-center justify-center p-1.5 overflow-hidden shrink-0">
                                    {opt.thumbnailSrc ? (
                                      <img
                                        src={opt.thumbnailSrc}
                                        alt={opt.name}
                                        referrerPolicy="no-referrer"
                                        className="max-w-full max-h-full object-contain"
                                      />
                                    ) : (
                                      <ImageIcon className="w-6 h-6 text-slate-300" />
                                    )}
                                  </div>

                                  <div className="min-w-0 flex-1">
                                    <div className="text-sm font-semibold text-slate-900 truncate">
                                      {opt.name}
                                    </div>
                                    <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-0.5 truncate">
                                      {opt.isCollection ? (
                                        <>
                                          <span className="text-purple-700 font-medium">
                                            Collection / {opt.projectName}
                                          </span>
                                          <span aria-hidden="true">·</span>
                                          <span>{opt.rawCategory}</span>
                                        </>
                                      ) : (
                                        <span>{opt.rawCategory}</span>
                                      )}
                                      {opt.fullProduct?.variants && opt.fullProduct.variants.length > 0 && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span>{opt.fullProduct.variants.length} variants</span>
                                        </>
                                      )}
                                    </div>
                                    <div className="text-xs font-mono tabular-nums font-semibold text-slate-800 mt-1">
                                      {opt.unitPrice > 0
                                        ? `₹${opt.unitPrice.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
                                        : 'Set price in quotation'}
                                    </div>
                                  </div>

                                  <div className="shrink-0">
                                    {matchedInQuotation ? (
                                      <div className="flex items-center gap-1 bg-white border border-emerald-300 rounded-lg p-0.5">
                                        <button
                                          type="button"
                                          onClick={() => handleDecrementPreUploadedOption(opt)}
                                          className="w-7 h-7 flex items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
                                          title="Decrease quantity"
                                        >
                                          <Minus className="w-3.5 h-3.5" />
                                        </button>
                                        <span className="w-7 text-center text-xs font-mono tabular-nums font-bold text-emerald-700">
                                          {matchedInQuotation.quantity}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => handleQuickAddPreUploadedOption(opt)}
                                          className="w-7 h-7 flex items-center justify-center rounded-md text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer"
                                          title="Add one more"
                                        >
                                          <Plus className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => handleQuickAddPreUploadedOption(opt)}
                                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                                      >
                                        <Plus className="w-3.5 h-3.5" />
                                        <span>Add</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right Column: Live Added Products in Quotation (Always Visible!) */}
                    <div className="lg:col-span-5 border border-slate-200 rounded-xl bg-slate-50/70 overflow-hidden flex flex-col">
                      <div className="px-4 py-3 bg-white border-b border-slate-200 flex items-center justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-bold text-slate-900">
                            Added to Quotation ({items.length})
                          </h4>
                          <p className="text-[11px] text-slate-500">
                            Edit price or quantity directly below
                          </p>
                        </div>
                        <div className="text-right">
                          <div className="text-[10px] text-slate-500">Subtotal</div>
                          <div className="text-sm font-mono tabular-nums font-bold text-slate-900">
                            ₹{totals.subtotal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                          </div>
                        </div>
                      </div>

                      {items.length === 0 ? (
                        <div className="p-8 text-center space-y-2">
                          <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                            <Package className="w-5 h-5" />
                          </div>
                          <p className="text-xs font-semibold text-slate-700">No products selected yet</p>
                          <p className="text-[11px] text-slate-500">
                            Click <strong>+ Add</strong> on any product on the left and it will appear here right away.
                          </p>
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-200/80 max-h-[380px] overflow-y-auto custom-scrollbar">
                          {items.map((item, idx) => {
                            const isJustAdded = lastAddedItemId === item.id;
                            const lineNet = item.unitPrice * item.quantity * (1 - item.discountPct / 100);
                            return (
                              <div
                                key={item.id}
                                className={`p-3 space-y-2.5 transition-colors ${
                                  isJustAdded ? 'bg-emerald-50/70' : 'bg-white'
                                }`}
                              >
                                <div className="flex items-start gap-2.5">
                                  <div className="w-11 h-11 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center p-1 overflow-hidden shrink-0">
                                    {item.imageSrc ? (
                                      <img
                                        src={item.imageSrc}
                                        alt={item.productName}
                                        referrerPolicy="no-referrer"
                                        className="max-w-full max-h-full object-contain"
                                      />
                                    ) : (
                                      <ImageIcon className="w-4 h-4 text-slate-300" />
                                    )}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="text-xs font-semibold text-slate-900 truncate">
                                      {idx + 1}. {item.productName}
                                    </div>
                                    <div className="text-[11px] text-slate-500 truncate mt-0.5">
                                      {item.category}
                                      {item.selectedOptionsSummary && item.selectedOptionsSummary !== 'Standard Specification'
                                        ? ` · ${item.selectedOptionsSummary}`
                                        : ''}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => handleEditItem(item)}
                                      className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-md transition-colors cursor-pointer"
                                      title="Edit Specifications"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => removeItem(item.id)}
                                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                                      title="Remove"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>

                                <div className="grid grid-cols-3 gap-2 items-end">
                                  <div>
                                    <label className="block text-[10px] font-medium text-slate-500 mb-0.5">
                                      Rate (₹)
                                    </label>
                                    <input
                                      type="number"
                                      min="0"
                                      value={item.unitPrice}
                                      onChange={(e) => updateItem(item.id, 'unitPrice', parseFloat(e.target.value) || 0)}
                                      className="w-full text-xs bg-slate-50 focus:bg-white border border-slate-200 rounded-md px-2 py-1 font-mono tabular-nums text-slate-900"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[10px] font-medium text-slate-500 mb-0.5">
                                      Qty
                                    </label>
                                    <input
                                      type="number"
                                      min="1"
                                      value={item.quantity}
                                      onChange={(e) =>
                                        updateItem(item.id, 'quantity', Math.max(1, parseInt(e.target.value, 10) || 1))
                                      }
                                      className="w-full text-xs bg-slate-50 focus:bg-white border border-slate-200 rounded-md px-2 py-1 font-mono tabular-nums text-slate-900"
                                    />
                                  </div>
                                  <div className="text-right">
                                    <div className="text-[10px] font-medium text-slate-500 mb-0.5">Total</div>
                                    <div className="text-xs font-mono tabular-nums font-bold text-slate-900 py-1">
                                      ₹{lineNet.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {items.length > 0 && (
                        <div className="p-3 bg-white border-t border-slate-200">
                          <button
                            type="button"
                            onClick={() => {
                              setIsAddProductOpen(false);
                              setEditingItemId(null);
                            }}
                            className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Done Selecting ({items.length} {items.length === 1 ? 'Product' : 'Products'})</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ) : editingItemId ? (
                  /* Clean PDF-Format Item Editor: edit only what prints in the Quotation PDF + change image */
                  <div className="bg-white border-2 border-indigo-200 rounded-2xl p-4 sm:p-5 space-y-4 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                      <div>
                        <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                          <Edit3 className="w-4 h-4 text-indigo-600" />
                          <span>Edit Item (Quotation PDF Format)</span>
                        </h4>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Edit the product name, photo, price, and exact details shown in the quotation PDF.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setIsAddProductOpen(false);
                          setEditingItemId(null);
                          setDraftImageChanged(false);
                          setDraftImageRemoved(false);
                        }}
                        className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>

                    {/* Product Photo + Core PDF Details */}
                    <div className="flex flex-col sm:flex-row gap-4 items-start">
                      {/* Change Product Image Card */}
                      <div className="w-full sm:w-36 shrink-0 flex flex-col items-center gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                        <div className="w-24 h-24 rounded-lg bg-white border border-slate-200 flex items-center justify-center p-1.5 overflow-hidden">
                          {draftCustomImageSrc && !draftImageRemoved ? (
                            <img
                              src={draftCustomImageSrc}
                              alt={draftProductName || 'Product'}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <ImageIcon className="w-8 h-8 text-slate-300" />
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={isUploadingDraftImage}
                          onClick={() => draftImageInputRef.current?.click()}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>
                            {isUploadingDraftImage
                              ? 'Uploading...'
                              : draftCustomImageSrc && !draftImageRemoved
                                ? 'Change Image'
                                : 'Upload Image'}
                          </span>
                        </button>
                        {draftCustomImageSrc && !draftImageRemoved && (
                          <button
                            type="button"
                            onClick={() => {
                              setDraftCustomImageSrc(undefined);
                              setDraftImageChanged(true);
                              setDraftImageRemoved(true);
                            }}
                            className="text-[11px] font-medium text-rose-600 hover:text-rose-700 hover:underline cursor-pointer"
                          >
                            Remove Image
                          </button>
                        )}
                      </div>

                      {/* Name, Qty, Unit Price, Discount */}
                      <div className="flex-1 w-full grid grid-cols-1 sm:grid-cols-12 gap-3">
                        <div className="sm:col-span-12">
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Product Name (Shown in PDF) <span className="text-rose-600">*</span>
                          </label>
                          <input
                            type="text"
                            value={draftProductName}
                            onChange={(e) => setDraftProductName(e.target.value)}
                            placeholder="Enter product name"
                            className="w-full text-xs sm:text-sm font-medium bg-white border border-slate-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 rounded-lg px-3 py-2 text-slate-900 outline-none"
                          />
                        </div>

                        <div className="sm:col-span-4">
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Qty <span className="text-rose-600">*</span>
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={draftQuantity}
                            onChange={(e) => setDraftQuantity(Math.max(1, parseInt(e.target.value, 10) || 1))}
                            className="w-full text-xs bg-white border border-slate-300 focus:border-indigo-500 rounded-lg px-2.5 py-2 font-mono tabular-nums text-slate-900 outline-none"
                          />
                        </div>

                        <div className="sm:col-span-5">
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Unit Price (₹) <span className="text-rose-600">*</span>
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={draftUnitPrice}
                            onChange={(e) => setDraftUnitPrice(Math.max(0, parseFloat(e.target.value) || 0))}
                            className="w-full text-xs bg-white border border-slate-300 focus:border-indigo-500 rounded-lg px-2.5 py-2 font-mono tabular-nums text-slate-900 outline-none"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Disc (%)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={draftDiscountPct}
                            onChange={(e) =>
                              setDraftDiscountPct(Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)))
                            }
                            className="w-full text-xs bg-white border border-slate-300 focus:border-indigo-500 rounded-lg px-2.5 py-2 font-mono tabular-nums text-slate-900 outline-none"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Editable Specifications — Exact PDF Bullet Lines Only */}
                    <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-bold text-slate-800">
                            Product Specifications (Shown in PDF)
                          </span>
                          <p className="text-[11px] text-slate-500">
                            Each row prints as a clean bullet point below the product name. Edit existing lines or add more.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleAddSpecLine}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Detail</span>
                        </button>
                      </div>

                      {draftSpecLines.length === 0 ? (
                        <div className="py-5 px-4 text-center rounded-lg border border-dashed border-slate-300 bg-white space-y-2">
                          <p className="text-xs text-slate-500">
                            No specification lines entered yet.
                          </p>
                          <button
                            type="button"
                            onClick={handleAddSpecLine}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add Specification Line</span>
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {draftSpecLines.map((line, index) => (
                            <div
                              key={line.id}
                              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 bg-white p-2 rounded-lg border border-slate-200"
                            >
                              <div className="hidden sm:flex items-center justify-center w-5 text-slate-400 font-bold text-xs shrink-0">
                                •
                              </div>
                              <input
                                type="text"
                                value={line.label}
                                onChange={(e) => handleUpdateSpecLine(line.id, 'label', e.target.value)}
                                placeholder={index === 0 ? 'Label (e.g. Dimensions)' : 'Label (optional)'}
                                className="sm:w-44 shrink-0 text-xs font-semibold bg-slate-50 focus:bg-white border border-slate-200 focus:border-indigo-500 rounded-md px-2.5 py-1.5 text-slate-800 outline-none"
                              />
                              <input
                                type="text"
                                value={line.value}
                                onChange={(e) => handleUpdateSpecLine(line.id, 'value', e.target.value)}
                                placeholder="Detail / value shown in PDF..."
                                className="flex-1 text-xs bg-white border border-slate-200 focus:border-indigo-500 rounded-md px-2.5 py-1.5 text-slate-900 outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleRemoveSpecLine(line.id)}
                                className="self-end sm:self-center p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer shrink-0"
                                title="Remove line"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}

                          <button
                            type="button"
                            onClick={handleAddSpecLine}
                            className="w-full py-2 border border-dashed border-indigo-300 hover:border-indigo-400 hover:bg-indigo-50/60 text-indigo-700 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add More Information</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Save Item Footer */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="text-xs font-semibold text-slate-600">
                        Line Amount:{' '}
                        <span className="font-mono tabular-nums font-bold text-slate-900">
                          ₹
                          {(draftUnitPrice * draftQuantity * (1 - draftDiscountPct / 100)).toLocaleString('en-IN', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2
                          })}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setIsAddProductOpen(false);
                            setEditingItemId(null);
                            setDraftImageChanged(false);
                            setDraftImageRemoved(false);
                          }}
                          className="px-3.5 py-2 border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleConfirmDraftProduct}
                          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Update Item</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  /* Manual / Category Entry Mode (Adding a New Product Manually) */
                  <div className="space-y-4">
                    {/* 4 Product Category Buttons for Manual Entry */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {QUOTATION_CATEGORIES.map((cat) => {
                        const active = draftCategory === cat;
                        const meta = CATEGORY_META[cat];
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => {
                              resetDraftForCategory(cat, true, 'manual');
                            }}
                            className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                              active
                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300 hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center gap-2 font-bold text-xs">
                              {getCategoryIcon(cat)}
                              <span>{meta.label}</span>
                            </div>
                            <p className={`text-[10px] mt-1 leading-tight ${active ? 'text-indigo-100' : 'text-slate-500'}`}>
                              {meta.subtitle}
                            </p>
                          </button>
                        );
                      })}
                    </div>

                    {/* Core Item Details + Optional Image Upload */}
                    <div className="bg-slate-50/70 p-4 rounded-xl border border-slate-200 space-y-3">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <span className="text-xs font-bold text-slate-800">
                          Item Details · {draftCategory}
                        </span>
                        <div className="flex items-center gap-2">
                          {draftCustomImageSrc && !draftImageRemoved && (
                            <img
                              src={draftCustomImageSrc}
                              alt="Preview"
                              className="w-8 h-8 rounded border border-slate-200 bg-white object-contain p-0.5"
                            />
                          )}
                          <button
                            type="button"
                            disabled={isUploadingDraftImage}
                            onClick={() => draftImageInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-semibold transition-colors cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>
                              {isUploadingDraftImage
                                ? 'Uploading...'
                                : draftCustomImageSrc && !draftImageRemoved
                                  ? 'Change Image'
                                  : 'Upload Image'}
                            </span>
                          </button>
                          {draftCustomImageSrc && !draftImageRemoved && (
                            <button
                              type="button"
                              onClick={() => {
                                setDraftCustomImageSrc(undefined);
                                setDraftImageChanged(true);
                                setDraftImageRemoved(true);
                              }}
                              className="text-[11px] text-rose-600 hover:underline cursor-pointer"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                        {draftProductVariants.length > 0 && (
                          <div className="sm:col-span-12">
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Select Variant ({draftProductVariants.length} available) — Optional
                            </label>
                            <select
                              value={draftVariantId}
                              onChange={(e) => handleDraftVariantChange(e.target.value)}
                              className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-2 font-medium text-slate-800"
                            >
                              <option value="">-- Base Product / Default --</option>
                              {draftProductVariants.map((v) => (
                                <option key={v.id} value={v.id}>
                                  {[v.size, v.color, v.sideStorage, v.electricOption, v.name].filter(Boolean).join(' · ')}
                                  {parsePriceNumber(v.price) > 0 ? ` — ₹${parsePriceNumber(v.price).toLocaleString('en-IN')}` : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <div className="sm:col-span-5">
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Product Name <span className="text-rose-600">*</span>
                          </label>
                          <input
                            type="text"
                            value={draftProductName}
                            onChange={(e) => setDraftProductName(e.target.value)}
                            placeholder={activeCategoryMeta.defaultName}
                            className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-slate-900"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Qty <span className="text-rose-600">*</span>
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={draftQuantity}
                            onChange={(e) => setDraftQuantity(Math.max(1, parseInt(e.target.value, 10) || 1))}
                            className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-2 font-mono tabular-nums text-slate-900"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Unit Price (₹) <span className="text-rose-600">*</span>
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={draftUnitPrice}
                            onChange={(e) => setDraftUnitPrice(Math.max(0, parseFloat(e.target.value) || 0))}
                            className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-2 font-mono tabular-nums text-slate-900"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Disc (%)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={draftDiscountPct}
                            onChange={(e) => setDraftDiscountPct(Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)))}
                            className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-2 font-mono tabular-nums text-slate-900"
                          />
                        </div>

                        <div className="sm:col-span-12">
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            Additional Remarks / Custom Description (Optional)
                          </label>
                          <input
                            type="text"
                            value={draftRemarks}
                            onChange={(e) => setDraftRemarks(e.target.value)}
                            placeholder="Any custom dimension, finish, or hardware note..."
                            className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-2 text-slate-900"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Category-Linked Optional Fields */}
                    <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
                      <button
                        type="button"
                        onClick={() => setShowOptionalCategoryFields((v) => !v)}
                        className="w-full flex items-center justify-between text-left cursor-pointer"
                      >
                        <span className="text-xs font-bold text-slate-800">
                          Optional Specifications · {draftCategory}
                        </span>
                        {showOptionalCategoryFields ? (
                          <ChevronUp className="w-4 h-4 text-slate-500" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-500" />
                        )}
                      </button>

                      {showOptionalCategoryFields && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                          {activeCategoryMeta.optionalFields.map((field) => (
                            <div key={field.key}>
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                {field.label}
                              </label>
                              {field.type === 'select' && field.options ? (
                                <select
                                  value={draftOptionalSpecs[field.key] || ''}
                                  onChange={(e) =>
                                    setDraftOptionalSpecs((prev) => ({
                                      ...prev,
                                      [field.key]: e.target.value
                                    }))
                                  }
                                  className="w-full text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800"
                                >
                                  <option value="">-- Select (Optional) --</option>
                                  {field.options.map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  type="text"
                                  value={draftOptionalSpecs[field.key] || ''}
                                  onChange={(e) =>
                                    setDraftOptionalSpecs((prev) => ({
                                      ...prev,
                                      [field.key]: e.target.value
                                    }))
                                  }
                                  placeholder={field.placeholder || 'Optional'}
                                  className="w-full text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800"
                                />
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Add / Update Item Footer */}
                    <div className="flex items-center justify-between pt-1">
                      <div className="text-xs font-semibold text-slate-600">
                        Line Amount:{' '}
                        <span className="font-mono tabular-nums font-bold text-slate-900">
                          ₹
                          {(draftUnitPrice * draftQuantity * (1 - draftDiscountPct / 100)).toLocaleString('en-IN', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2
                          })}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleConfirmDraftProduct}
                        className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{editingItemId ? 'Update Item' : 'Add to Quotation'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Full-Width Added Items List (Hidden during Pre-Uploaded split view since right column shows them live!) */}
            {!(isAddProductOpen && addProductMode === 'preuploaded' && !editingItemId) && (
              items.length === 0 ? (
                <div className="p-8 text-center rounded-xl border border-dashed border-slate-300 bg-slate-50/70 space-y-2">
                  <p className="text-xs font-semibold text-slate-700">No products added to this quotation yet</p>
                  <p className="text-[11px] text-slate-500">
                    Click <strong>+ Add Product</strong> above to pick from pre-uploaded products across all categories and Collection pages.
                  </p>
                </div>
              ) : (
                <div className="border border-slate-200 rounded-xl overflow-hidden bg-white divide-y divide-slate-200">
                  {items.map((item, idx) => {
                    const parsedPreviewLines = parseSpecsForPdfEditor(
                      item.selectedOptionsSummary,
                      item.remarks,
                      item.optionalSpecs,
                      item.category
                    );
                    return (
                    <div key={item.id} className="p-4 space-y-3 hover:bg-slate-50/50 transition-colors">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3.5 min-w-0">
                          <div className="flex flex-col items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => triggerQuickItemImageUpload(item.id)}
                              title="Click to change product image"
                              className="group relative w-16 h-16 bg-slate-50 rounded-lg border border-slate-200 hover:border-indigo-400 flex items-center justify-center p-1.5 overflow-hidden cursor-pointer transition-colors"
                            >
                              {item.imageSrc && !item.imageRemoved ? (
                                <img
                                  src={item.imageSrc}
                                  alt={item.productName}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-contain"
                                />
                              ) : (
                                <ImageIcon className="w-5 h-5 text-slate-300" />
                              )}
                              <span className="absolute inset-0 bg-slate-900/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                <Camera className="w-4 h-4 text-white" />
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => triggerQuickItemImageUpload(item.id)}
                              className="text-[10px] font-semibold text-indigo-600 hover:text-indigo-800 hover:underline cursor-pointer"
                            >
                              {item.imageSrc && !item.imageRemoved ? 'Change Photo' : 'Add Photo'}
                            </button>
                          </div>
                          <div className="min-w-0">
                            <h4 className="font-semibold text-slate-900 text-sm">
                              <span className="font-mono tabular-nums text-slate-400 mr-1.5">#{idx + 1}</span>
                              {item.productName}
                            </h4>
                            {parsedPreviewLines.length > 0 ? (
                              <ul className="mt-1.5 space-y-0.5 text-xs text-slate-600">
                                {parsedPreviewLines.map((ln, lineIdx) => (
                                  <li key={`${item.id}_spec_${lineIdx}`} className="leading-snug">
                                    <span className="text-slate-400 mr-1.5">•</span>
                                    {ln.label ? (
                                      <>
                                        <span className="font-semibold text-slate-700">{ln.label}:</span>{' '}
                                        <span>{ln.value}</span>
                                      </>
                                    ) : (
                                      <span>{ln.value}</span>
                                    )}
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-xs text-slate-400 mt-1">No extra specifications</p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleEditItem(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg transition-colors cursor-pointer"
                            title="Edit Item Details & Image"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => removeItem(item.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="Remove Product"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">Unit Price (₹)</label>
                          <input
                            type="number"
                            min="0"
                            value={item.unitPrice}
                            onChange={(e) => updateItem(item.id, 'unitPrice', parseFloat(e.target.value) || 0)}
                            className="w-full text-xs bg-slate-50 focus:bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-mono tabular-nums text-slate-900"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">Qty</label>
                          <input
                            type="number"
                            min="1"
                            value={item.quantity}
                            onChange={(e) => updateItem(item.id, 'quantity', Math.max(1, parseInt(e.target.value, 10) || 1))}
                            className="w-full text-xs bg-slate-50 focus:bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-mono tabular-nums text-slate-900"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">Discount (%)</label>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            value={item.discountPct}
                            onChange={(e) =>
                              updateItem(item.id, 'discountPct', Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)))
                            }
                            className="w-full text-xs bg-slate-50 focus:bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-mono tabular-nums text-slate-900"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">Line Total (₹)</label>
                          <div className="px-2.5 py-1.5 bg-slate-100 rounded-lg text-xs font-mono tabular-nums font-bold text-slate-900">
                            ₹
                            {(item.unitPrice * item.quantity * (1 - item.discountPct / 100)).toLocaleString('en-IN', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>
              )
            )}
          </div>

          {/* 4. Additional Charges, Terms & Totals Summary */}
          <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 shadow-xs space-y-4">
            {/* Optional Additional Charges & Overall Discount */}
            <div className="pb-4 border-b border-slate-100">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <label className="block text-xs font-bold text-slate-800">
                  Additional Charges &amp; Total Discount (Optional)
                </label>
                <span className="text-[11px] text-slate-400">
                  Leave 0 to hide from quotation PDF
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Transportation Charges (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={transportationCharges || ''}
                    onChange={(e) => setTransportationCharges(Math.max(0, parseFloat(e.target.value) || 0))}
                    placeholder="0"
                    className="w-full p-2 bg-slate-50 focus:bg-white border border-slate-200 focus:border-indigo-500 rounded-lg text-xs font-mono tabular-nums text-slate-900 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Loading &amp; Unloading Charges (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={loadingUnloadingCharges || ''}
                    onChange={(e) => setLoadingUnloadingCharges(Math.max(0, parseFloat(e.target.value) || 0))}
                    placeholder="0"
                    className="w-full p-2 bg-slate-50 focus:bg-white border border-slate-200 focus:border-indigo-500 rounded-lg text-xs font-mono tabular-nums text-slate-900 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Installation Charges (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={installationCharges || ''}
                    onChange={(e) => setInstallationCharges(Math.max(0, parseFloat(e.target.value) || 0))}
                    placeholder="0"
                    className="w-full p-2 bg-slate-50 focus:bg-white border border-slate-200 focus:border-indigo-500 rounded-lg text-xs font-mono tabular-nums text-slate-900 outline-none"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <label className="block text-[11px] font-semibold text-emerald-700">
                      Discount on Total ({overallDiscountType === 'percent' ? '%' : '₹'})
                    </label>
                    <div className="inline-flex rounded-md border border-slate-200 overflow-hidden bg-slate-100">
                      <button
                        type="button"
                        onClick={() => setOverallDiscountType('amount')}
                        className={`px-1.5 py-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
                          overallDiscountType === 'amount'
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        ₹
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOverallDiscountType('percent');
                          if (overallDiscountValue > 100) setOverallDiscountValue(100);
                        }}
                        className={`px-1.5 py-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
                          overallDiscountType === 'percent'
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        %
                      </button>
                    </div>
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={overallDiscountType === 'percent' ? 100 : undefined}
                    value={overallDiscountValue || ''}
                    onChange={(e) => {
                      const raw = Math.max(0, parseFloat(e.target.value) || 0);
                      setOverallDiscountValue(overallDiscountType === 'percent' ? Math.min(100, raw) : raw);
                    }}
                    placeholder="0"
                    className="w-full p-2 bg-emerald-50/50 focus:bg-white border border-emerald-200 focus:border-emerald-500 rounded-lg text-xs font-mono tabular-nums text-slate-900 outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-semibold text-slate-700">Terms &amp; Conditions / Notes</label>
                  {!/reference/i.test(notes) && (
                    <button
                      type="button"
                      onClick={() => {
                        const existing = notes.trim();
                        const nextLineNo = existing ? existing.split(/\r?\n/).filter(Boolean).length + 1 : 1;
                        setNotes(
                          existing
                            ? `${existing}\n${nextLineNo}. Images are for reference only.`
                            : '1. Images are for reference only.'
                        );
                      }}
                      className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 hover:underline cursor-pointer"
                    >
                      + Add &ldquo;Images are for reference only&rdquo;
                    </button>
                  )}
                </div>
                <textarea
                  rows={5}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:bg-white resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Payment &amp; Delivery Terms</label>
                <input
                  type="text"
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 focus:bg-white"
                />

                <div className="mt-3 p-3.5 bg-slate-900 text-white rounded-xl space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-300">
                    <span>Subtotal:</span>
                    <span className="font-mono">
                      ₹{totals.subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  {totals.discountTotal > 0 && (
                    <div className="flex justify-between text-emerald-400">
                      <span>{totals.overallDiscountAmount > 0 ? 'Item Discount:' : 'Discount:'}</span>
                      <span className="font-mono">
                        -₹
                        {totals.discountTotal.toLocaleString('en-IN', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2
                        })}
                      </span>
                    </div>
                  )}
                  {totals.transportationCharges > 0 && (
                    <div className="flex justify-between text-slate-300">
                      <span>Transportation Charges:</span>
                      <span className="font-mono">
                        ₹
                        {totals.transportationCharges.toLocaleString('en-IN', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2
                        })}
                      </span>
                    </div>
                  )}
                  {totals.loadingUnloadingCharges > 0 && (
                    <div className="flex justify-between text-slate-300">
                      <span>Loading &amp; Unloading:</span>
                      <span className="font-mono">
                        ₹
                        {totals.loadingUnloadingCharges.toLocaleString('en-IN', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2
                        })}
                      </span>
                    </div>
                  )}
                  {totals.installationCharges > 0 && (
                    <div className="flex justify-between text-slate-300">
                      <span>Installation Charges:</span>
                      <span className="font-mono">
                        ₹
                        {totals.installationCharges.toLocaleString('en-IN', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2
                        })}
                      </span>
                    </div>
                  )}
                  {totals.overallDiscountAmount > 0 && (
                    <div className="flex justify-between text-emerald-400">
                      <span>
                        {totals.overallDiscountType === 'percent' && totals.overallDiscountValue > 0
                          ? `Discount (${totals.overallDiscountValue}%):`
                          : totals.discountTotal > 0
                            ? 'Additional Discount:'
                            : 'Discount:'}
                      </span>
                      <span className="font-mono">
                        -₹
                        {totals.overallDiscountAmount.toLocaleString('en-IN', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2
                        })}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-300">
                    <span>GST ({gstRate}%):</span>
                    <span className="font-mono">
                      ₹
                      {totals.gstAmount.toLocaleString('en-IN', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2
                      })}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold text-amber-400 text-sm pt-1.5 border-t border-slate-800">
                    <span>Grand Total:</span>
                    <span className="font-mono">
                      ₹
                      {totals.grandTotal.toLocaleString('en-IN', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2
                      })}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
          {/* Digital E-Signature Verification Strip */}
          <div className="px-4 py-3 bg-emerald-50/90 border border-emerald-200 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2.5 text-emerald-900">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="font-semibold">
                E-Signed &amp; Verified by <strong className="font-bold">{signer.name}</strong>
              </span>
            </div>
            {signer.email && (
              <span className="text-[11px] font-mono text-emerald-700 bg-white/80 px-2.5 py-0.5 rounded-md border border-emerald-200">
                {signer.email}
              </span>
            )}
          </div>
        </div>

        {/* Modal Footer Actions */}
        <div className="p-4 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 border border-slate-300 text-slate-700 rounded-xl font-medium text-sm hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Cancel
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleSaveOnly}
              disabled={isSaving || isGeneratingPdf}
              className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm rounded-xl transition-all shadow-sm flex items-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>
                {isSaving
                  ? 'Saving...'
                  : editingQuotation
                  ? `Save as Revision ${getQuotationRevisionNo(editingQuotation) + 1}`
                  : duplicatingQuotation
                  ? 'Create Duplicate Quotation'
                  : 'Create Quotation'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleSaveAndDownloadPDF}
              disabled={isSaving || isGeneratingPdf}
              className="px-5 py-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-sm rounded-xl transition-all shadow-md flex items-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {isGeneratingPdf ? (
                <>
                  <div className="w-4 h-4 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                  <span>Creating & Downloading PDF...</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>
                    {editingQuotation
                      ? `Save Revision ${getQuotationRevisionNo(editingQuotation) + 1} & Download PDF`
                      : duplicatingQuotation
                      ? 'Create Duplicate & Download PDF'
                      : 'Create & Download PDF'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
