import React, { useState, useEffect } from 'react';
import { subscribeToProducts, fetchProductById, Product, ProductLoadErrorKind, isCategoryMatch, saveProduct, updateProductData, deleteProduct, ProductVariant, deduplicateCategories, parsePriceNumber, resolveVariantPriceMode, loadProductMediaFromFirestore, LoadedProductMedia, isExecutiveTableCategory, isConferenceTableCategory, getExecutiveTableReturnStorageSize, ProductPriceMatrixMap, getLocalProductPriceMatrixMap, subscribeToProductPriceMatrixOverrides, setLocalProductPriceMatrix, computeLowestMatrixPrice, resolveExecutiveTableMatrixPrice, getExecutiveTableLowestMatrixPrice, getProductEffectivePriceMatrix, matchesTableTypeFilter, resolveProductTableType, resolveProductTableStyles, matchesTableStyleFilter, resolveProductChairType, matchesChairTypeFilter, resolveProductSubCategory, isColorComboVariant, getVariantComboColors, getVariantSwatchStyle, sortBestSellersFirst, subscribeToPendingCloudSyncCount, retryPendingCloudSync, isProductPendingCloudSync, getLocalSavedProductPhotoIds, recoverLocalSavedPhotosToQueue } from '../lib/products';
import { downloadExecutiveTableCostSheetExcel } from '../lib/executiveCostSheet';
import {
  calculateWorkstationCost,
  getBoardRate,
  isLaminateSelectable,
  MASTER_SHEET_RATES,
  parseMm,
  type BoardGrade,
} from '../lib/workstationCosting';
import { subscribeToVendors, Vendor } from '../lib/vendors';
import { NewProductModal } from '../components/NewProductModal';
import { BulkProductUploadModal } from '../components/BulkProductUploadModal';
import { CategoryQualityModal } from '../components/CategoryQualityModal';
import { ExecutiveTablePriceMatrixModal } from '../components/ExecutiveTablePriceMatrixModal';
import { ProductQrSetupModal } from '../components/ProductQrSetupModal';
import { DynamicQrLink, getQrLinksForProduct } from '../lib/qrLinks';
import { ShoppingCart, Search, Menu, SlidersHorizontal, Star, Zap, ChevronLeft, ChevronRight, ChevronDown, ArrowRight, CheckCircle2, Share2, X, Upload, ImagePlus, Plus, Layers, Check, ImageIcon, RotateCw, Boxes, Maximize2, Minimize2, ZoomIn, ZoomOut, FileText, Sparkles, Loader2, Camera, Edit, Trash2, FileSpreadsheet, IndianRupee, RefreshCw, AlertTriangle, LogIn, QrCode } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
// custom image component defined at bottom of file
import { getProductFile, getProductImages, getVariantFile, compressImageFile, saveProductFile, saveProductImages } from '../lib/fileStorage';
import { enhanceProductImageHD } from '../lib/imageEnhancer';
import { computeImageFingerprint, dedupeImagesVisual } from '../lib/imageHash';
import fa701d32hHdImg from '../assets/images/executive_table_fa701d32h_hd_1796904083971.jpg';
import vertexTableManSittingImg from '../assets/images/vertex_table_man_sitting_1797508851105.jpg';
import { ProductColorThumb } from '../components/ProductColorThumb';

const isAlfaWorkstationProduct = (product?: Product | null): boolean => {
  if (!product || product.customizedProjectId) return false;
  if (product.id === 'alfa_workstation_default' || product.docId === 'alfa_workstation_default') {
    return true;
  }
  const name = (product.name || (product as any).productName || '').toLowerCase();
  return name.includes('alfa') || name.includes('alpha');
};

const resolveRestoredHdImage = (productName?: string, specification?: string): string | null => {
  const hay = `${productName || ''} ${specification || ''}`.toUpperCase();
  if (hay.includes('FA701D32H') || hay.includes('FA701D')) {
    return fa701d32hHdImg;
  }
  return null;
};

const resolveFeaturedHoverImage = (productName?: string): string | null => {
  const hay = (productName || '').toLowerCase();
  if (
    hay.includes('rtex') &&
    hay.includes('executive') &&
    hay.includes('table') &&
    hay.includes('metal')
  ) {
    return vertexTableManSittingImg;
  }
  return null;
};

const resolveColorHexForLabel = (label: string, explicitHex?: string): string => {
  if (explicitHex && explicitHex.trim()) return explicitHex.trim();
  const key = (label || '').trim().toLowerCase();
  const colorMap: Record<string, string> = {
    'frosty white': '#F8FAFC',
    'moca brown': '#6D554B',
    'mocha brown': '#6D554B',
    mocha: '#6D554B',
    moca: '#6D554B',
    wenge: '#3B2820',
    mahogany: '#5E2C1E',
    anthracite: '#383E42',
    ivory: '#F5F0E6',
    maple: '#D6B48A',
    cherry: '#8E3B2E',
    ash: '#B8B4AC',
    gray: '#8B95A5',
    grey: '#8B95A5',
    black: '#202226',
    pink: '#ec4899',
    white: '#f8fafc',
    blue: '#2563eb',
    navy: '#1e3a8a',
    red: '#dc2626',
    green: '#16a34a',
    mint: '#5eead4',
    walnut: '#5c4033',
    teak: '#b57b47',
    oak: '#c8a165',
    brown: '#784830',
    cream: '#f6ebd2',
    beige: '#dfd5c6',
    yellow: '#eab308',
    orange: '#ea580c',
    purple: '#9333ea',
    silver: '#cbd5e1',
    charcoal: '#2d3138',
  };
  for (const [k, hex] of Object.entries(colorMap)) {
    if (key.includes(k)) return hex;
  }
  return '#94a3b8';
};
import { useAuth } from '../contexts/AuthContext';
import { subscribeToStorefrontBanner, saveStorefrontBanner, removeStorefrontBanner, subscribeToReadyToShipSubcategories } from '../lib/storefrontSettings';
import { getTableTopHex, getScreenHex, getLegHex } from '../components/WorkstationLiveRenderer';
import { Workstation3DViewer } from '../components/Workstation3DViewer';
import { WorkstationTechnicalInfographicModal } from '../components/WorkstationTechnicalInfographicModal';
import { CreateQuotationModal, QuotationCheckoutCartItem } from '../components/CreateQuotationModal';
import { CollectionTab } from './CollectionTab';
import { CataloguesSection } from '../components/CataloguesSection';
import { ProductDetailsInfoSection } from '../components/ProductDetailsInfoSection';

export interface StorefrontCartItem {
  id: string;
  product: Product;
  quantity: number;
  workstationSetup?: any;
  selectedVariant?: ProductVariant;
  selectedVariantIds?: string[];
  imageSrc?: string;
  configuredPrice?: number;
  selectedOptionsSummary?: string;
}

const slugifyProductName = (name: string): string =>
  (name || '')
    .toLowerCase()
    .trim()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const getProductUrlSlug = (product: Product, allProducts: Product[]): string => {
  const rawName = product.name || (product as any).productName || '';
  const baseSlug = slugifyProductName(rawName);
  if (!baseSlug) return product.docId || product.id;

  const sameSlugItems = allProducts.filter(
    p => p && slugifyProductName(p.name || (p as any).productName || '') === baseSlug
  );
  if (sameSlugItems.length <= 1) return baseSlug;

  const idx = sameSlugItems.findIndex(
    p => (p.docId || p.id) === (product.docId || product.id)
  );
  return idx <= 0 ? baseSlug : `${baseSlug}-${idx + 1}`;
};

const extractProductTokenFromUrl = (): string | null => {
  if (typeof window === 'undefined') return null;
  const pathMatch = window.location.pathname.match(/^\/product\/([^/?#]+)\/?$/i);
  if (pathMatch && pathMatch[1]) {
    try {
      return decodeURIComponent(pathMatch[1]);
    } catch {
      return pathMatch[1];
    }
  }
  return new URLSearchParams(window.location.search).get('product');
};

export function StorefrontTab({
  setActiveTab,
  onOpenAdminLogin,
  onOpenAdminPanel,
  initialProduct,
  initialProductToken
}: {
  setActiveTab?: (tab: any) => void;
  onOpenAdminLogin?: () => void;
  onOpenAdminPanel?: (tab?: any) => void;
  initialProduct?: Product | null;
  initialProductToken?: string | null;
}) {
  const [products, setProducts] = useState<Product[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [isNewProductModalOpen, setIsNewProductModalOpen] = useState(false);
  const [isBulkUploadOpen, setIsBulkUploadOpen] = useState(false);
  const [editingStorefrontProduct, setEditingStorefrontProduct] = useState<Product | null>(null);
  const [isQuickUploadingPhoto, setIsQuickUploadingPhoto] = useState(false);
  const quickPhotoInputRef = React.useRef<HTMLInputElement | null>(null);
  const prevSelectedProductIdRef = React.useRef<string | null>(null);
  const pendingProductIdRef = React.useRef<string | null>(
    initialProduct ? null : initialProductToken || extractProductTokenFromUrl()
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>(() => {
    if (typeof window === 'undefined') return 'All';
    if (/^\/collection\/?$/i.test(window.location.pathname)) return 'Collection';
    if (/^\/catalogues\/?$/i.test(window.location.pathname)) return 'Catalogues';
    return 'All';
  });
  const [cart, setCart] = useState<StorefrontCartItem[]>([]);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [bannerUrl, setBannerUrl] = useState<string | null>(null);
  const [isUploadingBanner, setIsUploadingBanner] = useState(false);
  const [bannerUploadError, setBannerUploadError] = useState<string | null>(null);
  const bannerInputRef = React.useRef<HTMLInputElement | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(initialProduct || null);
  const [isProductQrModalOpen, setIsProductQrModalOpen] = useState(false);
  const [selectedProductQrLinks, setSelectedProductQrLinks] = useState<DynamicQrLink[]>([]);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [selectedSizeVariantId, setSelectedSizeVariantId] = useState<string | null>(null);
  const [selectedSideStorageVariantId, setSelectedSideStorageVariantId] = useState<string | null>(null);
  const [selectedSideUnitPosition, setSelectedSideUnitPosition] = useState<'Left Side' | 'Right Side'>('Right Side');
  const [selectedElectricVariantId, setSelectedElectricVariantId] = useState<string | null>(null);
  const [selectedColorVariantId, setSelectedColorVariantId] = useState<string | null>(null);
  const [isUploadingColorPhoto, setIsUploadingColorPhoto] = useState(false);
  const colorPhotoInputRef = React.useRef<HTMLInputElement | null>(null);
  const colorPhotoTargetVariantRef = React.useRef<ProductVariant | null>(null);
  const [selectedCustomVariantIds, setSelectedCustomVariantIds] = useState<Record<string, string>>({});
  const [lastTotalSelectionKey, setLastTotalSelectionKey] = useState<string | null>(null);
  const [lastSelectedVariantId, setLastSelectedVariantId] = useState<string | null>(null);
  const [lastImageVariantId, setLastImageVariantId] = useState<string | null>(null);
  const [activeImageSrc, setActiveImageSrc] = useState<string | null>(null);
  const [selectedProductCloudMedia, setSelectedProductCloudMedia] = useState<LoadedProductMedia | null>(null);
  const [detailGalleryDropSet, setDetailGalleryDropSet] = useState<Set<string>>(new Set());
  const [currentWorkstationSetup, setCurrentWorkstationSetup] = useState<any>(null);
  const [visualizerView, setVisualizerView] = useState<'3d' | 'photo'>('photo');
  const [isPhotoFullscreen, setIsPhotoFullscreen] = useState(false);
  const [isInfographicOpen, setIsInfographicOpen] = useState(false);
  const [storeMiddlePartition, setStoreMiddlePartition] = useState<'Included' | 'None'>('Included');
  const [selectedLegStyle, setSelectedLegStyle] = useState<string>('Square Loop Leg');
  const [selectedLegColor, setSelectedLegColor] = useState<string>('Metallic Grey');
  const [selectedThickness, setSelectedThickness] = useState<string>('25 mm');
  const [selectedScreenColor, setSelectedScreenColor] = useState<string>('Frosty White');
  const [selectedFrontScreen, setSelectedFrontScreen] = useState<string>('Acrylic Privacy Screen');
  const [isQuotationModalOpen, setIsQuotationModalOpen] = useState(false);
  const [quotationProduct, setQuotationProduct] = useState<Product | null>(null);
  const [quotationVariant, setQuotationVariant] = useState<ProductVariant | null>(null);
  const [quotationImageSrc, setQuotationImageSrc] = useState<string | null>(null);
  const [quotationVariantIds, setQuotationVariantIds] = useState<string[] | undefined>(undefined);
  const [quotationCartItems, setQuotationCartItems] = useState<QuotationCheckoutCartItem[] | null>(null);
  const [checkoutSuccessToast, setCheckoutSuccessToast] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  // Tablet / touch-friendly navigation dropdown & subcategory bar state
  const [openDesktopNav, setOpenDesktopNav] = useState<string | null>(null);
  const [openTabletSubNav, setOpenTabletSubNav] = useState<string | null>(null);
  const desktopNavRef = React.useRef<HTMLDivElement | null>(null);
  const lastNavPointerTypeRef = React.useRef<string>('mouse');

  useEffect(() => {
    if (!openDesktopNav) return;
    const handleOutside = (event: PointerEvent) => {
      if (desktopNavRef.current && !desktopNavRef.current.contains(event.target as Node)) {
        setOpenDesktopNav(null);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenDesktopNav(null);
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [openDesktopNav]);
  const [pictureToast, setPictureToast] = useState(false);
  const [hoverZoom, setHoverZoom] = useState<{
    active: boolean;
    xPct: number;
    yPct: number;
    lensLeftPct: number;
    lensTopPct: number;
    src: string;
  }>({ active: false, xPct: 50, yPct: 50, lensLeftPct: 33, lensTopPct: 33, src: '' });

  useEffect(() => {
    setHoverZoom((prev) => (prev.active ? { ...prev, active: false } : prev));
  }, [selectedProduct?.docId, selectedProduct?.id, activeImageSrc, visualizerView]);

  const handleProductPhotoMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (typeof window !== 'undefined' && window.matchMedia && !window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      return;
    }
    const container = e.currentTarget;
    const imgEl = container.querySelector('img') as HTMLImageElement | null;
    const liveSrc = imgEl?.currentSrc || imgEl?.src || '';
    if (!imgEl || !liveSrc || imgEl.naturalWidth === 0) {
      if (hoverZoom.active) setHoverZoom((prev) => ({ ...prev, active: false }));
      return;
    }
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    // Compute exact rendered image rect inside object-contain container so lens tracks pixels accurately
    const natRatio = imgEl.naturalWidth / Math.max(1, imgEl.naturalHeight);
    const boxRatio = rect.width / rect.height;
    let renderW = rect.width;
    let renderH = rect.height;
    let offsetX = 0;
    let offsetY = 0;
    if (natRatio > boxRatio) {
      renderH = rect.width / natRatio;
      offsetY = (rect.height - renderH) / 2;
    } else {
      renderW = rect.height * natRatio;
      offsetX = (rect.width - renderW) / 2;
    }

    const relX = e.clientX - rect.left - offsetX;
    const relY = e.clientY - rect.top - offsetY;
    if (relX < 0 || relX > renderW || relY < 0 || relY > renderH) {
      if (hoverZoom.active) setHoverZoom((prev) => ({ ...prev, active: false }));
      return;
    }

    const xPct = Math.max(0, Math.min(100, (relX / renderW) * 100));
    const yPct = Math.max(0, Math.min(100, (relY / renderH) * 100));

    // Lens indicator position in container percentage (lens is 34% x 34%)
    const rawLeft = ((e.clientX - rect.left) / rect.width) * 100 - 17;
    const rawTop = ((e.clientY - rect.top) / rect.height) * 100 - 17;
    const lensLeftPct = Math.max(0, Math.min(66, rawLeft));
    const lensTopPct = Math.max(0, Math.min(66, rawTop));

    setHoverZoom({
      active: true,
      xPct,
      yPct,
      lensLeftPct,
      lensTopPct,
      src: liveSrc,
    });
  };

  const handleProductPhotoMouseLeave = () => {
    setHoverZoom((prev) => (prev.active ? { ...prev, active: false } : prev));
  };
  const [enhanceToast, setEnhanceToast] = useState<string | null>(null);
  const [isEnhancingPhoto, setIsEnhancingPhoto] = useState(false);
  const [isQualityModalOpen, setIsQualityModalOpen] = useState(false);
  const [qualityModalTab, setQualityModalTab] = useState<'enhance' | 'duplicates'>('enhance');
  const [productPriceOverrides, setProductPriceOverrides] = useState<ProductPriceMatrixMap>(() => getLocalProductPriceMatrixMap());
  const [isExecPriceMatrixOpen, setIsExecPriceMatrixOpen] = useState(false);
  const [priceMatrixTargetDocId, setPriceMatrixTargetDocId] = useState<string | null>(null);
  const [isLoadingProducts, setIsLoadingProducts] = useState(true);
  const [productsLoadError, setProductsLoadError] = useState<ProductLoadErrorKind>(null);
  const [productsReloadNonce, setProductsReloadNonce] = useState(0);
  const [selectedFilterOptions, setSelectedFilterOptions] = useState<Record<string, string[]>>({});
  const [selectedPriceRanges, setSelectedPriceRanges] = useState<string[]>([]);
  const [selectedSizeFilters, setSelectedSizeFilters] = useState<string[]>([]);
  const [bestSellerOnly, setBestSellerOnly] = useState(false);
  const [isMobileFiltersOpen, setIsMobileFiltersOpen] = useState(false);
  const [rtsSubCategories, setRtsSubCategories] = useState<string[]>([]);
  const [copiedShareToast, setCopiedShareToast] = useState(false);
  const [pendingCloudSyncCount, setPendingCloudSyncCount] = useState(0);
  const [localSavedPhotoCount, setLocalSavedPhotoCount] = useState(0);
  const [isRecoveringLocalPhotos, setIsRecoveringLocalPhotos] = useState(false);
  const [isRetryingCloudSync, setIsRetryingCloudSync] = useState(false);
  const [cloudSyncNotice, setCloudSyncNotice] = useState<string | null>(null);
  const [deletingProductId, setDeletingProductId] = useState<string | null>(null);
  const { user, profile, isAdminSession } = useAuth();
  const isStaffOrAdmin = profile?.role === 'admin' || profile?.role === 'super_admin' || profile?.role === 'sales_executive' || profile?.role === 'employee';
  const canManageStorefront = Boolean(user && profile?.isActive && isStaffOrAdmin && isAdminSession);

  const handleDeleteStorefrontProduct = async (product: Product) => {
    const targetDocId = product.docId;
    if (!canManageStorefront || !targetDocId || targetDocId === 'alfa_workstation_default') return;
    if (deletingProductId === targetDocId) return;
    const label = (product.name || (product as any).productName || 'this product').trim();
    if (!window.confirm(`Delete "${label}" permanently?`)) return;
    setDeletingProductId(targetDocId);
    try {
      await deleteProduct(targetDocId, product.variants);
      setProducts((prev) => prev.filter((p) => (p.docId || p.id) !== targetDocId));
      setCart((prev) => prev.filter((item) => (item.product.docId || item.product.id) !== targetDocId));
      setSelectedProduct((prev) => (prev && (prev.docId || prev.id) === targetDocId ? null : prev));
    } catch (err) {
      console.error('Failed to delete product:', err);
      alert('Failed to delete product. Please try again.');
    } finally {
      setDeletingProductId((prev) => (prev === targetDocId ? null : prev));
    }
  };

  const captureWorkstationQuoteImage = async (): Promise<string | undefined> => {
    try {
      const canvas =
        (document.querySelector('canvas[data-workstation-3d-canvas="true"]') as HTMLCanvasElement | null) ||
        (document.querySelector('canvas') as HTMLCanvasElement | null);
      if (canvas && canvas.width > 0 && canvas.height > 0) {
        const maxW = 540;
        const scale = Math.min(1, maxW / canvas.width);
        const outW = Math.max(1, Math.round(canvas.width * scale));
        const outH = Math.max(1, Math.round(canvas.height * scale));
        const outCanvas = document.createElement('canvas');
        outCanvas.width = outW;
        outCanvas.height = outH;
        const ctx = outCanvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, outW, outH);
          ctx.drawImage(canvas, 0, 0, outW, outH);
          const jpeg = outCanvas.toDataURL('image/jpeg', 0.82);
          if (jpeg && jpeg.length > 500) return jpeg;
        }
      }

      // Fallback: if 2D SVG live renderer is active instead of WebGL, rasterize the SVG to JPEG
      const svgEl = document.querySelector('[data-workstation-2d-fallback="true"] svg') as SVGSVGElement | null;
      if (svgEl) {
        const serialized = new XMLSerializer().serializeToString(svgEl);
        const svgBlob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(svgBlob);
        try {
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = reject;
            el.src = url;
          });
          const outW = 720;
          const outH = Math.max(360, Math.round((img.height / Math.max(1, img.width)) * outW));
          const outCanvas = document.createElement('canvas');
          outCanvas.width = outW;
          outCanvas.height = outH;
          const ctx = outCanvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, outW, outH);
            ctx.drawImage(img, 0, 0, outW, outH);
            const jpeg = outCanvas.toDataURL('image/jpeg', 0.88);
            if (jpeg && jpeg.length > 500) return jpeg;
          }
        } finally {
          URL.revokeObjectURL(url);
        }
      }
    } catch (e) {
      console.warn('Could not capture workstation snapshot for quote:', e);
    }
    return undefined;
  };

  const handleCaptureSnapshotPicture = () => {
    const isCurrentWorkstation = isAlfaWorkstationProduct(selectedProduct);
    // If in 3D mode on a workstation, export current WebGL canvas as a crisp high-resolution PNG
    const canvas = document.querySelector('canvas') as HTMLCanvasElement | null;
    if (canvas && isCurrentWorkstation && visualizerView === '3d') {
      try {
        const dataUrl = canvas.toDataURL('image/png', 1.0);
        const link = document.createElement('a');
        const cleanName = (selectedProduct?.name || 'workstation').toLowerCase().replace(/[^a-z0-9]/g, '-');
        link.download = `${cleanName}-3d-custom-${Date.now()}.png`;
        link.href = dataUrl;
        link.click();
        setPictureToast(true);
        setTimeout(() => setPictureToast(false), 2600);
        return;
      } catch (e) {
        console.warn('Canvas snapshot error:', e);
      }
    }

    // Otherwise download the active product image
    const activeVarImg = selectedProduct?.variants?.find(v => v.id === selectedVariantId)?.imageData;
    const targetImg = activeImageSrc || activeVarImg;
    if (targetImg) {
      const link = document.createElement('a');
      const cleanName = (selectedProduct?.name || 'product').toLowerCase().replace(/[^a-z0-9]/g, '-');
      link.download = `${cleanName}-picture-${Date.now()}.png`;
      link.href = targetImg;
      link.click();
      setPictureToast(true);
      setTimeout(() => setPictureToast(false), 2600);
    }
  };
  useEffect(() => {
    const unsubBanner = subscribeToStorefrontBanner(setBannerUrl);
    const unsubRtsSubCats = subscribeToReadyToShipSubcategories(setRtsSubCategories);
    return () => {
      unsubBanner();
      unsubRtsSubCats();
    };
  }, []);

  const handleBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBannerUploadError(null);
    setIsUploadingBanner(true);
    try {
      const savedUrl = await saveStorefrontBanner(file);
      setBannerUrl(savedUrl);
    } catch (err: any) {
      console.error('Error uploading storefront banner:', err);
      setBannerUploadError(err?.message || 'Failed to upload banner image.');
    } finally {
      setIsUploadingBanner(false);
      if (bannerInputRef.current) bannerInputRef.current.value = '';
    }
  };

  const handleRemoveBanner = async () => {
    setBannerUploadError(null);
    setIsUploadingBanner(true);
    try {
      await removeStorefrontBanner();
      setBannerUrl(null);
    } catch (err: any) {
      console.error('Error removing storefront banner:', err);
      setBannerUploadError(err?.message || 'Failed to remove banner.');
    } finally {
      setIsUploadingBanner(false);
    }
  };

  useEffect(() => {
    const pid = selectedProduct?.docId || selectedProduct?.id || '';
    if (!canManageStorefront || !pid || pid === 'alfa_workstation_default') {
      setSelectedProductQrLinks([]);
      return;
    }
    let cancelled = false;
    getQrLinksForProduct(pid)
      .then((list) => {
        if (!cancelled) setSelectedProductQrLinks(list);
      })
      .catch(() => {
        if (!cancelled) setSelectedProductQrLinks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedProduct?.docId, selectedProduct?.id, canManageStorefront]);

  // Immediately display a scanned product or fetch a single doc by ID without waiting for the full catalog
  useEffect(() => {
    if (initialProduct) {
      pendingProductIdRef.current = null;
      setSelectedProduct(initialProduct);
      return;
    }
    const targetToken = initialProductToken || pendingProductIdRef.current;
    if (!targetToken || selectedProduct) return;
    pendingProductIdRef.current = targetToken;
    let cancelled = false;
    fetchProductById(targetToken).then((directProd) => {
      if (!cancelled && directProd && pendingProductIdRef.current === targetToken) {
        pendingProductIdRef.current = null;
        setSelectedProduct(directProd);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [initialProduct, initialProductToken]);

  useEffect(() => {
    const unsubExecPrices = subscribeToProductPriceMatrixOverrides(setProductPriceOverrides);
    return () => {
      unsubExecPrices();
    };
  }, []);

  useEffect(() => {
    const unsub = subscribeToProducts(setProducts, {
      live: canManageStorefront,
      forceRefresh: productsReloadNonce > 0,
      onStatus: ({ loading, error }) => {
        setIsLoadingProducts(loading);
        setProductsLoadError(error);
      },
    });
    return () => {
      unsub();
    };
  }, [canManageStorefront, productsReloadNonce]);

  useEffect(() => {
    if (!canManageStorefront) return;
    const unsubVendors = subscribeToVendors(setVendors);
    const unsubPending = subscribeToPendingCloudSyncCount(setPendingCloudSyncCount);
    void getLocalSavedProductPhotoIds().then((ids) => setLocalSavedPhotoCount(ids.length));
    return () => {
      unsubVendors();
      unsubPending();
    };
  }, [canManageStorefront]);

  const handleRecoverLocalPhotos = async () => {
    if (isRecoveringLocalPhotos || isRetryingCloudSync) return;
    setIsRecoveringLocalPhotos(true);
    setCloudSyncNotice(null);
    try {
      const recovered = await recoverLocalSavedPhotosToQueue(products);
      if (recovered.recoveredCount === 0) {
        setLocalSavedPhotoCount(0);
        setCloudSyncNotice('No saved product photos were found in this browser storage.');
        return;
      }
      setProducts(recovered.updatedProducts);
      setLocalSavedPhotoCount(recovered.recoveredCount);

      const syncRes = await retryPendingCloudSync();
      if (syncRes.quotaExceeded) {
        setCloudSyncNotice(
          syncRes.synced > 0
            ? `Recovered ${recovered.recoveredCount} photo(s) onto your screen and synced ${syncRes.synced} to cloud before hitting today's free Firestore quota. Click "Sync to Cloud Now" after midnight Pacific or after upgrading Firebase.`
            : `Recovered ${recovered.recoveredCount} photo(s) from this browser onto your screen! Click "Sync to Cloud Now" after midnight Pacific or after upgrading Firebase to save them permanently.`
        );
      } else if (syncRes.failed > 0) {
        setCloudSyncNotice(
          `Recovered ${recovered.recoveredCount} photo(s) onto your screen, synced ${syncRes.synced} to cloud, and kept ${syncRes.failed} queued.`
        );
      } else if (syncRes.synced > 0) {
        setCloudSyncNotice(`Recovered and synced all ${syncRes.synced} product photo(s) to cloud.`);
        setTimeout(() => setCloudSyncNotice(null), 5000);
      }
    } finally {
      setIsRecoveringLocalPhotos(false);
    }
  };

  const handleRetryPendingCloudSync = async () => {
    if (isRetryingCloudSync) return;
    setIsRetryingCloudSync(true);
    setCloudSyncNotice(null);
    try {
      const res = await retryPendingCloudSync();
      if (res.quotaExceeded) {
        setCloudSyncNotice(
          res.synced > 0
            ? `Synced ${res.synced} item(s), then paused because Firestore daily cloud quota is still full.`
            : 'Firestore daily cloud quota is still full. Try again after midnight Pacific or after upgrading your Firestore database.'
        );
      } else if (res.failed > 0) {
        setCloudSyncNotice(`Synced ${res.synced} item(s); ${res.failed} still waiting.`);
      } else if (res.synced > 0) {
        setCloudSyncNotice(`All ${res.synced} pending update(s) synced to cloud.`);
        setTimeout(() => setCloudSyncNotice(null), 4500);
      }
    } finally {
      setIsRetryingCloudSync(false);
    }
  };

  // Keep selectedProduct synced with live Firestore updates (e.g., after editing names, variants, or photos)
  useEffect(() => {
    if (!selectedProduct) return;
    const targetId = selectedProduct.docId || selectedProduct.id;
    if (!targetId || targetId === 'alfa_workstation_default') return;
    const fresh = products.find(p => (p.docId || p.id) === targetId);
    if (fresh) {
      const variantSig = (list?: ProductVariant[]) =>
        JSON.stringify(
          (list || []).map(v => ({
            id: v?.id,
            name: v?.name,
            color: v?.color,
            colorCode: v?.colorCode,
            comboColors: v?.comboColors,
            isColorCombo: v?.isColorCombo,
            size: v?.size,
            sideStorage: v?.sideStorage,
            electricOption: v?.electricOption,
            groupName: v?.groupName,
            price: v?.price,
            priceMode: v?.priceMode,
            imageData: v?.imageData ? v.imageData.slice(0, 64) : '',
          }))
        );
      setSelectedProduct(prev => {
        if (!prev) return prev;
        if (
          prev.updatedAt === fresh.updatedAt &&
          prev.mediaSyncedAt === fresh.mediaSyncedAt &&
          prev.productImageData === fresh.productImageData &&
          prev.thumbnailData === fresh.thumbnailData &&
          prev.name === fresh.name &&
          prev.category === fresh.category &&
          prev.description === fresh.description &&
          prev.price === fresh.price &&
          prev.tableType === fresh.tableType &&
          prev.chairType === fresh.chairType &&
          prev.subCategory === fresh.subCategory &&
          JSON.stringify(prev.tableStyles || []) === JSON.stringify(fresh.tableStyles || []) &&
          JSON.stringify(prev.suppressedStandardVariants || []) === JSON.stringify(fresh.suppressedStandardVariants || []) &&
          JSON.stringify(prev.sizeMaterialPrices || {}) === JSON.stringify(fresh.sizeMaterialPrices || {}) &&
          variantSig(prev.variants) === variantSig(fresh.variants)
        ) {
          return prev;
        }
        return fresh;
      });
    }
  }, [products, selectedProduct]);

  const handleQuickUploadProductPhotos = async (files: FileList | null) => {
    if (!files || files.length === 0 || !selectedProduct) return;
    const targetId = selectedProduct.docId || selectedProduct.id;
    if (!targetId || targetId === 'alfa_workstation_default') return;
    setIsQuickUploadingPhoto(true);
    try {
      const compressed: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const dataUrl = await compressImageFile(files[i]);
        if (dataUrl) compressed.push(dataUrl);
      }
      if (compressed.length === 0) return;

      const existing = [
        ...(selectedProductCloudMedia?.images || []),
        ...(selectedProduct.images || []),
        ...(selectedProduct.productImageData ? [selectedProduct.productImageData] : [])
      ].filter(Boolean);
      const merged = Array.from(new Set([...compressed, ...existing]));

      await updateProductData(targetId, {
        productImageData: merged[0],
        images: merged
      });

      setSelectedProductCloudMedia((prev) => ({
        primaryImage: merged[0],
        images: merged,
        spin360Images: prev?.spin360Images || [],
        variantImages: prev?.variantImages || {},
      }));
      setActiveImageSrc(merged[0]);
      setVisualizerView('photo');
    } catch (error: any) {
      console.error('Quick photo upload failed:', error);
      setCloudSyncNotice(error?.message || 'Failed to sync photo to cloud (saved on this device).');
    } finally {
      setIsQuickUploadingPhoto(false);
      if (quickPhotoInputRef.current) quickPhotoInputRef.current.value = '';
    }
  };

  const handleUploadColorVariantPhoto = async (
    file: File | null,
    targetVariant: ProductVariant | null
  ) => {
    if (!file || !targetVariant || !selectedProduct) return;
    const targetId = selectedProduct.docId || selectedProduct.id;
    if (!targetId || targetId === 'alfa_workstation_default') return;

    setIsUploadingColorPhoto(true);
    try {
      const compressedDataUrl = await compressImageFile(file);
      if (!compressedDataUrl) return;

      const updatedVariants = (selectedProduct.variants || []).map(v =>
        v && v.id === targetVariant.id ? { ...v, imageData: compressedDataUrl } : v
      );

      await updateProductData(targetId, { variants: updatedVariants });

      setSelectedProduct(prev => (prev ? { ...prev, variants: updatedVariants } : prev));
      setSelectedProductCloudMedia(prev => ({
        primaryImage: prev?.primaryImage,
        images: prev?.images || [],
        spin360Images: prev?.spin360Images || [],
        variantImages: {
          ...(prev?.variantImages || {}),
          [targetVariant.id]: compressedDataUrl,
        },
      }));
      setLastImageVariantId(targetVariant.id);
      setActiveImageSrc(compressedDataUrl);
      setVisualizerView('photo');
      setEnhanceToast(`Saved photo for ${targetVariant.color || targetVariant.name}`);
      setTimeout(() => setEnhanceToast(null), 3200);
    } catch (error: any) {
      console.error('Color variant photo upload failed:', error);
      setCloudSyncNotice(error?.message || 'Failed to upload color variant photo.');
    } finally {
      setIsUploadingColorPhoto(false);
      colorPhotoTargetVariantRef.current = null;
      if (colorPhotoInputRef.current) colorPhotoInputRef.current.value = '';
    }
  };

  const handleEnhanceSelectedProductImage = async () => {
    if (!selectedProduct || isEnhancingPhoto) return;
    const targetId = selectedProduct.docId || selectedProduct.id;
    const sourceImg =
      activeImageSrc ||
      selectedProductCloudMedia?.primaryImage ||
      selectedProduct.productImageData ||
      selectedProduct.images?.[0] ||
      selectedProduct.thumbnailData;
    if (!sourceImg) return;

    setIsEnhancingPhoto(true);
    setEnhanceToast(null);
    try {
      const enhanced = await enhanceProductImageHD(sourceImg, {
        targetSize: 1200,
        fillRatio: 0.94,
        sharpenAmount: 0.72,
        studioClarity: true,
        jpegQuality: 0.92,
      });

      setActiveImageSrc(enhanced.dataUrl);
      setVisualizerView('photo');

      if (targetId && targetId !== 'alfa_workstation_default') {
        const existingGallery = [
          ...(selectedProductCloudMedia?.images || []),
          ...(selectedProduct.images || []),
        ].filter((img) => img && img !== sourceImg && img !== selectedProduct.thumbnailData);
        const mergedGallery = [enhanced.dataUrl, ...existingGallery].slice(0, 12);

        await saveProductFile(targetId, enhanced.dataUrl).catch(() => {});
        await saveProductImages(targetId, mergedGallery).catch(() => {});

        setProducts((prev) =>
          prev.map((p) =>
            (p.docId || p.id) === targetId
              ? { ...p, productImageData: enhanced.dataUrl, images: mergedGallery }
              : p
          )
        );
        setSelectedProductCloudMedia((prev) => ({
          primaryImage: enhanced.dataUrl,
          images: mergedGallery,
          spin360Images: prev?.spin360Images || [],
          variantImages: prev?.variantImages || {},
        }));

        try {
          const fp = await computeImageFingerprint(enhanced.dataUrl);
          await updateProductData(targetId, {
            productImageData: enhanced.dataUrl,
            images: mergedGallery,
            ...(fp.dHash ? { imageHash: fp.dHash } : {}),
          });
          setEnhanceToast(
            `Upgraded to ${enhanced.outputWidth}×${enhanced.outputHeight} HD 1:1 (${enhanced.originalWidth}×${enhanced.originalHeight} → HD)`
          );
        } catch (saveErr: any) {
          const msg = String(saveErr?.message || saveErr || '');
          if (msg.toLowerCase().includes('quota') || msg.toLowerCase().includes('resource-exhausted')) {
            setEnhanceToast('Enhanced to 1200×1200 HD locally (Firestore daily quota exceeded)');
          } else {
            setEnhanceToast('Enhanced to 1200×1200 HD locally');
          }
        }
      } else {
        setEnhanceToast(`Upgraded to ${enhanced.outputWidth}×${enhanced.outputHeight} HD 1:1`);
      }

      setTimeout(() => setEnhanceToast(null), 4200);
    } catch (err: any) {
      console.error('HD image enhancement failed:', err);
      setEnhanceToast('Could not enhance this image');
      setTimeout(() => setEnhanceToast(null), 3500);
    } finally {
      setIsEnhancingPhoto(false);
    }
  };

  const handleAddProduct = async (productData: any) => {
    try {
      const normalizedData = {
        ...productData,
        name: productData.name || productData.productName || 'Untitled Product',
        productName: productData.name || productData.productName || 'Untitled Product',
        category: productData.category || (selectedCategory !== 'All' ? selectedCategory : "Workstation's"),
        ...(editingStorefrontProduct?.customizedProjectId
          ? {
              customizedProjectId: editingStorefrontProduct.customizedProjectId,
              customizedProjectName: editingStorefrontProduct.customizedProjectName
            }
          : {})
      };
      if (editingStorefrontProduct?.docId) {
        if (normalizedData.sizeMaterialPrices && isExecutiveTableCategory(normalizedData.category)) {
          const hasSizes = Array.isArray(normalizedData.variants) && normalizedData.variants.some(
            (v: any) => v && (v.variantType === 'size' || Boolean(v.size))
          );
          const low = hasSizes ? computeLowestMatrixPrice(normalizedData.sizeMaterialPrices) : 0;
          setLocalProductPriceMatrix(
            editingStorefrontProduct.docId,
            low > 0 ? normalizedData.sizeMaterialPrices : {}
          );
          if (low > 0) {
            normalizedData.price = String(low);
            normalizedData.salesRate = low;
          } else {
            const manualNum = parsePriceNumber(normalizedData.price);
            if (manualNum > 0) {
              normalizedData.salesRate = manualNum;
            }
          }
        }
        await updateProductData(editingStorefrontProduct.docId, normalizedData);
        const savedImages = Array.isArray(normalizedData.images) ? normalizedData.images.filter(Boolean) : [];
        const savedPrimary = normalizedData.productImageData || savedImages[0];
        const savedVariantImages: Record<string, string> = Array.isArray(normalizedData.variants)
          ? {}
          : { ...(selectedProductCloudMedia?.variantImages || {}) };
        for (const v of normalizedData.variants || []) {
          if (v?.id && v?.imageData) savedVariantImages[v.id] = v.imageData;
        }
        setSelectedProductCloudMedia((prev) => ({
          primaryImage: savedPrimary,
          images: savedImages,
          spin360Images: prev?.spin360Images || [],
          variantImages: savedVariantImages,
        }));
        setActiveImageSrc(savedPrimary || null);
        setEditingStorefrontProduct(null);
      } else {
        await saveProduct(normalizedData);
      }
      setIsNewProductModalOpen(false);
    } catch (error) {
      console.error("Error saving product from storefront:", error);
      throw error;
    }
  };

  const catalogOnlyProducts = products.filter(p => p && !p.customizedProjectId);

  const allProductCategories = deduplicateCategories([
    "Ready to Ship",
    ...catalogOnlyProducts.map(p => p.category || p.details?.category).filter(Boolean),
    "Office Studio", "Executive Table", "Conference Table", "Reception Table", "Workstations", "Storages", "Seating Series",
    "Homes", "Sofa/couch", "Armchairs/recliners", "Coffee table", "TV unit/entertainment console", "Side/end tables", "Dining sets", "Beds", "Wardrobes", "Domestic Almirah", "Desks",
    "Educational & Institutional", "School desks & chairs", "Library furniture", "Admin Furniture",
    "Factories & Warehouses", "Racks", "Lockers", "Customize",
    "Catalogues"
  ]);
  const categories = ['All', ...allProductCategories];
  
  // Ensure Alfa Modular Workstation is always available in catalog
  const hasAlfaWorkstation = products.some(p => {
    if (!p) return false;
    const n = (p.name || (p as any).productName || '').toLowerCase();
    return n.includes('alfa') || n.includes('alpha');
  });

  const defaultAlfaWorkstation: Product = {
    id: 'alfa_workstation_default',
    docId: 'alfa_workstation_default',
    name: "Alfa Modular Workstation Pro",
    productName: "Alfa Modular Workstation Pro",
    category: "Workstation's",
    specification: "Ergonomic modular office workstation with heavy-duty metal legs, acrylic front privacy screen, PLPB board top, and integrated flip-box wire-raceway power management.",
    description: "The Alfa Modular Workstation is engineered for modern high-productivity corporate offices. Built with high-density particle board (PLPB) with 25mm thickness, robust powder-coated steel understructure, integrated wire raceway, and front privacy screen.",
    price: "14500",
    salesRate: 14500,
    vendorId: "v_srk",
    vendorName: "SRK Modular Systems",
    createdAt: new Date(),
    variants: [
      // Sizes
      { id: 'alfa_v1', variantType: 'size', name: '1200 x 600 mm (Single Linear Desk)', size: '1200 x 600 mm', price: 14500 },
      { id: 'alfa_v2', variantType: 'size', name: '1200 x 750 mm (Deep Work Surface)', size: '1200 x 750 mm', price: 16200 },
      { id: 'alfa_v3', variantType: 'size', name: '1500 x 600 mm (Executive Length)', size: '1500 x 600 mm', price: 18500 },
      { id: 'alfa_v4', variantType: 'size', name: '1500 x 750 mm (Spacious Studio)', size: '1500 x 750 mm', price: 21000 },
      { id: 'alfa_v5', variantType: 'size', name: '1800 x 750 mm (Director Desk)', size: '1800 x 750 mm', price: 24500 },
      { id: 'alfa_v6', variantType: 'size', name: '2400 x 1200 mm (4-Person Cluster)', size: '2400 x 1200 mm (4-Person)', price: 42000 },
      // Side Storage
      { id: 'alfa_v7', variantType: 'side_storage', name: 'Mobile Pedestal 3-Drawer', sideStorage: 'Mobile Pedestal 3-Drawer', price: 3800 },
      { id: 'alfa_v8', variantType: 'side_storage', name: 'Fixed Underdesk Pedestal', sideStorage: 'Fixed Underdesk Pedestal', price: 3200 },
      { id: 'alfa_v9', variantType: 'side_storage', name: 'Side Credenza Storage Unit', sideStorage: 'Side Credenza Storage Unit', price: 6500 },
      { id: 'alfa_v10', variantType: 'side_storage', name: 'Slim CPU Holder & Drawer', sideStorage: 'Slim CPU Holder & Drawer', price: 2900 },
      // Electric
      { id: 'alfa_v11', variantType: 'electric', name: 'Dual Flip Box & Cable Raceway', electricOption: 'Dual Flip Box & Cable Raceway', price: 1800 },
      { id: 'alfa_v12', variantType: 'electric', name: 'Pop-up Power Box (USB-C & Fast Charge)', electricOption: 'Pop-up Power Box (USB-C & Fast Charge)', price: 2500 },
      { id: 'alfa_v13', variantType: 'electric', name: 'Aluminium Raceway & Wireless Charger', electricOption: 'Aluminium Raceway & Wireless Charger', price: 3400 },
      // Colors / Board Finish
      { id: 'alfa_v14', variantType: 'color', name: 'Classic Walnut', color: 'Classic Walnut', colorCode: '#4E342E', price: 0 },
      { id: 'alfa_v15', variantType: 'color', name: 'Swedish White', color: 'Swedish White', colorCode: '#F8FAFC', price: 0 },
      { id: 'alfa_v16', variantType: 'color', name: 'Natural Teak', color: 'Natural Teak', colorCode: '#8D6E63', price: 0 },
      { id: 'alfa_v17', variantType: 'color', name: 'Slate Grey', color: 'Slate Grey', colorCode: '#374151', price: 0 },
      { id: 'alfa_v18', variantType: 'color', name: 'Bavarian Beech', color: 'Bavarian Beech', colorCode: '#D7CCC8', price: 0 },
      { id: 'alfa_v19', variantType: 'color', name: 'Charcoal Black', color: 'Charcoal Black', colorCode: '#1E293B', price: 0 }
    ],
    details: {
      productName: "Alfa Modular Workstation Pro",
      category: "Workstation's",
      specification: "Ergonomic modular office workstation with heavy-duty metal legs, acrylic front privacy screen, PLPB board top, flip-box wire-raceway power management.",
      details: "The Alfa Modular Workstation is engineered for modern high-productivity corporate offices.",
      description: "The Alfa Modular Workstation is engineered for modern high-productivity corporate offices."
    }
  } as any;

  const displayProducts = hasAlfaWorkstation ? products : [defaultAlfaWorkstation, ...products];

  // Open the specific product when arriving via a shared product link (/product/<name> or /?product=<name-or-id>)
  useEffect(() => {
    const targetToken = pendingProductIdRef.current;
    if (!targetToken) return;
    const normalizedTarget = slugifyProductName(targetToken);
    const matched =
      displayProducts.find(
        p => p && getProductUrlSlug(p, displayProducts).toLowerCase() === targetToken.toLowerCase()
      ) ||
      displayProducts.find(
        p => p && normalizedTarget && slugifyProductName(p.name || (p as any).productName || '') === normalizedTarget
      ) ||
      displayProducts.find(
        p => p && ((p.docId && p.docId === targetToken) || (p.id && p.id === targetToken))
      );
    if (matched) {
      pendingProductIdRef.current = null;
      setSelectedProduct(matched);
    }
  }, [products]);

  // Keep the browser URL synced with the selected product's readable name (/product/<product-name>)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.pathname.toLowerCase().startsWith('/admin')) return;
    const url = new URL(window.location.href);
    if (selectedProduct) {
      pendingProductIdRef.current = null;
      const productSlug = getProductUrlSlug(selectedProduct, displayProducts);
      const targetPath = `/product/${encodeURIComponent(productSlug)}`;
      if (url.pathname !== targetPath || url.searchParams.has('product')) {
        url.searchParams.delete('product');
        const remainingQs = url.searchParams.toString();
        window.history.replaceState({}, '', remainingQs ? `${targetPath}?${remainingQs}` : targetPath);
      }
      const pTitle = selectedProduct.name || (selectedProduct as any).productName;
      if (pTitle) {
        document.title = `${pTitle} | SRK Modular Furniture co.`;
      }
    } else if (!pendingProductIdRef.current) {
      const isProductPath = /^\/product\/[^/?#]+\/?$/i.test(url.pathname);
      const isCollectionPath = /^\/collection\/?$/i.test(url.pathname);
      const isCataloguesPath = /^\/catalogues\/?$/i.test(url.pathname);
      if (selectedCategory === 'Collection') {
        if (!isCollectionPath || url.searchParams.has('product')) {
          url.searchParams.delete('product');
          const remainingQs = url.searchParams.toString();
          window.history.replaceState({}, '', remainingQs ? `/collection?${remainingQs}` : '/collection');
        }
        document.title = 'Customized Collection | SRK Modular Furniture co.';
      } else if (selectedCategory === 'Catalogues') {
        if (!isCataloguesPath || url.searchParams.has('product')) {
          url.searchParams.delete('product');
          const remainingQs = url.searchParams.toString();
          window.history.replaceState({}, '', remainingQs ? `/catalogues?${remainingQs}` : '/catalogues');
        }
        document.title = 'Product Catalogues | SRK Modular Furniture co.';
      } else {
        if (isProductPath || isCollectionPath || isCataloguesPath || url.searchParams.has('product')) {
          url.searchParams.delete('product');
          const remainingQs = url.searchParams.toString();
          window.history.replaceState({}, '', remainingQs ? `/?${remainingQs}` : '/');
        }
        document.title = 'SRK Modular Furniture co.';
      }
    }
  }, [selectedProduct, selectedCategory, products]);

  const hasActiveSidebarFilters =
    Object.values(selectedFilterOptions).some((arr) => arr.length > 0) ||
    selectedPriceRanges.length > 0 ||
    selectedSizeFilters.length > 0 ||
    bestSellerOnly;

  const clearSidebarFilters = () => {
    setSelectedFilterOptions({});
    setSelectedPriceRanges([]);
    setSelectedSizeFilters([]);
    setBestSellerOnly(false);
  };

  let filteredProducts = displayProducts.filter(p => {
    if (!p || p.customizedProjectId) return false;
    const pName = p.name || (p as any).productName || '';
    const pSpec = p.specification || '';
    const matchesSearch = pName.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          pSpec.toLowerCase().includes(searchQuery.toLowerCase());
    const c = p.category || p.details?.category;
    const matchesCategory = selectedCategory === 'All' || isCategoryMatch(c, selectedCategory);
    if (!matchesSearch || !matchesCategory) return false;

    if (bestSellerOnly && !p.isBestSeller) return false;

    const specText = (p.specifications || []).map(s => `${s.label} ${s.value}`).join(' ');
    const fullText = `${pName} ${pSpec} ${p.description || ''} ${p.details?.details || ''} ${specText}`.toLowerCase();

    // Active checkbox groups (Type, Style, etc.)
    for (const [groupTitle, chosen] of Object.entries(selectedFilterOptions)) {
      if (!chosen || chosen.length === 0) continue;
      const matchOption = (opt: string) => {
        const norm = opt.toLowerCase().trim();
        if (groupTitle === 'Type' && norm === 'md table') {
          return matchesTableTypeFilter(p, 'MD Table');
        }
        if (groupTitle === 'Type' && norm === 'manager table') {
          return matchesTableTypeFilter(p, 'Manager Table');
        }
        if (groupTitle === 'Type' && norm === 'executive chair') {
          return matchesChairTypeFilter(p, 'Executive Chair');
        }
        if (groupTitle === 'Type' && norm === 'staff chair') {
          return matchesChairTypeFilter(p, 'Staff Chair');
        }
        if (groupTitle === 'Type' && norm === 'visitor chair') {
          return matchesChairTypeFilter(p, 'Visitor Chair');
        }
        if (groupTitle === 'Subcategory') {
          return resolveProductSubCategory(p).toLowerCase() === norm;
        }
        if (groupTitle === 'Style' && norm === 'l-shape') {
          return matchesTableStyleFilter(p, 'L-Shape');
        }
        if (groupTitle === 'Style' && norm === 'simple') {
          return matchesTableStyleFilter(p, 'Simple');
        }
        if (groupTitle === 'Style' && norm === 'metal base') {
          return matchesTableStyleFilter(p, 'Metal Base');
        }
        if (norm === 'l-shape') {
          return fullText.includes('l-shape') || fullText.includes('l shape');
        }
        return fullText.includes(norm);
      };
      const groupMatched =
        groupTitle === 'Style' && isExecutiveTableCategory(c)
          ? chosen.every(matchOption)
          : chosen.some(matchOption);
      if (!groupMatched) return false;
    }

    // Active price ranges
    if (selectedPriceRanges.length > 0) {
      const isExec = isExecutiveTableCategory(c);
      const execMin = isExec ? getExecutiveTableLowestMatrixPrice(p, productPriceOverrides) : 0;
      const baseP =
        execMin > 0
          ? execMin
          : parsePriceNumber(p.price || p.details?.price || p.details?.perUnitPrice || p.details?.totalUnitPrice) ||
            p.salesRate ||
            0;
      const priceMatched = selectedPriceRanges.some((range) => {
        if (range === 'Under ₹10,000') return baseP > 0 && baseP < 10000;
        if (range === '₹10,000 - ₹20,000') return baseP >= 10000 && baseP <= 20000;
        if (range === '₹20,000 - ₹50,000') return baseP > 20000 && baseP <= 50000;
        if (range === 'Over ₹50,000') return baseP > 50000;
        return true;
      });
      if (!priceMatched) return false;
    }

    // Active size filters
    if (selectedSizeFilters.length > 0) {
      const variantSizeText = (p.variants || [])
        .map((v) => `${v?.size || ''} ${v?.name || ''}`)
        .join(' ')
        .toLowerCase()
        .replace(/×/g, 'x')
        .replace(/\s+/g, '');
      const combinedSizeHay = `${variantSizeText} ${fullText.replace(/×/g, 'x').replace(/\s+/g, '')}`;
      const sizeMatched = selectedSizeFilters.some((sz) => {
        const sNorm = sz.toLowerCase().replace(/\s+/g, '');
        if (sNorm === '5x2feet') return combinedSizeHay.includes('1500x600') || combinedSizeHay.includes('5x2');
        if (sNorm === '6x2.5feet') return combinedSizeHay.includes('1800x750') || combinedSizeHay.includes('6x2.5');
        if (sNorm === '7x2.5feet') return combinedSizeHay.includes('2100x750') || combinedSizeHay.includes('7x2.5');
        if (sNorm === '8x3feet') return combinedSizeHay.includes('2400x900') || combinedSizeHay.includes('8x3');
        return combinedSizeHay.includes(sNorm);
      });
      if (!sizeMatched) return false;
    }

    return true;
  });
  filteredProducts = sortBestSellersFirst(filteredProducts);

  const searchMatchingCategories = searchQuery 
    ? Array.from(new Set([
        ...allProductCategories.filter(c => (c as string).toLowerCase().includes(searchQuery.toLowerCase())),
        ...filteredProducts.map(p => p.category || p.details?.category).filter(Boolean)
      ]))
    : [];

  

  // Synchronize active variants and preselect 1 default option in each section when product changes
  useEffect(() => {
    let cancelled = false;
    const nextProdId = selectedProduct ? (selectedProduct.docId || selectedProduct.id) : null;
    const isDifferentProduct = prevSelectedProductIdRef.current !== nextProdId;
    prevSelectedProductIdRef.current = nextProdId;

    if (isDifferentProduct) {
      setLastTotalSelectionKey(null);
      setLastSelectedVariantId(null);
      setLastImageVariantId(null);
      setSelectedProductCloudMedia(null);
      setIsPhotoFullscreen(false);
    }

    if (selectedProduct) {
      if (isDifferentProduct) {
        const isProdWorkstation = isAlfaWorkstationProduct(selectedProduct);
        setVisualizerView(isProdWorkstation ? '3d' : 'photo');
        if (!isProdWorkstation) {
          setCurrentWorkstationSetup(null);
        }
      }
      const prodDocId = selectedProduct.docId || selectedProduct.id;
      const immediateProductFallback =
        selectedProduct.productImageData ||
        selectedProduct.details?.productImageData ||
        selectedProduct.images?.[0] ||
        selectedProduct.details?.images?.[0] ||
        selectedProduct.thumbnailData ||
        null;

      const all = (selectedProduct.variants || []).filter(Boolean);
      const isInitConferenceTable = isConferenceTableCategory(
        selectedProduct.category || selectedProduct.details?.category
      );
      if (all.length > 0) {
        const sizeVars = all.filter(v => v.variantType === 'size' || Boolean(v.size));
        const sideStorageVars = isInitConferenceTable
          ? []
          : all.filter(v => v.variantType === 'side_storage' || Boolean(v.sideStorage));
        const electricVars = all.filter(v => v.variantType === 'electric' || Boolean(v.electricOption));
        const colorVars = all.filter(v => v.variantType === 'color' || Boolean((v.colorCode || v.color) && !v.sideStorage && !v.electricOption && v.variantType !== 'custom'));
        const customVars = all.filter(v => v.variantType === 'custom' || Boolean(v.groupName && v.variantType !== 'color' && v.variantType !== 'size' && v.variantType !== 'side_storage' && v.variantType !== 'electric'));

        const firstSize = sizeVars[0];
        const firstStorage = sideStorageVars[0];
        const firstElectric = electricVars[0];
        const firstColor = colorVars[0];

        const initialCustomMap: Record<string, string> = {};
        const groupNames = Array.from(new Set(customVars.map(v => v.groupName || 'Additional Options')));
        const defaultCustomVars: ProductVariant[] = [];
        for (const gName of groupNames) {
          const gItem = customVars.find(v => (v.groupName || 'Additional Options') === gName);
          if (gItem) {
            initialCustomMap[gName] = gItem.id;
            defaultCustomVars.push(gItem);
          }
        }

        const firstVar = firstSize || firstColor || defaultCustomVars[0] || firstElectric || firstStorage || all[0];

        if (isDifferentProduct) {
          setSelectedSizeVariantId(firstSize ? firstSize.id : null);
          setSelectedSideStorageVariantId(firstStorage ? firstStorage.id : null);
          setSelectedSideUnitPosition('Right Side');
          setSelectedElectricVariantId(firstElectric ? firstElectric.id : null);
          setSelectedColorVariantId(firstColor ? firstColor.id : null);
          setSelectedCustomVariantIds(initialCustomMap);
          setSelectedVariantId(firstVar ? firstVar.id : null);
        }

        // Do not let side_storage (Return Storage) images override the main table photo on initial open
        const initCandidates = [
          ...(firstVar && firstVar.variantType !== 'side_storage' ? [firstVar] : []),
          ...defaultCustomVars,
          firstColor,
          firstSize,
          firstElectric,
        ].filter((v): v is ProductVariant => Boolean(v));

        (async () => {
          let resolvedImg: string | null = null;
          let resolvedVarId: string | null = null;

          for (const candidate of initCandidates) {
            if (cancelled) return;
            if (candidate.imageData) {
              resolvedImg = candidate.imageData;
              resolvedVarId = candidate.id;
              break;
            }
            const data = await getVariantFile(candidate.id);
            if (!cancelled && data) {
              resolvedImg = data;
              resolvedVarId = candidate.id;
              break;
            }
          }

          if (!resolvedImg && immediateProductFallback) {
            resolvedImg = immediateProductFallback;
          }
          if (!resolvedImg && prodDocId) {
            const pFile = await getProductFile(prodDocId);
            if (!cancelled && pFile) resolvedImg = pFile;
          }

          if (!cancelled && resolvedImg) {
            if (resolvedVarId) setLastImageVariantId(resolvedVarId);
            setActiveImageSrc(resolvedImg);
          } else if (!cancelled) {
            setActiveImageSrc(null);
          }

          // Hydrate full gallery & variant images from Firestore subcollection (works across all origins/devices)
          if (prodDocId) {
            const cloud = await loadProductMediaFromFirestore(prodDocId, !isDifferentProduct);
            if (cancelled) return;
            setSelectedProductCloudMedia(cloud);
            const cloudVarMatch = initCandidates.find(c => cloud.variantImages[c.id]);
            const bestCloudImg =
              (cloudVarMatch ? cloud.variantImages[cloudVarMatch.id] : undefined) ||
              cloud.primaryImage ||
              cloud.images[0];
            if (bestCloudImg && (!resolvedImg || resolvedImg === selectedProduct.thumbnailData || cloudVarMatch)) {
              if (cloudVarMatch) setLastImageVariantId(cloudVarMatch.id);
              setActiveImageSrc(bestCloudImg);
            }
          }
        })();
      } else {
        if (isDifferentProduct) {
          setSelectedVariantId(null);
          setSelectedSizeVariantId(null);
          setSelectedSideStorageVariantId(null);
          setSelectedElectricVariantId(null);
          setSelectedColorVariantId(null);
          setSelectedCustomVariantIds({});
        }
        setActiveImageSrc(immediateProductFallback);

        (async () => {
          if (!immediateProductFallback && prodDocId) {
            const localFile = await getProductFile(prodDocId);
            if (!cancelled && localFile) setActiveImageSrc(localFile);
          }
          if (prodDocId) {
            const cloud = await loadProductMediaFromFirestore(prodDocId, !isDifferentProduct);
            if (cancelled) return;
            setSelectedProductCloudMedia(cloud);
            const cloudBest = cloud.primaryImage || cloud.images[0];
            if (cloudBest) setActiveImageSrc(cloudBest);
          }
        })();
      }
    } else {
      setSelectedVariantId(null);
      setSelectedSizeVariantId(null);
      setSelectedSideStorageVariantId(null);
      setSelectedElectricVariantId(null);
      setSelectedColorVariantId(null);
      setSelectedCustomVariantIds({});
      setActiveImageSrc(null);
    }

    return () => {
      cancelled = true;
    };
  }, [selectedProduct]);

  // Visually deduplicate product detail gallery angles (catches uploaded Man Sitting vs featuredHoverImg,
  // variant re-uploads, or Cloud vs local copy resolution differences).
  useEffect(() => {
    let cancelled = false;
    if (!selectedProduct) {
      setDetailGalleryDropSet(new Set());
      return;
    }
    const rawCandidates: string[] = [];
    const restoredHd = resolveRestoredHdImage(
      selectedProduct.name,
      selectedProduct.specification || selectedProduct.details?.specification
    );
    if (restoredHd) rawCandidates.push(restoredHd);
    const hasCloudPrimary = Boolean(selectedProductCloudMedia?.primaryImage);
    const cloudGallery = Array.isArray(selectedProductCloudMedia?.images)
      ? selectedProductCloudMedia.images.filter(Boolean)
      : [];
    const hasCloudGallery = hasCloudPrimary || cloudGallery.length > 0;
    if (selectedProductCloudMedia?.primaryImage && !restoredHd) {
      rawCandidates.push(selectedProductCloudMedia.primaryImage);
    }
    if (cloudGallery.length > 0) rawCandidates.push(...cloudGallery);
    if (!hasCloudGallery) {
      if (!restoredHd && selectedProduct.productImageData && selectedProduct.productImageData !== selectedProduct.thumbnailData) {
        rawCandidates.push(selectedProduct.productImageData);
      }
      if (selectedProduct.details?.productImageData) rawCandidates.push(selectedProduct.details.productImageData);
      if (Array.isArray(selectedProduct.images)) {
        selectedProduct.images.forEach((img) => {
          if (img && img !== selectedProduct.thumbnailData) rawCandidates.push(img);
        });
      }
      if (Array.isArray(selectedProduct.details?.images)) rawCandidates.push(...selectedProduct.details.images);
    }
    if (Array.isArray(selectedProduct.variants)) {
      const isSimple = resolveProductTableStyles(selectedProduct).includes('Simple');
      const isConf = isConferenceTableCategory(selectedProduct.category || selectedProduct.details?.category);
      selectedProduct.variants.forEach((v) => {
        if ((isSimple || isConf) && (v.variantType === 'side_storage' || Boolean(v.sideStorage))) return;
        const vImg = v.imageData || selectedProductCloudMedia?.variantImages?.[v.id];
        if (vImg && !rawCandidates.includes(vImg)) rawCandidates.push(vImg);
      });
    }
    const uniqueRaw = Array.from(new Set(rawCandidates.filter(Boolean)));
    const featuredHoverImg = resolveFeaturedHoverImage(selectedProduct.name);
    if (featuredHoverImg && !uniqueRaw.includes(featuredHoverImg)) {
      if (uniqueRaw.length >= 1) {
        uniqueRaw.splice(1, 0, featuredHoverImg);
      } else {
        uniqueRaw.push(featuredHoverImg);
      }
    }
    if (uniqueRaw.length <= 1) {
      setDetailGalleryDropSet(new Set());
      return;
    }
    void dedupeImagesVisual(uniqueRaw).then((kept) => {
      if (cancelled) return;
      const keptSet = new Set(kept);
      const drops = new Set(uniqueRaw.filter((u) => !keptSet.has(u)));
      setDetailGalleryDropSet(drops);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedProduct, selectedProductCloudMedia]);

  const activateVariantImage = async (variant: ProductVariant) => {
    setSelectedVariantId(variant.id);
    setLastSelectedVariantId(variant.id);
    if (variant.imageData) {
      setLastImageVariantId(variant.id);
      setActiveImageSrc(variant.imageData);
      return;
    }
    const cloudVarImg = selectedProductCloudMedia?.variantImages?.[variant.id];
    if (cloudVarImg) {
      setLastImageVariantId(variant.id);
      setActiveImageSrc(cloudVarImg);
      return;
    }
    try {
      const storedImage = await getVariantFile(variant.id);
      if (storedImage) {
        setLastImageVariantId(variant.id);
        setActiveImageSrc(storedImage);
        return;
      }
      const prodDocId = selectedProduct?.docId || selectedProduct?.id;
      if (prodDocId) {
        const cloud = await loadProductMediaFromFirestore(prodDocId);
        setSelectedProductCloudMedia(cloud);
        if (cloud.variantImages[variant.id]) {
          setLastImageVariantId(variant.id);
          setActiveImageSrc(cloud.variantImages[variant.id]);
          return;
        }
      }
    } catch (e) {
      console.warn('Could not load variant image', e);
    }
  };

  const addToCart = (
    product: Product, 
    workstationSetup?: any, 
    variant?: ProductVariant,
    configuredPrice?: number,
    selectedOptionsSummary?: string,
    imageSrc?: string,
    selectedVariantIds?: string[]
  ) => {
    setCart(prev => {
      const isWorkstation = isAlfaWorkstationProduct(product);
      const effectiveWsSetup = isWorkstation ? workstationSetup : undefined;
      const finalPrice = configuredPrice ?? (
        isWorkstation && effectiveWsSetup?.calculatedPrice 
          ? effectiveWsSetup.calculatedPrice 
          : undefined
      );

      const setupKey = effectiveWsSetup 
        ? `_${effectiveWsSetup.dimensions}_${effectiveWsSetup.material}_${effectiveWsSetup.thickness}_${effectiveWsSetup.tableTopColor}_${effectiveWsSetup.screenColor}_${effectiveWsSetup.middlePartition}_${effectiveWsSetup.legColor}_${effectiveWsSetup.legSize}_${effectiveWsSetup.legStyle}_${effectiveWsSetup.includeMiddleLeg !== false ? 'midleg' : 'nomidleg'}` 
        : (selectedOptionsSummary ? `_${selectedOptionsSummary}` : '');

      const cartItemId = `${product.docId || product.id}_${variant?.id || 'base'}${setupKey}`;
      const existing = prev.find(item => item.id === cartItemId);
      if (existing) {
        return prev.map(item =>
          item.id === cartItemId
            ? { ...item, quantity: item.quantity + 1, imageSrc: imageSrc || item.imageSrc }
            : item
        );
      }
      return [...prev, { 
        id: cartItemId, 
        product, 
        quantity: 1, 
        workstationSetup: effectiveWsSetup ? { ...effectiveWsSetup, calculatedPrice: finalPrice } : undefined, 
        selectedVariant: variant,
        selectedVariantIds,
        imageSrc: imageSrc || variant?.imageData,
        configuredPrice: finalPrice,
        selectedOptionsSummary: selectedOptionsSummary || (variant ? (variant.size || variant.name) : undefined)
      }];
    });
  };

  const removeFromCart = (cartItemId: string) => {
    setCart(prev => prev.filter(item => item.id !== cartItemId && item.product.docId !== cartItemId));
  };

  const cartTotal = cart.reduce((total, item) => {
    let price = 0;
    if (item.configuredPrice !== undefined && item.configuredPrice !== null) {
      price = item.configuredPrice;
    } else if (item.workstationSetup?.calculatedPrice) {
      price = item.workstationSetup.calculatedPrice;
    } else if (item.selectedVariant) {
      const p = typeof item.selectedVariant.price === 'string' 
        ? parseFloat(item.selectedVariant.price.replace(/[^0-9.]/g, '')) 
        : item.selectedVariant.price;
      price = p || 0;
    } else {
      const priceStr = item.product.details?.perUnitPrice || item.product.details?.totalUnitPrice || item.product.price || '0';
      price = parseFloat(priceStr.replace(/[^0-9.]/g, '')) || 0;
    }
    return total + price * item.quantity;
  }, 0);


  return (
    <div className={`${selectedProduct ? 'bg-white' : 'bg-slate-50'} min-h-screen font-sans flex flex-col -mx-0 -mt-0 -mb-12`}>
      {/* Header */}
      <header className="bg-white text-slate-900 sticky top-0 z-50 border-b border-slate-200/90 shadow-2xs">
        <div className="max-w-[1920px] mx-auto px-4 sm:px-6 lg:px-10">
          <div className="flex items-center justify-between h-20 md:h-22">
            <div className="flex items-center gap-6">
              <button 
                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                className="lg:hidden p-2 text-slate-700 hover:text-red-600 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
                aria-label="Toggle Navigation Menu"
              >
                {isMobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
              </button>
              <div 
                className="cursor-pointer flex items-center" 
                onClick={() => {
                  setSelectedCategory('All');
                  setSelectedProduct(null);
                  setSearchQuery('');
                }}
              >
                <img src="/logo.png" alt="SRK Modular Furniture co" className="h-14 md:h-18 w-auto object-contain" />
              </div>
            </div>
            
            <div
              ref={desktopNavRef}
              className="hidden lg:flex items-center space-x-6 xl:space-x-8 flex-1 justify-center flex-wrap"
            >
              {[
                {
                  name: 'Office Studio',
                  subItems: ["Executive Table", "Conference Table", "Reception Table", "Workstations", "Storages", "Seating Series"]
                },
                {
                  name: 'Homes',
                  subItems: ["Sofa/couch", "Armchairs/recliners", "Coffee table", "TV unit/entertainment console", "Side/end tables", "Dining sets", "Beds", "Wardrobes", "Domestic Almirah", "Desks"]
                },
                {
                  name: 'Educational & Institutional',
                  subItems: ["School desks & chairs", "Library furniture", "Admin Furniture"]
                },
                {
                  name: 'Factories & Warehouses',
                  subItems: ["Racks", "Lockers", "Customize"]
                },
                { name: 'Ready to Ship' },
                { name: 'Catalogues' },
                { name: 'Collection' }
              ].map(item => {
                const isSubActive = Boolean(item.subItems?.includes(selectedCategory));
                const isNavActive = selectedCategory === item.name || isSubActive;
                const isDropdownOpen = openDesktopNav === item.name;
                return (
                  <div
                    key={item.name}
                    className="relative"
                    onMouseEnter={() => {
                      if (item.subItems && lastNavPointerTypeRef.current === 'mouse') {
                        setOpenDesktopNav(item.name);
                      }
                    }}
                    onMouseLeave={() => {
                      if (lastNavPointerTypeRef.current === 'mouse') {
                        setOpenDesktopNav((prev) => (prev === item.name ? null : prev));
                      }
                    }}
                  >
                    <button
                      type="button"
                      onPointerDown={(e) => {
                        lastNavPointerTypeRef.current = e.pointerType || 'mouse';
                      }}
                      onClick={() => {
                        const isTouch =
                          lastNavPointerTypeRef.current === 'touch' ||
                          lastNavPointerTypeRef.current === 'pen';
                        if (item.subItems && isTouch) {
                          // On tablet/touch: first tap opens the subcategory menu; tapping again closes it
                          setOpenDesktopNav((prev) => (prev === item.name ? null : item.name));
                          return;
                        }
                        setSelectedCategory(item.name);
                        setSelectedProduct(null);
                        setSearchQuery('');
                        setOpenDesktopNav(null);
                      }}
                      aria-expanded={item.subItems ? isDropdownOpen : undefined}
                      aria-haspopup={item.subItems ? 'menu' : undefined}
                      className={`text-[12px] font-bold uppercase tracking-wider transition-colors whitespace-nowrap h-20 md:h-22 flex items-center gap-1 cursor-pointer ${
                        isNavActive || isDropdownOpen
                          ? 'text-red-600 font-black'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <span>{item.name}</span>
                      {item.subItems && (
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform duration-200 ${
                            isDropdownOpen ? 'rotate-180 text-red-600' : 'opacity-70'
                          }`}
                        />
                      )}
                    </button>
                    {item.subItems && (
                      <div
                        className={`absolute left-0 top-[100%] w-64 bg-white border border-slate-200 shadow-xl rounded-b-xl transition-all duration-200 z-50 py-2 border-t-2 border-t-red-600 flex flex-col ${
                          isDropdownOpen
                            ? 'opacity-100 visible translate-y-0 pointer-events-auto'
                            : 'opacity-0 invisible -translate-y-1 pointer-events-none'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCategory(item.name);
                            setSelectedProduct(null);
                            setSearchQuery('');
                            setOpenDesktopNav(null);
                          }}
                          className={`block w-full text-left px-5 py-2.5 text-xs font-bold uppercase tracking-wide border-b border-slate-100 transition-colors cursor-pointer ${
                            selectedCategory === item.name
                              ? 'text-red-600 bg-red-50/50'
                              : 'text-slate-800 hover:bg-slate-50 hover:text-red-600'
                          }`}
                        >
                          All {item.name}
                        </button>
                        {item.subItems.map(sub => (
                          <button
                            key={sub}
                            type="button"
                            onClick={() => {
                              setSelectedCategory(sub);
                              setSelectedProduct(null);
                              setSearchQuery('');
                              setOpenDesktopNav(null);
                            }}
                            className={`block w-full text-left px-5 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                              selectedCategory === sub
                                ? 'bg-red-50/70 text-red-600 font-semibold'
                                : 'text-slate-700 hover:bg-slate-50 hover:text-red-600'
                            }`}
                          >
                            {sub}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex items-center gap-3">
              {canManageStorefront && (
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenAdminPanel) {
                      onOpenAdminPanel('Products');
                    } else if (setActiveTab) {
                      window.history.pushState({}, '', '/admin');
                      setActiveTab('Products');
                    }
                  }}
                  className="hidden md:flex items-center gap-2 px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
                >
                  Admin Panel
                </button>
              )}
              <button 
                className="relative p-2.5 text-slate-700 hover:text-red-600 transition-colors rounded-xl hover:bg-slate-100 cursor-pointer" 
                onClick={() => setIsCartOpen(true)}
                title="View Shopping Cart"
              >
                <ShoppingCart className="w-5 h-5" />
                {cart.length > 0 && (
                  <span className="absolute top-1 right-1 w-4 h-4 bg-red-600 text-white text-[10px] font-bold flex items-center justify-center rounded-full border border-white">
                    {cart.reduce((sum, item) => sum + item.quantity, 0)}
                  </span>
                )}
              </button>
              <div className="relative hidden sm:block">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input 
                  type="text" 
                  placeholder={
                    selectedCategory === 'Collection'
                      ? 'Search customized quotations...'
                      : selectedCategory === 'Catalogues'
                      ? 'Search catalogue PDFs...'
                      : 'Search modular furniture...'
                  }
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (e.target.value) {
                      setSelectedProduct(null);
                    }
                  }}
                  className="bg-slate-100/90 border border-slate-200/80 text-slate-900 rounded-xl pl-9 pr-4 py-2 text-xs focus:outline-none focus:border-red-500 focus:bg-white focus:ring-2 focus:ring-red-500/20 transition-all w-52 placeholder:text-slate-400"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Mobile & Tablet Quick Category Strip (with expandable subcategory bar) */}
        {(() => {
          const tabletNavItems: Array<{ name: string; subItems?: string[] }> = [
            { name: 'All' },
            { name: 'Ready to Ship' },
            {
              name: 'Office Studio',
              subItems: ["Executive Table", "Conference Table", "Reception Table", "Workstations", "Storages", "Seating Series"]
            },
            {
              name: 'Homes',
              subItems: ["Sofa/couch", "Armchairs/recliners", "Coffee table", "TV unit/entertainment console", "Side/end tables", "Dining sets", "Beds", "Wardrobes", "Domestic Almirah", "Desks"]
            },
            {
              name: 'Educational & Institutional',
              subItems: ["School desks & chairs", "Library furniture", "Admin Furniture"]
            },
            {
              name: 'Factories & Warehouses',
              subItems: ["Racks", "Lockers", "Customize"]
            },
            { name: 'Catalogues' },
            { name: 'Collection' }
          ];
          const activeSubNavGroup = tabletNavItems.find(
            (it) => it.subItems && openTabletSubNav === it.name
          );

          return (
            <div className="lg:hidden border-t border-slate-100 bg-white">
              <div className="px-3 py-2 overflow-x-auto">
                <div className="flex items-center gap-2 min-w-max">
                  {tabletNavItems.map((catItem) => {
                    const hasSubs = Boolean(catItem.subItems && catItem.subItems.length > 0);
                    const isSubOpen = activeSubNavGroup?.name === catItem.name;
                    const isActive =
                      selectedCategory === catItem.name ||
                      Boolean(catItem.subItems?.includes(selectedCategory));
                    return (
                      <button
                        key={catItem.name}
                        type="button"
                        onClick={() => {
                          setIsMobileMenuOpen(false);
                          if (hasSubs) {
                            if (openTabletSubNav === catItem.name) {
                              setOpenTabletSubNav(null);
                            } else {
                              setOpenTabletSubNav(catItem.name);
                              setSelectedCategory(catItem.name);
                              setSelectedProduct(null);
                              setSearchQuery('');
                            }
                            return;
                          }
                          setOpenTabletSubNav(null);
                          setSelectedCategory(catItem.name);
                          setSelectedProduct(null);
                          setSearchQuery('');
                        }}
                        aria-expanded={hasSubs ? isSubOpen : undefined}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wide whitespace-nowrap transition-colors cursor-pointer ${
                          isActive || isSubOpen
                            ? 'bg-red-600 text-white shadow-2xs'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        <span>{catItem.name}</span>
                        {hasSubs && (
                          <ChevronDown
                            className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                              isSubOpen ? 'rotate-180' : ''
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {activeSubNavGroup?.subItems && (
                <div className="border-t border-slate-100 bg-slate-50/90 px-3 py-2 overflow-x-auto">
                  <div className="flex items-center gap-1.5 min-w-max">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCategory(activeSubNavGroup.name);
                        setSelectedProduct(null);
                        setSearchQuery('');
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                        selectedCategory === activeSubNavGroup.name
                          ? 'bg-slate-900 text-white shadow-2xs'
                          : 'bg-white text-slate-700 border border-slate-200 hover:border-red-300 hover:text-red-600'
                      }`}
                    >
                      All {activeSubNavGroup.name}
                    </button>
                    {activeSubNavGroup.subItems.map((sub) => {
                      const isSubSelected = selectedCategory === sub;
                      return (
                        <button
                          key={sub}
                          type="button"
                          onClick={() => {
                            setSelectedCategory(sub);
                            setSelectedProduct(null);
                            setSearchQuery('');
                          }}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                            isSubSelected
                              ? 'bg-red-600 text-white font-semibold shadow-2xs'
                              : 'bg-white text-slate-700 border border-slate-200 hover:border-red-300 hover:text-red-600'
                          }`}
                        >
                          {sub}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setOpenTabletSubNav(null)}
                      className="ml-1 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
                      aria-label="Close subcategories"
                      title="Hide subcategories"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Mobile Navigation Drawer */}
        {isMobileMenuOpen && (
          <div className="lg:hidden bg-white border-b border-slate-200 px-4 py-4 space-y-4 shadow-xl max-h-[calc(100dvh-8.5rem)] overflow-y-auto overscroll-contain pb-8">
            <div className="relative sm:hidden">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder="Search modular furniture..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (e.target.value) {
                    setSelectedProduct(null);
                  }
                }}
                className="w-full bg-slate-100 border border-slate-200 text-slate-900 rounded-xl pl-9 pr-4 py-2 text-xs focus:outline-none focus:border-red-500 focus:bg-white"
              />
            </div>
            {[
              { name: 'Ready to Ship' },
              {
                name: 'Office Studio',
                subItems: ["Executive Table", "Conference Table", "Reception Table", "Workstations", "Storages", "Seating Series"]
              },
              {
                name: 'Homes',
                subItems: ["Sofa/couch", "Armchairs/recliners", "Coffee table", "TV unit/entertainment console", "Side/end tables", "Dining sets", "Beds", "Wardrobes", "Domestic Almirah", "Desks"]
              },
              {
                name: 'Educational & Institutional',
                subItems: ["School desks & chairs", "Library furniture", "Admin Furniture"]
              },
              {
                name: 'Factories & Warehouses',
                subItems: ["Racks", "Lockers", "Customize"]
              },
              { name: 'Catalogues' },
              { name: 'Collection' }
            ].map(item => (
              <div key={item.name} className="space-y-1">
                <button
                  onClick={() => {
                    setSelectedCategory(item.name);
                    setSelectedProduct(null);
                    setSearchQuery('');
                    setIsMobileMenuOpen(false);
                  }}
                  className={`w-full text-left font-bold text-sm uppercase tracking-wide py-1.5 transition-colors ${
                    selectedCategory === item.name
                      ? 'text-red-600'
                      : 'text-slate-800 hover:text-red-600'
                  }`}
                >
                  {item.name}
                </button>
                {item.subItems && (
                  <div className="pl-4 border-l-2 border-red-100 space-y-1">
                    {item.subItems.map(sub => (
                      <button
                        key={sub}
                        onClick={() => {
                          setSelectedCategory(sub);
                          setSelectedProduct(null);
                          setSearchQuery('');
                          setIsMobileMenuOpen(false);
                        }}
                        className={`block w-full text-left text-xs py-1 transition-colors ${
                          selectedCategory === sub
                            ? 'text-red-600 font-semibold'
                            : 'text-slate-600 hover:text-red-600'
                        }`}
                      >
                        {sub}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            <div className="pt-3 border-t border-slate-100">
              {canManageStorefront && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    if (onOpenAdminPanel) {
                      onOpenAdminPanel('Products');
                    } else if (setActiveTab) {
                      window.history.pushState({}, '', '/admin');
                      setActiveTab('Products');
                    }
                  }}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Admin Panel
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Hero Section */}
      {!searchQuery && selectedCategory === 'All' && (bannerUrl || canManageStorefront) && (
        <div className="relative w-full overflow-hidden bg-slate-100 min-h-[200px] md:min-h-[380px] lg:min-h-[460px] flex items-center justify-center group">
          {canManageStorefront && (
            <input
              ref={bannerInputRef}
              type="file"
              accept="image/*"
              onChange={handleBannerUpload}
              className="hidden"
            />
          )}
          {bannerUrl ? (
            <>
              <img src={bannerUrl} alt="Storefront Banner" className="w-full h-full object-cover absolute inset-0" />
              {canManageStorefront && (
                <div className="absolute bottom-4 right-4 z-10 flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                  <button
                    type="button"
                    disabled={isUploadingBanner}
                    onClick={() => bannerInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white/95 hover:bg-white text-slate-800 text-xs font-semibold shadow-md border border-slate-200 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isUploadingBanner ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    Change Banner
                  </button>
                  <button
                    type="button"
                    disabled={isUploadingBanner}
                    onClick={handleRemoveBanner}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-white/95 hover:bg-rose-600 text-rose-600 hover:text-white text-xs font-semibold shadow-md border border-slate-200 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <X className="w-3.5 h-3.5" />
                    Remove
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="text-slate-400 flex flex-col items-center p-6 text-center">
              <ImagePlus className="w-12 h-12 mb-2 opacity-50" />
              <p className="font-medium uppercase tracking-widest text-sm opacity-60 mb-4">No Banner Uploaded</p>
              <button
                type="button"
                disabled={isUploadingBanner}
                onClick={() => bannerInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-50"
              >
                {isUploadingBanner ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Uploading Banner...
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4" />
                    Upload Banner Image
                  </>
                )}
              </button>
              {bannerUploadError && (
                <p className="text-xs text-rose-600 font-medium mt-2">{bannerUploadError}</p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full max-w-none px-4 sm:px-8 lg:px-12 py-5 lg:py-7">
        {canManageStorefront && (pendingCloudSyncCount > 0 || cloudSyncNotice) && (
          <div className="max-w-[1520px] mx-auto mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm text-amber-950">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span className="font-medium">
                {cloudSyncNotice ||
                  `${pendingCloudSyncCount} product photo update${pendingCloudSyncCount === 1 ? '' : 's'} saved on this device and waiting to sync to cloud.`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {pendingCloudSyncCount > 0 && (
                <button
                  type="button"
                  disabled={isRetryingCloudSync}
                  onClick={() => void handleRetryPendingCloudSync()}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-black text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {isRetryingCloudSync ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>{isRetryingCloudSync ? 'Syncing...' : 'Sync to Cloud Now'}</span>
                </button>
              )}
              {cloudSyncNotice && (
                <button
                  type="button"
                  onClick={() => setCloudSyncNotice(null)}
                  className="p-1 text-amber-700 hover:text-amber-950 cursor-pointer"
                  aria-label="Dismiss notice"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}
        {selectedProduct ? (
          <div className="max-w-[1520px] mx-auto w-full">
            {/* Breadcrumbs */}
            <nav aria-label="Breadcrumb" className="flex items-center text-xs sm:text-[13px] font-medium text-slate-500 mb-6 flex-wrap gap-y-1">
              <span
                className="cursor-pointer hover:text-slate-900 transition-colors"
                onClick={() => {
                  if (selectedProduct.customizedProjectId) {
                    setSelectedCategory('All');
                  }
                  setSelectedProduct(null);
                }}
              >
                Home
              </span>
              <ChevronRight className="w-3.5 h-3.5 mx-1.5 text-slate-400 shrink-0" />
              {selectedProduct.customizedProjectId ? (
                <>
                  <span
                    className="cursor-pointer hover:text-slate-900 transition-colors"
                    onClick={() => {
                      setSelectedCategory('Collection');
                      setSelectedProduct(null);
                    }}
                  >
                    Collection
                  </span>
                  {selectedProduct.customizedProjectName && (
                    <>
                      <ChevronRight className="w-3.5 h-3.5 mx-1.5 text-slate-400 shrink-0" />
                      <span
                        className="cursor-pointer hover:text-slate-900 transition-colors"
                        onClick={() => {
                          setSelectedCategory('Collection');
                          setSelectedProduct(null);
                        }}
                      >
                        {selectedProduct.customizedProjectName}
                      </span>
                    </>
                  )}
                </>
              ) : (
                <span className="cursor-pointer hover:text-slate-900 transition-colors" onClick={() => {
                  setSelectedCategory(selectedProduct.category || 'All');
                  setSelectedProduct(null);
                }}>
                  {selectedProduct.category || 'Products'}
                </span>
              )}
              <ChevronRight className="w-3.5 h-3.5 mx-1.5 text-slate-400 shrink-0" />
              <span className="font-semibold text-slate-900 truncate">{selectedProduct.name}</span>
            </nav>

            <div className="flex flex-col lg:flex-row gap-8 lg:gap-12 items-start">
              {/* Left: Gallery & 3D Visualizer Column */}
              {(() => {
                const isWorkstation = isAlfaWorkstationProduct(selectedProduct);
                const isExecutiveTable = !isWorkstation && !selectedProduct.customizedProjectId && isExecutiveTableCategory(
                  selectedProduct.category || selectedProduct.details?.category
                );
                const isConferenceTable = !isWorkstation && !selectedProduct.customizedProjectId && isConferenceTableCategory(
                  selectedProduct.category || selectedProduct.details?.category
                );
                const isPhotoMode = !isWorkstation || visualizerView === 'photo';
                const allVariants = (selectedProduct.variants || []).filter(Boolean);
                const allSizeVariants = allVariants.filter(v => v.variantType === 'size' || Boolean(v.size));
                const sideStorageVariants = isConferenceTable
                  ? []
                  : allVariants.filter(v => v.variantType === 'side_storage' || Boolean(v.sideStorage));
                const electricVariants = allVariants.filter(v => v.variantType === 'electric' || Boolean(v.electricOption));
                const colorVariants = allVariants.filter(v => v.variantType === 'color' || Boolean((v.colorCode || v.color) && !v.sideStorage && !v.electricOption && v.variantType !== 'custom'));
                const customVariants = allVariants.filter(v => v.variantType === 'custom' || Boolean(v.groupName && v.variantType !== 'color' && v.variantType !== 'size' && v.variantType !== 'side_storage' && v.variantType !== 'electric'));

                const resolveColorSwatchHex = resolveColorHexForLabel;

                // Dynamically adjust size options when side storage, color, or option choices change
                const sizeVariants = (() => {
                  let list = allSizeVariants;
                  if (selectedSideStorageVariantId) {
                    const activeStorage = sideStorageVariants.find(s => s.id === selectedSideStorageVariantId);
                    if (activeStorage) {
                      const storageText = (activeStorage.sideStorage || activeStorage.name || '').toLowerCase().trim();
                      if (storageText) {
                        const matched = allSizeVariants.filter(v => {
                          const vStorage = (v.sideStorage || v.name || '').toLowerCase();
                          return vStorage.includes(storageText) || storageText.includes(vStorage);
                        });
                        if (matched.length > 0) list = matched;
                      }
                    }
                  }
                  if (selectedColorVariantId) {
                    const activeColor = colorVariants.find(c => c.id === selectedColorVariantId);
                    if (activeColor) {
                      const colorText = (activeColor.color || activeColor.name || '').toLowerCase().trim();
                      if (colorText) {
                        const matched = list.filter(v => {
                          const vColor = (v.color || v.name || '').toLowerCase();
                          return vColor.includes(colorText) || colorText.includes(vColor);
                        });
                        if (matched.length > 0) list = matched;
                      }
                    }
                  }
                  return list;
                })();

                const isSimpleTableStyle = matchesTableStyleFilter(selectedProduct, 'Simple');
                const hideReturnStorage = isSimpleTableStyle || isConferenceTable;
                const activeSizeVar = sizeVariants.find(v => v.id === selectedSizeVariantId) || sizeVariants[0];
                const activeStorageVar = hideReturnStorage
                  ? undefined
                  : sideStorageVariants.find(v => v.id === selectedSideStorageVariantId);
                const activeElectricVar = electricVariants.find(v => v.id === selectedElectricVariantId);
                const activeColorVar = colorVariants.find(v => v.id === selectedColorVariantId);

                const baseProductPrice =
                  parsePriceNumber(selectedProduct.price || selectedProduct.details?.price || selectedProduct.details?.perUnitPrice || selectedProduct.details?.totalUnitPrice) ||
                  selectedProduct.salesRate ||
                  0;

                const selectedCustomEntries = (() => {
                  const grouped = customVariants.reduce((acc, v) => {
                    const g = v.groupName || 'Additional Options';
                    if (!acc[g]) acc[g] = [];
                    acc[g].push(v);
                    return acc;
                  }, {} as Record<string, ProductVariant[]>);
                  return Object.entries(grouped).map(([gName, vList]) => {
                    const selId = selectedCustomVariantIds[gName];
                    const matched = vList.find(v => v.id === selId) || vList[0];
                    return { gName, variant: matched };
                  }).filter((entry): entry is { gName: string; variant: ProductVariant } => Boolean(entry.variant));
                })();

                const firstCustomSelectedVar = selectedCustomEntries[0]?.variant;
                const activeVariant = activeSizeVar || activeStorageVar || activeElectricVar || activeColorVar || firstCustomSelectedVar || allVariants[0];

                const workstationCalculatedPrice = isWorkstation && currentWorkstationSetup?.calculatedPrice ? currentWorkstationSetup.calculatedPrice : null;

                const isSelectedExecutiveTable = isExecutiveTableCategory(
                  selectedProduct.category || selectedProduct.details?.category
                );
                const activeMaterialEntry = selectedCustomEntries.find((e) => /material/i.test(e.gName));
                const activeMaterialLabel = activeMaterialEntry?.variant?.name || 'PLPB';
                const activeExecMatrixPrice = isSelectedExecutiveTable
                  ? resolveExecutiveTableMatrixPrice(
                      selectedProduct,
                      activeSizeVar?.size || activeSizeVar?.name,
                      activeMaterialLabel,
                      productPriceOverrides
                    )
                  : 0;

                let currentPrice = 0;
                if (isWorkstation && workstationCalculatedPrice) {
                  currentPrice = workstationCalculatedPrice;
                } else {
                  const totalCandidates: { key: string; price: number }[] = [];
                  let addonTotal = 0;

                  if (activeSizeVar) {
                    const sPrice = parsePriceNumber(activeSizeVar.price);
                    if (sPrice > 0) totalCandidates.push({ key: 'size', price: sPrice });
                  }

                  if (activeColorVar) {
                    const cPrice = parsePriceNumber(activeColorVar.price);
                    const cMode = resolveVariantPriceMode(activeColorVar, baseProductPrice);
                    if (cPrice > 0) {
                      if (cMode === 'total') {
                        totalCandidates.push({ key: 'color', price: cPrice });
                      } else {
                        addonTotal += cPrice;
                      }
                    }
                  }

                  if (activeStorageVar) {
                    const stPrice = parsePriceNumber(activeStorageVar.price);
                    const stMode = resolveVariantPriceMode(activeStorageVar, baseProductPrice);
                    if (stPrice > 0) {
                      if (stMode === 'total') totalCandidates.push({ key: 'side_storage', price: stPrice });
                      else addonTotal += stPrice;
                    }
                  }

                  if (activeElectricVar) {
                    const elPrice = parsePriceNumber(activeElectricVar.price);
                    const elMode = resolveVariantPriceMode(activeElectricVar, baseProductPrice);
                    if (elPrice > 0) {
                      if (elMode === 'total') totalCandidates.push({ key: 'electric', price: elPrice });
                      else addonTotal += elPrice;
                    }
                  }

                  selectedCustomEntries.forEach(({ gName, variant }) => {
                    const cPrice = parsePriceNumber(variant.price);
                    const cMode = resolveVariantPriceMode(variant, baseProductPrice);
                    if (cPrice > 0) {
                      if (cMode === 'total') {
                        totalCandidates.push({ key: `custom:${gName}`, price: cPrice });
                      } else {
                        addonTotal += cPrice;
                      }
                    }
                  });

                  const pickedTotalCandidate =
                    (lastTotalSelectionKey && totalCandidates.find(c => c.key === lastTotalSelectionKey)) ||
                    totalCandidates.find(c => c.key === 'size') ||
                    totalCandidates.find(c => c.key.startsWith('custom:')) ||
                    totalCandidates[0];

                  const resolvedBase =
                    isSelectedExecutiveTable && activeExecMatrixPrice > 0
                      ? activeExecMatrixPrice
                      : pickedTotalCandidate
                      ? pickedTotalCandidate.price
                      : baseProductPrice;
                  currentPrice = resolvedBase + addonTotal;
                }

                const activeReturnStorageSize = !hideReturnStorage
                  ? activeSizeVar?.returnStorageSize ||
                    (isExecutiveTableCategory(selectedProduct.category || selectedProduct.details?.category)
                      ? getExecutiveTableReturnStorageSize(activeSizeVar?.size || activeSizeVar?.name)
                      : null)
                  : null;

                const summaryParts: string[] = [];
                if (isWorkstation && currentWorkstationSetup) {
                  const ws = currentWorkstationSetup;
                  if (ws.dimensions) summaryParts.push(`Size: ${ws.dimensions}`);
                  if (ws.material || ws.thickness) {
                    summaryParts.push(`Material: ${ws.material || 'PLPB'} (${ws.thickness || '25 mm'})`);
                  }
                  if (ws.tableTopColor) summaryParts.push(`Top Finish: ${ws.tableTopColor}`);
                  if (ws.metalPipeThickness || ws.legStyle) {
                    const widthParsed = parseMm(ws.widthPerPerson || ws.dimensions, 1200);
                    const middleLegNote =
                      widthParsed === 1800
                        ? ws.includeMiddleLeg === false
                          ? ' • Middle Leg: Excluded'
                          : ' • Middle Leg: Included'
                        : '';
                    summaryParts.push(`Legs: ${ws.metalPipeThickness || '50x50'} ${ws.legStyle || 'Straight legs'}${ws.legColor ? ` (${ws.legColor})` : ''}${middleLegNote}`);
                  }
                  if (ws.frontScreen) {
                    summaryParts.push(
                      ws.frontScreen === 'No Screen'
                        ? 'Screen: No Screen'
                        : `Screen: ${ws.frontScreen} (${ws.screenHeight || '300 mm'}${ws.screenColor ? `, ${ws.screenColor}` : ''})`
                    );
                  }
                  summaryParts.push(
                    `Modesty: ${ws.modesty === 'None' ? 'No Front Modesty' : 'Front Modesty Included'}${ws.includeCncSheet ? ' + Side CNC Sheet' : ''}`
                  );
                  if (ws.electricFunction && ws.electricFunction !== 'None') {
                    summaryParts.push(`Wiring: ${ws.electricFunction}`);
                  }
                  if (Array.isArray(ws.addons) && ws.addons.length > 0) {
                    summaryParts.push(`Storage: ${ws.addons.join(', ')}`);
                  }
                  if (ws.customBranding) {
                    summaryParts.push('Custom Branding: Included');
                  }
                } else {
                  if (activeSizeVar) summaryParts.push(`Size: ${activeSizeVar.size || activeSizeVar.name}`);
                  if (activeReturnStorageSize) summaryParts.push(`Return Storage: ${activeReturnStorageSize}`);
                  if (activeStorageVar) {
                    summaryParts.push(
                      `${isSelectedExecutiveTable ? 'Return Storage Model' : 'Storage'}: ${activeStorageVar.sideStorage || activeStorageVar.name}`
                    );
                    if (isSelectedExecutiveTable || matchesTableStyleFilter(selectedProduct, 'L-Shape')) {
                      summaryParts.push(`Side Unit (Seating Position): ${selectedSideUnitPosition}`);
                    }
                  }
                  if (activeElectricVar) summaryParts.push(`Electric: ${activeElectricVar.electricOption || activeElectricVar.name}`);
                  if (activeColorVar) {
                    summaryParts.push(
                      `${isColorComboVariant(activeColorVar) ? 'Colour Combo' : 'Top Finish'}: ${activeColorVar.color || activeColorVar.name}`
                    );
                  }
                  if (isWorkstation) {
                    summaryParts.push(`Thickness: ${selectedThickness}`);
                    summaryParts.push(`Leg: ${selectedLegStyle} (${selectedLegColor})`);
                    summaryParts.push(`Screen: ${selectedFrontScreen} (${selectedScreenColor})`);
                    summaryParts.push(`Partition: ${storeMiddlePartition}`);
                  }
                  selectedCustomEntries.forEach(({ gName, variant }) => {
                    summaryParts.push(`${gName}: ${variant.name}`);
                  });
                }
                const optionsSummary = summaryParts.join(' | ');
                const allSelectedVariants = [
                  activeColorVar,
                  ...selectedCustomEntries.map(e => e.variant),
                  activeSizeVar,
                  activeStorageVar,
                  activeElectricVar
                ].filter((v): v is ProductVariant => Boolean(v));
                const selectedVariantIds = Array.from(new Set(allSelectedVariants.map(v => v.id).filter(Boolean)));
                const imageVariant =
                  allSelectedVariants.find(v => v.id === lastImageVariantId) ||
                  allSelectedVariants.find(v => v.id === lastSelectedVariantId && v.variantType !== 'side_storage') ||
                  allSelectedVariants.find(v => Boolean(v.imageData) && v.variantType !== 'side_storage') ||
                  activeVariant;
                const restoredSelectedHd = resolveRestoredHdImage(
                  selectedProduct.name,
                  selectedProduct.specification || selectedProduct.details?.specification
                );
                const isPreviewingStorageImage = Boolean(
                  lastImageVariantId && sideStorageVariants.some((v) => v.id === lastImageVariantId)
                );
                const tableHeroImageSrc =
                  restoredSelectedHd ||
                  selectedProductCloudMedia?.primaryImage ||
                  selectedProduct.productImageData ||
                  selectedProduct.images?.[0] ||
                  selectedProduct.thumbnailData ||
                  (!isPreviewingStorageImage ? activeImageSrc || undefined : undefined) ||
                  undefined;
                const resolvedCurrentImageSrc =
                  restoredSelectedHd ||
                  (isSimpleTableStyle && isPreviewingStorageImage ? undefined : activeImageSrc) ||
                  (imageVariant && imageVariant.variantType !== 'side_storage'
                    ? imageVariant.imageData || (imageVariant.id ? selectedProductCloudMedia?.variantImages?.[imageVariant.id] : undefined)
                    : undefined) ||
                  tableHeroImageSrc;
                const quotationDisplayImageSrc =
                  isSelectedExecutiveTable && isPreviewingStorageImage
                    ? tableHeroImageSrc || resolvedCurrentImageSrc
                    : resolvedCurrentImageSrc;
                const quotationResolvedVariant: ProductVariant | null = imageVariant
                  ? {
                      ...imageVariant,
                      name: optionsSummary || imageVariant.name,
                      price: currentPrice,
                      ...(quotationDisplayImageSrc ? { imageData: quotationDisplayImageSrc } : {})
                    }
                  : null;

                const effectiveSetup = currentWorkstationSetup || {
                  structure: 'wall-facing',
                  workstationStructure: 'wall-facing',
                  layoutType: 'linear',
                  sizeType: 'per_person',
                  widthPerPerson: '1200 mm',
                  depthPerPerson: '600 mm',
                  personQuantity: 1,
                  dimensions: activeSizeVar?.size || '1200 x 600 mm',
                  material: `${selectedThickness} PLPB Board`,
                  thickness: selectedThickness,
                  tableTopColor: activeColorVar?.color || activeColorVar?.name || 'Classic Walnut',
                  screenColor: selectedScreenColor,
                  middlePartition: storeMiddlePartition,
                  legColor: selectedLegColor,
                  legSize: '50x50',
                  legStyle: selectedLegStyle,
                  frontScreen: selectedFrontScreen,
                  electricFunction: activeElectricVar?.electricOption || activeElectricVar?.name || 'Dual Flip Box & Wire Raceway',
                  sideStorage: activeStorageVar?.sideStorage || activeStorageVar?.name || 'Without Side Storage',
                  calculatedPrice: currentPrice
                };

                return (
                  <>
                    <div className="w-full lg:w-[54%] flex flex-col-reverse md:flex-row gap-3 md:gap-4 shrink-0 lg:sticky lg:top-20 lg:self-start z-20">
                      {/* Left Vertical Thumbnails Sidebar */}
                      {(() => {
                        const angleImages: string[] = [];
                        const restoredHd = resolveRestoredHdImage(
                          selectedProduct.name,
                          selectedProduct.specification || selectedProduct.details?.specification
                        );
                        if (restoredHd) angleImages.push(restoredHd);
                        const hasCloudPrimary = Boolean(selectedProductCloudMedia?.primaryImage);
                        const cloudGallery = Array.isArray(selectedProductCloudMedia?.images)
                          ? selectedProductCloudMedia.images.filter(Boolean)
                          : [];
                        const hasCloudGallery = hasCloudPrimary || cloudGallery.length > 0;
                        if (selectedProductCloudMedia?.primaryImage && !restoredHd) angleImages.push(selectedProductCloudMedia.primaryImage);
                        if (cloudGallery.length > 0) angleImages.push(...cloudGallery);

                        if (!hasCloudGallery) {
                          if (
                            !restoredHd &&
                            selectedProduct.productImageData &&
                            selectedProduct.productImageData !== selectedProduct.thumbnailData
                          ) {
                            angleImages.push(selectedProduct.productImageData);
                          }
                          if (selectedProduct.details?.productImageData) angleImages.push(selectedProduct.details.productImageData);
                          if (Array.isArray(selectedProduct.images)) {
                            selectedProduct.images.forEach(img => {
                              if (img && img !== selectedProduct.thumbnailData) {
                                angleImages.push(img);
                              }
                            });
                          }
                          if (Array.isArray(selectedProduct.details?.images)) angleImages.push(...selectedProduct.details.images);
                        }
                        if (Array.isArray(selectedProduct.variants)) {
                          selectedProduct.variants.forEach(v => {
                            if (isSimpleTableStyle && (v.variantType === 'side_storage' || Boolean(v.sideStorage))) {
                              return;
                            }
                            const vImg = v.imageData || selectedProductCloudMedia?.variantImages?.[v.id];
                            if (vImg && !angleImages.includes(vImg)) {
                              angleImages.push(vImg);
                            }
                          });
                        }
                        if (angleImages.length === 0 && selectedProduct.thumbnailData) {
                          angleImages.push(selectedProduct.thumbnailData);
                        }
                        const rawUniqueAngles = Array.from(new Set(angleImages.filter(Boolean)));
                        const featuredHoverImg = resolveFeaturedHoverImage(selectedProduct.name);
                        if (featuredHoverImg && !rawUniqueAngles.includes(featuredHoverImg)) {
                          if (rawUniqueAngles.length >= 1) {
                            rawUniqueAngles.splice(1, 0, featuredHoverImg);
                          } else {
                            rawUniqueAngles.push(featuredHoverImg);
                          }
                        }
                        const uniqueAngles = rawUniqueAngles.filter((u) => !detailGalleryDropSet.has(u));
                        const currentImgIdx = uniqueAngles.indexOf(activeImageSrc || '');

                        const handlePrevImg = () => {
                          if (uniqueAngles.length === 0) return;
                          const nextIdx = currentImgIdx <= 0 ? uniqueAngles.length - 1 : currentImgIdx - 1;
                          setActiveImageSrc(uniqueAngles[nextIdx]);
                          setVisualizerView('photo');
                        };

                        const handleNextImg = () => {
                          if (uniqueAngles.length === 0) return;
                          const nextIdx = currentImgIdx >= uniqueAngles.length - 1 ? 0 : currentImgIdx + 1;
                          setActiveImageSrc(uniqueAngles[nextIdx]);
                          setVisualizerView('photo');
                        };

                        return (
                          <>
                            <div className="w-full md:w-16 lg:w-[72px] shrink-0 flex flex-row md:flex-col gap-2.5 md:gap-3 md:max-h-[660px] overflow-x-auto md:overflow-x-visible md:overflow-y-auto custom-scrollbar pb-1 md:pb-0 md:pr-0.5">
                              {/* 3D CAD Visualizer Thumbnail for Workstations */}
                              {isWorkstation && (
                                <button
                                  type="button"
                                  onClick={() => setVisualizerView('3d')}
                                  className={`w-16 h-16 md:w-full md:h-auto shrink-0 aspect-square rounded-xl border-2 flex flex-col items-center justify-center p-1 cursor-pointer transition-colors ${
                                    visualizerView === '3d' 
                                      ? 'border-slate-900 bg-slate-100' 
                                      : 'border-slate-200 hover:border-slate-400 bg-slate-50'
                                  }`}
                                  title="Interactive 3D CAD Visualizer"
                                >
                                  <RotateCw className="w-4 h-4 text-slate-800" />
                                  <span className="text-[10px] font-bold text-slate-900 mt-0.5 uppercase tracking-tight">3D</span>
                                </button>
                              )}

                              {uniqueAngles.length === 0 ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveImageSrc(null);
                                    setVisualizerView('photo');
                                  }}
                                  className={`w-16 h-16 md:w-full md:h-auto shrink-0 aspect-square rounded-xl border-2 flex items-center justify-center p-1 cursor-pointer transition-colors overflow-hidden bg-white ${
                                    isPhotoMode && !activeImageSrc ? 'border-slate-900' : 'border-slate-200 hover:border-slate-400'
                                  }`}
                                  title="Product Photo"
                                >
                                  <StorefrontProductImage
                                    productId={selectedProduct.docId || selectedProduct.id}
                                    docId={selectedProduct.docId}
                                    customSrc={selectedProduct.productImageData || selectedProduct.thumbnailData}
                                    productName={selectedProduct.name}
                                  />
                                </button>
                              ) : (
                                uniqueAngles.map((src, aIdx) => {
                                  const isSelected = isPhotoMode && (activeImageSrc === src || (!activeImageSrc && aIdx === 0));
                                  return (
                                    <button 
                                      key={aIdx}
                                      type="button"
                                      onClick={() => {
                                        setActiveImageSrc(src);
                                        setVisualizerView('photo');
                                      }}
                                      className={`w-16 h-16 md:w-full md:h-auto shrink-0 aspect-square rounded-xl flex items-center justify-center p-1.5 cursor-pointer transition-colors overflow-hidden bg-white ${
                                        isSelected 
                                          ? 'border-2 border-slate-900' 
                                          : 'border border-slate-200 hover:border-slate-400 opacity-85 hover:opacity-100'
                                      }`}
                                      title={`View ${aIdx + 1}`}
                                    >
                                      <img src={src} alt={`Angle ${aIdx + 1}`} className="w-full h-full object-contain" />
                                    </button>
                                  );
                                })
                              )}
                            </div>

                            {/* Main Studio Gallery Stage */}
                            <div className={`flex-1 w-full ${isWorkstation && visualizerView === '3d' ? 'h-[480px] sm:h-[560px] lg:h-[620px] bg-[#f4f5f7] border border-slate-200/80' : 'aspect-square max-w-[660px] mx-auto bg-white border border-slate-100'} rounded-2xl flex flex-col items-center justify-center relative overflow-hidden group`}>
                              {/* Top-left 3D / Photo Switcher (Workstations) */}
                              {isWorkstation && (
                                <div className="absolute top-3 left-3 z-20 flex items-center bg-white/95 backdrop-blur-sm border border-slate-200/80 rounded-lg p-0.5 shadow-2xs text-xs font-semibold gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() => setVisualizerView('photo')}
                                    className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer font-semibold whitespace-nowrap ${
                                      visualizerView === 'photo' 
                                        ? 'bg-slate-900 text-white' 
                                        : 'text-slate-600 hover:text-slate-900'
                                    }`}
                                  >
                                    Photos
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setVisualizerView('3d')}
                                    className={`px-2.5 py-1 rounded-md flex items-center gap-1.5 transition-colors cursor-pointer font-semibold whitespace-nowrap ${
                                      visualizerView === '3d' 
                                        ? 'bg-slate-900 text-white' 
                                        : 'text-slate-600 hover:text-slate-900'
                                    }`}
                                  >
                                    <Boxes className="w-3.5 h-3.5" />
                                    <span>3D View</span>
                                  </button>
                                </div>
                              )}

                              {/* Bottom-right subtle image actions */}
                              <div
                                className="absolute bottom-3 right-3 z-20 flex items-center gap-2"
                                onMouseEnter={handleProductPhotoMouseLeave}
                              >
                                  {canManageStorefront && visualizerView === 'photo' && (
                                    <button
                                      type="button"
                                      onClick={() => void handleEnhanceSelectedProductImage()}
                                      disabled={isEnhancingPhoto}
                                      className="px-3.5 py-1.5 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
                                      title="Upgrade image to crisp 1200×1200 1:1 HD studio quality"
                                    >
                                      {isEnhancingPhoto ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <Sparkles className="w-3.5 h-3.5" />
                                      )}
                                      <span>{isEnhancingPhoto ? 'Enhancing...' : 'HD Enhance'}</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={handleCaptureSnapshotPicture}
                                    className="px-3.5 py-1.5 rounded-full bg-white/95 hover:bg-white border border-slate-200 text-slate-700 shadow-xs text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                                    title="Download product image"
                                  >
                                    <Camera className="w-3.5 h-3.5 text-slate-600" />
                                    <span>Save Image</span>
                                  </button>

                                  {isWorkstation && (
                                    <button
                                      type="button"
                                      onClick={() => setIsInfographicOpen(true)}
                                      className="px-3.5 py-1.5 rounded-full bg-slate-900 hover:bg-black text-white shadow-xs text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                                      title="2D CAD Specs Sheet"
                                    >
                                      <FileText className="w-3.5 h-3.5" />
                                      <span className="hidden sm:inline">2D Specs</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setIsPhotoFullscreen(true)}
                                    className="p-2 rounded-full bg-white/95 hover:bg-white border border-slate-200 text-slate-700 shadow-xs transition-colors cursor-pointer"
                                    title="Fullscreen View"
                                  >
                                    <Maximize2 className="w-4 h-4 text-slate-700" />
                                  </button>
                                </div>

                              {/* Snapshot & HD enhance feedback toast */}
                              {pictureToast && (
                                <div className="absolute top-3 z-30 bg-slate-900 text-white text-xs font-semibold px-3.5 py-2 rounded-lg shadow-lg flex items-center gap-2">
                                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                                  <span>Image downloaded</span>
                                </div>
                              )}
                              {enhanceToast && (
                                <div className="absolute top-3 z-30 bg-indigo-950 text-white text-xs font-semibold px-3.5 py-2 rounded-lg shadow-lg flex items-center gap-2 max-w-[90%]">
                                  <Sparkles className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                                  <span className="truncate">{enhanceToast}</span>
                                </div>
                              )}

                              {/* Stage Canvas Body */}
                              {isWorkstation && visualizerView === '3d' ? (
                                <div className="w-full h-full pt-12 pb-10">
                                  <Workstation3DViewer 
                                    setup={effectiveSetup} 
                                    onToggleMiddlePartition={() => {
                                      const nextVal = storeMiddlePartition === 'None' ? 'Included' : 'None';
                                      setStoreMiddlePartition(nextVal);
                                    }}
                                  />
                                </div>
                              ) : (
                                <div 
                                  className="w-full h-full aspect-square flex items-center justify-center cursor-crosshair relative overflow-hidden"
                                  onClick={() => setIsPhotoFullscreen(true)}
                                  onMouseMove={handleProductPhotoMouseMove}
                                  onMouseLeave={handleProductPhotoMouseLeave}
                                >
                                  <div
                                    className="w-full h-full flex items-center justify-center transition-transform duration-150 ease-out lg:!transform-none"
                                    style={
                                      hoverZoom.active && (typeof window === 'undefined' || window.innerWidth < 1024)
                                        ? {
                                            transform: 'scale(2.15)',
                                            transformOrigin: `${hoverZoom.xPct}% ${hoverZoom.yPct}%`,
                                          }
                                        : undefined
                                    }
                                  >
                                    {restoredSelectedHd && (!activeImageSrc || activeImageSrc === selectedProduct.productImageData || activeImageSrc === selectedProduct.thumbnailData || activeImageSrc === selectedProductCloudMedia?.primaryImage) ? (
                                      <img src={restoredSelectedHd} alt={selectedProduct.name} referrerPolicy="no-referrer" className="w-full h-full object-contain transition-opacity duration-200 select-none" draggable={false} />
                                    ) : activeImageSrc ? (
                                      <img src={activeImageSrc} alt={selectedProduct.name} referrerPolicy="no-referrer" className="w-full h-full object-contain transition-opacity duration-200 select-none" draggable={false} />
                                    ) : activeVariant?.imageData ? (
                                      <img src={activeVariant.imageData} alt={activeVariant.name} referrerPolicy="no-referrer" className="w-full h-full object-contain transition-opacity duration-200 select-none" draggable={false} />
                                    ) : (
                                      <StorefrontProductImage 
                                        variantId={activeVariant?.id} 
                                        productId={selectedProduct.docId || selectedProduct.id}
                                        docId={selectedProduct.docId}
                                        customSrc={resolvedCurrentImageSrc}
                                        productName={selectedProduct.name}
                                        className="w-full h-full object-contain select-none"
                                      />
                                    )}
                                  </div>

                                  {/* Amazon-style translucent hover lens box (desktop lg+) */}
                                  {hoverZoom.active && hoverZoom.src && (
                                    <div
                                      aria-hidden="true"
                                      className="hidden lg:block absolute w-[34%] h-[34%] pointer-events-none z-10 rounded-lg border-2 border-indigo-500/75 bg-indigo-500/12 shadow-[0_0_0_9999px_rgba(15,23,42,0.08)]"
                                      style={{
                                        left: `${hoverZoom.lensLeftPct}%`,
                                        top: `${hoverZoom.lensTopPct}%`,
                                      }}
                                    />
                                  )}

                                  {/* Subtle Amazon-style hover hint (desktop only, hides while zooming) */}
                                  {!hoverZoom.active && (
                                    <div className="hidden lg:flex items-center gap-1.5 absolute bottom-3 left-3 z-10 px-2.5 py-1 rounded-full bg-white/90 border border-slate-200/90 text-[11px] font-medium text-slate-500 pointer-events-none shadow-2xs">
                                      <ZoomIn className="w-3 h-3 text-slate-400" />
                                      <span>Hover to zoom</span>
                                    </div>
                                  )}

                                  {canManageStorefront && selectedProduct.docId && selectedProduct.docId !== 'alfa_workstation_default' && !activeImageSrc && !activeVariant?.imageData && !resolvedCurrentImageSrc && (
                                    <div
                                      className="absolute bottom-14 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-2 bg-white/95 backdrop-blur-xs border border-slate-200 rounded-xl px-3.5 py-2 shadow-md"
                                      onClick={e => e.stopPropagation()}
                                    >
                                      <input
                                        ref={quickPhotoInputRef}
                                        type="file"
                                        accept="image/*"
                                        multiple
                                        className="hidden"
                                        onChange={e => void handleQuickUploadProductPhotos(e.target.files)}
                                      />
                                      <button
                                        type="button"
                                        disabled={isQuickUploadingPhoto}
                                        onClick={() => quickPhotoInputRef.current?.click()}
                                        className="px-3 py-1.5 bg-slate-900 hover:bg-black text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                                      >
                                        {isQuickUploadingPhoto ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                                        <span>{isQuickUploadingPhoto ? 'Uploading...' : 'Upload Photo'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingStorefrontProduct(selectedProduct);
                                          setIsNewProductModalOpen(true);
                                        }}
                                        className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                                      >
                                        <Edit className="w-3.5 h-3.5" />
                                        <span>Add Color / Angle Photos</span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Circular Dark Navigation Arrows in Photo Mode */}
                              {isPhotoMode && uniqueAngles.length > 1 && (
                                <>
                                  <button
                                    type="button"
                                    onMouseEnter={handleProductPhotoMouseLeave}
                                    onClick={e => { e.stopPropagation(); handlePrevImg(); }}
                                    className="absolute left-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-slate-900/90 hover:bg-black text-white shadow-md flex items-center justify-center transition-colors cursor-pointer"
                                    title="Previous Image"
                                  >
                                    <ChevronLeft className="w-5 h-5" />
                                  </button>
                                  <button
                                    type="button"
                                    onMouseEnter={handleProductPhotoMouseLeave}
                                    onClick={e => { e.stopPropagation(); handleNextImg(); }}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-slate-900/90 hover:bg-black text-white shadow-md flex items-center justify-center transition-colors cursor-pointer"
                                    title="Next Image"
                                  >
                                    <ChevronRight className="w-5 h-5" />
                                  </button>
                                </>
                              )}

                              {/* Fullscreen Photo Lightbox Modal */}
                              {isPhotoFullscreen && (
                                <div 
                                  className="fixed inset-0 z-[999999] bg-black/95 backdrop-blur-md flex flex-row items-center justify-center p-4 cursor-pointer"
                                  onClick={() => setIsPhotoFullscreen(false)}
                                >
                                  <div 
                                    className="absolute top-4 inset-x-4 z-20 flex items-center justify-between text-white"
                                    onClick={e => e.stopPropagation()}
                                  >
                                    <div className="flex items-center gap-3 bg-black/50 backdrop-blur-md px-4 py-2 rounded-xl border border-white/10 shadow-lg">
                                      <span className="font-bold text-sm sm:text-base">{selectedProduct.name}</span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setIsPhotoFullscreen(false)}
                                      className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-sm shadow-xl transition-all flex items-center gap-2 cursor-pointer"
                                    >
                                      <X className="w-5 h-5" />
                                      <span>Close</span>
                                    </button>
                                  </div>

                                  <div 
                                    className="w-full max-w-[min(88vh,92vw)] h-[82vh] flex items-center justify-center p-4"
                                    onClick={e => e.stopPropagation()}
                                  >
                                    {isWorkstation && visualizerView === '3d' ? (
                                      <div className="w-full h-full bg-slate-900 rounded-2xl overflow-hidden shadow-2xl">
                                        <Workstation3DViewer setup={effectiveSetup} />
                                      </div>
                                    ) : restoredSelectedHd && (!activeImageSrc || activeImageSrc === selectedProduct.productImageData || activeImageSrc === selectedProduct.thumbnailData || activeImageSrc === selectedProductCloudMedia?.primaryImage) ? (
                                      <img src={restoredSelectedHd} alt={selectedProduct.name} referrerPolicy="no-referrer" className="w-full h-full object-contain rounded-xl shadow-2xl" />
                                    ) : activeImageSrc ? (
                                      <img src={activeImageSrc} alt={selectedProduct.name} referrerPolicy="no-referrer" className="w-full h-full object-contain rounded-xl shadow-2xl" />
                                    ) : activeVariant?.imageData ? (
                                      <img src={activeVariant.imageData} alt={activeVariant.name} referrerPolicy="no-referrer" className="w-full h-full object-contain rounded-xl shadow-2xl" />
                                    ) : (
                                      <StorefrontProductImage 
                                        variantId={activeVariant?.id} 
                                        productId={selectedProduct.docId || selectedProduct.id}
                                        docId={selectedProduct.docId}
                                        customSrc={resolvedCurrentImageSrc}
                                        productName={selectedProduct.name}
                                        className="w-full h-full object-contain rounded-xl shadow-2xl"
                                      />
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          </>
                        );
                      })()}
                    </div>

                    {/* Right: Clean Editorial D2C Purchase Column */}
                    <div className="w-full lg:w-[46%] flex flex-col min-w-0 relative">
                      {/* Amazon-style Magnified Zoom Preview Flyout (desktop lg+) */}
                      {hoverZoom.active && hoverZoom.src && (
                        <div
                          aria-hidden="true"
                          className="hidden lg:block absolute top-0 left-0 right-0 z-40 h-[560px] max-h-[80vh] rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden pointer-events-none"
                        >
                          <div
                            className="w-full h-full bg-no-repeat bg-white"
                            style={{
                              backgroundImage: `url("${hoverZoom.src}")`,
                              backgroundSize: '260%',
                              backgroundPosition: `${hoverZoom.xPct}% ${hoverZoom.yPct}%`,
                            }}
                          />
                          <div className="absolute bottom-3 right-3 px-2.5 py-1 rounded-full bg-slate-900/80 text-white text-[11px] font-semibold backdrop-blur-xs">
                            2.6× Zoom
                          </div>
                        </div>
                      )}
                      {/* Rating Line + Promo Badge */}
                      <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                        <div className="flex items-center gap-1.5 text-xs sm:text-[13px] text-slate-600 flex-wrap">
                          <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
                          <span className="font-semibold text-slate-800">4.9</span>
                          <span className="text-slate-400">(18)</span>
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 fill-emerald-500/15" />
                          {selectedProduct.isBestSeller && (
                            <span className="ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                              <Star className="w-3 h-3 fill-amber-500 text-amber-600" />
                              Best Seller
                            </span>
                          )}
                          {resolveProductTableType(selectedProduct) && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-sky-50 text-sky-700 border border-sky-200">
                              {resolveProductTableType(selectedProduct)}
                            </span>
                          )}
                          {resolveProductChairType(selectedProduct) && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                              {resolveProductChairType(selectedProduct)}
                            </span>
                          )}
                          {resolveProductSubCategory(selectedProduct) && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              {resolveProductSubCategory(selectedProduct)}
                            </span>
                          )}
                          {resolveProductTableStyles(selectedProduct).map((st) => (
                            <span key={st} className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                              {st}
                            </span>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setQuotationCartItems(null);
                            setQuotationProduct(selectedProduct);
                            setQuotationVariant(quotationResolvedVariant);
                            setQuotationImageSrc(resolvedCurrentImageSrc || null);
                            setQuotationVariantIds(selectedVariantIds);
                            setIsQuotationModalOpen(true);
                          }}
                          className="text-xs font-medium text-rose-600 border border-rose-300 bg-rose-50/50 hover:bg-rose-50 rounded-full px-3.5 py-1 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Save extra on bulk &amp; GST quotes
                        </button>
                      </div>

                      {/* Product Headline + Share */}
                      <div className="flex items-start justify-between gap-3">
                        <h1 className="text-2xl sm:text-3xl lg:text-[32px] font-bold text-slate-900 tracking-tight leading-snug mb-1.5" style={{ textWrap: 'balance' }}>
                          {selectedProduct.name}
                        </h1>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {canManageStorefront && selectedProduct.docId && selectedProduct.docId !== 'alfa_workstation_default' && (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  const nextVal = !selectedProduct.isBestSeller;
                                  try {
                                    await updateProductData(selectedProduct.docId!, {
                                      isBestSeller: nextVal,
                                      details: { ...(selectedProduct.details || {}), isBestSeller: nextVal }
                                    });
                                    setSelectedProduct({ ...selectedProduct, isBestSeller: nextVal });
                                  } catch (err) {
                                    console.error('Failed to update Best Seller:', err);
                                  }
                                }}
                                title={selectedProduct.isBestSeller ? 'Remove from Best Sellers' : 'Mark as Best Seller'}
                                className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                                  selectedProduct.isBestSeller
                                    ? 'border-amber-500 bg-amber-500 text-white hover:bg-amber-600'
                                    : 'border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800'
                                }`}
                              >
                                <Star className={`w-3.5 h-3.5 ${selectedProduct.isBestSeller ? 'fill-white text-white' : 'text-amber-500'}`} />
                                <span className="hidden sm:inline">{selectedProduct.isBestSeller ? 'Best Seller' : 'Mark Best'}</span>
                              </button>
                              {isSelectedExecutiveTable && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPriceMatrixTargetDocId(selectedProduct.docId || selectedProduct.id);
                                    setIsExecPriceMatrixOpen(true);
                                  }}
                                  title="Set Size × Material prices for this Executive Table"
                                  className="px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                                >
                                  <IndianRupee className="w-3.5 h-3.5" />
                                  <span className="hidden sm:inline">Set Prices</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setIsProductQrModalOpen(true)}
                                title="Add or scan a QR code for this product"
                                className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                              >
                                <QrCode className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">
                                  {selectedProductQrLinks.length > 0 ? `QR (${selectedProductQrLinks.length})` : 'Add QR Code'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingStorefrontProduct(selectedProduct);
                                  setIsNewProductModalOpen(true);
                                }}
                                title="Edit product details & upload photos"
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                              >
                                <Edit className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Edit / Photos</span>
                              </button>
                              <button
                                type="button"
                                disabled={deletingProductId === selectedProduct.docId}
                                onClick={() => handleDeleteStorefrontProduct(selectedProduct)}
                                title="Delete this product permanently"
                                className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                              >
                                {deletingProductId === selectedProduct.docId ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" />
                                )}
                                <span className="hidden sm:inline">Delete</span>
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const productSlug = getProductUrlSlug(selectedProduct, displayProducts);
                              const productUrl = `${window.location.origin}/product/${encodeURIComponent(productSlug)}`;
                              const copyFallback = () => {
                                const textarea = document.createElement('textarea');
                                textarea.value = productUrl;
                                textarea.style.position = 'fixed';
                                textarea.style.opacity = '0';
                                document.body.appendChild(textarea);
                                textarea.select();
                                try {
                                  document.execCommand('copy');
                                } catch {}
                                document.body.removeChild(textarea);
                              };
                              if (navigator.clipboard && window.isSecureContext) {
                                navigator.clipboard.writeText(productUrl).catch(copyFallback);
                              } else {
                                copyFallback();
                              }
                              setCopiedShareToast(true);
                              setTimeout(() => setCopiedShareToast(false), 2000);
                            }}
                            title={copiedShareToast ? 'Product link copied!' : 'Copy product link'}
                            className="p-2 text-slate-500 hover:text-slate-900 transition-colors cursor-pointer shrink-0 relative"
                          >
                            {copiedShareToast ? <Check className="w-4.5 h-4.5 text-emerald-600" /> : <Share2 className="w-4.5 h-4.5" />}
                            {copiedShareToast && (
                              <span className="absolute -bottom-7 right-0 whitespace-nowrap bg-slate-900 text-white text-[11px] font-medium px-2 py-0.5 rounded shadow-md pointer-events-none">
                                Link copied
                              </span>
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Clean Subtitle / Description */}
                      {(() => {
                        const typedDesc = (selectedProduct.description || selectedProduct.details?.details || selectedProduct.details?.description || '').trim();
                        if (typedDesc && typedDesc.length > 2) {
                          return (
                            <p className="text-slate-500 mb-4 leading-relaxed text-sm sm:text-[15px]">
                              {typedDesc}
                            </p>
                          );
                        }
                        return null;
                      })()}

                      {/* Pricing Block */}
                      <div className="mb-4">
                        {Number(currentPrice) > 0 ? (
                          <>
                            <div className="flex items-baseline gap-3">
                              <span className="text-3xl lg:text-[34px] font-bold text-slate-900 tracking-tight tabular-nums">
                                ₹{Number(currentPrice).toLocaleString()}
                              </span>
                              <span className="text-base text-slate-400 line-through font-normal tabular-nums">
                                ₹{Math.floor(Number(currentPrice) * 1.25).toLocaleString()}.00
                              </span>
                              <span className="text-sm sm:text-base font-semibold text-emerald-600">
                                20% Off
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 mt-1">
                              MRP(Inclusive of all taxes)
                            </p>
                          </>
                        ) : (
                          <div className="flex items-center gap-3 flex-wrap">
                            <span className="text-xl font-bold text-slate-800 tracking-tight">
                              Price on Request
                            </span>
                            {canManageStorefront && isSelectedExecutiveTable && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPriceMatrixTargetDocId(selectedProduct.docId || selectedProduct.id);
                                  setIsExecPriceMatrixOpen(true);
                                }}
                                className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 underline cursor-pointer"
                              >
                                Set prices for this table
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Slim Commercial GST Quote Bar */}
                      <div className="mb-5 px-4 py-3 rounded-lg bg-[#EFF4F8] flex items-center justify-between gap-3">
                        <span className="text-xs sm:text-sm text-slate-700 leading-tight">
                          Instant GST invoice &amp; project quote <span className="text-slate-400 mx-1">|</span> Dispatch from factory
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setQuotationCartItems(null);
                            setQuotationProduct(selectedProduct);
                            setQuotationVariant(quotationResolvedVariant);
                            setQuotationImageSrc(quotationDisplayImageSrc || null);
                            setQuotationVariantIds(selectedVariantIds);
                            setIsQuotationModalOpen(true);
                          }}
                          className="shrink-0 bg-[#1A2024] hover:bg-black text-white text-[11px] font-bold px-3 py-1.5 rounded uppercase tracking-wide transition-colors cursor-pointer whitespace-nowrap"
                        >
                          GET QUOTE ▸
                        </button>
                      </div>

                      {/* Standard Product Variant Options (Hidden for Workstation, which uses Alfa Configurator below) */}
                      {!isWorkstation && (
                        <>
                          {/* Shared hidden file input for 1-click admin per-colour real photo upload */}
                          {canManageStorefront && (
                            <input
                              ref={colorPhotoInputRef}
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={e => {
                                const file = e.target.files?.[0] || null;
                                void handleUploadColorVariantPhoto(file, colorPhotoTargetVariantRef.current);
                              }}
                            />
                          )}

                          {/* Color Swatch Selector (Dedicated Color Variants — renders actual product preview per finish) */}
                          {colorVariants.length > 0 && (() => {
                            const getVarImg = (v: ProductVariant) => v.imageData || selectedProductCloudMedia?.variantImages?.[v.id];
                            return (
                              <div className="mb-5">
                                <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
                                  <p className="text-sm font-normal text-slate-900 flex items-center gap-2 flex-wrap">
                                    <span className="text-slate-600 font-medium">
                                      {activeColorVar && isColorComboVariant(activeColorVar) ? 'Colour combo:' : 'Colour:'}
                                    </span>
                                    {activeColorVar && (isColorComboVariant(activeColorVar) || activeColorVar.colorCode) && (
                                      <span
                                        className="w-3.5 h-3.5 rounded-full border border-slate-300 inline-block shrink-0"
                                        style={getVariantSwatchStyle(activeColorVar, resolveColorSwatchHex(activeColorVar.color || activeColorVar.name, activeColorVar.colorCode))}
                                      />
                                    )}
                                    <span className="font-bold text-slate-900 capitalize">
                                      {activeColorVar ? (activeColorVar.color || activeColorVar.name) : 'Standard'}
                                    </span>
                                  </p>
                                  {canManageStorefront && activeColorVar && selectedProduct.docId && selectedProduct.docId !== 'alfa_workstation_default' && (
                                    <button
                                      type="button"
                                      disabled={isUploadingColorPhoto}
                                      onClick={() => {
                                        colorPhotoTargetVariantRef.current = activeColorVar;
                                        colorPhotoInputRef.current?.click();
                                      }}
                                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 underline underline-offset-2 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                      title="Upload a real studio photo for this colour finish"
                                    >
                                      {isUploadingColorPhoto ? (
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                      ) : (
                                        <Upload className="w-3 h-3" />
                                      )}
                                      <span>Upload {activeColorVar.color || activeColorVar.name} photo</span>
                                    </button>
                                  )}
                                </div>
                                <div className="flex flex-wrap gap-2.5">
                                  {colorVariants.map(v => {
                                    const colorLabel = v.color || v.name;
                                    const isSelected = selectedColorVariantId === v.id;
                                    const comboStops = getVariantComboColors(v);
                                    const swatchHex = comboStops[0]?.colorCode || resolveColorSwatchHex(colorLabel, v.colorCode);
                                    const swatchStyle = getVariantSwatchStyle(v, swatchHex);
                                    const swatchImg = getVarImg(v);
                                    return (
                                      <button
                                        key={v.id}
                                        type="button"
                                        onClick={() => {
                                          setSelectedColorVariantId(v.id);
                                          setVisualizerView('photo');
                                          if (parsePriceNumber(v.price) > 0 && resolveVariantPriceMode(v, baseProductPrice) === 'total') {
                                            setLastTotalSelectionKey('color');
                                          }
                                          void activateVariantImage(v);
                                        }}
                                        title={`View ${selectedProduct.name} in ${colorLabel}`}
                                        className={`w-[100px] sm:w-[112px] rounded-xl overflow-hidden bg-white flex flex-col text-left cursor-pointer transition-all ${
                                          isSelected
                                            ? 'border-2 border-[#007185] ring-1 ring-[#007185]/20 shadow-xs'
                                            : 'border border-slate-200 hover:border-slate-400'
                                        }`}
                                      >
                                        <div className="w-full h-[80px] sm:h-[88px] bg-white p-1.5 flex items-center justify-center relative shrink-0">
                                          <ProductColorThumb
                                            uploadedImg={swatchImg}
                                            baseProductImg={tableHeroImageSrc}
                                            colorLabel={colorLabel}
                                            swatchStyle={swatchStyle}
                                          />
                                        </div>
                                        <div
                                          className={`w-full px-2 py-2 border-t flex-1 flex items-center gap-1.5 ${
                                            isSelected ? 'border-[#007185]/20 bg-[#F7FAFA]' : 'border-slate-100 bg-white'
                                          }`}
                                        >
                                          <span
                                            className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                                            style={swatchStyle}
                                          />
                                          <span
                                            className={`text-[11.5px] leading-snug line-clamp-2 capitalize ${
                                              isSelected ? 'font-bold text-slate-900' : 'font-medium text-slate-700'
                                            }`}
                                          >
                                            {colorLabel}
                                          </span>
                                        </div>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })()}

                          {/* Dynamic Custom Variant Groups */}
                          {(() => {
                            const allVars = (selectedProduct.variants || []).filter(Boolean);
                            const customVars = allVars.filter(v => v.variantType === 'custom' || Boolean(v.groupName && v.variantType !== 'color' && v.variantType !== 'size' && v.variantType !== 'side_storage' && v.variantType !== 'electric'));
                            if (customVars.length === 0) return null;

                            const grouped = customVars.reduce((acc, v) => {
                              const g = v.groupName || 'Additional Options';
                              if (!acc[g]) acc[g] = [];
                              acc[g].push(v);
                              return acc;
                            }, {} as Record<string, ProductVariant[]>);

                            return Object.entries(grouped).map(([gName, vList]) => {
                              const selId = selectedCustomVariantIds[gName];
                              const selVar = vList.find(v => v.id === selId) || vList[0];
                              const isColorGroup = /colou?r|finish|shade|combo/i.test(gName) || vList.some(v => isColorComboVariant(v));

                              if (isColorGroup) {
                                const getCustomImg = (v: ProductVariant) => v.imageData || selectedProductCloudMedia?.variantImages?.[v.id];
                                const groupTitleLabel = /combo/i.test(gName) ? `${gName}:` : 'Colour:';
                                return (
                                  <div key={gName} className="mb-5">
                                    <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
                                      <p className="text-sm text-slate-900 flex items-center gap-2 flex-wrap">
                                        <span className="text-slate-600 font-medium">{groupTitleLabel}</span>
                                        {selVar && (isColorComboVariant(selVar) || selVar.colorCode) && (
                                          <span
                                            className="w-3.5 h-3.5 rounded-full border border-slate-300 inline-block shrink-0"
                                            style={getVariantSwatchStyle(selVar, resolveColorSwatchHex(selVar.name, selVar.colorCode))}
                                          />
                                        )}
                                        <span className="font-bold text-slate-900 capitalize">{selVar ? selVar.name : 'Default'}</span>
                                      </p>
                                      {canManageStorefront && selVar && selectedProduct.docId && selectedProduct.docId !== 'alfa_workstation_default' && (
                                        <button
                                          type="button"
                                          disabled={isUploadingColorPhoto}
                                          onClick={() => {
                                            colorPhotoTargetVariantRef.current = selVar;
                                            colorPhotoInputRef.current?.click();
                                          }}
                                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 underline underline-offset-2 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                          title="Upload a real studio photo for this colour option"
                                        >
                                          {isUploadingColorPhoto ? (
                                            <Loader2 className="w-3 h-3 animate-spin" />
                                          ) : (
                                            <Upload className="w-3 h-3" />
                                          )}
                                          <span>Upload {selVar.name} photo</span>
                                        </button>
                                      )}
                                    </div>
                                    <div className="flex flex-wrap gap-2.5">
                                      {vList.map(v => {
                                        const isSel = selId === v.id || (!selId && v.id === vList[0]?.id);
                                        const comboStops = getVariantComboColors(v);
                                        const swatchHex = comboStops[0]?.colorCode || resolveColorSwatchHex(v.name, v.colorCode);
                                        const swatchStyle = getVariantSwatchStyle(v, swatchHex);
                                        const vPrice = parsePriceNumber(v.price);
                                        const vMode = resolveVariantPriceMode(v, baseProductPrice);
                                        const customSwatchImg = getCustomImg(v);
                                        return (
                                          <button
                                            key={v.id}
                                            type="button"
                                            onClick={() => {
                                              setSelectedCustomVariantIds(prev => ({ ...prev, [gName]: v.id }));
                                              setVisualizerView('photo');
                                              if (vPrice > 0 && vMode === 'total') {
                                                setLastTotalSelectionKey(`custom:${gName}`);
                                              }
                                              void activateVariantImage(v);
                                            }}
                                            title={`View ${selectedProduct.name} in ${v.name}`}
                                            className={`w-[100px] sm:w-[112px] rounded-xl overflow-hidden bg-white flex flex-col text-left cursor-pointer transition-all ${
                                              isSel
                                                ? 'border-2 border-[#007185] ring-1 ring-[#007185]/20 shadow-xs'
                                                : 'border border-slate-200 hover:border-slate-400'
                                            }`}
                                          >
                                            <div className="w-full h-[80px] sm:h-[88px] bg-white p-1.5 flex items-center justify-center relative shrink-0">
                                              <ProductColorThumb
                                                uploadedImg={customSwatchImg}
                                                baseProductImg={tableHeroImageSrc}
                                                colorLabel={v.name}
                                                swatchStyle={swatchStyle}
                                              />
                                            </div>
                                            <div
                                              className={`w-full px-2 py-2 border-t flex-1 flex items-center gap-1.5 ${
                                                isSel ? 'border-[#007185]/20 bg-[#F7FAFA]' : 'border-slate-100 bg-white'
                                              }`}
                                            >
                                              <span
                                                className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                                                style={swatchStyle}
                                              />
                                              <span
                                                className={`text-[11.5px] leading-snug line-clamp-2 capitalize ${
                                                  isSel ? 'font-bold text-slate-900' : 'font-medium text-slate-700'
                                                }`}
                                              >
                                                {v.name}
                                              </span>
                                            </div>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                );
                              }

                              return (
                                <div key={gName} className="mb-4">
                                  <p className="text-[13px] text-slate-900 mb-2">
                                    <span className="font-bold">{gName} :</span>{' '}
                                    <span className="font-medium text-slate-700 capitalize">{selVar ? selVar.name : 'Default'}</span>
                                  </p>
                                  <div className="flex flex-wrap gap-2">
                                    {vList.map(v => {
                                      const isSel = selId === v.id || (!selId && v.id === vList[0]?.id);
                                      const isMaterialGroup = /material/i.test(gName);
                                      const matrixMatPrice =
                                        isSelectedExecutiveTable && isMaterialGroup
                                          ? resolveExecutiveTableMatrixPrice(
                                              selectedProduct,
                                              activeSizeVar?.size || activeSizeVar?.name,
                                              v.name,
                                              productPriceOverrides
                                            )
                                          : 0;
                                      const vPrice = parsePriceNumber(v.price);
                                      const vMode = resolveVariantPriceMode(v, baseProductPrice);
                                      const pricePrefix = matrixMatPrice > 0 ? '₹' : vMode === 'addon' ? '+₹' : '₹';
                                      const displayPrice = matrixMatPrice > 0 ? matrixMatPrice : vPrice;
                                      return (
                                        <button
                                          key={v.id}
                                          type="button"
                                          onClick={() => {
                                            setSelectedCustomVariantIds(prev => ({ ...prev, [gName]: v.id }));
                                            if (vPrice > 0 && vMode === 'total') {
                                              setLastTotalSelectionKey(`custom:${gName}`);
                                            }
                                            void activateVariantImage(v);
                                          }}
                                          className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors flex items-center gap-2 text-left cursor-pointer ${
                                            isSel
                                              ? 'border-slate-900 bg-slate-900 text-white'
                                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                                          }`}
                                        >
                                          <span className="capitalize">{v.name}</span>
                                          {displayPrice > 0 && (
                                            <span className={`font-bold text-xs tabular-nums ${isSel ? 'text-slate-300' : 'text-slate-900'}`}>
                                              {pricePrefix}{displayPrice.toLocaleString()}
                                            </span>
                                          )}
                                          {isSel && <Check className="w-3.5 h-3.5 text-white shrink-0" />}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            });
                          })()}

                          {/* 1. Size Variants */}
                          {sizeVariants.length > 0 && (
                            <div className="mb-4">
                              <p className="text-[13px] text-slate-900 mb-2">
                                <span className="font-bold">Size / Model :</span>{' '}
                                <span className="font-medium text-slate-700">{activeSizeVar ? (activeSizeVar.size || activeSizeVar.name) : 'Standard'}</span>
                              </p>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {sizeVariants.map(v => {
                                  const sizeLabel = v.size || v.name;
                                  const returnSize = !hideReturnStorage
                                    ? v.returnStorageSize ||
                                      (isExecutiveTableCategory(selectedProduct.category || selectedProduct.details?.category)
                                        ? getExecutiveTableReturnStorageSize(sizeLabel)
                                        : null)
                                    : null;
                                  const isSelected = selectedSizeVariantId === v.id || (!selectedSizeVariantId && activeSizeVar?.id === v.id);
                                  const matrixSizePrice = isSelectedExecutiveTable
                                    ? resolveExecutiveTableMatrixPrice(
                                        selectedProduct,
                                        sizeLabel,
                                        activeMaterialLabel,
                                        productPriceOverrides
                                      )
                                    : 0;
                                  const vPrice = matrixSizePrice > 0 ? matrixSizePrice : parsePriceNumber(v.price);
                                  return (
                                    <button
                                      key={v.id}
                                      type="button"
                                      onClick={() => {
                                        setSelectedSizeVariantId(v.id);
                                        if (vPrice > 0) setLastTotalSelectionKey('size');
                                        void activateVariantImage(v);
                                      }}
                                      className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors flex items-center justify-between gap-2 text-left cursor-pointer ${
                                        isSelected
                                          ? 'border-slate-900 bg-slate-900 text-white'
                                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                                      }`}
                                    >
                                      <div className="min-w-0 flex-1">
                                        <span className="block truncate">{sizeLabel}</span>
                                        {returnSize && (
                                          <span
                                            className={`block text-[10px] font-medium mt-0.5 truncate ${
                                              isSelected ? 'text-slate-300' : 'text-slate-500'
                                            }`}
                                          >
                                            Return Storage: {returnSize}
                                          </span>
                                        )}
                                      </div>
                                      <div className="shrink-0 flex items-center gap-1.5 tabular-nums">
                                        {vPrice > 0 && (
                                          <span className={`font-bold text-xs ${isSelected ? 'text-slate-200' : 'text-slate-900'}`}>
                                            ₹{vPrice.toLocaleString()}
                                          </span>
                                        )}
                                        {isSelected && <Check className="w-3.5 h-3.5 text-white shrink-0" />}
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
                              {activeReturnStorageSize && (
                                <div className="mt-2.5 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs">
                                  <span className="font-bold text-slate-700">Return Storage Size :</span>
                                  <span className="font-semibold text-slate-900 tabular-nums">{activeReturnStorageSize}</span>
                                </div>
                              )}
                            </div>
                          )}

                          {/* 2. Return / Side Storage Option */}
                          {!hideReturnStorage && sideStorageVariants.length > 0 && (() => {
                            const getStorageImg = (v: ProductVariant) =>
                              v.imageData || selectedProductCloudMedia?.variantImages?.[v.id] || '';
                            const hasStorageImages = sideStorageVariants.some((v) => Boolean(getStorageImg(v)));
                            const isPreviewingStorage = Boolean(
                              lastImageVariantId && sideStorageVariants.some((v) => v.id === lastImageVariantId)
                            );
                            const noneLabel = isSelectedExecutiveTable ? 'Without Return Storage' : 'Without Side Storage';
                            return (
                              <div className="mb-5">
                                <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
                                  <p className="text-[13px] text-slate-900">
                                    <span className="font-bold">
                                      {isSelectedExecutiveTable ? 'Return Storage :' : 'Side Storage :'}
                                    </span>{' '}
                                    <span className="font-medium text-slate-700">
                                      {activeStorageVar ? (activeStorageVar.sideStorage || activeStorageVar.name) : noneLabel}
                                    </span>
                                  </p>
                                  {isPreviewingStorage && tableHeroImageSrc && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setLastImageVariantId(null);
                                        setActiveImageSrc(tableHeroImageSrc);
                                        setVisualizerView('photo');
                                      }}
                                      className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 underline underline-offset-2 cursor-pointer"
                                    >
                                      Show Table Photo
                                    </button>
                                  )}
                                </div>

                                {hasStorageImages ? (
                                  <div className="space-y-2.5">
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                      {sideStorageVariants.map((v) => {
                                        const storageLabel = v.sideStorage || v.name;
                                        const isSelected = selectedSideStorageVariantId === v.id;
                                        const vPrice = parseFloat(String(v.price).replace(/[^0-9.]/g, '')) || 0;
                                        const storageImg = getStorageImg(v);
                                        return (
                                          <button
                                            key={v.id}
                                            type="button"
                                            onClick={() => {
                                              setSelectedSideStorageVariantId(v.id);
                                              void activateVariantImage(v);
                                            }}
                                            title={storageLabel}
                                            className={`group rounded-xl border text-left transition-all duration-150 overflow-hidden flex flex-col cursor-pointer ${
                                              isSelected
                                                ? 'border-slate-900 bg-slate-900 text-white ring-1 ring-slate-900 shadow-sm'
                                                : 'border-slate-200 bg-white text-slate-800 hover:border-slate-400 hover:shadow-xs'
                                            }`}
                                          >
                                            <div className="w-full aspect-[16/10] bg-slate-100 relative overflow-hidden shrink-0">
                                              {storageImg ? (
                                                <img
                                                  src={storageImg}
                                                  alt={storageLabel}
                                                  referrerPolicy="no-referrer"
                                                  className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                                                />
                                              ) : (
                                                <div className="w-full h-full flex items-center justify-center text-slate-400">
                                                  <Layers className="w-6 h-6 opacity-50" />
                                                </div>
                                              )}
                                              {isSelected && (
                                                <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-slate-900/90 text-white flex items-center justify-center shadow-xs">
                                                  <Check className="w-3 h-3" />
                                                </span>
                                              )}
                                            </div>
                                            <div className="p-2.5 flex-1 flex flex-col justify-between gap-1">
                                              <span className="text-xs font-semibold leading-snug line-clamp-2">
                                                {storageLabel}
                                              </span>
                                              <div className="flex items-center justify-between gap-1 text-[11px] tabular-nums">
                                                <span className={isSelected ? 'text-slate-300 font-medium' : 'text-slate-500 font-medium'}>
                                                  {vPrice > 0 ? `+₹${vPrice.toLocaleString()}` : isSelectedExecutiveTable ? 'Included' : 'Standard'}
                                                </span>
                                              </div>
                                            </div>
                                          </button>
                                        );
                                      })}
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedSideStorageVariantId(null);
                                        if (isPreviewingStorage && tableHeroImageSrc) {
                                          setLastImageVariantId(null);
                                          setActiveImageSrc(tableHeroImageSrc);
                                        }
                                      }}
                                      className={`w-full px-3 py-2 rounded-lg border text-xs font-semibold transition-colors flex items-center justify-between gap-2 text-left cursor-pointer ${
                                        !selectedSideStorageVariantId
                                          ? 'border-slate-900 bg-slate-900 text-white'
                                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                                      }`}
                                    >
                                      <span>{noneLabel}</span>
                                      {!selectedSideStorageVariantId && <Check className="w-3.5 h-3.5 text-white shrink-0" />}
                                    </button>
                                  </div>
                                ) : (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setSelectedSideStorageVariantId(null)}
                                      className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors flex items-center justify-between gap-2 text-left cursor-pointer ${
                                        !selectedSideStorageVariantId
                                          ? 'border-slate-900 bg-slate-900 text-white'
                                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                                      }`}
                                    >
                                      <span>{noneLabel}</span>
                                      {!selectedSideStorageVariantId && <Check className="w-3.5 h-3.5 text-white shrink-0" />}
                                    </button>

                                    {sideStorageVariants.map(v => {
                                      const storageLabel = v.sideStorage || v.name;
                                      const isSelected = selectedSideStorageVariantId === v.id;
                                      const vPrice = parseFloat(String(v.price).replace(/[^0-9.]/g, '')) || 0;
                                      return (
                                        <button
                                          key={v.id}
                                          type="button"
                                          onClick={() => {
                                            setSelectedSideStorageVariantId(v.id);
                                            void activateVariantImage(v);
                                          }}
                                          className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors flex items-center justify-between gap-2 text-left cursor-pointer ${
                                            isSelected
                                              ? 'border-slate-900 bg-slate-900 text-white'
                                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                                          }`}
                                        >
                                          <span className="truncate">{storageLabel}</span>
                                          <div className="shrink-0 flex items-center gap-1.5 tabular-nums">
                                            {vPrice > 0 && (
                                              <span className={`font-bold text-xs ${isSelected ? 'text-slate-200' : 'text-slate-900'}`}>+₹{vPrice.toLocaleString()}</span>
                                            )}
                                            {isSelected && <Check className="w-3.5 h-3.5 text-white shrink-0" />}
                                          </div>
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })()}

                          {/* 2B. Side Unit (According to Seating Position) */}
                          {!hideReturnStorage &&
                            Boolean(activeStorageVar) &&
                            (isSelectedExecutiveTable || matchesTableStyleFilter(selectedProduct, 'L-Shape')) && (
                              <div className="mb-5">
                                <div className="mb-2.5">
                                  <p className="text-[13px] text-slate-900 font-bold leading-snug">
                                    Side Unit (According to Seating Position){' '}
                                    <span className="text-rose-500">*</span>
                                  </p>
                                  <p className="text-[13px] font-medium text-slate-700 mt-0.5">
                                    {selectedSideUnitPosition}
                                  </p>
                                </div>
                                <div className="flex items-start gap-3 flex-wrap">
                                  {(['Left Side', 'Right Side'] as const).map((pos) => {
                                    const isSelected = selectedSideUnitPosition === pos;
                                    const isLeft = pos === 'Left Side';
                                    return (
                                      <button
                                        key={pos}
                                        type="button"
                                        onClick={() => setSelectedSideUnitPosition(pos)}
                                        aria-pressed={isSelected}
                                        title={`${pos} (Return unit on your ${isLeft ? 'left' : 'right'} while seated)`}
                                        className="group flex flex-col items-center gap-1.5 cursor-pointer focus:outline-none"
                                      >
                                        <div
                                          className={`w-24 h-24 sm:w-28 sm:h-28 rounded-md bg-white p-2 flex items-center justify-center transition-all ${
                                            isSelected
                                              ? 'border-2 border-[#6B4226] ring-1 ring-[#6B4226]/20 shadow-xs'
                                              : 'border border-slate-200 hover:border-slate-400'
                                          }`}
                                        >
                                          <svg
                                            viewBox="0 0 120 110"
                                            className="w-full h-full"
                                            aria-hidden="true"
                                          >
                                            {/* Main horizontal desk top */}
                                            <rect
                                              x="10"
                                              y="18"
                                              width="100"
                                              height="30"
                                              rx="1.5"
                                              fill="#826D5E"
                                            />
                                            {/* Dark charcoal desk pad / front inlay */}
                                            <rect
                                              x={isLeft ? 38 : 10}
                                              y="30"
                                              width="72"
                                              height="18"
                                              fill="#2F3337"
                                            />
                                            {/* Side return storage unit (Left or Right from seated view) */}
                                            <rect
                                              x={isLeft ? 10 : 82}
                                              y="48"
                                              width="28"
                                              height="46"
                                              rx="1.5"
                                              fill="#745F51"
                                            />
                                            <rect
                                              x={isLeft ? 12 : 84}
                                              y="50"
                                              width="24"
                                              height="42"
                                              fill="#8D7768"
                                              opacity="0.55"
                                            />
                                            {/* Desk wire grommet on top of return */}
                                            <rect
                                              x={isLeft ? 21 : 94}
                                              y="27"
                                              width="5"
                                              height="9"
                                              rx="1"
                                              fill="#E2E8F0"
                                            />
                                            {/* Circular cable port on main desk */}
                                            <circle
                                              cx={isLeft ? 85 : 35}
                                              cy="39"
                                              r="2.2"
                                              fill="#F1F5F9"
                                            />
                                            {/* Keyboard / laptop pad facing chair */}
                                            <rect
                                              x={isLeft ? 54 : 50}
                                              y="37"
                                              width="16"
                                              height="10"
                                              rx="1.5"
                                              fill="#1E293B"
                                              stroke="#CBD5E1"
                                              strokeWidth="1.2"
                                            />
                                            {/* Office chair facing desk */}
                                            <g transform={`translate(${isLeft ? 62 : 58}, 74)`}>
                                              {/* Armrests */}
                                              <rect x="-12" y="-7" width="3" height="12" rx="1.5" fill="#18181B" />
                                              <rect x="9" y="-7" width="3" height="12" rx="1.5" fill="#18181B" />
                                              {/* Seat cushion */}
                                              <rect x="-9" y="-9" width="18" height="15" rx="3.5" fill="#27272A" />
                                              {/* Backrest (on user side) */}
                                              <rect x="-10" y="5" width="20" height="5.5" rx="2.5" fill="#09090B" />
                                              {/* Headrest / center support */}
                                              <rect x="-5" y="9" width="10" height="3" rx="1.5" fill="#3F3F46" />
                                            </g>
                                          </svg>
                                        </div>
                                        <span
                                          className={`text-[11px] font-semibold leading-none ${
                                            isSelected ? 'text-slate-900' : 'text-slate-500 group-hover:text-slate-800'
                                          }`}
                                        >
                                          {pos}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                          {/* 3. Electric & Cabling */}
                          {electricVariants.length > 0 && (
                            <div className="mb-4">
                              <p className="text-[13px] text-slate-900 mb-2">
                                <span className="font-bold">Electric &amp; Cabling :</span>{' '}
                                <span className="font-medium text-slate-700">{activeElectricVar ? (activeElectricVar.electricOption || activeElectricVar.name) : 'Standard / None'}</span>
                              </p>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {electricVariants.map(v => {
                                  const electricLabel = v.electricOption || v.name;
                                  const isSelected = selectedElectricVariantId === v.id;
                                  const vPrice = parseFloat(String(v.price).replace(/[^0-9.]/g, '')) || 0;
                                  return (
                                    <button
                                      key={v.id}
                                      type="button"
                                      onClick={() => {
                                        setSelectedElectricVariantId(selectedElectricVariantId === v.id ? null : v.id);
                                        void activateVariantImage(v);
                                      }}
                                      className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors flex items-center justify-between gap-2 text-left cursor-pointer ${
                                        isSelected
                                          ? 'border-slate-900 bg-slate-900 text-white'
                                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                                      }`}
                                    >
                                      <span className="truncate">{electricLabel}</span>
                                      <div className="shrink-0 flex items-center gap-1.5 tabular-nums">
                                        {vPrice > 0 && <span className={`font-bold text-xs ${isSelected ? 'text-slate-200' : 'text-slate-900'}`}>+₹{vPrice.toLocaleString()}</span>}
                                        {isSelected && <Check className="w-3.5 h-3.5 text-white shrink-0" />}
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </>
                      )}

                      {/* Alfa Modular Workstation Pro - Full CAD Configurator */}
                      {isWorkstation && (
                        <WorkstationSetup
                          onChange={(setup) => {
                            setCurrentWorkstationSetup(setup);
                          }}
                          variants={selectedProduct.variants}
                          activeVariant={activeVariant}
                          onSelectVariant={(v) => {
                            if (v.variantType === 'size' || v.size) setSelectedSizeVariantId(v.id);
                            if (v.variantType === 'color' || v.color) setSelectedColorVariantId(v.id);
                            void activateVariantImage(v);
                          }}
                          onColorChange={() => {}}
                          externalMiddlePartition={storeMiddlePartition}
                          onMiddlePartitionChange={(val) => setStoreMiddlePartition(val)}
                        />
                      )}

                      {/* Action Buttons */}
                      <div className="mt-auto pt-2">
                        <button 
                          data-add-to-quote-btn="true"
                          onClick={async () => {
                            const finalImgSrc = isWorkstation
                              ? (await captureWorkstationQuoteImage()) || quotationDisplayImageSrc
                              : quotationDisplayImageSrc;
                            const finalVariant = quotationResolvedVariant
                              ? { ...quotationResolvedVariant, ...(finalImgSrc ? { imageData: finalImgSrc } : {}) }
                              : activeVariant;
                            addToCart(selectedProduct, isWorkstation ? currentWorkstationSetup : undefined, finalVariant, currentPrice, optionsSummary, finalImgSrc, selectedVariantIds);
                          }}
                          className="w-full h-12 px-4 rounded-xl bg-[#1A2024] text-white font-semibold hover:bg-black transition-colors flex items-center justify-center gap-2 cursor-pointer text-sm whitespace-nowrap"
                        >
                          <ShoppingCart className="w-4 h-4 shrink-0" />
                          <span>Add To Quote</span>
                        </button>
                      </div>
                      {canManageStorefront && selectedProduct.docId && selectedProduct.docId !== 'alfa_workstation_default' && (
                        <button
                          type="button"
                          onClick={() => setIsProductQrModalOpen(true)}
                          className="mt-2.5 h-11 px-4 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer text-sm w-full"
                        >
                          <QrCode className="w-4 h-4 shrink-0" />
                          <span>
                            {selectedProductQrLinks.length > 0
                              ? `Add / Manage QR Code (${selectedProductQrLinks.length} Linked)`
                              : 'Add QR Code'}
                          </span>
                        </button>
                      )}
                      {isSelectedExecutiveTable && canManageStorefront && (
                        <button
                          type="button"
                          onClick={() => {
                            const effectiveMat = getProductEffectivePriceMatrix(
                              selectedProduct,
                              productPriceOverrides
                            );
                            downloadExecutiveTableCostSheetExcel({
                              modelName: selectedProduct.name || 'SRK-ET-32',
                              sizeLabel: activeSizeVar?.size || activeSizeVar?.name || '1500 x 600 x 750',
                              materialLabel: activeMaterialLabel || 'PLPB',
                              sellingPriceExGst: currentPrice > 0 ? currentPrice : undefined,
                              priceMatrix: effectiveMat,
                            });
                          }}
                          className="mt-2.5 h-11 px-4 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer text-sm w-full"
                        >
                          <FileSpreadsheet className="w-4 h-4 shrink-0" />
                          <span>Download Cost Sheet (Excel)</span>
                        </button>
                      )}

                    </div>
                  </>
                );
              })()}
            </div>

            {/* Comprehensive Tabbed Product Information, Reviews, Why SRK Modular, Customization & FAQ */}
            <ProductDetailsInfoSection
              product={selectedProduct}
              selectedSizeVariantId={selectedSizeVariantId}
              selectedSideStorageVariantId={selectedSideStorageVariantId}
              selectedColorVariantId={selectedColorVariantId}
              selectedElectricVariantId={selectedElectricVariantId}
              selectedCustomVariantIds={selectedCustomVariantIds}
              selectedSideUnitPosition={selectedSideUnitPosition}
              workstationSetup={isAlfaWorkstationProduct(selectedProduct) ? currentWorkstationSetup : undefined}
              displayImageSrc={
                resolveRestoredHdImage(
                  selectedProduct.name,
                  selectedProduct.specification || selectedProduct.details?.specification
                ) ||
                activeImageSrc ||
                selectedProductCloudMedia?.primaryImage ||
                selectedProduct.productImageData ||
                selectedProduct.details?.productImageData ||
                selectedProduct.images?.[0] ||
                selectedProduct.thumbnailData ||
                null
              }
              fallbackImage={
                <StorefrontProductImage
                  productId={selectedProduct.docId || selectedProduct.id}
                  docId={selectedProduct.docId}
                  customSrc={selectedProduct.productImageData || selectedProduct.images?.[0] || selectedProduct.thumbnailData}
                  productName={selectedProduct.name}
                  className="w-full h-full object-contain"
                />
              }
              onImageClick={() => setIsPhotoFullscreen(true)}
              onAddToQuote={() => {
                const btn = document.querySelector('[data-add-to-quote-btn="true"]') as HTMLButtonElement | null;
                if (btn) btn.click();
              }}
            />

          </div>
        ) : selectedCategory === 'Collection' ? (
          <div className="max-w-[1520px] mx-auto w-full">
            <CollectionTab
              searchQuery={searchQuery}
              canManageOverride={canManageStorefront}
              onSelectProduct={(prod) => {
                setSelectedProduct(prod);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              setActiveTab={
                canManageStorefront && setActiveTab
                  ? (tab) => {
                      if (tab !== 'Storefront') {
                        window.history.pushState({}, '', '/admin');
                      }
                      setActiveTab(tab);
                    }
                  : undefined
              }
            />
          </div>
        ) : selectedCategory === 'Catalogues' ? (
          <div className="max-w-[1520px] mx-auto w-full">
            <CataloguesSection
              searchQuery={searchQuery}
              canManage={canManageStorefront}
              uploadedByName={profile?.displayName || user?.email || ''}
            />
          </div>
        ) : (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
              <div>
                <h2 className="text-2xl font-black text-slate-900 uppercase tracking-tight">
                  {searchQuery ? 'Categories' : selectedCategory === 'All' ? 'Trending Products' : selectedCategory}
                </h2>
                {!searchQuery && (
                  <p className="text-xs text-slate-500 mt-1 font-medium">
                    {selectedCategory === 'All' ? 'Browse our complete catalog' : `Products in ${selectedCategory}`}
                  </p>
                )}
              </div>
              {canManageStorefront && (
                <div className="flex items-center gap-2.5 flex-wrap">
                  {!searchQuery && (
                    <div className="text-sm font-bold text-slate-500 bg-white px-3 py-1.5 rounded-lg border border-slate-200">
                      {filteredProducts.length} items
                    </div>
                  )}
                  {(isExecutiveTableCategory(selectedCategory) || selectedCategory === 'Office Studio' || selectedCategory === 'All') && (
                    <>
                      <button
                        onClick={() => {
                          setPriceMatrixTargetDocId(null);
                          setIsExecPriceMatrixOpen(true);
                        }}
                        className="inline-flex items-center gap-2 px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-sm font-semibold transition-colors shadow-sm cursor-pointer"
                        title="Set individual Size × Material prices for each Executive Table"
                      >
                        <IndianRupee className="w-4 h-4" />
                        Executive Price Matrix
                      </button>
                      {isExecutiveTableCategory(selectedCategory) && (
                        <button
                          type="button"
                          onClick={() => {
                            const targetProd =
                              filteredProducts.find((p) =>
                                String(p.name || '').toUpperCase().includes('SRK-ET-32')
                              ) || filteredProducts[0];
                            const effectiveMat = targetProd
                              ? getProductEffectivePriceMatrix(targetProd, productPriceOverrides)
                              : null;
                            downloadExecutiveTableCostSheetExcel({
                              modelName: targetProd?.name || 'SRK-ET-32',
                              sizeLabel: '1500 x 600 x 750',
                              materialLabel: 'PLPB',
                              sellingPriceExGst: effectiveMat?.['1500x600x750']?.['PLPB'] || 32800,
                              priceMatrix: effectiveMat,
                            });
                          }}
                          className="inline-flex items-center gap-2 px-3.5 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-sm font-semibold transition-colors shadow-sm cursor-pointer"
                          title="Download formula-based Manufacturing Cost Sheet Excel (.xlsx)"
                        >
                          <FileSpreadsheet className="w-4 h-4" />
                          Cost Sheet (Excel)
                        </button>
                      )}
                    </>
                  )}
                  {localSavedPhotoCount > 0 && (
                    <button
                      type="button"
                      disabled={isRecoveringLocalPhotos || isRetryingCloudSync}
                      onClick={() => void handleRecoverLocalPhotos()}
                      className="inline-flex items-center gap-2 px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-sm font-semibold transition-colors shadow-sm cursor-pointer disabled:opacity-60"
                      title="Restore product photos saved on this browser and sync them to cloud"
                    >
                      {isRecoveringLocalPhotos ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <RefreshCw className="w-4 h-4" />
                      )}
                      {isRecoveringLocalPhotos
                        ? 'Recovering...'
                        : `Recover Local Photos (${localSavedPhotoCount})`}
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setQualityModalTab('enhance');
                      setIsQualityModalOpen(true);
                    }}
                    className="inline-flex items-center gap-2 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-sm font-semibold transition-colors shadow-sm cursor-pointer"
                    title="Upgrade low-res photos to 1200×1200 HD 1:1 or clean duplicate images"
                  >
                    <Sparkles className="w-4 h-4 text-amber-300" />
                    HD Quality & Cleanup
                  </button>
                  <button
                    onClick={() => setIsBulkUploadOpen(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-semibold transition-colors shadow-sm cursor-pointer"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    Bulk Upload (Excel)
                  </button>
                  <button
                    onClick={() => setIsNewProductModalOpen(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-semibold transition-colors shadow-sm cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    {isCategoryMatch(selectedCategory, "Workstation") ? "Add Product to Workstation" : "Add Product"}
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-col lg:flex-row gap-6 lg:gap-8 items-start">
              {/* Sidebar & Mobile Filters Drawer */}
              {!searchQuery && selectedCategory !== 'All' && (() => {
                const isExecFilterView = isExecutiveTableCategory(selectedCategory);
                const isSeatingFilterView =
                  selectedCategory.toLowerCase().includes('seating') ||
                  selectedCategory.toLowerCase().includes('sitting');
                const isReadyToShipFilterView = isCategoryMatch(selectedCategory, 'Ready to Ship');
                const effectiveRtsSubCats = (() => {
                  if (!isReadyToShipFilterView) return [] as string[];
                  const seen = new Set<string>();
                  const merged: string[] = [];
                  const addVal = (val: string) => {
                    const clean = val.trim();
                    if (!clean) return;
                    const k = clean.toLowerCase();
                    if (seen.has(k)) return;
                    seen.add(k);
                    merged.push(clean);
                  };
                  rtsSubCategories.forEach(addVal);
                  displayProducts.forEach((prod) => {
                    if (!prod || prod.customizedProjectId) return;
                    const cat = prod.category || prod.details?.category;
                    if (!isCategoryMatch(cat, 'Ready to Ship')) return;
                    addVal(resolveProductSubCategory(prod));
                  });
                  return merged;
                })();
                const categoryFilters: Record<string, {title: string, options: string[]}[]> = {
                  "Workstation's": [
                    { title: "Type", options: ["Face to face", "Wall facing", "Cubical"] }
                  ],
                  "Executive Table": [
                    { title: "Type", options: ["MD Table", "Manager Table"] },
                    { title: "Style", options: ["L-Shape", "Simple", "Metal Base"] }
                  ],
                  "Conference Table": [
                    { title: "Type", options: ["Premium", "Luxery", "Eco"] },
                    { title: "Style", options: ["Simple (Metal Structure)", "Simple (Wood structure)", "U Shape design", "Oval Design"] }
                  ],
                  "Seating Series": [
                    { title: "Type", options: ["Executive Chair", "Staff Chair", "Visitor Chair"] }
                  ]
                };

                const filters = isExecFilterView
                  ? categoryFilters["Executive Table"]
                  : isSeatingFilterView
                  ? categoryFilters["Seating Series"]
                  : isReadyToShipFilterView
                  ? (effectiveRtsSubCats.length > 0
                      ? [{ title: "Subcategory", options: effectiveRtsSubCats }]
                      : undefined)
                  : categoryFilters[selectedCategory];
                const sizeOptions = isExecFilterView
                  ? ['5 x 2 feet', '6 x 2.5 feet', '7 x 2.5 feet', '8 x 3 feet']
                  : ['Small', 'Medium', 'Large'];

                const activeFilterCount =
                  Object.values(selectedFilterOptions).reduce((acc, arr) => acc + arr.length, 0) +
                  selectedPriceRanges.length +
                  selectedSizeFilters.length +
                  (bestSellerOnly ? 1 : 0);

                const renderFilterControls = () => (
                  <>
                    {/* Best Seller Filter */}
                    <div className="mb-6">
                      <h4 className="font-semibold text-slate-900 mb-3 text-xs uppercase tracking-wide">Featured</h4>
                      <label className="flex items-center gap-3 cursor-pointer group">
                        <input
                          type="checkbox"
                          checked={bestSellerOnly}
                          onChange={() => setBestSellerOnly(prev => !prev)}
                          className="w-4 h-4 rounded text-amber-500 focus:ring-amber-500 border-slate-300"
                        />
                        <span className={`text-sm transition-colors flex items-center gap-1.5 ${bestSellerOnly ? 'text-amber-600 font-semibold' : 'text-slate-600 group-hover:text-amber-600'}`}>
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                          Best Seller
                        </span>
                      </label>
                    </div>

                    {filters && filters.map(filterGroup => (
                      <div key={filterGroup.title} className="mb-6">
                        <h4 className="font-semibold text-slate-900 mb-3 text-xs uppercase tracking-wide">{filterGroup.title}</h4>
                        <div className="space-y-2.5">
                          {filterGroup.options.map(option => {
                            const activeList = selectedFilterOptions[filterGroup.title] || [];
                            const isStyleGroup = filterGroup.title === 'Style' && isExecFilterView;
                            const isLShapeActive = activeList.includes('L-Shape');
                            const isSimpleActive = activeList.includes('Simple');
                            if (isStyleGroup && isLShapeActive && option === 'Simple') return null;
                            if (isStyleGroup && isSimpleActive && option === 'L-Shape') return null;

                            const isChecked = activeList.includes(option);
                            return (
                              <label key={option} className="flex items-center gap-3 cursor-pointer group">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => {
                                    setSelectedFilterOptions((prev) => {
                                      const curr = prev[filterGroup.title] || [];
                                      let next = curr.includes(option)
                                        ? curr.filter((x) => x !== option)
                                        : [...curr, option];
                                      if (isStyleGroup) {
                                        if (option === 'L-Shape' && next.includes('L-Shape')) {
                                          next = next.filter((x) => x !== 'Simple');
                                        } else if (option === 'Simple' && next.includes('Simple')) {
                                          next = next.filter((x) => x !== 'L-Shape');
                                        }
                                      }
                                      return { ...prev, [filterGroup.title]: next };
                                    });
                                  }}
                                  className="w-4 h-4 rounded text-amber-500 focus:ring-amber-500 border-slate-300"
                                />
                                <span className={`text-sm transition-colors ${isChecked ? 'text-amber-600 font-semibold' : 'text-slate-600 group-hover:text-amber-600'}`}>
                                  {option}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}

                    <div className="mb-6">
                      <h4 className="font-semibold text-slate-900 mb-3 text-xs uppercase tracking-wide">Price</h4>
                      <div className="space-y-2.5">
                        {['Under ₹10,000', '₹10,000 - ₹20,000', '₹20,000 - ₹50,000', 'Over ₹50,000'].map(price => {
                          const isChecked = selectedPriceRanges.includes(price);
                          return (
                            <label key={price} className="flex items-center gap-3 cursor-pointer group">
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => {
                                  setSelectedPriceRanges((prev) =>
                                    prev.includes(price) ? prev.filter((x) => x !== price) : [...prev, price]
                                  );
                                }}
                                className="w-4 h-4 rounded text-amber-500 focus:ring-amber-500 border-slate-300"
                              />
                              <span className={`text-sm transition-colors ${isChecked ? 'text-amber-600 font-semibold' : 'text-slate-600 group-hover:text-amber-600'}`}>
                                {price}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <div className="pb-1">
                      <h4 className="font-semibold text-slate-900 mb-3 text-xs uppercase tracking-wide">Size</h4>
                      <div className={isExecFilterView ? 'grid grid-cols-2 gap-2' : 'flex flex-wrap gap-2'}>
                        {sizeOptions.map(size => {
                          const isSelected = selectedSizeFilters.includes(size);
                          return (
                            <button
                              key={size}
                              type="button"
                              onClick={() => {
                                setSelectedSizeFilters((prev) =>
                                  prev.includes(size) ? prev.filter((x) => x !== size) : [...prev, size]
                                );
                              }}
                              className={`px-2.5 py-2 text-xs font-medium border rounded-md text-center whitespace-nowrap transition-colors cursor-pointer ${
                                isSelected
                                  ? 'border-amber-500 bg-amber-50 text-amber-700 font-semibold'
                                  : 'border-slate-200 text-slate-700 hover:border-amber-500 hover:text-amber-600 hover:bg-amber-50'
                              }`}
                            >
                              {size}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </>
                );

                return (
                  <>
                    {/* Mobile Filters Button (< md) — Subcategories show inside the Filters drawer */}
                    <div className="w-full md:hidden flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setIsMobileFiltersOpen(true)}
                        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-bold shadow-2xs transition-colors cursor-pointer ${
                          activeFilterCount > 0
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span>Filters</span>
                        {activeFilterCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black leading-none">
                            {activeFilterCount}
                          </span>
                        )}
                      </button>
                      {hasActiveSidebarFilters && (
                        <button
                          type="button"
                          onClick={clearSidebarFilters}
                          className="text-xs font-semibold text-amber-600 hover:text-amber-700 px-2 py-1 cursor-pointer"
                        >
                          Clear filters
                        </button>
                      )}
                    </div>

                    {/* Desktop/Tablet Left Sidebar */}
                    <aside className="w-full lg:w-64 shrink-0 bg-white p-5 rounded-xl border border-slate-200 shadow-sm sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto hidden md:block">
                      <div className="flex items-center justify-between mb-5">
                        <h3 className="font-bold text-base text-slate-900 uppercase tracking-wider">Filters</h3>
                        {hasActiveSidebarFilters && (
                          <button
                            type="button"
                            onClick={clearSidebarFilters}
                            className="text-xs font-semibold text-amber-600 hover:text-amber-700 cursor-pointer"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                      {renderFilterControls()}
                    </aside>

                    {/* Mobile Filters Slide-Over Drawer */}
                    {isMobileFiltersOpen && (
                      <div className="fixed inset-0 z-[120] md:hidden flex">
                        <div
                          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
                          onClick={() => setIsMobileFiltersOpen(false)}
                        />
                        <div className="relative z-10 w-[86%] max-w-xs h-full bg-white shadow-2xl flex flex-col overflow-hidden">
                          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
                            <div className="flex items-center gap-2">
                              <SlidersHorizontal className="w-4 h-4 text-slate-800" />
                              <h3 className="font-bold text-sm text-slate-900 uppercase tracking-wider">Filters</h3>
                              {activeFilterCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                                  {activeFilterCount}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              {hasActiveSidebarFilters && (
                                <button
                                  type="button"
                                  onClick={clearSidebarFilters}
                                  className="text-xs font-semibold text-amber-600 hover:text-amber-700 cursor-pointer"
                                >
                                  Clear
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setIsMobileFiltersOpen(false)}
                                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                                aria-label="Close filters"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                          <div className="flex-1 overflow-y-auto p-5">
                            {renderFilterControls()}
                          </div>
                          <div className="p-4 border-t border-slate-200 bg-slate-50 shrink-0">
                            <button
                              type="button"
                              onClick={() => setIsMobileFiltersOpen(false)}
                              className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-black text-white text-sm font-bold cursor-pointer transition-colors"
                            >
                              Show {filteredProducts.length} {filteredProducts.length === 1 ? 'Product' : 'Products'}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}

              {/* Right Content: Products Grid */}
              <div className="flex-1 w-full">
                {searchQuery ? (
                  searchMatchingCategories.length === 0 ? (
                    <div className="text-center py-20 bg-white rounded-xl border border-slate-200">
                      <div className="inline-flex items-center justify-center w-20 h-20 bg-slate-100 rounded-full mb-6">
                        <Search className="w-10 h-10 text-slate-400" />
                      </div>
                      <h3 className="text-2xl font-bold text-slate-800 mb-2">No categories found</h3>
                      <p className="text-slate-500">Try adjusting your search query.</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-6">
                      {searchMatchingCategories.map((cat, i) => (
                        <motion.div
                          key={cat as string}
                          initial={{ opacity: 0, scale: 0.95 }}
                          animate={{ opacity: 1, scale: 1 }}
                          transition={{ delay: i * 0.05 }}
                          onClick={() => {
                            setSelectedCategory(cat as string);
                            setSelectedProduct(null);
                            setSearchQuery('');
                          }}
                          className="bg-white rounded-2xl border border-slate-200 hover:border-amber-500 hover:shadow-lg transition-all duration-300 cursor-pointer p-8 flex flex-col items-center justify-center text-center group"
                        >
                          <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mb-4 group-hover:bg-amber-50 transition-colors">
                            <Search className="w-6 h-6 text-slate-400 group-hover:text-amber-500 transition-colors" />
                          </div>
                          <h3 className="font-bold text-slate-900 uppercase tracking-wider text-sm group-hover:text-amber-600 transition-colors">
                            {cat as string}
                          </h3>
                        </motion.div>
                      ))}
                    </div>
                  )
                ) : isLoadingProducts && products.length === 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-7">
                    {[0, 1, 2, 3, 4, 5].map((idx) => (
                      <div
                        key={idx}
                        className="bg-white flex flex-col animate-pulse"
                      >
                        <div className="aspect-[4/3] bg-slate-100" />
                        <div className="pt-3.5 space-y-2.5">
                          <div className="flex items-center justify-between gap-3">
                            <div className="h-4 bg-slate-200 rounded w-1/2" />
                            <div className="w-6 h-6 rounded-full bg-slate-200 shrink-0" />
                          </div>
                          <div className="h-3.5 bg-slate-100 rounded w-2/3" />
                          <div className="h-8 bg-slate-100 rounded w-full mt-1" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : productsLoadError && products.length === 0 ? (
                  <div className="text-center py-16 bg-white rounded-xl border border-amber-200 p-8">
                    <div className="inline-flex items-center justify-center w-16 h-16 bg-amber-50 rounded-full mb-5">
                      <AlertTriangle className="w-8 h-8 text-amber-600" />
                    </div>
                    <h3 className="text-xl font-bold text-slate-900 mb-2">
                      {productsLoadError === 'quota'
                        ? 'Catalog temporarily busy'
                        : 'Unable to load products right now'}
                    </h3>
                    <p className="text-sm text-slate-500 max-w-md mx-auto mb-6">
                      {productsLoadError === 'quota'
                        ? 'Our cloud catalog reached its free daily read limit and will reset automatically. Please tap Retry or check back shortly.'
                        : 'Please check your internet connection and tap Retry to reload the catalog.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setIsLoadingProducts(true);
                        setProductsLoadError(null);
                        setProductsReloadNonce((n) => n + 1);
                      }}
                      className="inline-flex items-center gap-2 px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-semibold transition-colors shadow-sm cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4" />
                      Retry Loading
                    </button>
                  </div>
                ) : filteredProducts.length === 0 ? (
                  <div className="text-center py-20 bg-white rounded-xl border border-slate-200 p-8">
                    {canManageStorefront ? (
                      <>
                        <div className="inline-flex items-center justify-center w-20 h-20 bg-indigo-50 rounded-full mb-6">
                          <Plus className="w-10 h-10 text-indigo-600" />
                        </div>
                        <h3 className="text-2xl font-bold text-slate-800 mb-2">No products found in {selectedCategory}</h3>
                        <p className="text-slate-500 max-w-md mx-auto mb-6">Add your first workstation or product to this category now.</p>
                        <button
                          onClick={() => setIsNewProductModalOpen(true)}
                          className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-semibold transition-colors shadow-md cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          {isCategoryMatch(selectedCategory, "Workstation") ? "Add Product to Workstation" : `Add Product to ${selectedCategory}`}
                        </button>
                      </>
                    ) : (
                      <>
                        <h3 className="text-xl font-bold text-slate-800 mb-2">No products found in {selectedCategory}</h3>
                        <p className="text-sm text-slate-500 max-w-md mx-auto">New products for this category will be available soon.</p>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-7">
                    {filteredProducts.map((product) => {
                      if (!product) return null;
                      const validVariants = (product.variants || []).filter(Boolean);
                      const hasVariants = validVariants.length > 0;
                      const isCardExecTable = isExecutiveTableCategory(product.category || product.details?.category);
                      const baseCardPrice =
                        parsePriceNumber(product.price || product.details?.price || product.details?.perUnitPrice || product.details?.totalUnitPrice) ||
                        product.salesRate ||
                        (isCardExecTable ? 0 : 14500);
                      const totalVariantPrices = validVariants
                        .filter(v => resolveVariantPriceMode(v, baseCardPrice) === 'total')
                        .map(v => parsePriceNumber(v?.price))
                        .filter(p => p > 0);
                      const execMatrixMinPrice = isCardExecTable
                        ? getExecutiveTableLowestMatrixPrice(product, productPriceOverrides)
                        : 0;
                      const lowestPrice =
                        execMatrixMinPrice > 0
                          ? execMatrixMinPrice
                          : totalVariantPrices.length > 0
                          ? Math.min(...totalVariantPrices)
                          : baseCardPrice;

                      const tableType = resolveProductTableType(product);
                      const tableStyles = resolveProductTableStyles(product);
                      const chairType = resolveProductChairType(product);
                      const subCategoryLabel = resolveProductSubCategory(product);
                      const distinctSizes = Array.from(new Set(validVariants.map(v => v?.size).filter(Boolean)));
                      const colorSwatches = validVariants.filter(
                        v => v && (isColorComboVariant(v) || v.colorCode || v.color)
                      );
                      const uniqueColorSwatches = colorSwatches.filter((v, idx, arr) => {
                        const key = (v.color || v.name || v.colorCode || '').toLowerCase();
                        return arr.findIndex(o => (o.color || o.name || o.colorCode || '').toLowerCase() === key) === idx;
                      });

                      return (
                        <StorefrontCardHoverContainer
                          key={product.docId || product.id}
                          onClick={() => setSelectedProduct(product)}
                        >
                          {(isCardHovered) => (
                            <>
                              <div className="aspect-square w-full bg-[#F6F6F6] relative overflow-hidden">
                                <StorefrontProductCardImageSlider
                                  product={product}
                                  isHovered={isCardHovered}
                                />
                              </div>

                              <div className="pt-3 pb-1 flex flex-col flex-1">
                                <div className="flex items-center justify-between gap-3">
                                  <h3
                                    title={product.name}
                                    className="text-[16px] font-medium text-slate-900 leading-snug line-clamp-1 group-hover:text-slate-700 transition-colors"
                                  >
                                    {product.name}
                                  </h3>
                                  <span
                                    aria-hidden="true"
                                    className="w-6 h-6 rounded-full bg-slate-900 text-white flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:translate-x-0.5"
                                  >
                                    <ArrowRight className="w-3.5 h-3.5" />
                                  </span>
                                </div>

                                <div className="mt-1.5 mb-2.5 flex items-center justify-between gap-2 text-xs text-slate-500">
                                  <div className="truncate">
                                    {[
                                      product.isBestSeller ? 'Best Seller' : null,
                                      tableType || null,
                                      chairType || null,
                                      subCategoryLabel || null,
                                      ...tableStyles,
                                      distinctSizes.length > 0
                                        ? `${distinctSizes.length} ${distinctSizes.length === 1 ? 'Size' : 'Sizes'}`
                                        : null
                                    ]
                                      .filter(Boolean)
                                      .join(' · ') || product.category || 'Standard'}
                                  </div>

                                  {uniqueColorSwatches.length > 0 && (
                                    <div className="flex items-center gap-1 shrink-0">
                                      {uniqueColorSwatches.slice(0, 4).map((vMatch, ci) => (
                                        <span
                                          key={vMatch.id || ci}
                                          className="w-3 h-3 rounded-full border border-slate-300"
                                          style={getVariantSwatchStyle(vMatch)}
                                          title={vMatch.color || vMatch.name || ''}
                                        />
                                      ))}
                                      {uniqueColorSwatches.length > 4 && (
                                        <span className="text-[10px] text-slate-400 font-medium tabular-nums">
                                          +{uniqueColorSwatches.length - 4}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>

                                <div className="mt-auto pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                                  <div className="text-[15px] font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                    {lowestPrice > 0 ? (
                                      <>
                                        {hasVariants && (
                                          <span className="text-xs font-normal text-slate-500 mr-1">From</span>
                                        )}
                                        ₹{lowestPrice.toLocaleString('en-IN')}
                                      </>
                                    ) : (
                                      <span className="text-xs font-medium text-slate-500">Price on Request</span>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {canManageStorefront && product.docId && product.docId !== 'alfa_workstation_default' && (
                                      <button
                                        type="button"
                                        disabled={deletingProductId === product.docId}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void handleDeleteStorefrontProduct(product);
                                        }}
                                        title={`Delete ${product.name || 'product'}`}
                                        aria-label={`Delete ${product.name || 'product'}`}
                                        className="p-1.5 rounded-md border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 hover:text-rose-700 transition-colors inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                                      >
                                        {deletingProductId === product.docId ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        ) : (
                                          <Trash2 className="w-3.5 h-3.5" />
                                        )}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        addToCart(product, undefined, hasVariants ? product.variants![0] : undefined);
                                      }}
                                      className="px-2.5 py-1.5 rounded-md bg-amber-400 hover:bg-amber-500 text-slate-900 text-xs font-semibold transition-colors inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                                    >
                                      <ShoppingCart className="w-3.5 h-3.5" />
                                      Add to Quote
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </>
                          )}
                        </StorefrontCardHoverContainer>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </main>

      {/* Cart Sidebar */}
      <AnimatePresence>
        {isCartOpen && (
          <>
            <motion.div 
              initial={{ opacity: 0 }} 
              animate={{ opacity: 1 }} 
              exit={{ opacity: 0 }}
              onClick={() => setIsCartOpen(false)}
              className="fixed inset-0 bg-black/60 z-[60] backdrop-blur-sm"
            />
            <motion.div 
              initial={{ x: '100%' }} 
              animate={{ x: 0 }} 
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="fixed top-0 right-0 h-full w-full max-w-lg bg-white z-[70] shadow-2xl flex flex-col"
            >
              <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-white">
                <h2 className="text-xl font-black uppercase tracking-tight text-slate-900 flex items-center gap-3">
                  Your Cart
                  <span className="bg-black text-white text-xs px-2 py-1 rounded-full">{cart.reduce((sum, item) => sum + item.quantity, 0)}</span>
                </h2>
                <button onClick={() => setIsCartOpen(false)} className="p-2 hover:bg-slate-100 rounded-full transition-colors text-slate-500 hover:text-black">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6 custom-scrollbar bg-slate-50/50">
                {cart.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-400">
                    <ShoppingCart className="w-16 h-16 mb-4 opacity-20" />
                    <p className="font-medium">Your cart is empty.</p>
                    <button 
                      onClick={() => setIsCartOpen(false)}
                      className="mt-6 px-6 py-3 bg-black text-white font-bold uppercase text-xs tracking-wider rounded-xl hover:bg-red-600 transition-colors"
                    >
                      Continue Shopping
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {cart.map(item => {
                      const itemPrice = item.configuredPrice ?? (
                        item.workstationSetup?.calculatedPrice
                          ? item.workstationSetup.calculatedPrice
                          : item.selectedVariant
                            ? (typeof item.selectedVariant.price === 'string' ? parseFloat(item.selectedVariant.price.replace(/[^0-9.]/g, '')) || 0 : item.selectedVariant.price)
                            : (parseFloat((item.product.details?.perUnitPrice || item.product.details?.totalUnitPrice || item.product.price || '0').replace(/[^0-9.]/g, '')) || 0)
                      );

                      return (
                        <div key={item.id} className="bg-white p-4 rounded-2xl border border-slate-100 flex gap-4 relative group">
                          <div className="w-24 h-24 bg-slate-100 rounded-xl overflow-hidden flex shrink-0 p-2">
                             <StorefrontProductImage 
                               variantId={item.selectedVariant?.id} 
                               customSrc={item.imageSrc || item.selectedVariant?.imageData} 
                               productId={item.product.id} 
                               productName={item.selectedVariant?.name || item.product.name} 
                             />
                          </div>
                          <div className="flex-1 py-1">
                            <h4 className="font-bold text-sm text-slate-900 line-clamp-1 leading-snug pr-6">{item.product.name}</h4>
                            {item.selectedOptionsSummary ? (
                              <div className="text-[11px] text-indigo-700 font-semibold mt-1 leading-relaxed flex items-center flex-wrap gap-1">
                                <span className="bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100">
                                  {item.selectedOptionsSummary}
                                </span>
                              </div>
                            ) : item.selectedVariant && (
                              <div className="text-xs text-indigo-600 font-semibold mt-1 flex items-center gap-1.5 flex-wrap">
                                <span className="bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100">
                                  {item.selectedVariant.size || item.selectedVariant.name || 'Standard'}
                                </span>
                                {item.selectedVariant.color && (
                                  <span className="flex items-center gap-1 bg-slate-50 px-2 py-0.5 rounded border border-slate-200 text-slate-700">
                                    {(item.selectedVariant.colorCode || isColorComboVariant(item.selectedVariant)) && (
                                      <span className="w-2.5 h-2.5 rounded-full border border-slate-300" style={getVariantSwatchStyle(item.selectedVariant)} />
                                    )}
                                    {item.selectedVariant.color}
                                  </span>
                                )}
                              </div>
                            )}
                            {item.workstationSetup && (
                              <div className="text-xs text-slate-600 font-medium mt-1 flex items-center gap-1.5 flex-wrap">
                                {item.workstationSetup.dimensions && (
                                  <span className="bg-slate-100 px-2 py-0.5 rounded border border-slate-200 text-slate-700 font-semibold">
                                    {item.workstationSetup.dimensions}
                                  </span>
                                )}
                                {item.workstationSetup.material && (
                                  <span className="bg-slate-100 px-2 py-0.5 rounded border border-slate-200 text-slate-700">
                                    {item.workstationSetup.material}
                                  </span>
                                )}
                                {item.workstationSetup.thickness && (
                                  <span className="bg-amber-50 px-2 py-0.5 rounded border border-amber-200 text-amber-800 font-semibold">
                                    {item.workstationSetup.thickness}
                                  </span>
                                )}
                                {item.workstationSetup.tableTopColor && (
                                  <span className="bg-slate-100 px-2 py-0.5 rounded border border-slate-200 text-slate-700 flex items-center gap-1">
                                    <span className="w-2 h-2 rounded-full border border-slate-300" style={{ backgroundColor: getTableTopHex(item.workstationSetup.tableTopColor).main }} />
                                    Top: {item.workstationSetup.tableTopColor}
                                  </span>
                                )}
                                {item.workstationSetup.screenColor && (
                                  <span className="bg-slate-100 px-2 py-0.5 rounded border border-slate-200 text-slate-700 flex items-center gap-1">
                                    <span className="w-2 h-2 rounded-full border border-slate-300" style={{ backgroundColor: getScreenHex(item.workstationSetup.screenColor).fill }} />
                                    Screen: {item.workstationSetup.screenColor}
                                  </span>
                                )}
                                {item.workstationSetup.legColor && (
                                  <span className="bg-slate-100 px-2 py-0.5 rounded border border-slate-200 text-slate-700 flex items-center gap-1">
                                    <span className="w-2 h-2 rounded-full border border-slate-300" style={{ backgroundColor: getLegHex(item.workstationSetup.legColor, item.workstationSetup.legMaterial).main }} />
                                    Legs: {item.workstationSetup.legColor}
                                  </span>
                                )}
                                {item.workstationSetup.legSize && (
                                  <span className="bg-slate-100 px-2 py-0.5 rounded border border-slate-200 text-slate-700">
                                    Leg Size: {item.workstationSetup.legSize}
                                  </span>
                                )}
                              </div>
                            )}
                            <div className="font-black text-red-600 mt-2">
                              Rs. {Number(itemPrice).toLocaleString()}
                            </div>
                            <div className="flex items-center gap-3 mt-3">
                              <div className="flex items-center bg-slate-100 rounded-lg p-1">
                                <button 
                                  onClick={() => setCart(prev => prev.map(i => i.id === item.id ? { ...i, quantity: Math.max(1, i.quantity - 1) } : i))}
                                  className="w-6 h-6 flex items-center justify-center text-slate-600 hover:bg-white rounded shadow-sm font-medium transition-colors"
                                >-</button>
                                <span className="w-8 text-center text-xs font-bold">{item.quantity}</span>
                                <button 
                                  onClick={() => setCart(prev => prev.map(i => i.id === item.id ? { ...i, quantity: i.quantity + 1 } : i))}
                                  className="w-6 h-6 flex items-center justify-center text-slate-600 hover:bg-white rounded shadow-sm font-medium transition-colors"
                                >+</button>
                              </div>
                            </div>
                          </div>
                          <button 
                            onClick={() => removeFromCart(item.id)}
                            className="absolute top-4 right-4 p-1.5 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded-md transition-colors"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {cart.length > 0 && (
                <div className="p-6 bg-white border-t border-slate-100 shadow-[0_-10px_20px_-10px_rgba(0,0,0,0.05)]">
                  <div className="flex justify-between items-center mb-4 text-sm">
                    <span className="text-slate-500 font-medium">Subtotal</span>
                    <span className="font-bold text-slate-900">Rs. {cartTotal.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between items-center mb-6 text-sm">
                    <span className="text-slate-500 font-medium">Shipping</span>
                    <span className="font-bold text-green-600">Free</span>
                  </div>
                  <div className="flex justify-between items-center mb-6 pt-4 border-t border-slate-100">
                    <span className="text-base font-bold text-slate-900 uppercase">Total</span>
                    <span className="font-black text-2xl text-red-600">Rs. {cartTotal.toLocaleString()}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setQuotationProduct(null);
                      setQuotationVariant(null);
                      setQuotationCartItems([...cart]);
                      setIsCartOpen(false);
                      setIsQuotationModalOpen(true);
                    }}
                    className="w-full py-4 bg-black text-white font-bold uppercase tracking-wider text-sm rounded-xl hover:bg-red-600 transition-colors shadow-lg shadow-black/20 hover:shadow-red-600/30 cursor-pointer"
                  >
                    Checkout Now
                  </button>
                </div>
              )}
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <NewProductModal 
        mode="catalog"
        isOpen={isNewProductModalOpen}
        onClose={() => {
          setIsNewProductModalOpen(false);
          setEditingStorefrontProduct(null);
        }}
        initialData={editingStorefrontProduct}
        vendors={vendors}
        onAddProduct={handleAddProduct}
        defaultCategory={selectedCategory !== 'All' ? selectedCategory : "Workstation's"}
      />

      <BulkProductUploadModal
        isOpen={isBulkUploadOpen}
        onClose={() => setIsBulkUploadOpen(false)}
        vendors={vendors}
        existingProducts={products}
        defaultCategory={selectedCategory !== 'All' ? selectedCategory : 'Ready to Ship'}
      />

      <CategoryQualityModal
        isOpen={isQualityModalOpen}
        onClose={() => setIsQualityModalOpen(false)}
        categoryLabel={selectedCategory === 'All' ? 'All Products' : selectedCategory}
        products={filteredProducts}
        initialTab={qualityModalTab}
        onProductImageEnhanced={(docId, enhancedDataUrl) => {
          setProducts((prev) =>
            prev.map((p) =>
              (p.docId || p.id) === docId
                ? { ...p, productImageData: enhancedDataUrl, images: [enhancedDataUrl, ...(p.images || []).slice(1)] }
                : p
            )
          );
        }}
      />

      <ExecutiveTablePriceMatrixModal
        isOpen={isExecPriceMatrixOpen}
        onClose={() => {
          setIsExecPriceMatrixOpen(false);
          setPriceMatrixTargetDocId(null);
        }}
        executiveTables={products.filter(p => isExecutiveTableCategory(p.category || p.details?.category))}
        initialProductDocId={priceMatrixTargetDocId}
        priceOverrides={productPriceOverrides}
        onTablePricesSaved={(docId, matrix, lowestPrice) => {
          setProductPriceOverrides(prev => ({ ...prev, [docId]: matrix }));
          setProducts(prev =>
            prev.map(p =>
              (p.docId || p.id) === docId
                ? {
                    ...p,
                    sizeMaterialPrices: matrix,
                    ...(lowestPrice > 0 ? { price: String(lowestPrice), salesRate: lowestPrice } : {}),
                  }
                : p
            )
          );
          setSelectedProduct(prev =>
            prev && (prev.docId || prev.id) === docId
              ? {
                  ...prev,
                  sizeMaterialPrices: matrix,
                  ...(lowestPrice > 0 ? { price: String(lowestPrice), salesRate: lowestPrice } : {}),
                }
              : prev
          );
        }}
      />

      {/* 2D Technical Infographic Specification Modal */}
      <WorkstationTechnicalInfographicModal
        isOpen={isInfographicOpen}
        onClose={() => setIsInfographicOpen(false)}
        setup={currentWorkstationSetup}
        previewImageSrc={activeImageSrc || selectedProduct?.variants?.find(v => v.id === selectedVariantId)?.imageData || null}
      />

      {/* Dynamic Product QR Setup Modal */}
      <ProductQrSetupModal
        isOpen={isProductQrModalOpen}
        onClose={() => setIsProductQrModalOpen(false)}
        product={selectedProduct}
        productSlug={selectedProduct ? getProductUrlSlug(selectedProduct, displayProducts) : undefined}
        staffName={profile?.displayName || user?.email || ''}
        onLinksChanged={setSelectedProductQrLinks}
      />

      {/* Commercial Quotation Generator Modal */}
      <CreateQuotationModal
        isOpen={isQuotationModalOpen}
        onClose={() => {
          setIsQuotationModalOpen(false);
          setQuotationCartItems(null);
          setQuotationImageSrc(null);
          setQuotationVariantIds(undefined);
        }}
        initialProduct={quotationProduct}
        initialVariant={quotationVariant}
        initialImageSrc={quotationImageSrc}
        initialVariantIds={quotationVariantIds}
        initialCartItems={quotationCartItems}
        allProducts={products}
        onSaved={() => {
          if (quotationCartItems && quotationCartItems.length > 0) {
            setCart([]);
            setQuotationCartItems(null);
            setCheckoutSuccessToast(true);
            setTimeout(() => setCheckoutSuccessToast(false), 4500);
          }
        }}
      />

      {checkoutSuccessToast && (
        <div className="fixed bottom-6 right-6 z-[90] bg-slate-900 text-white px-5 py-3.5 rounded-xl shadow-2xl border border-slate-700 flex items-center gap-3 text-sm font-semibold">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          <span>Quotation created and saved to Quotations tab.</span>
        </div>
      )}

    </div>
  );
}

// Isolates hover state per product card so hovering doesn't re-render the full storefront grid
function StorefrontCardHoverContainer({
  onClick,
  children,
}: {
  onClick: () => void;
  children: (isHovered: boolean) => React.ReactNode;
}) {
  const [isHovered, setIsHovered] = useState(false);

  return (
    <div
      className="group flex flex-col cursor-pointer bg-white transition-transform duration-200 hover:-translate-y-0.5"
      onClick={onClick}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {children(isHovered)}
    </div>
  );
}

// Product card image frame that slides smoothly to the next product photo on card hover
function StorefrontProductCardImageSlider({
  product,
  isHovered,
}: {
  product: Product;
  isHovered: boolean;
}) {
  const lookupId = product.docId || product.id;
  const restoredHd = resolveRestoredHdImage(
    product.name,
    product.specification || product.details?.specification
  );

  const { inlineGallerySlides, inlineVariantSlides } = React.useMemo(() => {
    const gallery: string[] = [];
    const variantImgs: string[] = [];
    const addTo = (arr: string[], src?: string | null) => {
      if (typeof src !== 'string') return;
      const trimmed = src.trim();
      if (!trimmed || arr.includes(trimmed)) return;
      arr.push(trimmed);
    };
    if (restoredHd) addTo(gallery, restoredHd);
    addTo(gallery, product.productImageData);
    addTo(gallery, product.details?.productImageData);
    if (Array.isArray(product.images)) {
      for (const img of product.images) addTo(gallery, img);
    }
    addTo(gallery, product.thumbnailData);

    if (Array.isArray(product.variants)) {
      for (const v of product.variants) {
        if (!v?.imageData) continue;
        // Never use standalone side/return storage cabinet photos as product card cover or hover slides
        if (v.variantType === 'side_storage' || Boolean(v.sideStorage)) continue;
        if (!gallery.includes(v.imageData)) {
          addTo(variantImgs, v.imageData);
        }
      }
    }
    return { inlineGallerySlides: gallery, inlineVariantSlides: variantImgs };
  }, [
    restoredHd,
    product.productImageData,
    product.details?.productImageData,
    product.images,
    product.thumbnailData,
    product.variants,
  ]);

  const [extraGallerySlides, setExtraGallerySlides] = useState<string[]>([]);
  const [extraVariantSlides, setExtraVariantSlides] = useState<string[]>([]);
  const [failedUrls, setFailedUrls] = useState<string[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const hasFetchedExtraRef = React.useRef(false);
  const activeLookupRef = React.useRef(lookupId);

  useEffect(() => {
    activeLookupRef.current = lookupId;
    hasFetchedExtraRef.current = false;
    setExtraGallerySlides([]);
    setExtraVariantSlides([]);
    setFailedUrls([]);
    setActiveIndex(0);
    return () => {
      activeLookupRef.current = '';
    };
  }, [lookupId]);

  // Lazily load gallery/variant images on first hover (uses local IndexedDB + CDN-cached /api/product-media)
  useEffect(() => {
    if (!isHovered || !lookupId || hasFetchedExtraRef.current) return;
    hasFetchedExtraRef.current = true;
    const targetId = lookupId;

    const appendUniqueTo = (
      setter: React.Dispatch<React.SetStateAction<string[]>>,
      urls: Array<string | undefined | null>
    ) => {
      if (activeLookupRef.current !== targetId) return;
      const clean = urls
        .map((u) => (typeof u === 'string' ? u.trim() : ''))
        .filter(Boolean);
      if (clean.length === 0) return;
      setter((prev) => {
        const next = [...prev];
        let changed = false;
        for (const u of clean) {
          if (!next.includes(u)) {
            next.push(u);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    };

    const loadExtra = async () => {
      try {
        const [localPrimary, localGallery, cloud] = await Promise.all([
          inlineGallerySlides.length === 0 ? getProductFile(targetId).catch(() => undefined) : Promise.resolve(undefined),
          getProductImages(targetId).catch(() => [] as string[]),
          loadProductMediaFromFirestore(targetId).catch(() => ({ images: [], spin360Images: [], variantImages: {} } as LoadedProductMedia)),
        ]);
        if (activeLookupRef.current !== targetId) return;

        const idbList = Array.from(
          new Set(
            (Array.isArray(localGallery) && localGallery.length > 0
              ? localGallery
              : localPrimary
              ? [localPrimary]
              : []
            ).filter(Boolean)
          )
        );
        const cloudGallery = Array.from(
          new Set(
            [
              ...(cloud?.primaryImage ? [cloud.primaryImage] : []),
              ...(Array.isArray(cloud?.images) ? cloud.images : []),
            ].filter(Boolean)
          )
        );
        const sideStorageVariantIds = new Set(
          (product.variants || [])
            .filter((v) => v && (v.variantType === 'side_storage' || Boolean(v.sideStorage)))
            .map((v) => v.id)
        );
        const variantUrls = cloud?.variantImages
          ? Object.entries(cloud.variantImages)
              .filter(([vid, url]) => Boolean(url) && !sideStorageVariantIds.has(vid))
              .map(([, url]) => url)
          : [];
        const pendingLocal = isProductPendingCloudSync(targetId);

        let canonicalGallery: string[] = [];
        if (pendingLocal && idbList.length > 0) {
          canonicalGallery = idbList;
        } else if (cloudGallery.length > 0 && idbList.length > cloudGallery.length) {
          canonicalGallery = idbList;
        } else if (cloudGallery.length > 0) {
          canonicalGallery = cloudGallery;
        } else {
          canonicalGallery = idbList;
        }

        appendUniqueTo(setExtraGallerySlides, canonicalGallery);
        appendUniqueTo(setExtraVariantSlides, variantUrls);
      } catch {}
    };

    void loadExtra();
  }, [isHovered, lookupId, inlineGallerySlides.length, product.variants]);

  const featuredHoverImg = resolveFeaturedHoverImage(product.name);

  const rawSlides = React.useMemo(() => {
    const merged: string[] = [];
    // Order: full-res gallery first (restoredHd -> extraGallerySlides -> inlineGallerySlides), then non-storage variant photos.
    // Drop the compact 320px thumbnailData only once full-res gallery images exist.
    const hasFullResGallery =
      extraGallerySlides.length > 0 ||
      inlineGallerySlides.some((u) => Boolean(u) && u !== product.thumbnailData);

    const orderedCandidates = hasFullResGallery
      ? [
          ...(restoredHd ? [restoredHd] : []),
          ...extraGallerySlides,
          ...inlineGallerySlides.filter((u) => u !== product.thumbnailData),
          ...extraVariantSlides,
          ...inlineVariantSlides,
        ]
      : [...inlineGallerySlides, ...extraVariantSlides, ...inlineVariantSlides];

    for (const u of orderedCandidates) {
      if (!u || failedUrls.includes(u) || merged.includes(u)) continue;
      merged.push(u);
    }
    if (featuredHoverImg && !failedUrls.includes(featuredHoverImg)) {
      const existingIdx = merged.indexOf(featuredHoverImg);
      if (existingIdx !== -1) {
        merged.splice(existingIdx, 1);
      }
      if (merged.length >= 1) {
        merged.splice(1, 0, featuredHoverImg);
      }
    }
    return merged;
  }, [
    inlineGallerySlides,
    inlineVariantSlides,
    extraGallerySlides,
    extraVariantSlides,
    failedUrls,
    featuredHoverImg,
    restoredHd,
    product.thumbnailData,
  ]);

  const [dedupedSlides, setDedupedSlides] = useState<string[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (rawSlides.length <= 1) {
      setDedupedSlides(null);
      return;
    }
    void dedupeImagesVisual(rawSlides).then((cleaned) => {
      if (!cancelled) setDedupedSlides(cleaned);
    });
    return () => {
      cancelled = true;
    };
  }, [rawSlides]);

  const slides = dedupedSlides && dedupedSlides.length > 0 ? dedupedSlides : rawSlides;

  useEffect(() => {
    if (!isHovered || slides.length < 2) {
      setActiveIndex(0);
      return;
    }

    // Immediately slide to the next image on hover
    setActiveIndex(1);

    // If 3+ images exist, continue sliding smoothly while hovering
    if (slides.length <= 2) return;
    const intervalId = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % slides.length);
    }, 2000);
    return () => window.clearInterval(intervalId);
  }, [isHovered, slides.length]);

  const safeIndex = slides.length > 0 ? Math.min(activeIndex, slides.length - 1) : 0;

  if (slides.length < 2) {
    return (
      <div className="w-full h-full flex items-center justify-center p-2">
        <div className="w-full h-full relative flex items-center justify-center transition-transform duration-300 group-hover:scale-[1.03]">
          <StorefrontProductImage
            productId={lookupId}
            docId={product.docId}
            customSrc={slides[0]}
            productName={product.name}
            className="w-full h-full object-contain mix-blend-multiply"
          />
        </div>
      </div>
    );
  }

  return (
    <div className="w-full h-full relative overflow-hidden">
      <div
        className="flex w-full h-full transition-transform duration-500 ease-out will-change-transform"
        style={{ transform: `translateX(-${safeIndex * 100}%)` }}
      >
        {slides.map((imgSrc, idx) => (
          <div
            key={`${lookupId}-slide-${idx}`}
            className="w-full h-full shrink-0 flex items-center justify-center p-2"
          >
            <img
              src={imgSrc}
              alt={idx === 0 ? product.name : `${product.name} - view ${idx + 1}`}
              className="w-full h-full object-contain mix-blend-multiply transition-transform duration-300 group-hover:scale-[1.02]"
              loading={idx === 0 ? 'lazy' : 'eager'}
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => {
                setFailedUrls((prev) => (prev.includes(imgSrc) ? prev : [...prev, imgSrc]));
              }}
            />
          </div>
        ))}
      </div>

      <div
        aria-hidden="true"
        className={`pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 flex items-center gap-1 px-2 py-1 rounded-full bg-white/85 backdrop-blur-xs shadow-xs transition-opacity duration-200 ${
          isHovered ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {slides.slice(0, 6).map((_, dotIdx) => (
          <span
            key={dotIdx}
            className={`h-1.5 rounded-full transition-all duration-300 ${
              safeIndex % Math.min(slides.length, 6) === dotIdx
                ? 'w-4 bg-slate-900'
                : 'w-1.5 bg-slate-300'
            }`}
          />
        ))}
      </div>
    </div>
  );
}

// Image component supporting products, variants, IndexedDB cache, and Firestore media fallback
function StorefrontProductImage({ 
  productId, 
  docId,
  variantId, 
  customSrc, 
  productName, 
  className = "w-full h-full object-cover object-center" 
}: { 
  productId?: string; 
  docId?: string;
  variantId?: string; 
  customSrc?: string; 
  productName: string; 
  className?: string; 
}) {
  const [src, setSrc] = useState<string | null>(customSrc || null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isNearViewport, setIsNearViewport] = useState<boolean>(Boolean(customSrc));
  const [syncRevision, setSyncRevision] = useState(0);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const lookupId = docId || productId;

  useEffect(() => {
    const onPendingChanged = () => setSyncRevision((n) => n + 1);
    if (typeof window !== 'undefined') {
      window.addEventListener('srk-pending-cloud-sync-changed', onPendingChanged);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('srk-pending-cloud-sync-changed', onPendingChanged);
      }
    };
  }, []);

  useEffect(() => {
    if (customSrc) {
      setIsNearViewport(true);
      return;
    }
    if (isNearViewport) return;
    if (typeof IntersectionObserver === 'undefined') {
      setIsNearViewport(true);
      return;
    }
    const el = containerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: '300px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [customSrc, isNearViewport]);

  useEffect(() => {
    let cancelled = false;
    setLoadFailed(false);

    const restoredHd = resolveRestoredHdImage(productName);
    if (restoredHd) {
      setSrc(restoredHd);
      return;
    }

    if (customSrc) {
      setSrc(customSrc);
      return;
    }

    if (!isNearViewport) return;

    const resolveImage = async () => {
      if (variantId) {
        try {
          const vUrl = await getVariantFile(variantId);
          if (!cancelled && vUrl) {
            setSrc(vUrl);
            return;
          }
        } catch {}
      }

      if (lookupId) {
        try {
          const pUrl = await getProductFile(lookupId);
          if (!cancelled && pUrl) {
            setSrc(pUrl);
            return;
          }
        } catch {}

        try {
          const cloud = await loadProductMediaFromFirestore(lookupId);
          const cloudBest =
            (variantId ? cloud.variantImages[variantId] : undefined) ||
            cloud.primaryImage ||
            cloud.images[0];
          if (!cancelled && cloudBest) {
            setSrc(cloudBest);
            return;
          }
        } catch {}
      }

      if (!cancelled) setSrc(null);
    };

    void resolveImage();
    return () => {
      cancelled = true;
    };
  }, [lookupId, variantId, customSrc, isNearViewport, productName, syncRevision]);

  const handleImageError = async () => {
    const failedSrc = src;
    if (lookupId) {
      try {
        const localUrl = await getProductFile(lookupId);
        if (localUrl && localUrl !== failedSrc) {
          setSrc(localUrl);
          return;
        }
      } catch {}
      try {
        const cloud = await loadProductMediaFromFirestore(lookupId);
        const cloudAlt =
          (variantId ? cloud.variantImages[variantId] : undefined) ||
          cloud.primaryImage ||
          cloud.images.find((u) => u && u !== failedSrc);
        if (cloudAlt && cloudAlt !== failedSrc) {
          setSrc(cloudAlt);
          return;
        }
      } catch {}
    }
    setLoadFailed(true);
  };

  if (src && !loadFailed) {
    return (
      <img
        src={src}
        alt={productName}
        className={className}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => void handleImageError()}
      />
    );
  }
  
  return (
    <div
      ref={containerRef}
      className="w-full h-full bg-slate-100 flex flex-col items-center justify-center rounded-xl text-slate-300 gap-1.5"
    >
      <ImageIcon className="w-8 h-8 opacity-60" />
      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        No Photo
      </span>
    </div>
  );
}



function parseSizeDimensions(sizeStr?: string): { width?: string; depth?: string } {
  if (!sizeStr) return {};
  const m = sizeStr.match(/(\d+)\s*[xX*×]\s*(\d+)/);
  if (m) {
    return {
      width: `${m[1]} mm`,
      depth: `${m[2]} mm`
    };
  }
  return {};
}

export const WORKSTATION_PRICING = {
  material: {
    'PLPB': MASTER_SHEET_RATES.board.STANDARD.PLPB[25],
    'MDF': MASTER_SHEET_RATES.board.STANDARD.MDF[25],
    'HDFM': MASTER_SHEET_RATES.board.STANDARD.HDHMR[25],
    'HDHMR': MASTER_SHEET_RATES.board.STANDARD.HDHMR[25],
    'Plywood': MASTER_SHEET_RATES.board.STANDARD.Plywood[18],
    'PLY Century 1mm': MASTER_SHEET_RATES.board.STANDARD['PLY Century 1mm'][25],
  } as Record<string, number>,
  thickness: {
    '18 mm': MASTER_SHEET_RATES.edgeBanding.upTo18mm,
    '25 g': MASTER_SHEET_RATES.edgeBanding.mm25,
    '25 mm': MASTER_SHEET_RATES.edgeBanding.mm25,
    '36 mm': MASTER_SHEET_RATES.edgeBanding.over25mm,
  } as Record<string, number>,
  laminate: {
    front: MASTER_SHEET_RATES.outerMica10mm,
    back: MASTER_SHEET_RATES.innerMica08mm,
  },
  metalPipeThickness: {
    '40x40': MASTER_SHEET_RATES.msPipePerRft['40x40'],
    '50x50': MASTER_SHEET_RATES.msPipePerRft['50x50'],
    '40 x 40': MASTER_SHEET_RATES.msPipePerRft['40x40'],
    '50 x 50': MASTER_SHEET_RATES.msPipePerRft['50x50'],
  } as Record<string, number>,
  legStyle: {
    'Straight legs': 0,
    'U-shaped leg': 0,
    'U shape legs': 0,
    'Angular leg': 0,
    'Angular legs': 0,
  } as Record<string, number>,
  cncSheet: MASTER_SHEET_RATES.metalModestyCncPerSqft,
  frontScreen: {
    'Acrylic sheet': MASTER_SHEET_RATES.screenPerSqft.acrylic,
    'Pinna board': MASTER_SHEET_RATES.screenPerSqft.pinUpBoard,
    'Pin up board': MASTER_SHEET_RATES.screenPerSqft.pinUpBoard,
    'Wooden partition': MASTER_SHEET_RATES.board.STANDARD.PLPB[18],
    'Wooden': MASTER_SHEET_RATES.board.STANDARD.PLPB[18],
    'Magnetic glass': MASTER_SHEET_RATES.screenPerSqft.magneticGlass,
    'Aluminum framing': MASTER_SHEET_RATES.screenPerSqft.aluminiumFraming,
    'Aluminium framing': MASTER_SHEET_RATES.screenPerSqft.aluminiumFraming,
    '6 mm lacquer glass': MASTER_SHEET_RATES.screenPerSqft.lacquerGlass,
    'No Screen': 0,
  } as Record<string, number>,
  screenHeight: {
    '300 mm': 300,
    '300MM': 300,
    '400 mm': 400,
    '400MM': 400,
    '450 mm': 450,
    '450MM': 450,
  } as Record<string, number>,
  wireManagement: MASTER_SHEET_RATES.pvcGrommet,
  wireRaceway: MASTER_SHEET_RATES.metalRaceway,
  racewaySwitches: MASTER_SHEET_RATES.flapBoxBySwitches,
  storage: {
    '3-drawer pedestal': MASTER_SHEET_RATES.fixed3DrawerPedestal,
    'drawer': 620,
    'condrawer': 460,
  } as Record<string, number>,
  addons: {
    '3-Drawer Pedestal': MASTER_SHEET_RATES.fixed3DrawerPedestal,
    '3-Drawer Mobile Pedestal': MASTER_SHEET_RATES.fixed3DrawerPedestal,
    'Drawer': 620,
    'Condrawer': 460,
  } as Record<string, number>,
  tableTopColor: {
    'Frosty white': 0,
    'Ghotic Gray': 0,
    'Teak': 0,
    'Beach': 0,
    'Custom Colour': 0
  } as Record<string, number>,
  screenColor: {
    'Blue': 0,
    'Grey': 0,
    'Green': 0,
    'Red': 0,
    'Orange': 0,
    'Custom Colour': 0
  } as Record<string, number>,
  legColor: {
    'Black': 0,
    'White': 0,
    'Silver / Grey': 0,
    'Anthracite': 0,
    'Custom Colour': 0
  } as Record<string, number>
};

function WorkstationSetup({ 
  onChange,
  variants = [],
  activeVariant = null,
  onSelectVariant,
  onColorChange,
  externalMiddlePartition,
  onMiddlePartitionChange
}: { 
  onChange?: (setup: any) => void;
  variants?: ProductVariant[];
  activeVariant?: ProductVariant | null;
  onSelectVariant?: (variant: ProductVariant) => void;
  onColorChange?: () => void;
  externalMiddlePartition?: 'Included' | 'None';
  onMiddlePartitionChange?: (val: 'Included' | 'None') => void;
}) {
  // Heading & Edge Option
  const [edgeOption] = useState('Less Billiard Workstation');

  // 1. Structure: Wall-facing or Face-to-face
  const [workstationStructure, setWorkstationStructure] = useState<'wall-facing' | 'face-to-face'>('wall-facing');

  // 2. Size: Width and Depth per person
  const [width, setWidth] = useState('1200 mm');
  const [depth, setDepth] = useState('600 mm');
  const [personQuantity, setPersonQuantity] = useState<number>(1);

  // 3. Tabletop Thickness: 25 mm, 18 mm, 36 mm
  const [thickness, setThickness] = useState('25 mm');

  // 4. Tabletop Material: PLPB, MDF, HDHMR, Plywood, PLY Century 1mm + Board Grade (Standard / Affordable)
  const [boardGrade, setBoardGrade] = useState<BoardGrade>('STANDARD');
  const [material, setMaterial] = useState('PLPB');

  // 5. Laminate tick boxes for Front or Another side (N/A for PLPB)
  const [laminateFront, setLaminateFront] = useState(true);
  const [laminateBack, setLaminateBack] = useState(false);

  // 6. Understructure metal pipe thickness: 40x40 or 50x50
  const [metalPipeThickness, setMetalPipeThickness] = useState<'40x40' | '50x50'>('50x50');

  // 7. Leg Style: Straight legs, U-shaped leg, Angular leg + optional middle support leg on 1800 mm width
  const [legStyle, setLegStyle] = useState('Straight legs');
  const [includeMiddleLeg, setIncludeMiddleLeg] = useState(true);

  // 8. Front Modesty Panel & Side CNC Sheet (independent controls)
  const [includeModesty, setIncludeModesty] = useState(true);
  const [includeCncSheet, setIncludeCncSheet] = useState(false);
  const onChangeRef = React.useRef(onChange);
  onChangeRef.current = onChange;

  // 9. Front Screen Options: 6 options + Height (300 mm, 400 mm, 450 mm)
  const [frontScreen, setFrontScreen] = useState('Acrylic sheet');
  const [screenHeight, setScreenHeight] = useState('300 mm');
  const [screenColor, setScreenColor] = useState('Blue');

  // 10. Wiring & electrical: Wire management (PVC Grommet), Metal Wire Raceway (default checked), Optional Flap Box switches
  const [wireManagement, setWireManagement] = useState(false);
  const [wireRaceway, setWireRaceway] = useState(true);
  const [racewaySwitches, setRacewaySwitches] = useState<'None' | '1 switch' | '2 switches' | '3 switches'>('None');

  // 11. Storage & Pedestal checkboxes: 3-drawer pedestal, Drawer, Condrawer (NO keyboard tray!)
  const [pedestal3Drawer, setPedestal3Drawer] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [condrawer, setCondrawer] = useState(false);

  // Aesthetics: tabletop and leg colors for 3D visualizer
  const [tableTopColor, setTableTopColor] = useState('Frosty white');
  const [legColor, setLegColor] = useState('Black');

  // 12. Custom Branding (simple tick option)
  const [customBranding, setCustomBranding] = useState(false);

  // Sync width and depth when activeVariant changes
  useEffect(() => {
    if (activeVariant?.size) {
      const parsed = parseSizeDimensions(activeVariant.size);
      if (parsed.width) setWidth(parsed.width);
      if (parsed.depth) setDepth(parsed.depth);
    }
  }, [activeVariant]);

  const handleWidthChange = (val: string) => {
    setWidth(val);
    if (variants && onSelectVariant) {
      const wNum = val.replace(/[^0-9]/g, '');
      const dNum = depth.replace(/[^0-9]/g, '');
      const matched = variants.find(v => v.size && v.size.includes(wNum) && v.size.includes(dNum));
      if (matched) onSelectVariant(matched);
    }
  };

  const handleDepthChange = (val: string) => {
    setDepth(val);
    if (variants && onSelectVariant) {
      const wNum = width.replace(/[^0-9]/g, '');
      const dNum = val.replace(/[^0-9]/g, '');
      const matched = variants.find(v => v.size && v.size.includes(wNum) && v.size.includes(dNum));
      if (matched) onSelectVariant(matched);
    }
  };

  // Cost Master Sheet calculation (Page 15 Rate Card & 8-Step Formula)
  const wNum = parseMm(width, 1200);
  const dNum = parseMm(depth, 600);
  const thicknessNum = parseMm(thickness, 25);
  const screenHeightNum = parseMm(screenHeight, 300);
  const isLaminateApplicable = isLaminateSelectable(material);

  const costBreakdown = calculateWorkstationCost({
    workstationStructure,
    widthMm: wNum,
    depthMm: dNum,
    heightMm: 750,
    personQuantity: personQuantity || 1,
    boardGrade,
    material,
    thicknessMm: thicknessNum,
    laminateFront: isLaminateApplicable ? laminateFront : false,
    laminateBack: isLaminateApplicable ? laminateBack : false,
    understructureType: 'metal-pipe',
    metalPipeThickness,
    legStyle,
    includeMiddleLeg: wNum === 1800 ? includeMiddleLeg : true,
    includeModesty,
    includeCncSheet,
    frontScreen,
    screenHeightMm: screenHeightNum,
    wireManagement,
    wireRaceway,
    racewaySwitches: wireRaceway ? racewaySwitches : 'None',
    pedestal3Drawer,
    drawer,
    condrawer,
  });

  const totalCalculatedPrice = costBreakdown.totalPrice;

  useEffect(() => {
    if (onChangeRef.current) {
      const activeAddons: string[] = [];
      if (pedestal3Drawer) activeAddons.push('3-Drawer Pedestal');
      if (drawer) activeAddons.push('Drawer');
      if (condrawer) activeAddons.push('Condrawer');

      onChangeRef.current({
        edgeOption,
        boardGrade,
        structure: workstationStructure,
        workstationStructure,
        layoutType: workstationStructure === 'wall-facing' ? 'linear' : 'cluster',
        sizeType: 'per_person',
        dimensions: `${width} x ${depth} (${personQuantity}P ${workstationStructure === 'wall-facing' ? 'Wall-Facing' : 'Face-to-Face'})`,
        widthPerPerson: width,
        depthPerPerson: depth,
        personQuantity,
        material,
        thickness,
        laminateFront: isLaminateApplicable ? laminateFront : false,
        laminateBack: isLaminateApplicable ? laminateBack : false,
        metalPipeThickness,
        legStyle,
        legSize: metalPipeThickness,
        includeMiddleLeg: wNum === 1800 ? includeMiddleLeg : true,
        modesty: includeModesty ? 'Included' : 'None',
        includeCncSheet,
        cncSheet: includeCncSheet,
        frontScreen,
        screenHeight,
        screenColor,
        middlePartition: workstationStructure === 'face-to-face' ? 'Included' : externalMiddlePartition || 'Included',
        wireManagement,
        wireRaceway,
        racewaySwitches: wireRaceway ? racewaySwitches : 'None',
        electricFunction: wireRaceway
          ? (racewaySwitches !== 'None' ? `Wire Raceway (${racewaySwitches})` : 'Metal Wire Raceway')
          : wireManagement ? 'Wire Management' : 'None',
        pedestal3Drawer,
        drawer,
        condrawer,
        addons: activeAddons,
        tableTopColor,
        legColor,
        customBranding,
        calculatedPrice: totalCalculatedPrice,
        priceBreakdown: costBreakdown,
      });
    }
  }, [
    edgeOption,
    boardGrade,
    workstationStructure,
    width,
    depth,
    personQuantity,
    material,
    thickness,
    laminateFront,
    laminateBack,
    isLaminateApplicable,
    metalPipeThickness,
    legStyle,
    includeMiddleLeg,
    includeModesty,
    includeCncSheet,
    frontScreen,
    screenHeight,
    screenColor,
    externalMiddlePartition,
    wireManagement,
    wireRaceway,
    racewaySwitches,
    pedestal3Drawer,
    drawer,
    condrawer,
    tableTopColor,
    legColor,
    customBranding,
    totalCalculatedPrice,
  ]);

  return (
    <div className="mb-6 p-4 sm:p-5 bg-slate-50 rounded-2xl border border-slate-200 shadow-xs">
      {/* Edge 1 Heading with "Less Billiard Workstation" */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3.5 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-xl shadow-sm mb-4 border border-indigo-700/40">
        <div className="flex items-center gap-2.5">
          <div className="px-2.5 py-1 bg-amber-400 text-slate-950 text-xs font-black rounded-lg uppercase tracking-wider shadow-xs">
            Edge 1
          </div>
          <div>
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Custom Workstation Pro</span>
            <span className="text-sm sm:text-base font-extrabold text-white">Alfa Modular Workstation Pro</span>
          </div>
        </div>
        <div className="flex items-center gap-1.5 self-start sm:self-auto bg-indigo-900/90 border border-indigo-400/40 px-3 py-1.5 rounded-lg text-xs font-bold text-indigo-100 shadow-2xs">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
          <span>Option: Less Billiard Workstation</span>
        </div>
      </div>

      <div className="space-y-4">
        {/* 1. Structure of the Workstation: Wall-facing or Face-to-face */}
        <div className="p-3.5 bg-white rounded-xl border border-slate-200">
          <div className="flex items-center justify-between mb-2">
            <label className="block text-xs font-black uppercase tracking-wider text-slate-900">
              1. Workstation Structure
            </label>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
              {workstationStructure === 'wall-facing' ? 'Wall-facing' : 'Face-to-face'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setWorkstationStructure('wall-facing')}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                workstationStructure === 'wall-facing'
                  ? 'border-indigo-600 bg-indigo-50/80 ring-2 ring-indigo-500/25 text-indigo-950 font-bold'
                  : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="font-extrabold text-sm">🧱 Wall-Facing</span>
                {workstationStructure === 'wall-facing' && <Check className="w-4 h-4 text-indigo-600" />}
              </div>
              <span className="text-[11px] text-slate-500 font-normal">Line-by-line single-row seating facing a wall</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setWorkstationStructure('face-to-face');
                if (personQuantity < 2) {
                  setPersonQuantity(2);
                }
                if (externalMiddlePartition !== 'Included') {
                  onMiddlePartitionChange?.('Included');
                }
              }}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                workstationStructure === 'face-to-face'
                  ? 'border-indigo-600 bg-indigo-50/80 ring-2 ring-indigo-500/25 text-indigo-950 font-bold'
                  : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="font-extrabold text-sm">👥 Face-to-Face</span>
                {workstationStructure === 'face-to-face' && <Check className="w-4 h-4 text-indigo-600" />}
              </div>
              <span className="text-[11px] text-slate-500 font-normal">Dual-facing pod cluster with central partition / raceway</span>
            </button>
          </div>
        </div>

        {/* 2. Choose the Size: Width and Depth per person */}
        <div className="p-3.5 bg-white rounded-xl border border-slate-200">
          <div className="flex items-center justify-between mb-2">
            <div>
              <label className="block text-xs font-black uppercase tracking-wider text-slate-900">
                2. Workstation Size (Per Person)
              </label>
              <span className="text-[11px] text-slate-500 font-medium">
                Choose width and depth per person for {workstationStructure === 'wall-facing' ? 'wall-facing' : 'face-to-face'} structure
              </span>
            </div>
            <span className="text-xs font-black px-2.5 py-1 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
              {width} × {depth} / Person
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 mb-3">
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-700 mb-1">
                Width Per Person
              </label>
              <select
                value={width}
                onChange={(e) => handleWidthChange(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-lg shadow-2xs px-3 py-2 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
              >
                {['800 mm', '900 mm', '1000 mm', '1050 mm', '1200 mm', '1350 mm', '1500 mm', '1600 mm', '1800 mm', '2100 mm', '2400 mm'].map(w => (
                  <option key={w} value={w}>{w}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-700 mb-1">
                Depth Per Person
              </label>
              <select
                value={depth}
                onChange={(e) => handleDepthChange(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-lg shadow-2xs px-3 py-2 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
              >
                {['400 mm', '600 mm', '750 mm', '800 mm', '900 mm', '1100 mm'].map(d => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
          </div>

          {wNum === 1800 && (
            <div className="mb-3 p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div>
                <span className="block text-xs font-extrabold text-slate-900">
                  Middle Support Leg (1800 mm Width)
                </span>
                <span className="text-[11px] text-slate-600">
                  {includeMiddleLeg
                    ? 'Center support leg included for extra rigidity on 1800 mm span'
                    : 'Center support leg excluded for an open under-desk span'}
                </span>
              </div>
              <div className="inline-flex items-center p-0.5 bg-white border border-indigo-200 rounded-lg shrink-0 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setIncludeMiddleLeg(true)}
                  className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    includeMiddleLeg
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Include Middle Leg
                </button>
                <button
                  type="button"
                  onClick={() => setIncludeMiddleLeg(false)}
                  className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    !includeMiddleLeg
                      ? 'bg-rose-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Exclude Middle Leg
                </button>
              </div>
            </div>
          )}

          {/* Quick presets & Seater count */}
          <div className="pt-2.5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-700">Seater Capacity:</span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {[1, 2, 4, 6, 8].map(qty => (
                <button
                  key={qty}
                  type="button"
                  onClick={() => setPersonQuantity(qty)}
                  className={`px-2.5 py-1 text-xs font-black rounded-md border transition-all cursor-pointer ${
                    personQuantity === qty
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                      : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                  }`}
                >
                  {qty} {qty === 1 ? 'Seater' : 'Seaters'}
                </button>
              ))}
              <div className="flex items-center border border-slate-300 rounded-md overflow-hidden bg-white">
                <button
                  type="button"
                  onClick={() => setPersonQuantity(prev => Math.max(1, prev - 1))}
                  className="px-2 py-0.5 text-xs font-black text-slate-700 hover:bg-slate-100 cursor-pointer"
                  title="Decrease Seater"
                >-</button>
                <span className="px-2 text-xs font-black text-slate-900">{personQuantity}</span>
                <button
                  type="button"
                  onClick={() => setPersonQuantity(prev => prev + 1)}
                  className="px-2 py-0.5 text-xs font-black text-slate-700 hover:bg-slate-100 cursor-pointer"
                  title="Increase Seater"
                >+</button>
              </div>
            </div>
          </div>
        </div>

        {/* 3. Tabletop Thickness: 25 mm, 18 mm, 36 mm */}
        <div className="p-3.5 bg-white rounded-xl border border-slate-200">
          <label className="block text-xs font-black uppercase tracking-wider text-slate-900 mb-2">
            3. Tabletop Thickness: <span className="text-amber-700">{thickness}</span>
          </label>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: '25 mm', label: '25 mm', desc: 'Standard 25 mm Spec' },
              { id: '18 mm', label: '18 mm', desc: 'Sleek 18 mm Spec' },
              { id: '36 mm', label: '36 mm', desc: 'Heavy Duty 36 mm Spec' }
            ].map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setThickness(opt.id)}
                className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                  thickness === opt.id
                    ? 'border-amber-600 bg-amber-50/80 ring-2 ring-amber-500/25 text-amber-950 font-bold'
                    : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="font-extrabold text-sm">{opt.label}</span>
                <span className="text-[10px] text-slate-500">{opt.desc}</span>
              </button>
            ))}
          </div>
        </div>

        {/* 4. Tabletop Material: PLPB, MDF, HDHMR, Plywood, PLY Century 1mm + Grade */}
        <div className="p-3.5 bg-white rounded-xl border border-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <label className="block text-xs font-black uppercase tracking-wider text-slate-900">
              4. Tabletop Material: <span className="text-indigo-700">{material}</span>
            </label>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[10px] font-bold">
              {(['STANDARD', 'AFFORDABLE'] as BoardGrade[]).map(g => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setBoardGrade(g)}
                  className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                    boardGrade === g
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {g === 'STANDARD' ? 'Standard' : 'Affordable'}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {[
              { id: 'PLPB', label: 'PLPB', desc: 'Pre-laminated Board' },
              { id: 'MDF', label: 'MDF', desc: 'Medium Density Fibre' },
              { id: 'HDHMR', label: 'HDHMR', desc: 'High Moisture Resistant' },
              { id: 'Plywood', label: 'Plywood', desc: 'PLY Laminate' },
              { id: 'PLY Century 1mm', label: 'PLY Century', desc: '1mm Laminate Ply' }
            ].map(mat => {
              const rate = getBoardRate(mat.id, thicknessNum, boardGrade);
              return (
                <button
                  key={mat.id}
                  type="button"
                  onClick={() => setMaterial(mat.id)}
                  className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                    material === mat.id
                      ? 'border-indigo-600 bg-indigo-50/80 ring-2 ring-indigo-500/25 text-indigo-950 font-bold'
                      : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="font-extrabold text-xs sm:text-sm">{mat.label}</span>
                  <span className="text-[10px] text-slate-500">{mat.desc}</span>
                  <span className="text-[10px] font-bold text-indigo-700 mt-0.5">₹{rate}/sq.ft</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 5. Laminate Application: For PLPB / Pre-Laminated Century N/A; For MDF, HDHMR, Plywood tick boxes */}
        <div className="p-3.5 bg-white rounded-xl border border-slate-200">
          <div className="flex items-center justify-between mb-2">
            <label className="block text-xs font-black uppercase tracking-wider text-slate-900">
              5. Laminate / Mica Application on Board
            </label>
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
              !isLaminateApplicable
                ? 'bg-amber-50 text-amber-800 border-amber-200' 
                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
            }`}>
              {!isLaminateApplicable ? `Included / N/A for ${material}` : 'Mica Rate Active'}
            </span>
          </div>

          {!isLaminateApplicable ? (
            <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-start gap-2">
              <span className="text-base leading-none">ℹ️</span>
              <div>
                <span className="font-bold block">For {material}, extra mica does not apply.</span>
                <span className="text-amber-700 text-[11px]">
                  {material === 'PLPB'
                    ? 'Pre-Laminated Particle Board (PLPB) arrives pre-laminated from the manufacturer. Additional laminate is not applicable.'
                    : 'PLY Century 1mm Laminate rate already includes 1mm factory laminate.'}
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-[11px] text-slate-500 mb-2">
                Select Outer (1.0 mm) and/or Inner (0.8 mm) mica on the {material} board ({costBreakdown.topAreaSqft.toFixed(2)} sq.ft):
              </p>
              <label className={`flex items-center gap-2.5 p-2.5 rounded-lg border transition-all cursor-pointer ${
                laminateFront ? 'border-indigo-600 bg-indigo-50/50' : 'border-slate-200 hover:bg-slate-50'
              }`}>
                <input
                  type="checkbox"
                  checked={laminateFront}
                  onChange={(e) => setLaminateFront(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                />
                <div className="flex-1">
                  <span className="text-xs font-bold text-slate-800">Outer Mica 1.0 mm (Front / Top Side)</span>
                  <span className="text-[10px] text-slate-500 block">Top workstation work surface finished in 1.0 mm decorative laminate</span>
                </div>
                <span className="text-xs font-bold text-indigo-700">₹{MASTER_SHEET_RATES.outerMica10mm}/sq.ft</span>
              </label>

              <label className={`flex items-center gap-2.5 p-2.5 rounded-lg border transition-all cursor-pointer ${
                laminateBack ? 'border-indigo-600 bg-indigo-50/50' : 'border-slate-200 hover:bg-slate-50'
              }`}>
                <input
                  type="checkbox"
                  checked={laminateBack}
                  onChange={(e) => setLaminateBack(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                />
                <div className="flex-1">
                  <span className="text-xs font-bold text-slate-800">Inner Mica 0.8 mm (Bottom / Back Side)</span>
                  <span className="text-[10px] text-slate-500 block">Balancing 0.8 mm under-surface laminate to prevent board warping</span>
                </div>
                <span className="text-xs font-bold text-indigo-700">₹{MASTER_SHEET_RATES.innerMica08mm}/sq.ft</span>
              </label>
            </div>
          )}
        </div>

        {/* 6. Understructure Metal Pipe Thickness: 40x40 or 50x50 */}
        <div className="p-3.5 bg-white rounded-xl border border-slate-200">
          <label className="block text-xs font-black uppercase tracking-wider text-slate-900 mb-2">
            6. Understructure Metal Pipe Thickness: <span className="text-indigo-700">{metalPipeThickness}</span>
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            {[
              { id: '40x40', label: '40x40', desc: 'Standard 40×40 mm MS Pipe + Powder Coating', price: `₹${MASTER_SHEET_RATES.msPipePerRft['40x40']}+₹${MASTER_SHEET_RATES.pipePowderCoatingPerRft}/rft` },
              { id: '50x50', label: '50x50', desc: 'Heavy-Gauge 50×50 mm MS Pipe + Powder Coating', price: `₹${MASTER_SHEET_RATES.msPipePerRft['50x50']}+₹${MASTER_SHEET_RATES.pipePowderCoatingPerRft}/rft` }
            ].map(p => (
              <button
                key={p.id}
                type="button"
                onClick={() => setMetalPipeThickness(p.id as any)}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                  metalPipeThickness === p.id
                    ? 'border-indigo-600 bg-indigo-50/80 ring-2 ring-indigo-500/25 text-indigo-950 font-bold'
                    : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-extrabold text-sm">{p.label}</span>
                  <span className="text-xs font-bold text-indigo-700">{p.price}</span>
                </div>
                <span className="text-[10px] text-slate-500">{p.desc}</span>
              </button>
            ))}
          </div>
        </div>

        {/* 7. Leg Style: Straight legs, U-shaped leg, Angular leg */}
        <div className="p-3.5 bg-white rounded-xl border border-slate-200">
          <label className="block text-xs font-black uppercase tracking-wider text-slate-900 mb-2">
            7. Leg Style: <span className="text-indigo-700">{legStyle}</span>
          </label>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'Straight legs', label: 'Straight legs', desc: 'Vertical Tubular' },
              { id: 'U-shaped leg', label: 'U-shaped leg', desc: 'Continuous Loop' },
              { id: 'Angular leg', label: 'Angular leg', desc: 'Slanted A-Frame' }
            ].map(ls => (
              <button
                key={ls.id}
                type="button"
                onClick={() => setLegStyle(ls.id)}
                className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                  legStyle === ls.id
                    ? 'border-indigo-600 bg-indigo-50/80 ring-2 ring-indigo-500/25 text-indigo-950 font-bold'
                    : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="font-extrabold text-xs">{ls.label}</span>
                <span className="text-[10px] text-slate-500">{ls.desc}</span>
              </button>
            ))}
          </div>
        </div>

        {/* 8. Front Modesty Panel & Side CNC Sheet (independent toggles) */}
        <div className="p-3.5 bg-white rounded-xl border border-slate-200 space-y-2.5">
          <div>
            <label className="block text-xs font-black uppercase tracking-wider text-slate-900 mb-0.5">
              8. Modesty Panel &amp; Side CNC Sheet
            </label>
            <p className="text-[11px] text-slate-500">
              Toggle the front under-desk modesty panel independently from the decorative side CNC sheet between legs.
            </p>
          </div>

          <label className={`flex items-center gap-3 p-3 rounded-xl border transition-all cursor-pointer ${
            includeModesty
              ? 'border-indigo-600 bg-indigo-50/80 ring-2 ring-indigo-500/20 text-indigo-950'
              : 'border-rose-300 bg-rose-50/60 hover:bg-rose-50 text-rose-900'
          }`}>
            <input
              type="checkbox"
              checked={includeModesty}
              onChange={(e) => setIncludeModesty(e.target.checked)}
              className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
            />
            <div className="flex-1">
              <span className="font-bold text-xs">Include Front Modesty Panel</span>
              <span className="text-[10px] text-slate-500 block">
                {includeModesty
                  ? `Under-desk front modesty panel (₹${includeCncSheet ? MASTER_SHEET_RATES.metalModestyCncPerSqft : MASTER_SHEET_RATES.metalModestyPlainPerSqft}/sq.ft)`
                  : 'Front modesty panel removed (open under-desk)'}
              </span>
            </div>
            <span className={`text-xs font-bold ${includeModesty ? 'text-emerald-700' : 'text-rose-600'}`}>
              {includeModesty ? `₹${costBreakdown.frontModestyCost.toLocaleString()}` : 'Removed (₹0)'}
            </span>
          </label>

          <label className={`flex items-center gap-3 p-3 rounded-xl border transition-all cursor-pointer ${
            includeCncSheet
              ? 'border-indigo-600 bg-indigo-50/80 ring-2 ring-indigo-500/20 text-indigo-950'
              : 'border-slate-200 bg-slate-50/60 hover:bg-slate-100 text-slate-700'
          }`}>
            <input
              type="checkbox"
              checked={includeCncSheet}
              onChange={(e) => setIncludeCncSheet(e.target.checked)}
              className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
            />
            <div className="flex-1">
              <span className="font-bold text-xs">Include CNC Sheet (Between the Two Legs)</span>
              <span className="text-[10px] text-slate-500 block">Laser-cut perforated metal CNC panel (₹{MASTER_SHEET_RATES.metalModestyCncPerSqft}/sq.ft)</span>
            </div>
            <span className="text-xs font-bold text-indigo-700">₹{MASTER_SHEET_RATES.metalModestyCncPerSqft}/sq.ft</span>
          </label>
        </div>

        {/* 9. Front Screen Options: 6 options + No Screen + Height (300 mm, 400 mm, 450 mm) */}
        <div className="p-3.5 bg-white rounded-xl border border-slate-200">
          <div className="flex items-center justify-between mb-2">
            <label className="block text-xs font-black uppercase tracking-wider text-slate-900">
              9. Front Screen Options: <span className="text-indigo-700">{frontScreen}</span>
            </label>
            <span className="text-xs font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
              {frontScreen === 'No Screen' ? 'None' : `Height: ${screenHeight}`}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-3">
            {[
              { id: 'Acrylic sheet', label: 'Acrylic sheet', desc: `₹${MASTER_SHEET_RATES.screenPerSqft.acrylic}/sq.ft • Translucent` },
              { id: 'Pin up board', label: 'Pin up board', desc: `₹${MASTER_SHEET_RATES.screenPerSqft.pinUpBoard}/sq.ft • Fabric Pin-up` },
              { id: 'Wooden partition', label: 'Wooden partition', desc: 'Board + Mica Rate/sq.ft' },
              { id: 'Magnetic glass', label: 'Magnetic glass', desc: `₹${MASTER_SHEET_RATES.screenPerSqft.magneticGlass}/sq.ft • Tempered` },
              { id: 'Aluminum framing', label: 'Aluminum framing', desc: `₹${MASTER_SHEET_RATES.screenPerSqft.aluminiumFraming}/sq.ft • Extruded` },
              { id: '6 mm lacquer glass', label: '6 mm lacquer glass', desc: `₹${MASTER_SHEET_RATES.screenPerSqft.lacquerGlass}/sq.ft • Gloss Glass` },
              { id: 'No Screen', label: 'No Screen', desc: '₹0 • Open Desk Top' }
            ].map(sc => (
              <button
                key={sc.id}
                type="button"
                onClick={() => setFrontScreen(sc.id)}
                className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                  frontScreen === sc.id
                    ? 'border-indigo-600 bg-indigo-50/80 ring-2 ring-indigo-500/25 text-indigo-950 font-bold'
                    : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="font-extrabold text-xs">{sc.label}</span>
                <span className="text-[9px] text-slate-500">{sc.desc}</span>
              </button>
            ))}
          </div>

          {/* Height of front partition: 300 mm, 400 mm, 450 mm */}
          {frontScreen !== 'No Screen' && (
            <div className="pt-2.5 border-t border-slate-100">
              <label className="block text-[11px] font-bold uppercase text-slate-700 mb-1.5">
                Height of Front Partition (Priced by Area + ₹{MASTER_SHEET_RATES.screenBracketPerPc}/bracket):
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: '300 mm', label: '300 mm', desc: `${((Math.max(300, wNum - 100) * 300) / 90000).toFixed(2)} sq.ft/screen` },
                  { id: '400 mm', label: '400 mm', desc: `${((Math.max(300, wNum - 100) * 400) / 90000).toFixed(2)} sq.ft/screen` },
                  { id: '450 mm', label: '450 mm', desc: `${((Math.max(300, wNum - 100) * 450) / 90000).toFixed(2)} sq.ft/screen` }
                ].map(h => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => setScreenHeight(h.id)}
                    className={`p-2 rounded-lg border text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                      screenHeight === h.id
                        ? 'border-indigo-600 bg-indigo-600 text-white font-bold shadow-2xs'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="font-bold text-xs">{h.label}</span>
                    <span className={`text-[9px] ${screenHeight === h.id ? 'text-indigo-100' : 'text-slate-500'}`}>{h.desc}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 10. Wiring and Electrical Options: Compulsory and already checked */}
        <div className="p-3.5 bg-white rounded-xl border border-slate-200">
          <div className="flex items-center justify-between mb-1">
            <label className="block text-xs font-black uppercase tracking-wider text-slate-900">
              10. Wiring and Electrical Options
            </label>
            <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
              Compulsory & Checked by Default
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mb-2.5">
            Compulsory and already checked. You may deselect them if you do not want wiring integration.
          </p>

          <div className="space-y-2 mb-3">
            <label className={`flex items-center gap-2.5 p-2.5 rounded-lg border transition-all cursor-pointer ${
              wireManagement ? 'border-indigo-600 bg-indigo-50/50' : 'border-slate-200 hover:bg-slate-50'
            }`}>
              <input
                type="checkbox"
                checked={wireManagement}
                onChange={(e) => setWireManagement(e.target.checked)}
                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
              />
              <div className="flex-1">
                <span className="text-xs font-bold text-slate-800">Wire Management (PVC Grommet)</span>
                <span className="text-[10px] text-slate-500 block">Desk grommet, routing clips & cable manager</span>
              </div>
              <span className="text-xs font-bold text-slate-600">₹{MASTER_SHEET_RATES.pvcGrommet}/seat</span>
            </label>

            <label className={`flex items-center gap-2.5 p-2.5 rounded-lg border transition-all cursor-pointer ${
              wireRaceway ? 'border-indigo-600 bg-indigo-50/50' : 'border-slate-200 hover:bg-slate-50'
            }`}>
              <input
                type="checkbox"
                checked={wireRaceway}
                onChange={(e) => setWireRaceway(e.target.checked)}
                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
              />
              <div className="flex-1">
                <span className="text-xs font-bold text-slate-800">Metal Wire Raceway</span>
                <span className="text-[10px] text-slate-500 block">Horizontal under-desk metal cable raceway channel</span>
              </div>
              <span className="text-xs font-bold text-slate-600">₹{MASTER_SHEET_RATES.metalRaceway}/seat</span>
            </label>
          </div>

          {/* When Wire Raceway is checked, choose optional Flap Box / Switches */}
          {wireRaceway && (
            <div className="p-2.5 bg-indigo-50/60 rounded-xl border border-indigo-100">
              <label className="block text-[11px] font-bold uppercase text-indigo-900 mb-1.5">
                Optional Flap Box / Switches in Wire Raceway:
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'None', label: 'Raceway Only', desc: 'No Flap Box (₹0)' },
                  { id: '1 switch', label: '1 switch', desc: `1 Module (₹${MASTER_SHEET_RATES.flapBoxBySwitches['1 switch']}/seat)` },
                  { id: '2 switches', label: '2 switches', desc: `2 Modules (₹${MASTER_SHEET_RATES.flapBoxBySwitches['2 switches']}/seat)` },
                  { id: '3 switches', label: '3 switches', desc: `3 Modules (₹${MASTER_SHEET_RATES.flapBoxBySwitches['3 switches']}/seat)` }
                ].map(sw => (
                  <button
                    key={sw.id}
                    type="button"
                    onClick={() => setRacewaySwitches(sw.id as any)}
                    className={`p-2 rounded-lg border text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                      racewaySwitches === sw.id
                        ? 'border-indigo-600 bg-indigo-600 text-white font-bold shadow-2xs'
                        : 'border-indigo-200 bg-white text-indigo-900 hover:bg-indigo-100/50'
                    }`}
                  >
                    <span className="font-bold text-xs">{sw.label}</span>
                    <span className={`text-[9px] ${racewaySwitches === sw.id ? 'text-indigo-100' : 'text-indigo-600'}`}>
                      {sw.desc}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 11. Storage & Pedestal Options (3-drawer pedestal, Drawer, Condrawer - NO keyboard tray!) */}
        <div className="p-3.5 bg-white rounded-xl border border-slate-200">
          <label className="block text-xs font-black uppercase tracking-wider text-slate-900 mb-2">
            11. Storage & Pedestal Options
          </label>
          <div className="space-y-2">
            <label className={`flex items-center gap-2.5 p-2.5 rounded-lg border transition-all cursor-pointer ${
              pedestal3Drawer ? 'border-indigo-600 bg-indigo-50/50' : 'border-slate-200 hover:bg-slate-50'
            }`}>
              <input
                type="checkbox"
                checked={pedestal3Drawer}
                onChange={(e) => setPedestal3Drawer(e.target.checked)}
                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
              />
              <div className="flex-1">
                <span className="text-xs font-bold text-slate-800">3-Drawer Pedestal</span>
                <span className="text-[10px] text-slate-500 block">Fixed 3-drawer lockable storage pedestal unit</span>
              </div>
              <span className="text-xs font-bold text-indigo-700">₹{MASTER_SHEET_RATES.fixed3DrawerPedestal.toLocaleString()}/unit</span>
            </label>

            <label className={`flex items-center gap-2.5 p-2.5 rounded-lg border transition-all cursor-pointer ${
              drawer ? 'border-indigo-600 bg-indigo-50/50' : 'border-slate-200 hover:bg-slate-50'
            }`}>
              <input
                type="checkbox"
                checked={drawer}
                onChange={(e) => setDrawer(e.target.checked)}
                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
              />
              <div className="flex-1">
                <span className="text-xs font-bold text-slate-800">Drawer</span>
                <span className="text-[10px] text-slate-500 block">Single lockable under-desk drawer (Board + Channel ₹235 + Handle ₹50 + Lock ₹90)</span>
              </div>
              <span className="text-xs font-bold text-indigo-700">₹{Math.round(5 * costBreakdown.boardRate18mm + 375)}/seat</span>
            </label>

            <label className={`flex items-center gap-2.5 p-2.5 rounded-lg border transition-all cursor-pointer ${
              condrawer ? 'border-indigo-600 bg-indigo-50/50' : 'border-slate-200 hover:bg-slate-50'
            }`}>
              <input
                type="checkbox"
                checked={condrawer}
                onChange={(e) => setCondrawer(e.target.checked)}
                className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
              />
              <div className="flex-1">
                <span className="text-xs font-bold text-slate-800">Condrawer</span>
                <span className="text-[10px] text-slate-500 block">Concealed slim stationary drawer (Board + Channel ₹235 + Handle ₹50)</span>
              </div>
              <span className="text-xs font-bold text-indigo-700">₹{Math.round(3.5 * costBreakdown.boardRate18mm + 285)}/seat</span>
            </label>
          </div>
        </div>

        {/* 12. Colors & Finishes (Updates 3D View Live!) */}
        <div className="p-3.5 bg-white rounded-xl border border-slate-200">
          <div className="flex items-center justify-between mb-2">
            <label className="block text-xs font-black uppercase tracking-wider text-slate-900">
              12. Colors & Surface Finishes
            </label>
            <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
              Live 3D Update
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mb-3">
            Select tabletop, privacy screen, and understructure metal colors. Any change immediately reflects in the 3D model.
          </p>

          <div className="space-y-3.5">
            {/* Tabletop Color / Finish */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-bold text-slate-800">Tabletop Finish:</span>
                <span className="text-xs font-bold text-indigo-700">{tableTopColor}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {[
                  { name: 'Frosty white', bg: '#F8FAFC', border: '#cbd5e1', text: '#0f172a', desc: 'Clean White' },
                  { name: 'Classic Walnut', bg: '#3e2723', border: '#23140b', text: '#ffffff', desc: 'Rich Walnut Wood' },
                  { name: 'Natural Teak', bg: '#854d0e', border: '#713f12', text: '#ffffff', desc: 'Warm Teak Wood' },
                  { name: 'Bavarian Beech', bg: '#d4a373', border: '#b58351', text: '#451a03', desc: 'Light Natural Beech' },
                  { name: 'Ghotic Gray', bg: '#475569', border: '#334155', text: '#ffffff', desc: 'Architectural Stone' },
                  { name: 'Charcoal Black', bg: '#1e293b', border: '#0f172a', text: '#ffffff', desc: 'Matte Charcoal' }
                ].map(c => (
                  <button
                    key={c.name}
                    type="button"
                    onClick={() => setTableTopColor(c.name)}
                    className={`p-2 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2 ${
                      tableTopColor === c.name
                        ? 'border-indigo-600 bg-indigo-50/80 ring-2 ring-indigo-500/25'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span 
                      className="w-5 h-5 rounded-full shrink-0 shadow-xs border"
                      style={{ backgroundColor: c.bg, borderColor: c.border }}
                    />
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-slate-900 block truncate">{c.name}</span>
                      <span className="text-[9px] text-slate-500 block truncate">{c.desc}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Front Screen Color */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-bold text-slate-800">Front Screen Color:</span>
                <span className="text-xs font-bold text-indigo-700">{screenColor}</span>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {[
                  { name: 'Blue', bg: '#2563eb', border: '#1d4ed8', label: 'Ocean Blue' },
                  { name: 'Grey', bg: '#64748b', border: '#475569', label: 'Slate Grey' },
                  { name: 'Green', bg: '#16a34a', border: '#15803d', label: 'Forest Green' },
                  { name: 'Red', bg: '#dc2626', border: '#b91c1c', label: 'Crimson Red' },
                  { name: 'Orange', bg: '#ea580c', border: '#c2410c', label: 'Sunset Orange' },
                  { name: 'Amber', bg: '#d97706', border: '#b45309', label: 'Warm Amber' }
                ].map(sc => (
                  <button
                    key={sc.name}
                    type="button"
                    onClick={() => setScreenColor(sc.name)}
                    className={`p-1.5 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                      screenColor === sc.name
                        ? 'border-indigo-600 bg-indigo-50 ring-2 ring-indigo-500/25'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span 
                      className="w-5 h-5 rounded-full shadow-xs mb-1"
                      style={{ backgroundColor: sc.bg }}
                    />
                    <span className="text-[10px] font-bold text-slate-800 truncate">{sc.name}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Leg & Understructure Metal Color */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-bold text-slate-800">Understructure Leg Color:</span>
                <span className="text-xs font-bold text-indigo-700">{legColor}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { name: 'Black', bg: '#0f172a', border: '#020617', desc: 'Matte Black' },
                  { name: 'White', bg: '#f8fafc', border: '#94a3b8', desc: 'Pure White' },
                  { name: 'Silver / Grey', bg: '#94a3b8', border: '#64748b', desc: 'Metallic Silver' },
                  { name: 'Anthracite', bg: '#334155', border: '#1e293b', desc: 'Dark Graphite' }
                ].map(lc => (
                  <button
                    key={lc.name}
                    type="button"
                    onClick={() => setLegColor(lc.name)}
                    className={`p-2 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-2 ${
                      legColor === lc.name
                        ? 'border-indigo-600 bg-indigo-50/80 ring-2 ring-indigo-500/25'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span 
                      className="w-5 h-5 rounded-full shrink-0 shadow-xs border"
                      style={{ backgroundColor: lc.bg, borderColor: lc.border }}
                    />
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-slate-900 block truncate">{lc.name}</span>
                      <span className="text-[9px] text-slate-500 block truncate">{lc.desc}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* 13. Custom Branding (tick option) */}
        <div className="p-3.5 bg-white rounded-xl border border-slate-200">
          <label className="block text-xs font-black uppercase tracking-wider text-slate-900 mb-2">
            13. Custom Branding
          </label>
          <label className={`flex items-center gap-3 p-3 rounded-xl border transition-all cursor-pointer ${
            customBranding
              ? 'border-indigo-600 bg-indigo-50/80 ring-2 ring-indigo-500/20 text-indigo-950'
              : 'border-slate-200 bg-slate-50/60 hover:bg-slate-100 text-slate-700'
          }`}>
            <input
              type="checkbox"
              checked={customBranding}
              onChange={(e) => setCustomBranding(e.target.checked)}
              className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
            />
            <div className="flex-1">
              <span className="font-bold text-xs">Include Custom Branding</span>
              <span className="text-[10px] text-slate-500 block">Add company branding / logo customization</span>
            </div>
            <span className="text-xs font-bold text-indigo-700">Optional</span>
          </label>
        </div>

        {/* Real-time Configured Pricing Summary (Cost Master Sheet) */}
        <div className="pt-2">
          <div className="p-4 bg-slate-900 text-white rounded-xl shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                  Configured Workstation Price ({personQuantity}P • {boardGrade} Grade • Excl. GST)
                </span>
                <div className="flex items-baseline gap-2.5 mt-0.5 flex-wrap">
                  <span className="text-2xl font-black text-white">₹{totalCalculatedPrice.toLocaleString()}</span>
                  {personQuantity > 1 && (
                    <span className="text-xs font-bold text-emerald-400">
                      (₹{costBreakdown.perPersonPrice.toLocaleString()} / person)
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Quick Spec Highlights */}
            <div className="mt-3 pt-3 border-t border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-slate-300">
              <div>
                <span className="text-slate-500 block text-[10px]">STRUCTURE & SIZE</span>
                <span className="font-semibold text-white truncate block">
                  {workstationStructure === 'wall-facing' ? 'Wall-facing' : 'Face-to-face'} • {width}×{depth}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">MATERIAL & THICKNESS</span>
                <span className="font-semibold text-white truncate block">{material} • {thickness}</span>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">LEGS & UNDERSTRUCTURE</span>
                <span className="font-semibold text-amber-300 truncate block">
                  {metalPipeThickness} • {legStyle} {wNum === 1800 ? (includeMiddleLeg ? '• Middle Leg' : '• No Middle Leg') : ''} {includeCncSheet ? '+ CNC' : ''} {!includeModesty ? '• No Front Modesty' : ''}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block text-[10px]">SCREEN & WIRING</span>
                <span className="font-semibold text-blue-300 truncate block">
                  {frontScreen}{frontScreen !== 'No Screen' ? ` (${screenHeight})` : ''} {wireRaceway ? (racewaySwitches !== 'None' ? `• ${racewaySwitches}` : '• Raceway') : ''}
                </span>
              </div>
            </div>

            {/* Cost Master Sheet Breakdown Panel */}
            <div className="mt-4 pt-3.5 border-t border-slate-800">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                  <span>📊 Estimation Breakdown</span>
                </span>
                <span className="text-[10px] text-slate-400">
                  {material} • {thickness} (₹{costBreakdown.boardRatePerSqft}/sq.ft)
                </span>
              </div>

              <div className="space-y-2 text-xs">
                <div>
                  <div className="flex items-center justify-between text-slate-200 font-semibold">
                    <span>Total Board Cost</span>
                    <span className="font-bold text-white">₹{costBreakdown.boardAndEbCost.toLocaleString()}</span>
                  </div>
                  <div className="pl-3 mt-1 border-l border-slate-700 space-y-0.5 text-[11px] text-slate-400">
                    <div className="flex items-center justify-between">
                      <span>Table Top ({wNum}×{dNum}×{thicknessNum}mm) × {personQuantity} - {material} ({costBreakdown.topAreaSqft.toFixed(2)} sq.ft)</span>
                      <span>₹{costBreakdown.boardCost.toLocaleString()}</span>
                    </div>
                    {costBreakdown.totalMicaCost > 0 && (
                      <div className="flex items-center justify-between">
                        <span>Mica Finish ({laminateFront ? 'Outer 1.0mm' : ''}{laminateFront && laminateBack ? ' + ' : ''}{laminateBack ? 'Inner 0.8mm' : ''})</span>
                        <span>₹{costBreakdown.totalMicaCost.toLocaleString()}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <span>Table Top Edge Banding ({costBreakdown.edgeBandingRm.toFixed(1)}m @ ₹{costBreakdown.edgeBandingRatePerRm})</span>
                      <span>₹{costBreakdown.edgeBandingCost.toLocaleString()}</span>
                    </div>
                  </div>
                </div>

                {costBreakdown.screenTotalCost > 0 && (
                  <div className="flex items-center justify-between text-slate-200 font-semibold">
                    <span>Screen/Partition Cost ({frontScreen} • {costBreakdown.screenAreaSqft.toFixed(2)} sq.ft)</span>
                    <span className="font-bold text-white">₹{costBreakdown.screenTotalCost.toLocaleString()}</span>
                  </div>
                )}

                {costBreakdown.modestyTotalCost > 0 && (
                  <div className="flex items-center justify-between text-slate-200 font-semibold">
                    <span>
                      Modesty &amp; CNC ({includeModesty ? `Front ${costBreakdown.frontModestyAreaSqft.toFixed(2)} sq.ft` : ''}{includeModesty && includeCncSheet ? ' + ' : ''}{includeCncSheet ? `Side CNC ${costBreakdown.sideCncAreaSqft.toFixed(2)} sq.ft` : ''})
                    </span>
                    <span className="font-bold text-white">₹{costBreakdown.modestyTotalCost.toLocaleString()}</span>
                  </div>
                )}

                <div className="flex items-center justify-between text-slate-300">
                  <span>Material Waste (15%)</span>
                  <span className="font-bold text-white">₹{costBreakdown.wasteCost.toLocaleString()}</span>
                </div>

                <div>
                  <div className="flex items-center justify-between text-slate-200 font-semibold">
                    <span>Hardware &amp; Fittings</span>
                    <span className="font-bold text-white">₹{costBreakdown.hardwareAndLegsCost.toLocaleString()}</span>
                  </div>
                  <div className="pl-3 mt-1 border-l border-slate-700 space-y-0.5 text-[11px] text-slate-400">
                    <div className="flex items-center justify-between">
                      <span>Metal Legs {metalPipeThickness} ({legStyle}) (×{costBreakdown.legPipeRft.toFixed(2)} rft)</span>
                      <span>₹{costBreakdown.legPipeCost.toLocaleString()}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Metal Frame 40×20 (×{costBreakdown.beamPipeRft.toFixed(2)} rft)</span>
                      <span>₹{costBreakdown.beamPipeCost.toLocaleString()}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Powder Coating (×{costBreakdown.pipeRftTotal.toFixed(2)} rft)</span>
                      <span>₹{costBreakdown.powderCoatingCost.toLocaleString()}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Leg Accessories (Buffer, Nut, Butterfly, Clamp) (×{costBreakdown.legCount})</span>
                      <span>₹{costBreakdown.legAccessoriesCost.toLocaleString()}</span>
                    </div>
                    {costBreakdown.screenBracketsCount > 0 && (
                      <div className="flex items-center justify-between">
                        <span>Screen Brackets (×{costBreakdown.screenBracketsCount})</span>
                        <span>₹{costBreakdown.screenBracketsCost.toLocaleString()}</span>
                      </div>
                    )}
                    {costBreakdown.wireRacewayCost > 0 && (
                      <div className="flex items-center justify-between">
                        <span>Metal Wire Raceway Tray (×{personQuantity})</span>
                        <span>₹{costBreakdown.wireRacewayCost.toLocaleString()}</span>
                      </div>
                    )}
                    {costBreakdown.wireManagementCost > 0 && (
                      <div className="flex items-center justify-between">
                        <span>PVC Grommet / Wire Manager (×{personQuantity})</span>
                        <span>₹{costBreakdown.wireManagementCost.toLocaleString()}</span>
                      </div>
                    )}
                    {costBreakdown.switchesCost > 0 && (
                      <div className="flex items-center justify-between">
                        <span>Flap Box / Switches ({racewaySwitches} ×{personQuantity})</span>
                        <span>₹{costBreakdown.switchesCost.toLocaleString()}</span>
                      </div>
                    )}
                  </div>
                </div>

                {costBreakdown.totalStorageCost > 0 && (
                  <div className="flex items-center justify-between text-slate-300">
                    <span>
                      Storage Add-ons ({[pedestal3Drawer ? '3-Drawer Pedestal' : '', drawer ? 'Drawer' : '', condrawer ? 'Condrawer' : ''].filter(Boolean).join(', ')})
                    </span>
                    <span className="font-bold text-white">₹{costBreakdown.totalStorageCost.toLocaleString()}</span>
                  </div>
                )}

                {customBranding && (
                  <div className="flex items-center justify-between text-slate-300">
                    <span>Custom Branding</span>
                    <span className="font-bold text-emerald-400">Selected</span>
                  </div>
                )}

                <div className="pt-1.5 mt-1.5 border-t border-slate-800/80 space-y-1">
                  <div className="flex items-center justify-between text-slate-300">
                    <span>Labor &amp; Making (20%)</span>
                    <span className="font-bold text-white">₹{costBreakdown.laborCost.toLocaleString()}</span>
                  </div>

                  <div className="flex items-center justify-between text-slate-300">
                    <span>Packing (₹100 × {personQuantity}P)</span>
                    <span className="font-bold text-white">₹{costBreakdown.packingCost.toLocaleString()}</span>
                  </div>

                  <div className="flex items-center justify-between text-slate-300">
                    <span>Tooling (₹100 × {personQuantity}P)</span>
                    <span className="font-bold text-white">₹{costBreakdown.toolingCost.toLocaleString()}</span>
                  </div>

                  <div className="flex items-center justify-between text-slate-300">
                    <span>Profit (25%)</span>
                    <span className="font-bold text-emerald-300">₹{costBreakdown.profitCost.toLocaleString()}</span>
                  </div>
                </div>

                <div className="pt-2 mt-2 border-t border-slate-800 flex items-center justify-between font-extrabold text-white">
                  <span className="text-amber-300">Estimated Total Cost (Excl. GST):</span>
                  <span className="text-base text-amber-300">₹{totalCalculatedPrice.toLocaleString()}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
