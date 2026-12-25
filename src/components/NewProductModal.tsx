import { motion, AnimatePresence } from 'motion/react';
import { 
  X, 
  ShoppingBag, 
  Upload, 
  Image as ImageIcon, 
  Loader2, 
  Plus, 
  Trash2, 
  Sparkles, 
  Layers, 
  Check, 
  Camera, 
  RotateCw, 
  Video, 
  VideoOff, 
  RefreshCw, 
  Star,
  Compass,
  Palette
} from 'lucide-react';
import React, { useState, useRef, useEffect } from 'react';
import {
  isCategoryMatch,
  ProductVariant,
  ProductSpecification,
  parsePriceNumber,
  resolveVariantPriceMode,
  loadProductMediaFromFirestore,
  isProductPendingCloudSync,
  isExecutiveTableCategory,
  isConferenceTableCategory,
  ensureExecutiveTableStandardVariants,
  computeSuppressedExecutiveStandardVariants,
  EXECUTIVE_TABLE_STANDARD_SIZES,
  EXECUTIVE_TABLE_STANDARD_MATERIALS,
  EXECUTIVE_TABLE_STANDARD_RETURN_STORAGES,
  ExecutiveTablePriceMatrix,
  getProductEffectivePriceMatrix,
  countPricedExecutiveCells,
  normalizeExecutiveSizeKey,
  normalizeExecutiveMaterialKey,
  getExecutiveTableReturnStorageSize,
  TableFilterType,
  resolveProductTableType,
  TableStyleOption,
  TABLE_STYLE_OPTIONS,
  resolveProductTableStyles,
  toggleExclusiveTableStyle,
  ChairFilterType,
  CHAIR_TYPE_OPTIONS,
  resolveProductChairType,
  resolveProductSubCategory,
  ColorComboStop,
  POPULAR_COLOR_COMBOS,
  getVariantComboColors,
  isColorComboVariant,
  formatColorComboName,
  getVariantSwatchStyle
} from '../lib/products';
import { getVariantFile, compressImageFile, getProductImages, getProductFile } from '../lib/fileStorage';
import {
  subscribeToReadyToShipSubcategories,
  addReadyToShipSubcategory,
  removeReadyToShipSubcategory
} from '../lib/storefrontSettings';
import { dedupeImagesVisual } from '../lib/imageHash';
import vertexTableManSittingImg from '../assets/images/vertex_table_man_sitting_1797508851105.jpg';

interface NewProductModalProps {
  initialData?: any;
  isOpen: boolean;
  onClose: () => void;
  onAddProduct?: (product: any) => void;
  vendors: any[];
  mode?: 'purchase' | 'catalog';
  defaultCategory?: string;
  projectContextName?: string;
}

export const WORKSTATION_SIZES = [
  "900 x 600 mm",
  "900 x 750 mm",
  "1000 x 600 mm",
  "1200 x 600 mm",
  "1200 x 750 mm",
  "1400 x 600 mm",
  "1500 x 600 mm",
  "1500 x 750 mm",
  "1800 x 600 mm",
  "1800 x 750 mm",
  "2400 x 600 mm (2-Seater Linear)",
  "1200 x 1200 mm (2-Seater Back-to-Back)",
  "2400 x 1200 mm (4-Seater Cluster)",
  "3600 x 1200 mm (6-Seater Cluster)",
  "1500 x 1500 mm (L-Shape Executive)"
];

export const POPULAR_SIZE_SHORTCUTS = [
  { size: "900 x 600 mm", label: "900 x 600" },
  { size: "900 x 750 mm", label: "900 x 750" },
  { size: "1000 x 600 mm", label: "1000 x 600" },
  { size: "1200 x 600 mm", label: "1200 x 600" },
  { size: "1200 x 750 mm", label: "1200 x 750" },
  { size: "1500 x 600 mm", label: "1500 x 600" }
];

export const WORKSTATION_COLORS = [
  { name: "Frosty White", hex: "#F8FAFC" },
  { name: "Gray", hex: "#94A3B8" },
  { name: "Teak", hex: "#9A6B42" },
  { name: "Classic Walnut", hex: "#4E342E" },
  { name: "Gothic Grey", hex: "#78909C" },
  { name: "Natural Teak", hex: "#8D6E63" },
  { name: "Oxford Cherry", hex: "#5D4037" },
  { name: "Charcoal Black", hex: "#263238" },
  { name: "Highland Pine", hex: "#D7CCC8" }
];

export const SITTING_SERIES_POPULAR_COLORS = [
  { name: "Executive Black", hex: "#1E293B", priceOffset: 0 },
  { name: "Charcoal Grey", hex: "#475569", priceOffset: 0 },
  { name: "Navy Blue", hex: "#1E3A8A", priceOffset: 500 },
  { name: "Tan Brown", hex: "#92400E", priceOffset: 1200 },
  { name: "Burgundy Maroon", hex: "#831843", priceOffset: 1500 },
  { name: "Olive Green", hex: "#3F6212", priceOffset: 800 },
  { name: "Beige / Cream", hex: "#D97706", priceOffset: 600 },
  { name: "Pure White", hex: "#F8FAFC", priceOffset: 1000 }
];

export const PRODUCT_ANGLE_SLOTS = [
  { index: 0, title: 'Angle 1: Front View (Cover)', tag: 'Front 0°', desc: 'Main product front angle & card cover photo' },
  { index: 1, title: 'Angle 2: Side Profile', tag: 'Side 90°', desc: '90° side profile showing depth & structure' },
  { index: 2, title: 'Angle 3: Isometric 3/4 View', tag: '3/4 View', desc: 'Corner perspective showing front & side' },
  { index: 3, title: 'Angle 4: Back / Top View', tag: 'Back / Top', desc: 'Rear or overhead structure view' },
  { index: 4, title: 'Angle 5: Detail / Close-Up', tag: 'Detail', desc: 'Close-up material, texture, or joinery' },
] as const;

export const CATALOG_CATEGORIES: Record<string, string[]> = {
  "Ready to Ship": [],
  "Workstation": ["Linear Workstation", "L-Shape Workstation", "Cluster Workstation", "Face to Face", "Wall Facing", "Cubicle"],
  "Office Studio": ["Executive Table", "Conference Table", "Reception Table", "Workstations", "Storages", "Seating Series"],
  "Homes": ["Sofa/couch", "Armchairs/recliners", "Coffee table", "TV unit/entertainment console", "Side/end tables", "Dining sets", "Beds", "Wardrobes", "Domestic Almirah", "Desks"],
  "Educational & Institutional": ["School desks & chairs", "Library furniture", "Admin Furniture"],
  "Factories & Warehouses": ["Racks", "Lockers", "Customize"],
  "Catalogues": []
};

export function NewProductModal({ 
  isOpen, 
  onClose, 
  onAddProduct, 
  vendors, 
  initialData, 
  mode = 'catalog', 
  defaultCategory,
  projectContextName
}: NewProductModalProps) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [customCategoryMode, setCustomCategoryMode] = useState(false);
  const [customCategoryVal, setCustomCategoryVal] = useState('');
  const [formData, setFormData] = useState({
    productName: '',
    specification: '',
    price: '',
    totalUnitPrice: '',
    perUnitPrice: '',
    measuringMetric: 'kg',
    category: '',
    vendorId: '',
    details: '' // This stores the actual product description typed by user
  });

  const [selectedMainCategory, setSelectedMainCategory] = useState('Workstation');
  const [isBestSeller, setIsBestSeller] = useState(false);
  const [tableType, setTableType] = useState<TableFilterType>('');
  const [tableStyles, setTableStyles] = useState<TableStyleOption[]>([]);
  const [chairType, setChairType] = useState<ChairFilterType>('');
  const [rtsSubCategories, setRtsSubCategories] = useState<string[]>([]);
  const [rtsSubCategory, setRtsSubCategory] = useState('');
  const [isCreatingRtsSubCat, setIsCreatingRtsSubCat] = useState(false);
  const [newRtsSubCatInput, setNewRtsSubCatInput] = useState('');

  useEffect(() => {
    const unsub = subscribeToReadyToShipSubcategories(setRtsSubCategories);
    return () => unsub();
  }, []);
  const [variants, setVariants] = useState<ProductVariant[]>([]);
  const [sizeMaterialPrices, setSizeMaterialPrices] = useState<ExecutiveTablePriceMatrix>({});
  const [deletedExecMaterials, setDeletedExecMaterials] = useState<string[]>([]);
  const [specifications, setSpecifications] = useState<ProductSpecification[]>([
    { label: '', value: '' }
  ]);

  // Product Angles & Gallery Photos state
  const [productImages, setProductImages] = useState<string[]>([]);
  const productImagesRef = useRef<string[]>([]);
  productImagesRef.current = productImages;
  const userEditedImagesRef = useRef<boolean>(false);
  const targetSlotRef = useRef<number>(0);
  const specificSlotInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  // Live Camera state
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraFacingMode, setCameraFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  // Determine if this product belongs to Sitting Series / Seating Series
  const isSittingSeries = 
    formData.category === 'Seating Series' ||
    formData.category === 'Sitting Series' ||
    formData.category?.toLowerCase().includes('sitting') ||
    formData.category?.toLowerCase().includes('seating') ||
    (selectedMainCategory === 'Office Studio' && (
      formData.category?.toLowerCase().includes('seat') || 
      formData.category?.toLowerCase().includes('sit')
    ));

  // Determine if this product belongs to Office Studio Executive/Conference/Reception Table
  const subCatLower = (formData.category || '').toLowerCase();
  const mainCatLower = (selectedMainCategory || '').toLowerCase();
  const isOfficeStudioTableCategory = 
    (mainCatLower.includes('office studio') || subCatLower.includes('office studio') || mainCatLower.includes('executive') || mainCatLower.includes('conference') || mainCatLower.includes('reception')) && (
      subCatLower.includes('executive') ||
      subCatLower.includes('conference') ||
      subCatLower.includes('conferene') ||
      subCatLower.includes('reception') ||
      subCatLower.includes('table') ||
      subCatLower.includes('desk')
    );

  const handleAddOfficeStudioVariant = (
    type: 'color' | 'size' | 'side_storage' | 'electric',
    defaultName?: string,
    defaultPrice?: string,
    defaultColorCode?: string,
    defaultImageData?: string
  ) => {
    const id = `var_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    let name = defaultName || '';
    if (!name) {
      if (type === 'color') name = 'Classic Walnut';
      else if (type === 'size') name = '1800 x 900 x 750 mm';
      else if (type === 'side_storage') name = 'Left Side Storage (LHS)';
      else if (type === 'electric') name = 'Pop-up Electric Socket Box';
    }

    const newVar: ProductVariant = {
      id,
      variantType: type,
      name,
      color: type === 'color' ? name : undefined,
      colorCode: type === 'color' ? (defaultColorCode || '#4E342E') : undefined,
      size: type === 'size' ? name : undefined,
      sideStorage: type === 'side_storage' ? name : undefined,
      electricOption: type === 'electric' ? name : undefined,
      price: defaultPrice || '0',
      priceMode: type === 'side_storage' || type === 'electric' ? 'addon' : 'total',
      imageData: defaultImageData || ''
    };

    setVariants(prev => [...prev, newVar]);
  };

  const [customGroupName, setCustomGroupName] = useState('');

  const handleAddCustomVariantGroup = (
    groupTitle?: string,
    initialSubOptions?: { name: string; price?: string; colorCode?: string; priceMode?: 'total' | 'addon' }[]
  ) => {
    const title = (groupTitle || customGroupName).trim() || 'Custom Option Group';
    const defaultVal = (formData.price || formData.totalUnitPrice || '').toString();
    const subOptions = initialSubOptions && initialSubOptions.length > 0 
      ? initialSubOptions 
      : [
          { name: 'Variant One / Sub-Option 1', price: defaultVal || '0', priceMode: 'total' as const },
          { name: 'Variant Two / Sub-Option 2', price: defaultVal || '0', priceMode: 'total' as const }
        ];

    const newVars: ProductVariant[] = subOptions.map((opt, i) => ({
      id: `var_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 6)}`,
      variantType: 'custom',
      groupName: title,
      name: opt.name,
      price: opt.price || '0',
      priceMode: opt.priceMode || 'total',
      colorCode: opt.colorCode,
      imageData: ''
    }));

    setVariants(prev => [...prev, ...newVars]);
    setCustomGroupName('');
  };

  const handleAddSingleSubOption = (groupName: string, name?: string, price?: string) => {
    const existingInGroup = variants.filter(v => 
      (v.groupName || '').toLowerCase() === groupName.toLowerCase()
    );
    const count = existingInGroup.length + 1;
    const oName = name || `Sub-Option ${count}`;
    const baseNum = parsePriceNumber(formData.price || formData.totalUnitPrice);
    const inheritedMode = existingInGroup[0]
      ? resolveVariantPriceMode(existingInGroup[0], baseNum)
      : 'total';
    const defaultOptPrice = price ?? (inheritedMode === 'total' && baseNum > 0 ? String(baseNum) : '0');

    const newVar: ProductVariant = {
      id: `var_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      variantType: 'custom',
      groupName: groupName,
      name: oName,
      price: defaultOptPrice,
      priceMode: inheritedMode,
      imageData: ''
    };

    setVariants(prev => [...prev, newVar]);
  };

  const handleRenameGroup = (oldGroupName: string, newGroupName: string) => {
    if (!newGroupName.trim()) return;
    setVariants(prev => prev.map(v => {
      if ((v.groupName || '') === oldGroupName) {
        return { ...v, groupName: newGroupName.trim() };
      }
      return v;
    }));
  };

  const handleDeleteGroup = (groupName: string) => {
    setVariants(prev => prev.filter(v => (v.groupName || '') !== groupName));
  };

  // COLOUR COMBO MANAGEMENT (2–3 tone combinations)
  const handleAddColorComboVariant = (
    presetStops?: ColorComboStop[],
    options?: {
      target?: 'color' | 'custom';
      groupName?: string;
      priceMode?: 'total' | 'addon';
      price?: string;
    }
  ) => {
    const stops: ColorComboStop[] =
      presetStops && presetStops.length >= 2
        ? presetStops.map((s) => ({ name: s.name, colorCode: s.colorCode }))
        : [
            { name: 'Classic Walnut', colorCode: '#4E342E' },
            { name: 'Frosty White', colorCode: '#F8FAFC' },
          ];
    const comboLabel = formatColorComboName(stops) || 'Dual-Tone Combo';
    const target = options?.target || 'color';
    const basePriceNum = parseFloat(formData.price || formData.totalUnitPrice || '0') || 0;
    const defaultPrice =
      options?.price !== undefined
        ? options.price
        : target === 'color' && isSittingSeries && basePriceNum > 0
          ? String(Math.round(basePriceNum))
          : '0';
    const priceMode: 'total' | 'addon' =
      options?.priceMode || (target === 'color' && isSittingSeries ? 'total' : 'addon');

    const newVar: ProductVariant = {
      id: `var_combo_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      variantType: target,
      ...(target === 'custom' ? { groupName: options?.groupName || 'Colour Combo' } : {}),
      name: comboLabel,
      color: comboLabel,
      colorCode: stops[0].colorCode,
      comboColors: stops,
      isColorCombo: true,
      price: defaultPrice,
      priceMode,
      imageData: '',
    };

    setVariants((prev) => [...prev, newVar]);
  };

  const handleConvertVariantToCombo = (variantId: string) => {
    setVariants((prev) =>
      prev.map((v) => {
        if (v.id !== variantId) return v;
        if (isColorComboVariant(v)) return v;
        const firstHex = v.colorCode || '#4E342E';
        const firstName = (v.color || v.name || 'Primary Finish').trim();
        const isFirstLight = /^#f/i.test(firstHex) || /white/i.test(firstName);
        const secondStop: ColorComboStop = isFirstLight
          ? { name: 'Charcoal Black', colorCode: '#1E293B' }
          : { name: 'Frosty White', colorCode: '#F8FAFC' };
        const stops: ColorComboStop[] = [
          { name: firstName, colorCode: firstHex },
          secondStop,
        ];
        const comboLabel = formatColorComboName(stops);
        return {
          ...v,
          isColorCombo: true,
          comboColors: stops,
          colorCode: firstHex,
          color: comboLabel,
          name: comboLabel,
        };
      })
    );
  };

  const handleUpdateComboStop = (
    variantId: string,
    stopIdx: number,
    patch: Partial<ColorComboStop>
  ) => {
    setVariants((prev) =>
      prev.map((v) => {
        if (v.id !== variantId) return v;
        const currentStops = getVariantComboColors(v);
        const nextStops = currentStops.map((st, idx) =>
          idx === stopIdx ? { ...st, ...patch } : st
        );
        const prevAutoLabel = formatColorComboName(currentStops);
        const nextAutoLabel = formatColorComboName(nextStops);
        const currentDisplay = (v.color || v.name || '').trim();
        const shouldSyncLabel = !currentDisplay || currentDisplay === prevAutoLabel;
        const nextLabel = shouldSyncLabel ? nextAutoLabel : currentDisplay;

        return {
          ...v,
          isColorCombo: nextStops.length >= 2,
          comboColors: nextStops,
          colorCode: nextStops[0]?.colorCode || v.colorCode,
          color: nextLabel,
          name: nextLabel,
        };
      })
    );
  };

  const handleAddComboStop = (variantId: string) => {
    setVariants((prev) =>
      prev.map((v) => {
        if (v.id !== variantId) return v;
        const currentStops = getVariantComboColors(v);
        if (currentStops.length >= 3) return v;
        const nextStops: ColorComboStop[] = [
          ...currentStops,
          { name: 'Gothic Grey', colorCode: '#78909C' },
        ];
        const prevAutoLabel = formatColorComboName(currentStops);
        const nextAutoLabel = formatColorComboName(nextStops);
        const currentDisplay = (v.color || v.name || '').trim();
        const nextLabel =
          !currentDisplay || currentDisplay === prevAutoLabel ? nextAutoLabel : currentDisplay;
        return {
          ...v,
          isColorCombo: true,
          comboColors: nextStops,
          color: nextLabel,
          name: nextLabel,
        };
      })
    );
  };

  const handleRemoveComboStop = (variantId: string, stopIdx: number) => {
    setVariants((prev) =>
      prev.map((v) => {
        if (v.id !== variantId) return v;
        const currentStops = getVariantComboColors(v);
        const nextStops = currentStops.filter((_, idx) => idx !== stopIdx);
        if (nextStops.length <= 1) {
          const remaining = nextStops[0] || { name: 'Standard', colorCode: '#4E342E' };
          return {
            ...v,
            isColorCombo: false,
            comboColors: undefined,
            colorCode: remaining.colorCode,
            color: remaining.name,
            name: remaining.name,
          };
        }
        const prevAutoLabel = formatColorComboName(currentStops);
        const nextAutoLabel = formatColorComboName(nextStops);
        const currentDisplay = (v.color || v.name || '').trim();
        const nextLabel =
          !currentDisplay || currentDisplay === prevAutoLabel ? nextAutoLabel : currentDisplay;
        return {
          ...v,
          isColorCombo: true,
          comboColors: nextStops,
          colorCode: nextStops[0].colorCode,
          color: nextLabel,
          name: nextLabel,
        };
      })
    );
  };

  const renderComboStopsStrip = (v: ProductVariant) => {
    const stops = getVariantComboColors(v);
    if (stops.length === 0) return null;
    return (
      <div className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide shrink-0">
          Combo Colours:
        </span>
        {stops.map((st, idx) => (
          <div
            key={idx}
            className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-1.5 py-1"
          >
            <input
              type="color"
              value={st.colorCode || '#4E342E'}
              onChange={(e) =>
                handleUpdateComboStop(v.id, idx, { colorCode: e.target.value })
              }
              className="w-6 h-6 rounded border border-slate-300 p-0 cursor-pointer shrink-0 bg-white"
              title={`Pick colour ${idx + 1}`}
            />
            <input
              type="text"
              value={st.name}
              onChange={(e) =>
                handleUpdateComboStop(v.id, idx, { name: e.target.value })
              }
              placeholder={`Colour ${idx + 1}`}
              className="w-28 px-2 py-0.5 bg-white border border-slate-200 rounded text-[11px] font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-amber-500"
            />
            {stops.length > 2 && (
              <button
                type="button"
                onClick={() => handleRemoveComboStop(v.id, idx)}
                className="text-slate-400 hover:text-rose-600 cursor-pointer p-0.5"
                title="Remove this colour"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        ))}
        {stops.length < 3 && (
          <button
            type="button"
            onClick={() => handleAddComboStop(v.id)}
            className="px-2 py-1 rounded-lg border border-dashed border-slate-300 hover:border-amber-500 text-[10px] font-bold text-slate-600 hover:text-amber-700 bg-white cursor-pointer"
          >
            + 3rd Colour
          </button>
        )}
      </div>
    );
  };

  // Stop camera stream cleanup
  const stopCamera = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach(track => track.stop());
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraActive(false);
    setCameraLoading(false);
    setCameraError(null);
  };

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
    }
  }, [isOpen]);

  const startCamera = async (facing: 'environment' | 'user' = cameraFacingMode) => {
    try {
      stopCamera();
      setCameraLoading(true);
      setCameraError(null);
      setIsCameraActive(true);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Camera access is not supported by your browser.');
      }

      const constraints: MediaStreamConstraints = {
        video: {
          facingMode: { ideal: facing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      mediaStreamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraLoading(false);
    } catch (err: any) {
      console.warn('Direct camera getUserMedia failed, falling back to camera file picker:', err);
      setCameraLoading(false);
      setCameraError(err?.message || 'Unable to open camera stream directly. You can use the device camera shutter below.');
      if (cameraInputRef.current) {
        cameraInputRef.current.click();
      }
    }
  };

  const toggleCameraFacing = async () => {
    const nextFacing = cameraFacingMode === 'environment' ? 'user' : 'environment';
    setCameraFacingMode(nextFacing);
    await startCamera(nextFacing);
  };

  const capturePhoto = () => {
    if (!videoRef.current) return;
    try {
      const video = videoRef.current;
      const width = video.videoWidth || 640;
      const height = video.videoHeight || 480;

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas context unavailable');

      ctx.drawImage(video, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.88);

      userEditedImagesRef.current = true;
      setProductImages(prev => [...prev, dataUrl]);
      stopCamera();
    } catch (err: any) {
      console.error('Failed to capture photo:', err);
      setCameraError('Failed to capture photo. Please try again.');
    }
  };

  const stripAutoExecMaterialVariants = (list: ProductVariant[], cat?: string) =>
    isExecutiveTableCategory(cat)
      ? list.filter((v) => !(v.variantType === 'custom' && /^material$/i.test((v.groupName || '').trim())))
      : list;

  // Load existing variants, images, and 360 data if editing
  useEffect(() => {
    let cancelled = false;
    userEditedImagesRef.current = false;
    if (isOpen && initialData) {
      const targetId = initialData.docId || initialData.id;

      const catForVariants = initialData.category || initialData.details?.category || defaultCategory;
      setSizeMaterialPrices(
        isExecutiveTableCategory(catForVariants)
          ? getProductEffectivePriceMatrix(initialData)
          : {}
      );
      const initSuppressedMats = Array.isArray(initialData.suppressedStandardVariants)
        ? initialData.suppressedStandardVariants
            .filter((k: any): k is string => typeof k === 'string' && k.startsWith('material:'))
            .map((k: string) => k.slice('material:'.length).trim().toLowerCase().replace(/\s+/g, ' '))
            .filter(Boolean)
        : [];
      setDeletedExecMaterials(Array.from(new Set(initSuppressedMats)));

      // Load variants synchronously first so user edits aren't overwritten, then hydrate missing images by ID
      if (initialData.variants && initialData.variants.length > 0) {
        const initialNormalized = stripAutoExecMaterialVariants(
          ensureExecutiveTableStandardVariants(
            initialData.variants,
            catForVariants,
            targetId,
            initialData.suppressedStandardVariants
          ),
          catForVariants
        );
        setVariants(initialNormalized);

        const hydrateVariantImages = async () => {
          const cloudMedia = targetId ? await loadProductMediaFromFirestore(targetId) : null;
          const imgById: Record<string, string> = {};
          await Promise.all(
            initialNormalized.map(async (v: ProductVariant) => {
              if (!v.imageData && v.id) {
                const cloudVImg = cloudMedia?.variantImages?.[v.id];
                if (cloudVImg) {
                  imgById[v.id] = cloudVImg;
                  return;
                }
                const data = await getVariantFile(v.id);
                if (data) imgById[v.id] = data;
              }
            })
          );
          if (!cancelled && Object.keys(imgById).length > 0) {
            setVariants((prev) =>
              prev.map((v) => (!v.imageData && v.id && imgById[v.id] ? { ...v, imageData: imgById[v.id] } : v))
            );
          }
        };
        void hydrateVariantImages();
      } else {
        setVariants(
          stripAutoExecMaterialVariants(
            ensureExecutiveTableStandardVariants(
              [],
              catForVariants,
              targetId,
              initialData.suppressedStandardVariants
            ),
            catForVariants
          )
        );
      }

      // Load product images
      const thumbSrc = initialData.thumbnailData;
      const initialImgs: string[] = [];
      if (initialData.productImageData) initialImgs.push(initialData.productImageData);
      if (initialData.details?.productImageData) initialImgs.push(initialData.details.productImageData);
      if (Array.isArray(initialData.images)) initialImgs.push(...initialData.images);
      else if (Array.isArray(initialData.details?.images)) initialImgs.push(...initialData.details.images);

      const dedupedInitial = Array.from(new Set(initialImgs.filter(Boolean)));
      setProductImages(dedupedInitial);

      if (targetId) {
        Promise.all([
          getProductImages(targetId).catch(() => [] as string[]),
          getProductFile(targetId).catch(() => undefined),
          loadProductMediaFromFirestore(targetId).catch(() => ({ images: [], spin360Images: [], variantImages: {} } as any))
        ]).then(async ([idbImgs, idbPrimary, cloud]) => {
          if (cancelled || userEditedImagesRef.current) return;
          const cloudList = Array.from(
            new Set(
              [
                ...(cloud?.primaryImage ? [cloud.primaryImage] : []),
                ...(Array.isArray(cloud?.images) ? cloud.images : []),
              ].filter(Boolean)
            )
          );
          const idbGallery = Array.isArray(idbImgs) ? idbImgs.filter(Boolean) : [];
          const idbList = Array.from(
            new Set(
              (idbGallery.length > 0 ? idbGallery : (idbPrimary ? [idbPrimary] : [])).filter(Boolean)
            )
          );
          const nonThumbInitial = dedupedInitial.filter((img) => img && img !== thumbSrc);
          const pendingLocal = isProductPendingCloudSync(targetId);

          // Cloud stores re-compressed (1080px / Storage URL) copies while IndexedDB stores original (1600px) copies.
          // Pick one canonical source instead of merging both (which would duplicate every photo).
          let resolvedList: string[] = [];
          if (pendingLocal && idbList.length > 0) {
            resolvedList = idbList;
          } else if (cloudList.length > 0 && idbList.length > cloudList.length) {
            resolvedList = idbList;
          } else if (cloudList.length > 0) {
            resolvedList = cloudList;
          } else if (idbList.length > 0) {
            resolvedList = idbList;
          } else if (nonThumbInitial.length > 0) {
            resolvedList = nonThumbInitial;
          } else if (dedupedInitial.length > 0) {
            resolvedList = dedupedInitial;
          }

          if (resolvedList.length > 0) {
            const visualClean = await dedupeImagesVisual(resolvedList);
            if (!cancelled && !userEditedImagesRef.current) {
              setProductImages(visualClean.length > 0 ? visualClean : resolvedList);
            }
          } else if (thumbSrc) {
            setProductImages([thumbSrc]);
          }
        });
      }
    } else if (isOpen && !initialData) {
      setVariants([]);
      setSizeMaterialPrices({});
      setDeletedExecMaterials([]);
      setProductImages([]);
    }
    return () => {
      cancelled = true;
    };
  }, [isOpen, initialData, defaultCategory]);

  // Keep Executive Table sizes & colours manual (do not auto-populate standard sizes/colours).
  // If user switches AWAY from Executive Table (e.g. to Seating Series), strip any legacy auto-generated exec_* variants.
  useEffect(() => {
    if (!isOpen) return;
    if (isExecutiveTableCategory(formData.category)) {
      setVariants(prev => stripAutoExecMaterialVariants(prev, formData.category));
    } else {
      setVariants(prev => {
        const cleaned = prev.filter(v => !v?.id || !/^exec_(?:sz|col|mat|ret)_/i.test(v.id));
        return cleaned.length === prev.length ? prev : cleaned;
      });
    }
  }, [isOpen, formData.category]);
  
  // Category matching
  useEffect(() => {
    if (isOpen) {
      const catToMatch = initialData?.category || defaultCategory;
      if (catToMatch) {
        const foundMain = Object.entries(CATALOG_CATEGORIES).find(([main, subs]) => 
          isCategoryMatch(catToMatch, main) || subs.some(s => isCategoryMatch(catToMatch, s))
        );
        if (foundMain) {
          setSelectedMainCategory(foundMain[0]);
          setFormData(prev => ({ ...prev, category: foundMain[1].length === 0 ? foundMain[0] : catToMatch }));
        } else {
          setSelectedMainCategory('Workstation');
          setFormData(prev => ({ ...prev, category: catToMatch }));
        }
      } else {
        setSelectedMainCategory('Workstation');
        setFormData(prev => ({ ...prev, category: "Workstation's" }));
      }
    }
  }, [isOpen, initialData, defaultCategory]);

  // Form data sync
  useEffect(() => {
    if (isOpen && initialData) {
      const typedDesc = initialData.description || initialData.details?.details || initialData.details?.description || '';
      setFormData({
        productName: initialData.name || initialData.productName || '',
        specification: initialData.specification || '',
        price: initialData.price || '',
        totalUnitPrice: initialData.details?.totalUnitPrice || initialData.price || '',
        perUnitPrice: initialData.details?.perUnitPrice || '',
        measuringMetric: initialData.details?.measuringMetric || 'kg',
        category: initialData.category || defaultCategory || (mode === 'catalog' ? "Workstation's" : ''),
        vendorId: initialData.vendorId || '',
        details: typedDesc
      });
      const existingSpecs = initialData.specifications || initialData.details?.specifications || [];
      setSpecifications(
        Array.isArray(existingSpecs) && existingSpecs.length > 0
          ? existingSpecs.map((s: any) => ({ label: s.label || '', value: s.value || '' }))
          : [{ label: '', value: '' }]
      );
      setIsBestSeller(Boolean(initialData.isBestSeller !== undefined ? initialData.isBestSeller : initialData.details?.isBestSeller));
      setTableType(resolveProductTableType(initialData));
      setTableStyles(resolveProductTableStyles(initialData));
      setChairType(resolveProductChairType(initialData));
      setRtsSubCategory(resolveProductSubCategory(initialData));
      setIsCreatingRtsSubCat(false);
      setNewRtsSubCatInput('');
    } else if (isOpen) {
      setFormData({
        productName: '',
        specification: '',
        price: '',
        totalUnitPrice: '',
        perUnitPrice: '',
        measuringMetric: 'kg',
        category: defaultCategory || (mode === 'catalog' ? "Workstation's" : ''),
        vendorId: '',
        details: ''
      });
      setSpecifications([{ label: '', value: '' }]);
      setIsBestSeller(false);
      setTableType('');
      setTableStyles([]);
      setChairType('');
      setRtsSubCategory('');
      setIsCreatingRtsSubCat(false);
      setNewRtsSubCatInput('');
    }
  }, [isOpen, initialData, defaultCategory, mode]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setFormData(prev => ({
      ...prev,
      [e.target.name]: e.target.value
    }));
  };

  // Multiple image file handling (supports unlimited product photos without duplicates)
  const handleMultipleImageFiles = async (files: FileList | null, inputEl?: HTMLInputElement | null) => {
    if (!files || files.length === 0) return;
    try {
      const seenFiles = new Set<string>();
      const newImages: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const fileKey = `${file.name}_${file.size}_${file.lastModified}`;
        if (seenFiles.has(fileKey)) continue;
        seenFiles.add(fileKey);
        const dataUrl = await compressImageFile(file);
        if (dataUrl && !newImages.includes(dataUrl)) {
          newImages.push(dataUrl);
        }
      }
      if (newImages.length > 0) {
        const currentClean = productImagesRef.current.filter(
          (img): img is string => typeof img === 'string' && img.trim().length > 0
        );
        const dedupedCombined = await dedupeImagesVisual([...currentClean, ...newImages]);
        userEditedImagesRef.current = true;
        setProductImages(dedupedCombined);
      }
    } catch (err) {
      console.error("Error processing product images", err);
    } finally {
      if (inputEl) inputEl.value = '';
    }
  };

  const removeProductImage = (indexToRemove: number) => {
    userEditedImagesRef.current = true;
    setProductImages(prev => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const setPrimaryProductImage = (indexToPrimary: number) => {
    userEditedImagesRef.current = true;
    setProductImages(prev => {
      const selected = prev[indexToPrimary];
      const rest = prev.filter((_, idx) => idx !== indexToPrimary);
      return [selected, ...rest];
    });
  };


  // SITTING SERIES: Color Variant Management
  const handleAddSittingColorVariant = (presetColor?: { name: string, hex: string, priceOffset?: number }) => {
    const basePriceNum = parseFloat(formData.price || formData.totalUnitPrice || '8500') || 8500;
    const pName = formData.productName || 'Office Chair';
    
    const colorName = presetColor?.name || `Color Variant ${variants.length + 1}`;
    const colorHex = presetColor?.hex || '#1E293B';
    const variantPrice = Math.round(basePriceNum + (presetColor?.priceOffset || 0)).toString();

    const newVariant: ProductVariant = {
      id: `var_seat_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      variantType: 'color',
      name: `${pName} (${colorName})`,
      color: colorName,
      colorCode: colorHex,
      price: variantPrice,
      priceMode: 'total',
      imageData: undefined
    };

    setVariants(prev => [...prev, newVariant]);
  };

  // WORKSTATION: Size Variant Calculation & Presets
  const calculateDefaultVariantPrice = (basePrice: number | string, sizeStr: string): string => {
    const base = parseFloat(basePrice.toString().replace(/[^0-9.]/g, '')) || 14500;
    const m = sizeStr.match(/(\d+)\s*[xX*×]\s*(\d+)/);
    if (!m) return Math.round(base).toString();
    const w = parseInt(m[1], 10) || 1200;
    const d = parseInt(m[2], 10) || 600;
    const stdArea = 1200 * 600;
    const currentArea = w * d;
    const areaRatio = currentArea / stdArea;
    let seaterMultiplier = 1;
    if (sizeStr.includes('6-Seater')) seaterMultiplier = 4.8;
    else if (sizeStr.includes('4-Seater')) seaterMultiplier = 3.4;
    else if (sizeStr.includes('2-Seater') || w >= 2400) seaterMultiplier = 1.9;
    const scaled = Math.round((base * (0.4 + 0.6 * areaRatio) * (seaterMultiplier > 1 ? seaterMultiplier / areaRatio : 1)) / 100) * 100;
    return Math.max(8000, scaled).toString();
  };

  const handleAddVariantWithSize = (chosenSize?: string) => {
    const pName = formData.productName || 'Workstation';
    const basePrice = formData.price || formData.totalUnitPrice || '14500';
    const targetSize = chosenSize || WORKSTATION_SIZES[Math.min(variants.length, WORKSTATION_SIZES.length - 1)];
    const cleanSizeLabel = targetSize.split(' (')[0];
    const calculatedPrice = calculateDefaultVariantPrice(basePrice, targetSize);
    
    const newVar: ProductVariant = {
      id: `var_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: `${pName} (${cleanSizeLabel})`,
      size: targetSize,
      color: WORKSTATION_COLORS[variants.length % WORKSTATION_COLORS.length].name,
      colorCode: WORKSTATION_COLORS[variants.length % WORKSTATION_COLORS.length].hex,
      price: calculatedPrice
    };
    setVariants(prev => [...prev, newVar]);
  };

  const handleUpdateVariant = (id: string, updates: Partial<ProductVariant>) => {
    setVariants(prev => prev.map(v => {
      if (v.id === id) {
        return { ...v, ...updates };
      }
      return v;
    }));
  };

  const handleUpdateColorOrComboName = (variant: ProductVariant, nextVal: string, includeColorField = true) => {
    const patch: Partial<ProductVariant> = {
      name: nextVal,
      ...(includeColorField ? { color: nextVal } : {}),
    };
    if (isColorComboVariant(variant)) {
      const currentStops = getVariantComboColors(variant);
      const parts = nextVal.split('+').map((p) => p.trim());
      if (currentStops.length >= 2 && parts.length === currentStops.length && parts.every(Boolean)) {
        patch.comboColors = currentStops.map((st, idx) => ({ ...st, name: parts[idx] }));
      }
    }
    handleUpdateVariant(variant.id, patch);
  };

  const handleDeleteVariant = (id: string) => {
    setVariants(prev => prev.filter(v => v.id !== id));
  };

  const handleVariantImageChange = async (variantId: string, file: File) => {
    try {
      const dataUrl = await compressImageFile(file);
      if (!dataUrl) return;
      setVariants(prev => prev.map(v => v.id === variantId ? {
        ...v,
        imageName: file.name,
        imageData: dataUrl
      } : v));
    } catch (err) {
      console.error("Error compressing variant image", err);
    }
  };

  const handleRemoveVariantImage = (variantId: string) => {
    setVariants(prev => prev.map(v => v.id === variantId ? {
      ...v,
      imageName: undefined,
      imageData: undefined
    } : v));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!formData.productName || !formData.productName.trim()) {
      alert("Please enter a Product Name before saving.");
      return;
    }

    setIsProcessing(true);
    
    try {
      const selectedVendor = vendors.find(v => v.id === formData.vendorId);
      const hasSubCategories = (CATALOG_CATEGORIES[selectedMainCategory]?.length || 0) > 0;
      const finalCategory = customCategoryMode && customCategoryVal.trim() 
        ? customCategoryVal.trim() 
        : (!hasSubCategories
            ? selectedMainCategory
            : (formData.category || selectedMainCategory || (isSittingSeries ? "Seating Series" : "Workstations")));
      
      const validImages = productImages.filter(img => typeof img === 'string' && img.trim().length > 0);
      const primaryImage = validImages[0] || undefined;
      const typedDescription = formData.details.trim();
      const cleanSpecs = specifications
        .filter(s => s.label.trim() || s.value.trim())
        .map(s => ({ label: s.label.trim(), value: s.value.trim() }));
      const formattedSpecSummary = cleanSpecs
        .filter(s => s.label && s.value)
        .map(s => `${s.label}: ${s.value}`)
        .join(' | ');

      const suppressedStandardVariants = isExecutiveTableCategory(finalCategory)
        ? computeSuppressedExecutiveStandardVariants(
            variants,
            finalCategory,
            deletedExecMaterials.map((m) => `material:${m}`)
          )
        : undefined;

      const activeSizeVariants = variants.filter(
        v => v.variantType === 'size' || (v.size && !v.colorCode && !v.sideStorage && !v.electricOption)
      );
      const deletedMatUpperSet = new Set(
        deletedExecMaterials.map((m) => normalizeExecutiveMaterialKey(m)).filter(Boolean)
      );
      let filteredSizeMaterialPrices = sizeMaterialPrices;
      if (isExecutiveTableCategory(finalCategory) && sizeMaterialPrices) {
        const activeSizeKeys =
          activeSizeVariants.length > 0
            ? new Set(activeSizeVariants.map(v => normalizeExecutiveSizeKey(v.size || v.name)).filter(Boolean))
            : null;
        const pruned: ExecutiveTablePriceMatrix = {};
        for (const [sKey, matMap] of Object.entries(sizeMaterialPrices)) {
          if (activeSizeKeys && !activeSizeKeys.has(normalizeExecutiveSizeKey(sKey))) continue;
          const nextMatMap: Record<string, number> = {};
          for (const [mKey, val] of Object.entries(matMap || {})) {
            if (deletedMatUpperSet.has(normalizeExecutiveMaterialKey(mKey))) continue;
            nextMatMap[mKey] = val;
          }
          if (Object.keys(nextMatMap).length > 0) {
            pruned[sKey] = nextMatMap;
          }
        }
        filteredSizeMaterialPrices = pruned;
      }

      const isFinalConferenceTable = isConferenceTableCategory(finalCategory);
      const finalVariants = isExecutiveTableCategory(finalCategory)
        ? variants
        : isSittingSeries
        ? []
        : variants
            .filter(v => {
              if (v?.id && /^exec_(?:sz|col|mat|ret)_/i.test(v.id)) return false;
              if (isFinalConferenceTable && (v.variantType === 'side_storage' || Boolean(v.sideStorage))) return false;
              return true;
            })
            .map(v => {
              if (isFinalConferenceTable && v.returnStorageSize) {
                const { returnStorageSize: _omit, ...rest } = v;
                return rest;
              }
              return v;
            });
      const isFinalExecTable = isExecutiveTableCategory(finalCategory);
      const finalTableType = isFinalExecTable ? tableType : '';
      const finalTableStyles = isFinalExecTable ? tableStyles : [];
      const finalChairType = isSittingSeries ? chairType : '';
      const isFinalReadyToShip = isCategoryMatch(finalCategory, 'Ready to Ship');
      const finalRtsSubCategory = isFinalReadyToShip
        ? (isCreatingRtsSubCat && newRtsSubCatInput.trim()
            ? newRtsSubCatInput.trim().replace(/\s+/g, ' ')
            : rtsSubCategory.trim().replace(/\s+/g, ' '))
        : '';

      if (isFinalReadyToShip && finalRtsSubCategory) {
        await addReadyToShipSubcategory(finalRtsSubCategory);
      }

      if (onAddProduct) {
        const parsedManualPrice = parsePriceNumber(formData.price);
        const hasManualExecSizes = isExecutiveTableCategory(finalCategory) && activeSizeVariants.length > 0;
        const hasPricedExecMatrix = hasManualExecSizes && countPricedExecutiveCells(filteredSizeMaterialPrices) > 0;
        await onAddProduct({
          ...formData,
          name: formData.productName.trim(),
          productName: formData.productName.trim(),
          category: finalCategory,
          subCategory: finalRtsSubCategory,
          vendorName: selectedVendor?.name || '',
          ...(parsedManualPrice > 0 ? { salesRate: parsedManualPrice } : {}),
          productImageName: primaryImage ? `${formData.productName.toLowerCase().replace(/\s+/g, '_')}.jpg` : undefined,
          productImageData: primaryImage,
          images: validImages,
          description: typedDescription,
          specification: typedDescription || formattedSpecSummary,
          specifications: cleanSpecs,
          variants: finalVariants,
          ...(suppressedStandardVariants !== undefined ? { suppressedStandardVariants } : {}),
          hasVariants: finalVariants.length > 0,
          isBestSeller,
          tableType: finalTableType,
          tableStyles: finalTableStyles,
          chairType: finalChairType,
          ...(isExecutiveTableCategory(finalCategory)
            ? { sizeMaterialPrices: hasPricedExecMatrix ? filteredSizeMaterialPrices : {} }
            : {}),
          details: {
            details: typedDescription,
            description: typedDescription,
            specification: typedDescription || formattedSpecSummary,
            specifications: cleanSpecs,
            productName: formData.productName.trim(),
            category: finalCategory,
            subCategory: finalRtsSubCategory,
            price: formData.price,
            isBestSeller,
            tableType: finalTableType,
            tableStyles: finalTableStyles,
            chairType: finalChairType,
            totalUnitPrice: formData.totalUnitPrice,
            perUnitPrice: formData.perUnitPrice,
            measuringMetric: formData.measuringMetric,
            images: validImages
          }
        });
      }

      // Reset form on success
      setFormData({
        productName: '',
        specification: '',
        price: '',
        totalUnitPrice: '',
        perUnitPrice: '',
        measuringMetric: 'kg',
        category: '',
        vendorId: '',
        details: ''
      });
      setSpecifications([{ label: '', value: '' }]);
      setIsBestSeller(false);
      setTableType('');
      setTableStyles([]);
      setChairType('');
      setRtsSubCategory('');
      setIsCreatingRtsSubCat(false);
      setNewRtsSubCatInput('');
      setProductImages([]);
      setVariants([]);
      setDeletedExecMaterials([]);
      setCustomCategoryMode(false);
      setCustomCategoryVal('');
      
      stopCamera();
      onClose();
    } catch (error: any) {
      console.error("Error saving product:", error);
      alert(`❌ Failed to save product: ${error?.message || 'An unexpected error occurred. Please check your network connection and try again.'}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const seatingPresets = [
    {
      label: 'Armrest Types',
      title: 'Armrest Options',
      options: [
        { name: '3D Adjustable Armrests', price: '800', priceMode: 'addon' as const },
        { name: '2D Height Adjustable Armrests', price: '400', priceMode: 'addon' as const },
        { name: 'Fixed Ergonomic Armrests', price: '0', priceMode: 'addon' as const }
      ]
    },
    {
      label: 'Lumbar & Headrest',
      title: 'Support Options',
      options: [
        { name: '2D Adjustable Lumbar + Headrest', price: '1200', priceMode: 'addon' as const },
        { name: 'Standard Lumbar Support', price: '0', priceMode: 'addon' as const }
      ]
    },
    {
      label: 'Chair Base',
      title: 'Base & Castors',
      options: [
        { name: 'Heavy Duty Chrome Steel Base', price: '1500', priceMode: 'addon' as const },
        { name: 'High Tensile Nylon Base', price: '0', priceMode: 'addon' as const }
      ]
    }
  ];

  const tablePresets = [
    {
      label: 'Leg Finishes',
      title: 'Leg Finish',
      options: [
        { name: 'Black Powder Coated Metal', price: '0', priceMode: 'addon' as const },
        { name: 'White Powder Coated Metal', price: '0', priceMode: 'addon' as const },
        { name: 'Chrome Stainless Steel Base', price: '1200', priceMode: 'addon' as const }
      ]
    },
    {
      label: 'Board Materials',
      title: 'Table Top Material',
      options: [
        { name: '18mm Action TESA HDHMR', price: '0', priceMode: 'addon' as const },
        { name: '25mm Pre-Laminated Board', price: '1500', priceMode: 'addon' as const }
      ]
    }
  ];

  const generalPresets = [
    {
      label: 'Storage Options',
      title: 'Side Storage Options',
      options: [
        { name: 'Left Hand Side Storage (LHS)', price: '2500', priceMode: 'addon' as const },
        { name: 'Right Hand Side Storage (RHS)', price: '2500', priceMode: 'addon' as const },
        { name: 'Both Sides Storage (LHS + RHS)', price: '4800', priceMode: 'addon' as const },
        { name: 'Without Side Storage', price: '0', priceMode: 'addon' as const }
      ]
    },
    {
      label: 'Wood Shades',
      title: 'Table Top Finish',
      options: [
        { name: 'Classic Walnut', price: '0', colorCode: '#4E342E', priceMode: 'addon' as const },
        { name: 'Natural Teak', price: '0', colorCode: '#8D6E63', priceMode: 'addon' as const },
        { name: 'Frosty White', price: '0', colorCode: '#F8FAFC', priceMode: 'addon' as const },
        { name: 'Gothic Grey', price: '0', colorCode: '#78909C', priceMode: 'addon' as const }
      ]
    },
    {
      label: 'Power Outlets',
      title: 'Electric & Power Socket',
      options: [
        { name: 'Dual Pop-up Power Box', price: '1800', priceMode: 'addon' as const },
        { name: 'Wire Pass-Through Grommet', price: '350', priceMode: 'addon' as const },
        { name: 'Under-Desk Wire Tray', price: '650', priceMode: 'addon' as const }
      ]
    }
  ];

  const renderCustomVariantBuilder = (extraPresets?: { label: string; title: string; options: { name: string; price?: string; colorCode?: string; priceMode?: 'total' | 'addon' }[] }[]) => {
    const isExecTable = isExecutiveTableCategory(formData.category);
    const customGroups: Record<string, ProductVariant[]> = {};
    variants.forEach(v => {
      if (v.variantType === 'custom' || (v.groupName && v.variantType !== 'color' && v.variantType !== 'size' && v.variantType !== 'side_storage' && v.variantType !== 'electric')) {
        const gName = v.groupName?.trim() || 'Custom Option Group';
        if (isExecTable && /^material$/i.test(gName)) return;
        if (!customGroups[gName]) customGroups[gName] = [];
        customGroups[gName].push(v);
      }
    });

    const groupEntries = Object.entries(customGroups);
    const baseProductPriceNum = parsePriceNumber(formData.price || formData.totalUnitPrice);

    return (
      <div className="mt-6 bg-slate-50 border border-slate-200 p-4.5 rounded-2xl space-y-4 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/80 pb-3">
          <div>
            <h5 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-600" />
              Custom Variant Categories & Sub-Options Builder
            </h5>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Create custom variant groups (e.g. &quot;Base&quot;, &quot;Armrest Type&quot;, &quot;Table Top Finish&quot;) and choose whether each option sets the <strong>Total Price</strong> or adds an <strong>+ Add-on</strong>.
            </p>
          </div>

          {/* Quick Preset Group Adders */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] font-bold text-slate-400 uppercase">Presets:</span>
            {extraPresets?.map(p => (
              <button
                key={p.label}
                type="button"
                onClick={() => handleAddCustomVariantGroup(p.title, p.options)}
                className="px-2 py-1 bg-white hover:bg-indigo-50 hover:border-indigo-300 border border-slate-200 rounded-md text-[10px] font-semibold text-slate-700 transition-colors cursor-pointer"
              >
                + {p.label}
              </button>
            ))}
            {!isExecTable && (
              <button
                type="button"
                onClick={() => handleAddCustomVariantGroup('Material', [
                  { name: 'PLPB', price: '0', priceMode: 'addon' },
                  { name: 'MDF', price: '0', priceMode: 'addon' },
                  { name: 'HDHMR', price: '0', priceMode: 'addon' },
                  { name: 'PLY LAMINATE', price: '0', priceMode: 'addon' },
                  { name: 'PVC', price: '0', priceMode: 'addon' }
                ])}
                className="px-2 py-1 bg-white hover:bg-indigo-50 hover:border-indigo-300 border border-slate-200 rounded-md text-[10px] font-semibold text-slate-700 transition-colors cursor-pointer"
              >
                + Material
              </button>
            )}
            <button
              type="button"
              onClick={() => handleAddCustomVariantGroup('Side Storage Options', [
                { name: 'Left Hand Side Storage (LHS)', price: '2500', priceMode: 'addon' },
                { name: 'Right Hand Side Storage (RHS)', price: '2500', priceMode: 'addon' },
                { name: 'Both Sides Storage (LHS + RHS)', price: '4800', priceMode: 'addon' },
                { name: 'Without Side Storage', price: '0', priceMode: 'addon' }
              ])}
              className="px-2 py-1 bg-white hover:bg-indigo-50 hover:border-indigo-300 border border-slate-200 rounded-md text-[10px] font-semibold text-slate-700 transition-colors cursor-pointer"
            >
              + Storage Options
            </button>
            <button
              type="button"
              onClick={() => handleAddCustomVariantGroup('Table Top Finish', [
                { name: 'Classic Walnut', price: '0', colorCode: '#4E342E', priceMode: 'addon' },
                { name: 'Natural Teak', price: '0', colorCode: '#8D6E63', priceMode: 'addon' },
                { name: 'Frosty White', price: '0', colorCode: '#F8FAFC', priceMode: 'addon' },
                { name: 'Gothic Grey', price: '0', colorCode: '#78909C', priceMode: 'addon' }
              ])}
              className="px-2 py-1 bg-white hover:bg-indigo-50 hover:border-indigo-300 border border-slate-200 rounded-md text-[10px] font-semibold text-slate-700 transition-colors cursor-pointer"
            >
              + Wood Shades
            </button>
            <button
              type="button"
              onClick={() => {
                handleAddColorComboVariant(POPULAR_COLOR_COMBOS[0].stops, {
                  target: 'custom',
                  groupName: 'Colour Combo',
                  priceMode: 'addon',
                  price: '0',
                });
                handleAddColorComboVariant(POPULAR_COLOR_COMBOS[1].stops, {
                  target: 'custom',
                  groupName: 'Colour Combo',
                  priceMode: 'addon',
                  price: '0',
                });
              }}
              className="px-2 py-1 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-md text-[10px] font-bold text-amber-800 transition-colors cursor-pointer flex items-center gap-1"
            >
              <span
                className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                style={{ background: 'linear-gradient(135deg, #4E342E 50%, #F8FAFC 50%)' }}
              />
              + Colour Combo
            </button>
          </div>
        </div>

        {/* Input to create a new Custom Variant Category / Group */}
        <div className="p-3 bg-white rounded-xl border border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shadow-2xs">
          <div className="flex-1">
            <label className="block text-[10px] font-extrabold text-slate-500 uppercase mb-1">New Variant Category Title</label>
            <input 
              type="text"
              value={customGroupName}
              onChange={(e) => setCustomGroupName(e.target.value)}
              placeholder="e.g. Leg Finish, Storage Position, Upholstery Fabric, Armrest Style..."
              className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-800 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => handleAddCustomVariantGroup()}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-2xs transition-colors cursor-pointer flex items-center justify-center gap-1.5 shrink-0 self-end sm:self-auto h-[38px] mt-auto"
          >
            <Plus className="w-4 h-4" />
            <span>+ Create Variant Category</span>
          </button>
        </div>

        {/* Grouped Custom Variants Cards */}
        {groupEntries.length === 0 ? (
          <div className="p-4 border border-dashed border-slate-200 rounded-xl bg-white/60 text-center">
            <p className="text-xs text-slate-500 font-medium">No custom variant categories added yet. Type a category title above or click a preset shortcut.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {groupEntries.map(([gName, subOptions]) => (
              <div key={gName} className="bg-white rounded-xl border border-indigo-200 shadow-2xs overflow-hidden">
                {/* Group Header */}
                <div className="bg-gradient-to-r from-indigo-50 to-slate-50 px-4 py-2.5 border-b border-indigo-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-indigo-600 shrink-0" />
                    <span className="text-[10px] font-black text-indigo-900 uppercase tracking-wider shrink-0">Category:</span>
                    <input
                      type="text"
                      value={gName}
                      onChange={(e) => handleRenameGroup(gName, e.target.value)}
                      placeholder="Group Title"
                      className="text-xs font-bold text-slate-900 bg-white/80 px-2 py-1 border border-indigo-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 max-w-xs"
                    />
                    <span className="text-[10px] font-bold bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-md shrink-0">
                      {subOptions.length} sub-option(s)
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        handleAddColorComboVariant(POPULAR_COLOR_COMBOS[0].stops, {
                          target: 'custom',
                          groupName: gName,
                          priceMode: 'addon',
                          price: '0',
                        })
                      }
                      className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                    >
                      <Palette className="w-3 h-3" />
                      <span>+ Add Colour Combo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddSingleSubOption(gName)}
                      className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                    >
                      <Plus className="w-3 h-3" />
                      <span>+ Add Sub-Option</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteGroup(gName)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                      title={`Delete category "${gName}"`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Sub Options Table / List */}
                <div className="p-3 divide-y divide-slate-100 space-y-2.5">
                  {subOptions.map((v, subIndex) => (
                    <div key={v.id} className="pt-2.5 first:pt-0">
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                        {/* Optional Swatch + Sub-Option Name */}
                        <div className="flex-1 min-w-[140px]">
                          <label className="block text-[10px] font-extrabold text-slate-500 uppercase mb-1">
                            {isColorComboVariant(v) ? `Colour Combo ${subIndex + 1}` : `Sub-Option ${subIndex + 1} Name`}
                          </label>
                          <div className="flex items-center gap-2">
                            {(isColorComboVariant(v) || v.colorCode || /colou?r|finish|shade|combo/i.test(gName)) && (
                              isColorComboVariant(v) ? (
                                <span
                                  className="w-7 h-7 rounded-full border border-slate-300 shrink-0 shadow-2xs"
                                  style={getVariantSwatchStyle(v)}
                                  title={v.name}
                                />
                              ) : (
                                <input
                                  type="color"
                                  value={v.colorCode || '#4E342E'}
                                  onChange={(e) => handleUpdateVariant(v.id, { colorCode: e.target.value })}
                                  className="w-7 h-7 rounded-lg border border-slate-300 p-0.5 cursor-pointer shrink-0"
                                  title="Pick color swatch"
                                />
                              )
                            )}
                            <input 
                              type="text"
                              value={v.name || ''}
                              onChange={(e) => handleUpdateColorOrComboName(v, e.target.value, Boolean(isColorComboVariant(v) || v.colorCode))}
                              placeholder={isColorComboVariant(v) ? 'e.g. Classic Walnut + Frosty White' : 'e.g. Sub-Option Name'}
                              className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                            />
                            {!isColorComboVariant(v) && (
                              <button
                                type="button"
                                onClick={() => handleConvertVariantToCombo(v.id)}
                                className="px-2 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[10px] font-bold whitespace-nowrap cursor-pointer shrink-0"
                                title="Turn into a multi-colour combo"
                              >
                                + Combo
                              </button>
                            )}
                          </div>
                        </div>

                      {/* Price (₹) with Total vs +Add-on toggle */}
                      <div className="sm:w-44 relative">
                        {(() => {
                          const activeMode = resolveVariantPriceMode(v, baseProductPriceNum);
                          return (
                            <>
                              <div className="flex items-center justify-between gap-1 mb-1">
                                <label className="text-[10px] font-extrabold text-slate-500 uppercase">
                                  {activeMode === 'total' ? 'Total Price (₹)' : '+ Add-on (₹)'}
                                </label>
                                <div className="inline-flex rounded border border-slate-200 bg-slate-100 p-0.5 text-[9px] font-bold">
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateVariant(v.id, { priceMode: 'total' })}
                                    className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                                      activeMode === 'total'
                                        ? 'bg-slate-900 text-white'
                                        : 'text-slate-600 hover:text-slate-900'
                                    }`}
                                    title="This price IS the complete product selling price for this option"
                                  >
                                    Total
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleUpdateVariant(v.id, { priceMode: 'addon' })}
                                    className={`px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                                      activeMode === 'addon'
                                        ? 'bg-slate-900 text-white'
                                        : 'text-slate-600 hover:text-slate-900'
                                    }`}
                                    title="Add this amount on top of the base product price"
                                  >
                                    +Add
                                  </button>
                                </div>
                              </div>
                              <div className="relative">
                                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                                  {activeMode === 'addon' ? '+₹' : '₹'}
                                </span>
                                <input 
                                  type="number" 
                                  value={v.price || ''} 
                                  onChange={(e) => handleUpdateVariant(v.id, { price: e.target.value, priceMode: activeMode })} 
                                  placeholder={activeMode === 'total' ? '8500' : '0'} 
                                  className="w-full pl-7 pr-2 py-1.5 border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                                />
                              </div>
                            </>
                          );
                        })()}
                      </div>

                      {/* Sub-Option Photo */}
                      <div className="sm:w-48">
                        <label className="block text-[10px] font-extrabold text-slate-500 uppercase mb-1">Sub-Option Photo</label>
                        <input 
                          type="file" 
                          id={`sub-opt-file-${v.id}`} 
                          className="hidden" 
                          accept="image/*"
                          onChange={(e) => e.target.files?.[0] && handleVariantImageChange(v.id, e.target.files[0])}
                        />
                        {v.imageData ? (
                          <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 p-1 rounded-lg">
                            <img src={v.imageData} alt="Custom option" className="w-6 h-6 object-cover rounded bg-white shrink-0 border border-slate-200" />
                            <span className="text-[10px] font-bold text-emerald-800 flex-1 truncate">Photo Uploaded</span>
                            <button type="button" onClick={() => handleRemoveVariantImage(v.id)} className="text-[10px] text-rose-600 font-bold hover:underline cursor-pointer">Remove</button>
                          </div>
                        ) : (
                          <button 
                            type="button" 
                            onClick={() => document.getElementById(`sub-opt-file-${v.id}`)?.click()} 
                            className="w-full py-1.5 border border-dashed border-slate-300 hover:border-indigo-500 rounded-lg text-xs font-semibold text-slate-600 hover:text-indigo-600 flex items-center justify-center gap-1.5 bg-slate-50 cursor-pointer"
                          >
                            <Upload className="w-3 h-3 text-slate-400" /> Upload Image
                          </button>
                        )}
                      </div>

                      {/* Delete Sub-Option */}
                      <div className="flex items-center justify-end pt-1 sm:pt-4">
                        <button 
                          type="button" 
                          onClick={() => handleDeleteVariant(v.id)} 
                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer" 
                          title="Delete sub-option"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      </div>
                      {isColorComboVariant(v) && renderComboStopsStrip(v)}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-0 md:p-4 sm:p-6">

          <motion.div 
            initial={{ opacity: 0 }} 
            animate={{ opacity: 1 }} 
            exit={{ opacity: 0 }} 
            onClick={onClose}
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
          />
          <motion.div 
            initial={{ opacity: 0, scale: 0.95, y: 20 }} 
            animate={{ opacity: 1, scale: 1, y: 0 }} 
            exit={{ opacity: 0, scale: 0.95, y: 20 }} 
            className="relative bg-white rounded-none md:rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[92vh]"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/70">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shadow-2xs">
                  <ShoppingBag className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-bold text-slate-800 text-lg">
                      {projectContextName
                        ? (initialData ? 'Edit Custom Product' : 'Add Custom Product')
                        : (initialData ? 'Edit Product' : (mode === 'catalog' ? 'Add Catalog Product' : 'Add Quotation Product'))}
                    </h3>
                    {projectContextName && (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-100 text-purple-700 border border-purple-200">
                        Project: {projectContextName}
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-medium text-slate-500">
                    {projectContextName
                      ? 'Full product specifications, multi-angle photos, pricing and variants for this customized project'
                      : isSittingSeries 
                        ? 'Office Studio Seating Series — name, category, price, specifications & angle photos'
                        : 'Create or update product specifications, images and variants'}
                  </p>
                </div>
              </div>
              <button 
                onClick={onClose}
                className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto custom-scrollbar flex-1">
              <form id="new-product-form" onSubmit={handleSubmit} className="space-y-6">
                
                {/* 1. Basic Product Information */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5 md:col-span-2">
                    <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Product Name <span className="text-rose-500">*</span>
                    </label>
                    <input 
                      type="text" 
                      name="productName"
                      value={formData.productName}
                      onChange={handleChange}
                      className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent text-sm font-semibold text-slate-800"
                      placeholder={isSittingSeries ? 'e.g. Ergonomic Mesh High-Back Executive Chair' : 'e.g. 4-Seater Linear Workstation'}
                      required
                    />
                  </div>

                  {/* Category Selector */}
                  {customCategoryMode ? (
                    <div className="space-y-1.5 md:col-span-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">Custom Category</label>
                        <button
                          type="button"
                          onClick={() => setCustomCategoryMode(false)}
                          className="text-xs text-indigo-600 hover:underline font-semibold"
                        >
                          Choose from catalog list
                        </button>
                      </div>
                      <input
                        type="text"
                        value={customCategoryVal}
                        onChange={(e) => {
                          setCustomCategoryVal(e.target.value);
                          setFormData(prev => ({ ...prev, category: e.target.value }));
                        }}
                        placeholder="e.g. Workstations, Sitting Series, Executive Pods"
                        className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                        required
                      />
                    </div>
                  ) : (
                    <>
                      <div className={`space-y-1.5 ${(CATALOG_CATEGORIES[selectedMainCategory]?.length || 0) > 0 || isCategoryMatch(selectedMainCategory, 'Ready to Ship') ? 'md:col-span-1' : 'md:col-span-2'}`}>
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">Main Category</label>
                          <button
                            type="button"
                            onClick={() => setCustomCategoryMode(true)}
                            className="text-[11px] text-indigo-600 hover:underline font-semibold"
                          >
                            + Custom
                          </button>
                        </div>
                        <select 
                          value={selectedMainCategory}
                          onChange={(e) => {
                            const main = e.target.value;
                            setSelectedMainCategory(main);
                            const subs = CATALOG_CATEGORIES[main] || [];
                            if (subs.length === 0) {
                              setFormData(prev => ({ ...prev, category: main }));
                            } else {
                              setFormData(prev => ({ ...prev, category: subs[0] }));
                            }
                          }}
                          className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm bg-white font-medium"
                          required
                        >
                          {Object.keys(CATALOG_CATEGORIES).map(cat => (
                            <option key={cat} value={cat}>{cat}</option>
                          ))}
                        </select>
                      </div>

                      {isCategoryMatch(selectedMainCategory, 'Ready to Ship') && (
                        <div className="space-y-1.5 md:col-span-1">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                              Subcategory (Filter Only)
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                setIsCreatingRtsSubCat((prev) => !prev);
                                setNewRtsSubCatInput('');
                              }}
                              className="text-[11px] text-indigo-600 hover:underline font-semibold cursor-pointer"
                            >
                              {isCreatingRtsSubCat ? 'Select Saved' : '+ Create Category'}
                            </button>
                          </div>

                          {isCreatingRtsSubCat ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={newRtsSubCatInput}
                                onChange={(e) => setNewRtsSubCatInput(e.target.value)}
                                onKeyDown={async (e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    const trimmed = newRtsSubCatInput.trim().replace(/\s+/g, ' ');
                                    if (!trimmed) return;
                                    await addReadyToShipSubcategory(trimmed);
                                    setRtsSubCategory(trimmed);
                                    setNewRtsSubCatInput('');
                                    setIsCreatingRtsSubCat(false);
                                  }
                                }}
                                placeholder="e.g. Beds, Office Chairs, Sofas"
                                className="flex-1 min-w-0 px-3 py-2.5 border border-indigo-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm bg-white"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  const trimmed = newRtsSubCatInput.trim().replace(/\s+/g, ' ');
                                  if (!trimmed) return;
                                  await addReadyToShipSubcategory(trimmed);
                                  setRtsSubCategory(trimmed);
                                  setNewRtsSubCatInput('');
                                  setIsCreatingRtsSubCat(false);
                                }}
                                disabled={!newRtsSubCatInput.trim()}
                                className="px-3 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl cursor-pointer shrink-0"
                              >
                                Save
                              </button>
                            </div>
                          ) : (
                            <select
                              value={rtsSubCategory}
                              onChange={(e) => setRtsSubCategory(e.target.value)}
                              className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm bg-white font-medium"
                            >
                              <option value="">None (No Subcategory)</option>
                              {Array.from(
                                new Set(
                                  [...rtsSubCategories, rtsSubCategory]
                                    .map((s) => s.trim())
                                    .filter(Boolean)
                                )
                              ).map((sub) => (
                                <option key={sub} value={sub}>
                                  {sub}
                                </option>
                              ))}
                            </select>
                          )}

                          {rtsSubCategories.length > 0 && !isCreatingRtsSubCat && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {rtsSubCategories.slice(0, 12).map((sub) => {
                                const active = rtsSubCategory.toLowerCase() === sub.toLowerCase();
                                return (
                                  <span
                                    key={sub}
                                    className={`inline-flex items-center gap-1 rounded-md text-[11px] font-semibold border transition-colors ${
                                      active
                                        ? 'bg-indigo-600 text-white border-indigo-600'
                                        : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300 hover:text-indigo-700'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => setRtsSubCategory(active ? '' : sub)}
                                      className="pl-2 pr-1 py-0.5 cursor-pointer"
                                    >
                                      {sub}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={async (e) => {
                                        e.stopPropagation();
                                        await removeReadyToShipSubcategory(sub);
                                        if (active) setRtsSubCategory('');
                                      }}
                                      title={`Delete "${sub}" subcategory`}
                                      aria-label={`Delete ${sub} subcategory`}
                                      className={`pr-1.5 py-0.5 cursor-pointer ${
                                        active ? 'text-indigo-200 hover:text-white' : 'text-slate-400 hover:text-rose-600'
                                      }`}
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {(CATALOG_CATEGORIES[selectedMainCategory]?.length || 0) > 0 && (
                        <div className="space-y-1.5 md:col-span-1">
                          <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">Sub Category / Type</label>
                          <select 
                            name="category"
                            value={formData.category}
                            onChange={handleChange}
                            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm bg-white font-medium"
                            required
                          >
                            {CATALOG_CATEGORIES[selectedMainCategory].map(sub => (
                              <option key={sub} value={sub}>{sub}</option>
                            ))}
                          </select>
                        </div>
                      )}
                    </>
                  )}

                  {/* Base Price */}
                  <div className="space-y-1.5 md:col-span-2">
                    <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Base / Starting Price (₹)
                    </label>
                    <div className="relative">
                      <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">₹</span>
                      <input 
                        type="number" 
                        name="price"
                        value={formData.price}
                        onChange={handleChange}
                        className="w-full pl-8 pr-3.5 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm font-bold text-slate-900"
                        placeholder={isSittingSeries ? '8500' : '15000'}
                      />
                    </div>
                  </div>

                  {/* Best Seller Toggle & Category-Specific Type Selector */}
                  <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className={`space-y-1.5 ${!isSittingSeries && !isExecutiveTableCategory(formData.category) ? 'md:col-span-2' : ''}`}>
                      <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                        Best Seller Highlight
                      </label>
                      <button
                        type="button"
                        onClick={() => setIsBestSeller(prev => !prev)}
                        className={`w-full px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between transition-colors cursor-pointer ${
                          isBestSeller
                            ? 'bg-amber-50 border-amber-400 text-amber-900'
                            : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-2 text-sm font-semibold">
                          <Star className={`w-4 h-4 ${isBestSeller ? 'text-amber-500 fill-amber-500' : 'text-slate-400'}`} />
                          {isBestSeller ? 'Marked as Best Seller' : 'Mark as Best Seller'}
                        </span>
                        <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                          isBestSeller ? 'bg-amber-500 text-white' : 'bg-slate-100 text-slate-500'
                        }`}>
                          {isBestSeller ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    </div>

                    {isSittingSeries ? (
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                          Chair Type (Seating Series)
                        </label>
                        <select
                          value={chairType}
                          onChange={(e) => setChairType(e.target.value as ChairFilterType)}
                          className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm bg-white font-medium text-slate-800"
                        >
                          <option value="">Standard / Not Specified</option>
                          {CHAIR_TYPE_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          {CHAIR_TYPE_OPTIONS.map((opt) => {
                            const active = chairType === opt;
                            return (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => setChairType(active ? '' : opt)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-indigo-600 text-white border-indigo-600'
                                    : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300 hover:text-indigo-700'
                                }`}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : isExecutiveTableCategory(formData.category) ? (
                      <>
                        <div className="space-y-1.5">
                          <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                            Table Type (MD / Manager Filter)
                          </label>
                          <select
                            value={tableType}
                            onChange={(e) => setTableType(e.target.value as TableFilterType)}
                            className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm bg-white font-medium text-slate-800"
                          >
                            <option value="">Standard / Not Specified</option>
                            <option value="MD Table">MD Table</option>
                            <option value="Manager Table">Manager Table</option>
                          </select>
                        </div>

                        <div className="space-y-1.5 md:col-span-2">
                          <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                            Table Style Filter (Either L-Shape or Simple + Optional Metal Base)
                          </label>
                          <div className="flex items-center gap-2.5 flex-wrap">
                            {TABLE_STYLE_OPTIONS.map((styleOpt) => {
                              const checked = tableStyles.includes(styleOpt);
                              return (
                                <label
                                  key={styleOpt}
                                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                                    checked
                                      ? 'bg-indigo-50 border-indigo-400 text-indigo-800'
                                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      setTableStyles((prev) => toggleExclusiveTableStyle(prev, styleOpt))
                                    }
                                    className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                                  />
                                  <span>{styleOpt}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      </>
                    ) : null}
                  </div>

                  {/* 2. PRODUCT SPECIFICATIONS (Field first, then Spec Value) */}
                  <div className="space-y-3 md:col-span-2 bg-slate-50/70 border border-slate-200 rounded-xl p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <label className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                          Product Specifications
                        </label>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Enter the field first (e.g. Base), then enter its specification (e.g. Nylon). Shown cleanly on the storefront page.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSpecifications(prev => [...prev, { label: '', value: '' }])}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-black text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Field</span>
                      </button>
                    </div>

                    {/* Quick Field Chips */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-medium text-slate-500 mr-1">Quick add:</span>
                      {['Base', 'Net Quantity', 'Material', 'Backrest', 'Armrest', 'Mechanism', 'Wheel / Castor', 'Dimensions', 'Warranty'].map((presetLabel) => (
                        <button
                          key={presetLabel}
                          type="button"
                          onClick={() => {
                            setSpecifications(prev => {
                              const alreadyExists = prev.some(s => s.label.trim().toLowerCase() === presetLabel.toLowerCase());
                              if (alreadyExists) return prev;
                              const emptyIdx = prev.findIndex(s => !s.label.trim() && !s.value.trim());
                              if (emptyIdx !== -1) {
                                const updated = [...prev];
                                updated[emptyIdx] = { label: presetLabel, value: '' };
                                return updated;
                              }
                              return [...prev, { label: presetLabel, value: '' }];
                            });
                          }}
                          className="px-2 py-1 text-[11px] font-medium bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-md transition-colors cursor-pointer"
                        >
                          + {presetLabel}
                        </button>
                      ))}
                    </div>

                    {/* Specification Key -> Value Rows */}
                    <div className="space-y-2">
                      <div className="grid grid-cols-12 gap-2 text-[11px] font-semibold text-slate-500 px-1">
                        <div className="col-span-5">Field Name</div>
                        <div className="col-span-6">Specification Value</div>
                        <div className="col-span-1"></div>
                      </div>
                      {specifications.map((spec, sIdx) => (
                        <div key={sIdx} className="grid grid-cols-12 gap-2 items-center">
                          <div className="col-span-5">
                            <input
                              type="text"
                              value={spec.label}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSpecifications(prev => prev.map((item, idx) => idx === sIdx ? { ...item, label: val } : item));
                              }}
                              placeholder="e.g. Base"
                              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs sm:text-sm font-medium text-slate-800"
                            />
                          </div>
                          <div className="col-span-6">
                            <input
                              type="text"
                              value={spec.value}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSpecifications(prev => prev.map((item, idx) => idx === sIdx ? { ...item, value: val } : item));
                              }}
                              placeholder="e.g. Nylon"
                              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs sm:text-sm font-semibold text-slate-900"
                            />
                          </div>
                          <div className="col-span-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() => {
                                setSpecifications(prev =>
                                  prev.length <= 1 ? [{ label: '', value: '' }] : prev.filter((_, idx) => idx !== sIdx)
                                );
                              }}
                              title="Remove specification row"
                              className="p-2 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Optional 1-line Subtitle under title */}
                    <div className="pt-2 border-t border-slate-200/80">
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Short Highlight Line (Optional)
                      </label>
                      <input
                        type="text"
                        name="details"
                        value={formData.details}
                        onChange={handleChange}
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-xs sm:text-sm text-slate-800"
                        placeholder="Optional 1-line highlight shown right under product name (leave blank if only showing specifications)"
                      />
                    </div>
                  </div>
                </div>

                {/* 3. PRODUCT IMAGES SECTION (Studio Angles + Unlimited Gallery Photos) */}
                <div className="border-t border-slate-200 pt-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                        <Camera className="w-4 h-4 text-indigo-600" />
                        <span>Product Angles &amp; Gallery Photos</span>
                        {productImages.filter(Boolean).length > 0 && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                            {productImages.filter(Boolean).length} Photos
                          </span>
                        )}
                      </h4>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Upload the 5 studio angles plus any additional lifestyle or detail photos. All uploaded photos appear in the product page gallery.
                      </p>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {/* Take Photo / Open Camera Button */}
                      <button
                        type="button"
                        onClick={() => isCameraActive ? stopCamera() : startCamera()}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer shadow-2xs ${
                          isCameraActive 
                            ? 'bg-rose-100 text-rose-700 hover:bg-rose-200 border border-rose-200' 
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200'
                        }`}
                      >
                        <Camera className="w-3.5 h-3.5 text-indigo-600" />
                        <span>{isCameraActive ? 'Close Camera' : 'Snap Live Photo'}</span>
                      </button>

                      {/* Upload Multiple Images Button */}
                      <button
                        type="button"
                        onClick={() => imageInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload Multiple Photos</span>
                      </button>

                      {/* Hidden single-slot replacement input (supports both 0..4 slots and extra 5+ photos) */}
                      <input
                        type="file"
                        ref={specificSlotInputRef}
                        className="hidden"
                        accept="image/*"
                        onChange={async (e) => {
                          const inputEl = e.target;
                          if (inputEl.files && inputEl.files[0]) {
                            const dataUrl = await compressImageFile(inputEl.files[0]);
                            if (dataUrl) {
                              const idx = targetSlotRef.current;
                              userEditedImagesRef.current = true;
                              setProductImages(prev => {
                                const copy = [...prev];
                                copy[idx] = dataUrl;
                                return copy;
                              });
                            }
                          }
                          inputEl.value = '';
                        }}
                      />

                      {/* Hidden multi-file input */}
                      <input 
                        type="file" 
                        ref={imageInputRef} 
                        className="hidden" 
                        multiple
                        accept="image/*"
                        onChange={(e) => handleMultipleImageFiles(e.target.files, e.target)}
                      />

                      {/* Hidden native camera capture input fallback */}
                      <input
                        type="file"
                        ref={cameraInputRef}
                        className="hidden"
                        accept="image/*"
                        capture="environment"
                        onChange={(e) => handleMultipleImageFiles(e.target.files, e.target)}
                      />
                    </div>
                  </div>

                  {/* Live Camera Viewport */}
                  <AnimatePresence>
                    {isCameraActive && (
                      <motion.div 
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        className="mb-4 bg-slate-900 rounded-2xl p-4 overflow-hidden border border-slate-800"
                      >
                        <div className="relative aspect-video max-h-72 mx-auto bg-black rounded-xl overflow-hidden flex items-center justify-center">
                          <video 
                            ref={videoRef} 
                            autoPlay 
                            playsInline 
                            muted
                            className="w-full h-full object-cover"
                          />

                          {cameraLoading && (
                            <div className="absolute inset-0 bg-slate-900/80 flex flex-col items-center justify-center text-white">
                              <Loader2 className="w-7 h-7 animate-spin text-indigo-400 mb-2" />
                              <span className="text-xs font-semibold">Starting camera...</span>
                            </div>
                          )}

                          {cameraError && (
                            <div className="absolute inset-0 bg-slate-900/90 p-4 flex flex-col items-center justify-center text-center text-white">
                              <p className="text-xs text-rose-300 mb-3">{cameraError}</p>
                              <button
                                type="button"
                                onClick={() => cameraInputRef.current?.click()}
                                className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 rounded-lg text-xs font-bold"
                              >
                                Use System Camera Shutter
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Camera Controls */}
                        <div className="flex items-center justify-center gap-4 mt-3">
                          <button
                            type="button"
                            onClick={toggleCameraFacing}
                            className="p-2.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
                            title="Flip camera front/back"
                          >
                            <RefreshCw className="w-4 h-4" />
                          </button>

                          <button
                            type="button"
                            onClick={capturePhoto}
                            disabled={cameraLoading}
                            className="px-6 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center gap-2 shadow-lg cursor-pointer"
                          >
                            <Camera className="w-4 h-4" />
                            <span>Capture Photo</span>
                          </button>

                          <button
                            type="button"
                            onClick={stopCamera}
                            className="p-2.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors"
                            title="Cancel camera"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* 5 Dedicated Angle Upload Slots + All Additional Gallery Photos */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3 mb-3">
                    {PRODUCT_ANGLE_SLOTS.map((slot) => {
                      const existingImage = productImages[slot.index];
                      return (
                        <div key={slot.index} className="flex flex-col">
                          {existingImage ? (
                            <div className="relative group rounded-xl border border-indigo-200 bg-white overflow-hidden shadow-2xs aspect-square flex flex-col items-center justify-center p-2">
                              <img 
                                src={existingImage} 
                                alt={slot.title} 
                                className="w-full h-full object-contain mix-blend-multiply" 
                              />
                              <span className="absolute top-1 left-1 bg-indigo-600 text-white text-[9px] font-bold px-1.5 py-0.5 rounded shadow-xs">
                                {slot.tag}
                              </span>

                              <div className="absolute inset-0 bg-slate-900/80 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1 p-2 text-white z-10">
                                {slot.index > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setPrimaryProductImage(slot.index)}
                                    className="px-2 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded text-[10px] font-bold w-full cursor-pointer"
                                  >
                                    Set Cover
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    targetSlotRef.current = slot.index;
                                    specificSlotInputRef.current?.click();
                                  }}
                                  className="px-2 py-1 bg-indigo-600 hover:bg-indigo-700 rounded text-[10px] font-bold w-full cursor-pointer"
                                >
                                  Change
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeProductImage(slot.index)}
                                  className="px-2 py-1 bg-rose-600 hover:bg-rose-700 rounded text-[10px] font-bold w-full cursor-pointer"
                                >
                                  Remove
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                targetSlotRef.current = slot.index;
                                specificSlotInputRef.current?.click();
                              }}
                              className="rounded-xl border-2 border-dashed border-slate-200 hover:border-indigo-500 hover:bg-indigo-50/30 bg-slate-50/60 aspect-square flex flex-col items-center justify-center p-2 text-center transition-all cursor-pointer group"
                            >
                              <div className="w-7 h-7 rounded-full bg-white border border-slate-200 flex items-center justify-center mb-1 text-slate-400 group-hover:text-indigo-600 group-hover:border-indigo-300">
                                <Plus className="w-3.5 h-3.5" />
                              </div>
                              <span className="text-[10px] font-bold text-slate-700 group-hover:text-indigo-700">{slot.tag}</span>
                              <span className="text-[9px] text-slate-400 mt-0.5 leading-tight">{slot.desc.split(' ')[0]} photo</span>
                            </button>
                          )}
                        </div>
                      );
                    })}

                    {/* Render all additional photos beyond the first 5 slots */}
                    {productImages
                      .map((src, idx) => ({ src, idx }))
                      .filter((item) => item.idx >= PRODUCT_ANGLE_SLOTS.length && Boolean(item.src))
                      .map(({ src, idx }) => (
                        <div key={`extra-photo-${idx}`} className="flex flex-col">
                          <div className="relative group rounded-xl border border-indigo-200 bg-white overflow-hidden shadow-2xs aspect-square flex flex-col items-center justify-center p-2">
                            <img
                              src={src}
                              alt={`Product photo ${idx + 1}`}
                              className="w-full h-full object-contain mix-blend-multiply"
                            />
                            <span className="absolute top-1 left-1 bg-slate-700 text-white text-[9px] font-bold px-1.5 py-0.5 rounded shadow-xs">
                              Photo {idx + 1}
                            </span>

                            <div className="absolute inset-0 bg-slate-900/80 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1 p-2 text-white z-10">
                              <button
                                type="button"
                                onClick={() => setPrimaryProductImage(idx)}
                                className="px-2 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded text-[10px] font-bold w-full cursor-pointer"
                              >
                                Set Cover
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  targetSlotRef.current = idx;
                                  specificSlotInputRef.current?.click();
                                }}
                                className="px-2 py-1 bg-indigo-600 hover:bg-indigo-700 rounded text-[10px] font-bold w-full cursor-pointer"
                              >
                                Change
                              </button>
                              <button
                                type="button"
                                onClick={() => removeProductImage(idx)}
                                className="px-2 py-1 bg-rose-600 hover:bg-rose-700 rounded text-[10px] font-bold w-full cursor-pointer"
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}

                    {/* Inline button to keep adding more photos once the 5 studio slots are filled */}
                    {productImages.filter(Boolean).length >= PRODUCT_ANGLE_SLOTS.length && (
                      <button
                        type="button"
                        onClick={() => imageInputRef.current?.click()}
                        className="rounded-xl border-2 border-dashed border-indigo-200 hover:border-indigo-500 hover:bg-indigo-50/40 bg-indigo-50/20 aspect-square flex flex-col items-center justify-center p-2 text-center transition-all cursor-pointer group"
                      >
                        <div className="w-7 h-7 rounded-full bg-white border border-indigo-200 flex items-center justify-center mb-1 text-indigo-500 group-hover:text-indigo-700 group-hover:border-indigo-400">
                          <Plus className="w-3.5 h-3.5" />
                        </div>
                        <span className="text-[10px] font-bold text-indigo-700">Add More</span>
                        <span className="text-[9px] text-slate-500 mt-0.5 leading-tight">Multiple photos</span>
                      </button>
                    )}
                  </div>

                  {/* Variant & Auto Lifestyle Photos that also appear in the Storefront Product Gallery Strip */}
                  {(() => {
                    const nameLower = (formData.productName || initialData?.name || '').toLowerCase();
                    const hasFeaturedManSitting =
                      nameLower.includes('rtex') &&
                      nameLower.includes('executive') &&
                      nameLower.includes('table') &&
                      nameLower.includes('metal') &&
                      !productImages.includes(vertexTableManSittingImg);
                    const variantPhotos = variants.filter((v) => Boolean(v?.imageData));
                    const totalExtra = (hasFeaturedManSitting ? 1 : 0) + variantPhotos.length;
                    if (totalExtra === 0) return null;

                    return (
                      <div className="mb-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="text-[11px] font-bold text-slate-700">
                            Variant &amp; Lifestyle Photos Also Shown on Product Page ({totalExtra})
                          </span>
                          <span className="text-[10px] text-slate-500">
                            Edit option photos in the variants section below
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {hasFeaturedManSitting && (
                            <div className="relative w-14 h-14 rounded-lg border border-indigo-200 bg-white overflow-hidden p-0.5 shrink-0" title="Featured 2nd Lifestyle View (Man Sitting)">
                              <img src={vertexTableManSittingImg} alt="Lifestyle view" className="w-full h-full object-cover rounded" />
                              <span className="absolute bottom-0 inset-x-0 bg-slate-900/75 text-white text-[8px] font-bold px-1 py-0.5 truncate text-center">
                                View #2
                              </span>
                            </div>
                          )}
                          {variantPhotos.map((v) => (
                            <div
                              key={`gal-var-${v.id}`}
                              className="relative group w-14 h-14 rounded-lg border border-slate-200 bg-white overflow-hidden p-0.5 shrink-0"
                              title={v.sideStorage || v.color || v.size || v.electricOption || v.name}
                            >
                              <img
                                src={v.imageData}
                                alt={v.name}
                                className="w-full h-full object-contain"
                              />
                              <span className="absolute bottom-0 inset-x-0 bg-slate-900/75 text-white text-[8px] font-semibold px-1 py-0.5 truncate text-center">
                                {v.color || v.sideStorage || v.size || v.electricOption || v.name}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleRemoveVariantImage(v.id)}
                                title="Remove this variant photo"
                                className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-rose-600 text-white opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center cursor-pointer"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  <p className="text-[11px] text-slate-500 font-medium">
                    Tip: All uploaded photos ({productImages.filter(Boolean).length}) appear in the left-corner gallery on the product page and slide when customers hover on the product card.
                  </p>
                </div>

                {/* 4. VARIANTS SECTION: Hidden for Office Studio Seating Series (no color options or custom variants) */}
                {!isSittingSeries && (
                <div className="border-t border-slate-200 pt-6">
                  {isOfficeStudioTableCategory ? (
                    /* OFFICE STUDIO EXECUTIVE/CONFERENCE/RECEPTION TABLE VARIANTS */
                    <div className="space-y-6">
                      <div className="bg-indigo-50/80 border border-indigo-200 p-4 rounded-2xl flex items-start gap-3">
                        <Sparkles className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
                        <div>
                          <h4 className="text-sm font-bold text-indigo-950">Office Studio Table Options & Variants</h4>
                          <p className="text-xs text-indigo-800 mt-0.5">
                            Configure Colour Options (with custom image upload), Sizes (with image + price), Side Storage (with image + price), and Electric Options (with image + price).
                          </p>
                        </div>
                      </div>

                      {/* 1. COLOUR OPTION & COLOUR COMBOS */}
                      <div className="bg-slate-50 border border-slate-200 p-4 rounded-2xl space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <h5 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
                            <Palette className="w-4 h-4 text-amber-600" />
                            1. Colour Option &amp; Colour Combos (Upload Image)
                          </h5>
                          <div className="flex items-center gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() => handleAddOfficeStudioVariant('color')}
                              className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                            >
                              + Add Colour Option
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAddColorComboVariant(POPULAR_COLOR_COMBOS[0].stops, { target: 'color', priceMode: 'total', price: '0' })}
                              className="px-3 py-1 bg-slate-900 hover:bg-black text-white rounded-lg text-xs font-bold shadow-2xs transition-colors cursor-pointer flex items-center gap-1.5"
                            >
                              <span
                                className="w-3 h-3 rounded-full border border-white/50 shrink-0"
                                style={{ background: 'linear-gradient(135deg, #4E342E 50%, #F8FAFC 50%)' }}
                              />
                              <span>+ Create Colour Combo</span>
                            </button>
                          </div>
                        </div>

                        {/* Quick Add Single Colours */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] font-bold text-slate-500 mr-1">Quick Add:</span>
                          {WORKSTATION_COLORS.map(c => (
                            <button
                              key={c.name}
                              type="button"
                              onClick={() => handleAddOfficeStudioVariant('color', c.name, '0', c.hex)}
                              className="px-2 py-0.5 bg-white border border-slate-200 rounded text-[11px] font-semibold text-slate-700 hover:bg-amber-50 flex items-center gap-1 cursor-pointer"
                            >
                              <span className="w-2.5 h-2.5 rounded-full border border-slate-300" style={{ backgroundColor: c.hex }} />
                              {c.name}
                            </button>
                          ))}
                        </div>

                        {/* Quick Add Colour Combos */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] font-bold text-amber-700 mr-1">Quick Combos:</span>
                          {POPULAR_COLOR_COMBOS.slice(0, 4).map((combo) => (
                            <button
                              key={combo.label}
                              type="button"
                              onClick={() => handleAddColorComboVariant(combo.stops, { target: 'color', priceMode: 'total', price: '0' })}
                              className="px-2 py-0.5 bg-amber-50/70 border border-amber-200 rounded text-[11px] font-semibold text-slate-800 hover:bg-amber-100 flex items-center gap-1.5 cursor-pointer"
                            >
                              <span
                                className="w-3 h-3 rounded-full border border-slate-300 shrink-0"
                                style={{ background: `linear-gradient(135deg, ${combo.stops[0].colorCode} 50%, ${combo.stops[1].colorCode} 50%)` }}
                              />
                              {combo.label}
                            </button>
                          ))}
                        </div>

                        {/* List of Colour & Combo Variants */}
                        {variants.filter(v => v.variantType === 'color' || Boolean((v.color || v.colorCode) && !v.sideStorage && !v.electricOption && v.variantType !== 'custom' && !v.groupName)).map((v) => {
                          const isCombo = isColorComboVariant(v);
                          return (
                            <div key={v.id} className="p-3 bg-white rounded-xl border border-slate-200">
                              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                                {isCombo ? (
                                  <span
                                    className="w-8 h-8 rounded-full border border-slate-300 shadow-2xs shrink-0 self-start sm:self-center"
                                    style={getVariantSwatchStyle(v)}
                                    title={v.color || v.name}
                                  />
                                ) : (
                                  <input 
                                    type="color"
                                    value={v.colorCode || '#4E342E'}
                                    onChange={(e) => handleUpdateVariant(v.id, { colorCode: e.target.value })}
                                    className="w-8 h-8 rounded-lg border border-slate-300 p-0.5 cursor-pointer shrink-0"
                                    title="Choose color swatch"
                                  />
                                )}
                                <input 
                                  type="text"
                                  value={v.color || v.name || ''}
                                  onChange={(e) => handleUpdateColorOrComboName(v, e.target.value, true)}
                                  placeholder={isCombo ? 'Combo Name (e.g. Classic Walnut + Frosty White)' : 'Colour Name (e.g. Classic Walnut)'}
                                  className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-bold text-slate-800 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                                />
                                {!isCombo && (
                                  <button
                                    type="button"
                                    onClick={() => handleConvertVariantToCombo(v.id)}
                                    className="px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-bold whitespace-nowrap cursor-pointer shrink-0"
                                    title="Add a second colour to create a combo"
                                  >
                                    + Combo
                                  </button>
                                )}
                                {/* Image Upload */}
                                <div className="sm:w-52">
                                  <input 
                                    type="file" 
                                    id={`office-col-${v.id}`} 
                                    className="hidden" 
                                    accept="image/*"
                                    onChange={(e) => e.target.files?.[0] && handleVariantImageChange(v.id, e.target.files[0])}
                                  />
                                  {v.imageData ? (
                                    <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 p-1 rounded-lg">
                                      <img src={v.imageData} alt="Colour" className="w-7 h-7 object-cover rounded bg-white shrink-0 border border-slate-200" />
                                      <span className="text-[10px] font-bold text-emerald-800 flex-1 truncate">Image Uploaded</span>
                                      <button type="button" onClick={() => handleRemoveVariantImage(v.id)} className="text-[10px] text-rose-600 font-bold hover:underline cursor-pointer">Remove</button>
                                    </div>
                                  ) : (
                                    <button 
                                      type="button" 
                                      onClick={() => document.getElementById(`office-col-${v.id}`)?.click()} 
                                      className="w-full py-1.5 border border-dashed border-slate-300 hover:border-amber-500 rounded-lg text-xs font-semibold text-slate-600 hover:text-amber-700 flex items-center justify-center gap-1.5 bg-slate-50 cursor-pointer"
                                    >
                                      <Upload className="w-3 h-3 text-slate-400" /> Upload Colour Image
                                    </button>
                                  )}
                                </div>
                                <button type="button" onClick={() => handleDeleteVariant(v.id)} className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer" title="Delete">
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                              {isCombo && renderComboStopsStrip(v)}
                            </div>
                          );
                        })}
                      </div>

                      {/* 2. SIZES OPTION */}
                      <div className="bg-slate-50 border border-slate-200 p-4 rounded-2xl space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <h5 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
                            <Layers className="w-4 h-4 text-indigo-600" />
                            2. Sizes Option (Upload Image + Price)
                          </h5>
                          <button
                            type="button"
                            onClick={() => handleAddOfficeStudioVariant('size')}
                            className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                          >
                            + Add Size Option
                          </button>
                        </div>

                        {/* Quick Add Sizes */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] font-bold text-slate-500 mr-1">Quick Add:</span>
                          {[...EXECUTIVE_TABLE_STANDARD_SIZES, '3000 x 1200 x 750'].map(s => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => handleAddOfficeStudioVariant('size', s, '')}
                              className="px-2 py-0.5 bg-white border border-slate-200 rounded text-[11px] font-semibold text-slate-700 hover:bg-indigo-50 flex items-center gap-1 cursor-pointer"
                            >
                              + {s}
                            </button>
                          ))}
                        </div>

                        {/* List of Size Variants */}
                        {variants.filter(v => v.variantType === 'size' || (v.size && !v.colorCode && !v.sideStorage && !v.electricOption)).map((v) => (
                          <div key={v.id} className="p-3 bg-white rounded-xl border border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-wrap">
                            <input 
                              type="text"
                              value={v.size || v.name || ''}
                              onChange={(e) => {
                                const nextSize = e.target.value;
                                const autoReturn = isExecutiveTableCategory(formData.category)
                                  ? getExecutiveTableReturnStorageSize(nextSize)
                                  : null;
                                handleUpdateVariant(v.id, {
                                  size: nextSize,
                                  name: nextSize,
                                  ...(autoReturn ? { returnStorageSize: autoReturn } : {})
                                });
                              }}
                              placeholder="Table Size (e.g. 1800 x 750 x 750)"
                              className="flex-1 min-w-[160px] px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-bold text-slate-800 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                            />
                            {isExecutiveTableCategory(formData.category) && !tableStyles.includes('Simple') && (
                              <input
                                type="text"
                                value={v.returnStorageSize || getExecutiveTableReturnStorageSize(v.size || v.name) || ''}
                                onChange={(e) => handleUpdateVariant(v.id, { returnStorageSize: e.target.value })}
                                placeholder="Return Storage (e.g. 1800 x 450 x 650)"
                                title="Return Storage Size"
                                className="sm:w-44 px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                              />
                            )}
                            {/* Price */}
                            <div className="sm:w-32 relative">
                              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">₹</span>
                              <input 
                                type="number" 
                                value={v.price || ''} 
                                onChange={(e) => handleUpdateVariant(v.id, { price: e.target.value })} 
                                placeholder="Price (₹)" 
                                className="w-full pl-6 pr-2 py-1.5 border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                              />
                            </div>
                            {/* Image Upload */}
                            <div className="sm:w-52">
                              <input 
                                type="file" 
                                id={`office-sz-${v.id}`} 
                                className="hidden" 
                                accept="image/*"
                                onChange={(e) => e.target.files?.[0] && handleVariantImageChange(v.id, e.target.files[0])}
                              />
                              {v.imageData ? (
                                <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 p-1 rounded-lg">
                                  <img src={v.imageData} alt="Size" className="w-7 h-7 object-cover rounded bg-white shrink-0 border border-slate-200" />
                                  <span className="text-[10px] font-bold text-emerald-800 flex-1 truncate">Image Uploaded</span>
                                  <button type="button" onClick={() => handleRemoveVariantImage(v.id)} className="text-[10px] text-rose-600 font-bold hover:underline cursor-pointer">Remove</button>
                                </div>
                              ) : (
                                <button 
                                  type="button" 
                                  onClick={() => document.getElementById(`office-sz-${v.id}`)?.click()} 
                                  className="w-full py-1.5 border border-dashed border-slate-300 hover:border-indigo-500 rounded-lg text-xs font-semibold text-slate-600 hover:text-indigo-600 flex items-center justify-center gap-1.5 bg-slate-50 cursor-pointer"
                                >
                                  <Upload className="w-3 h-3 text-slate-400" /> Upload Size Image
                                </button>
                              )}
                            </div>
                            <button type="button" onClick={() => handleDeleteVariant(v.id)} className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer" title="Delete">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}

                        {/* Size × Material Price Matrix (Individual prices for this Executive Table) */}
                        {isExecutiveTableCategory(formData.category) && (() => {
                          const normalizeMatSlug = (val: string) => val.trim().toLowerCase().replace(/\s+/g, ' ');
                          const deletedMatSet = new Set(deletedExecMaterials.map(normalizeMatSlug));
                          const activeExecMaterials = EXECUTIVE_TABLE_STANDARD_MATERIALS.filter(
                            mat => !deletedMatSet.has(normalizeMatSlug(mat))
                          );
                          const removedExecMaterials = EXECUTIVE_TABLE_STANDARD_MATERIALS.filter(
                            mat => deletedMatSet.has(normalizeMatSlug(mat))
                          );
                          const handleDeleteExecMaterial = (matLabel: string) => {
                            const slug = normalizeMatSlug(matLabel);
                            const mKey = normalizeExecutiveMaterialKey(matLabel);
                            setDeletedExecMaterials(prev => (prev.includes(slug) ? prev : [...prev, slug]));
                            setSizeMaterialPrices(prev => {
                              const next: ExecutiveTablePriceMatrix = {};
                              for (const [sKey, matMap] of Object.entries(prev || {})) {
                                const rest: Record<string, number> = { ...(matMap || {}) };
                                delete rest[mKey];
                                next[sKey] = rest;
                              }
                              return next;
                            });
                          };
                          const handleRestoreExecMaterial = (matLabel: string) => {
                            const slug = normalizeMatSlug(matLabel);
                            setDeletedExecMaterials(prev => prev.filter(m => m !== slug));
                          };

                          return (
                            <div className="mt-4 pt-4 border-t border-slate-200">
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                                <div>
                                  <h6 className="text-xs font-extrabold text-slate-800 uppercase tracking-wide">
                                    Size × Material Price Matrix (₹) — This Table Only
                                  </h6>
                                  <p className="text-[11px] text-slate-500">
                                    Enter ₹ prices or click the trash icon on any material column to remove that material option.
                                  </p>
                                </div>
                              </div>

                              {removedExecMaterials.length > 0 && (
                                <div className="flex items-center gap-1.5 flex-wrap mb-2.5 bg-amber-50/70 border border-amber-200/80 rounded-lg px-2.5 py-1.5">
                                  <span className="text-[10px] font-bold text-amber-800 uppercase">Removed Materials (click to restore):</span>
                                  {removedExecMaterials.map(mat => (
                                    <button
                                      key={mat}
                                      type="button"
                                      onClick={() => handleRestoreExecMaterial(mat)}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 bg-white hover:bg-emerald-50 border border-amber-300 hover:border-emerald-300 text-slate-700 hover:text-emerald-700 rounded-md text-[10px] font-bold transition-colors cursor-pointer"
                                      title={`Restore ${mat} material`}
                                    >
                                      <Plus className="w-2.5 h-2.5" />
                                      <span>{mat}</span>
                                    </button>
                                  ))}
                                </div>
                              )}

                              {activeExecMaterials.length === 0 ? (
                                <div className="border border-dashed border-slate-300 rounded-xl bg-white p-4 text-center text-xs text-slate-500">
                                  All materials removed for this table. Click any removed material chip above to restore it.
                                </div>
                              ) : (
                                <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white">
                                  <table className="w-full text-left border-collapse min-w-[540px]">
                                    <thead>
                                      <tr className="bg-slate-100 text-[10px] font-bold text-slate-600 uppercase">
                                        <th className="py-2 px-3">{tableStyles.includes('Simple') ? 'Size' : 'Size & Return'}</th>
                                        {activeExecMaterials.map(mat => (
                                          <th key={mat} className="py-2 px-2 text-center">
                                            <div className="inline-flex items-center justify-center gap-1">
                                              <span>{mat}</span>
                                              <button
                                                type="button"
                                                onClick={() => handleDeleteExecMaterial(mat)}
                                                className="p-0.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                                                title={`Delete ${mat} material`}
                                              >
                                                <Trash2 className="w-3 h-3" />
                                              </button>
                                            </div>
                                          </th>
                                        ))}
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {(() => {
                                        const activeSizeRows = Array.from(
                                          new Set(
                                            variants
                                              .filter(v => v.variantType === 'size' || (v.size && !v.colorCode && !v.sideStorage && !v.electricOption))
                                              .map(v => (v.size || v.name || '').trim())
                                              .filter(Boolean)
                                          )
                                        );
                                        if (activeSizeRows.length === 0) {
                                          return (
                                            <tr>
                                              <td colSpan={activeExecMaterials.length + 1} className="py-4 px-3 text-center text-xs text-slate-400">
                                                Add sizes manually above to enter Size × Material prices.
                                              </td>
                                            </tr>
                                          );
                                        }
                                        return activeSizeRows.map(sizeLabel => {
                                          const sKey = normalizeExecutiveSizeKey(sizeLabel);
                                          const retSize = !tableStyles.includes('Simple') ? getExecutiveTableReturnStorageSize(sizeLabel) : null;
                                          return (
                                            <tr key={sizeLabel}>
                                              <td className="py-2 px-3">
                                                <div className="text-[11px] font-bold text-slate-800">{sizeLabel}</div>
                                                {retSize && <div className="text-[10px] text-slate-400">Ret: {retSize}</div>}
                                              </td>
                                              {activeExecMaterials.map(mat => {
                                                const mKey = normalizeExecutiveMaterialKey(mat);
                                                const customVal = sizeMaterialPrices?.[sKey]?.[mKey];
                                                return (
                                                  <td key={mat} className="py-1.5 px-1.5">
                                                    <input
                                                      type="number"
                                                      min={0}
                                                      value={customVal && customVal > 0 ? customVal : ''}
                                                      onChange={(e) => {
                                                        const raw = e.target.value;
                                                        const num = raw === '' ? 0 : Math.max(0, Math.round(Number(raw) || 0));
                                                        setSizeMaterialPrices(prev => ({
                                                          ...prev,
                                                          [sKey]: {
                                                            ...(prev[sKey] || {}),
                                                            [mKey]: num,
                                                          },
                                                        }));
                                                      }}
                                                      placeholder="₹0"
                                                      className="w-full px-2 py-1 border border-slate-200 rounded-md text-xs font-semibold text-slate-900 text-right tabular-nums focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                                                    />
                                                  </td>
                                                );
                                              })}
                                            </tr>
                                          );
                                        });
                                      })()}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>

                      {/* 3. RETURN / SIDE STORAGE OPTION (Hidden when table style is Simple or Conference Table) */}
                      {!tableStyles.includes('Simple') && !isConferenceTableCategory(formData.category) && (
                      <div className="bg-slate-50 border border-slate-200 p-4 rounded-2xl space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <h5 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
                            <Compass className="w-4 h-4 text-emerald-600" />
                            3. Return / Side Storage Option (Image + Name + Price)
                          </h5>
                          <button
                            type="button"
                            onClick={() => handleAddOfficeStudioVariant('side_storage')}
                            className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                          >
                            + Add Return Storage
                          </button>
                        </div>

                        {/* Quick Add Return / Side Storage */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] font-bold text-slate-500 mr-1">Quick Add:</span>
                          {EXECUTIVE_TABLE_STANDARD_RETURN_STORAGES.map(ret => (
                            <button
                              key={ret.key}
                              type="button"
                              onClick={() => handleAddOfficeStudioVariant('side_storage', ret.name, '0', undefined, ret.imageData)}
                              className="px-2 py-0.5 bg-white border border-slate-200 rounded text-[11px] font-semibold text-slate-700 hover:bg-emerald-50 flex items-center gap-1.5 cursor-pointer"
                            >
                              <img src={ret.imageData} alt={ret.name} className="w-4 h-3 object-cover rounded-2xs border border-slate-200" />
                              + {ret.name}
                            </button>
                          ))}
                          {['Left Side Storage (LHS)', 'Right Side Storage (RHS)', 'Mobile Pedestal 3-Drawer', 'None'].map(st => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => handleAddOfficeStudioVariant('side_storage', st, st === 'None' ? '0' : '4500')}
                              className="px-2 py-0.5 bg-white border border-slate-200 rounded text-[11px] font-semibold text-slate-700 hover:bg-emerald-50 flex items-center gap-1 cursor-pointer"
                            >
                              + {st}
                            </button>
                          ))}
                        </div>

                        {/* List of Side Storage Variants */}
                        {variants.filter(v => v.variantType === 'side_storage' || v.sideStorage).map((v) => (
                          <div key={v.id} className="p-3 bg-white rounded-xl border border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                            <input 
                              type="text"
                              value={v.sideStorage || v.name || ''}
                              onChange={(e) => handleUpdateVariant(v.id, { sideStorage: e.target.value, name: e.target.value })}
                              placeholder="Side Storage Option (e.g. Left Side Storage)"
                              className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-bold text-slate-800 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                            />
                            {/* Price */}
                            <div className="sm:w-36 relative">
                              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">₹</span>
                              <input 
                                type="number" 
                                value={v.price || ''} 
                                onChange={(e) => handleUpdateVariant(v.id, { price: e.target.value })} 
                                placeholder="Price (₹)" 
                                className="w-full pl-6 pr-2 py-1.5 border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                              />
                            </div>
                            {/* Image Upload */}
                            <div className="sm:w-52">
                              <input 
                                type="file" 
                                id={`office-st-${v.id}`} 
                                className="hidden" 
                                accept="image/*"
                                onChange={(e) => e.target.files?.[0] && handleVariantImageChange(v.id, e.target.files[0])}
                              />
                              {v.imageData ? (
                                <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 p-1 rounded-lg">
                                  <img src={v.imageData} alt="Storage" className="w-7 h-7 object-cover rounded bg-white shrink-0 border border-slate-200" />
                                  <span className="text-[10px] font-bold text-emerald-800 flex-1 truncate">Image Uploaded</span>
                                  <button type="button" onClick={() => handleRemoveVariantImage(v.id)} className="text-[10px] text-rose-600 font-bold hover:underline cursor-pointer">Remove</button>
                                </div>
                              ) : (
                                <button 
                                  type="button" 
                                  onClick={() => document.getElementById(`office-st-${v.id}`)?.click()} 
                                  className="w-full py-1.5 border border-dashed border-slate-300 hover:border-emerald-500 rounded-lg text-xs font-semibold text-slate-600 hover:text-emerald-600 flex items-center justify-center gap-1.5 bg-slate-50 cursor-pointer"
                                >
                                  <Upload className="w-3 h-3 text-slate-400" /> Upload Storage Image
                                </button>
                              )}
                            </div>
                            <button type="button" onClick={() => handleDeleteVariant(v.id)} className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer" title="Delete">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                      )}

                      {/* 4. ELECTRIC OPTION */}
                      <div className="bg-slate-50 border border-slate-200 p-4 rounded-2xl space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <h5 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
                            <Sparkles className="w-4 h-4 text-purple-600" />
                            4. Electric Option (Upload Image + Price)
                          </h5>
                          <button
                            type="button"
                            onClick={() => handleAddOfficeStudioVariant('electric')}
                            className="px-3 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                          >
                            + Add Electric Option
                          </button>
                        </div>

                        {/* Quick Add Electric */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] font-bold text-slate-500 mr-1">Quick Add:</span>
                          {['Pop-up Electric Socket Box', 'Wireless Charger + Power', 'Motorized Cable Tray', 'None'].map(el => (
                            <button
                              key={el}
                              type="button"
                              onClick={() => handleAddOfficeStudioVariant('electric', el, el === 'None' ? '0' : '2200')}
                              className="px-2 py-0.5 bg-white border border-slate-200 rounded text-[11px] font-semibold text-slate-700 hover:bg-purple-50 flex items-center gap-1 cursor-pointer"
                            >
                              + {el}
                            </button>
                          ))}
                        </div>

                        {/* List of Electric Option Variants */}
                        {variants.filter(v => v.variantType === 'electric' || v.electricOption).map((v) => (
                          <div key={v.id} className="p-3 bg-white rounded-xl border border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                            <input 
                              type="text"
                              value={v.electricOption || v.name || ''}
                              onChange={(e) => handleUpdateVariant(v.id, { electricOption: e.target.value, name: e.target.value })}
                              placeholder="Electric Option (e.g. Pop-up Socket Box)"
                              className="flex-1 px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-bold text-slate-800 focus:ring-2 focus:ring-purple-500 focus:outline-none"
                            />
                            {/* Price */}
                            <div className="sm:w-36 relative">
                              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">₹</span>
                              <input 
                                type="number" 
                                value={v.price || ''} 
                                onChange={(e) => handleUpdateVariant(v.id, { price: e.target.value })} 
                                placeholder="Price (₹)" 
                                className="w-full pl-6 pr-2 py-1.5 border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:ring-2 focus:ring-purple-500 focus:outline-none"
                              />
                            </div>
                            {/* Image Upload */}
                            <div className="sm:w-52">
                              <input 
                                type="file" 
                                id={`office-el-${v.id}`} 
                                className="hidden" 
                                accept="image/*"
                                onChange={(e) => e.target.files?.[0] && handleVariantImageChange(v.id, e.target.files[0])}
                              />
                              {v.imageData ? (
                                <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 p-1 rounded-lg">
                                  <img src={v.imageData} alt="Electric" className="w-7 h-7 object-cover rounded bg-white shrink-0 border border-slate-200" />
                                  <span className="text-[10px] font-bold text-emerald-800 flex-1 truncate">Image Uploaded</span>
                                  <button type="button" onClick={() => handleRemoveVariantImage(v.id)} className="text-[10px] text-rose-600 font-bold hover:underline cursor-pointer">Remove</button>
                                </div>
                              ) : (
                                <button 
                                  type="button" 
                                  onClick={() => document.getElementById(`office-el-${v.id}`)?.click()} 
                                  className="w-full py-1.5 border border-dashed border-slate-300 hover:border-purple-500 rounded-lg text-xs font-semibold text-slate-600 hover:text-purple-600 flex items-center justify-center gap-1.5 bg-slate-50 cursor-pointer"
                                >
                                  <Upload className="w-3 h-3 text-slate-400" /> Upload Electric Image
                                </button>
                              )}
                            </div>
                            <button type="button" onClick={() => handleDeleteVariant(v.id)} className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer" title="Delete">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>

                        {/* 5. CUSTOM VARIANTS BUILDER */}
                        {renderCustomVariantBuilder(tablePresets)}
                      </div>
                    ) : (
                    /* Custom Variant & Sub Options Builder */
                    <div>
                      {renderCustomVariantBuilder(generalPresets)}
                    </div>
                  )}
                </div>
                )}

              </form>
            </div>
            
            {/* Footer Buttons */}
            <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between rounded-b-2xl">
              <span className="text-xs text-slate-500 font-medium hidden sm:inline">
                {(() => {
                  const count = productImages.filter(Boolean).length;
                  return count > 0 ? `${count} image(s) attached` : 'No images attached yet';
                })()}
              </span>
              <div className="flex items-center gap-3 ml-auto">
                <button 
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 bg-white border border-slate-300 text-slate-700 rounded-xl text-sm font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
                  disabled={isProcessing}
                >
                  Cancel
                </button>
                <button 
                  type="submit"
                  form="new-product-form"
                  className="px-5 py-2 bg-indigo-600 text-white rounded-xl text-sm font-bold hover:bg-indigo-700 transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 cursor-pointer"
                  disabled={isProcessing}
                >
                  {isProcessing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>{initialData ? 'Save Changes' : (mode === 'catalog' ? 'Add to Catalog' : 'Add Product')}</span>
                  )}
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
