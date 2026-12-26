import React, { useState, useEffect, useMemo } from 'react';
import {
  Layers,
  FileText,
  Edit3,
  Trash2,
  Phone,
  Building,
  MapPin,
  AlertTriangle,
  Package,
  FolderPlus,
  PackagePlus,
  FolderKanban,
  ChevronDown,
  ChevronUp,
  Ruler,
  Palette,
  ImageIcon,
  CheckCircle2,
  X,
  Eye
} from 'lucide-react';
import { Badge } from '../components/Badge';
import {
  CreateCustomizedProjectModal,
  CreateCustomProductModal
} from '../components/CustomizedProjectModals';
import { NewProductModal } from '../components/NewProductModal';
import { BulkProductUploadModal } from '../components/BulkProductUploadModal';
import { useAuth } from '../contexts/AuthContext';
import {
  subscribeToQuotations,
  SavedQuotation,
  isQuotationCustomized
} from '../lib/quotations';
import {
  CustomizedProject,
  CustomizedProjectProduct,
  subscribeToCustomizedProjects,
  subscribeToCustomizedProjectProducts,
  deleteCustomizedProject,
  deleteCustomizedProjectProduct
} from '../lib/customizedProjects';
import {
  Product,
  subscribeToProducts,
  saveProduct,
  updateProductData,
  deleteProduct,
  parsePriceNumber,
  loadProductMediaFromFirestore,
  isColorComboVariant,
  getVariantSwatchStyle
} from '../lib/products';
import { subscribeToVendors, Vendor } from '../lib/vendors';
import { getProductFile, getProductImages } from '../lib/fileStorage';

function getFullProductPrice(product: Product): number {
  const direct =
    (typeof product.salesRate === 'number' && product.salesRate > 0 ? product.salesRate : 0) ||
    parsePriceNumber(product.price) ||
    parsePriceNumber(product.details?.totalUnitPrice) ||
    parsePriceNumber(product.details?.perUnitPrice);
  if (direct > 0) return direct;
  const variantPrices = (product.variants || [])
    .map((v) => Number(v?.price) || 0)
    .filter((n) => n > 0);
  if (variantPrices.length > 0) {
    return Math.min(...variantPrices);
  }
  return 0;
}

function ProjectProductThumb({ product }: { product: Product }) {
  const immediateSrc =
    product.thumbnailData ||
    product.productImageData ||
    product.details?.productImageData ||
    product.images?.[0] ||
    product.details?.images?.[0] ||
    null;

  const [imgSrc, setImgSrc] = useState<string | null>(immediateSrc);
  const docId = product.docId || product.id;

  useEffect(() => {
    setImgSrc(immediateSrc);
    if (immediateSrc || !docId) return;
    let cancelled = false;
    (async () => {
      try {
        const local = await getProductFile(docId);
        if (!cancelled && local) {
          setImgSrc(local);
          return;
        }
        const media = await loadProductMediaFromFirestore(docId);
        const cloudImg = media.primaryImage || media.images?.[0] || null;
        if (!cancelled && cloudImg) {
          setImgSrc(cloudImg);
        }
      } catch {
        // Ignore missing media fallback
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [docId, immediateSrc]);

  if (imgSrc) {
    return (
      <div className="h-44 bg-white border-b border-slate-100 flex items-center justify-center p-2.5 overflow-hidden">
        <img
          src={imgSrc}
          alt={product.name || product.productName || 'Custom Product'}
          className="max-h-full max-w-full object-contain"
        />
      </div>
    );
  }

  return (
    <div className="h-28 bg-slate-100/70 border-b border-slate-100 flex items-center justify-center text-slate-300">
      <ImageIcon className="w-8 h-8" />
    </div>
  );
}

function CustomProductDetailModal({
  product,
  projectName,
  onClose,
  canEdit,
  onEdit
}: {
  product: Product | null;
  projectName?: string;
  onClose: () => void;
  canEdit?: boolean;
  onEdit?: () => void;
}) {
  const [gallery, setGallery] = useState<string[]>([]);
  const [activeImgIdx, setActiveImgIdx] = useState(0);

  const docId = product?.docId || product?.id || '';

  useEffect(() => {
    if (!product) {
      setGallery([]);
      setActiveImgIdx(0);
      return;
    }

    const immediate = Array.from(
      new Set(
        [
          product.productImageData,
          product.details?.productImageData,
          ...(product.images || []),
          ...(product.details?.images || []),
          product.thumbnailData
        ].filter((u): u is string => Boolean(u))
      )
    );
    setGallery(immediate);
    setActiveImgIdx(0);

    if (!docId) return;
    let cancelled = false;
    (async () => {
      try {
        const [localPrimary, localGallery, cloud] = await Promise.all([
          getProductFile(docId).catch(() => null),
          getProductImages(docId).catch(() => []),
          loadProductMediaFromFirestore(docId).catch(() => null)
        ]);
        const merged = Array.from(
          new Set(
            [
              cloud?.primaryImage,
              ...(cloud?.images || []),
              localPrimary,
              ...(localGallery || []),
              ...immediate
            ].filter((u): u is string => Boolean(u))
          )
        );
        if (!cancelled && merged.length > 0) {
          setGallery(merged);
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [product, docId]);

  if (!product) return null;

  const displayName = product.name || product.productName || 'Untitled Product';
  const displayCategory = product.category || product.details?.category || 'Customize';
  const displayPrice = getFullProductPrice(product);
  const specs = (product.specifications || product.details?.specifications || []).filter(
    (s) => s && (s.label?.trim() || s.value?.trim())
  );
  const description = product.description || product.details?.description || product.details?.details || product.specification || '';
  const variants = (product.variants || []).filter(Boolean);

  return (
    <div
      className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[95] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-4xl w-full max-h-[90vh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/70">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                {displayCategory}
              </span>
              {(projectName || product.customizedProjectName) && (
                <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                  Project: {projectName || product.customizedProjectName}
                </span>
              )}
            </div>
            <h3 className="text-lg font-bold text-slate-900 truncate mt-1">{displayName}</h3>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {canEdit && onEdit && (
              <button
                type="button"
                onClick={onEdit}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg transition-colors cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit Product
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-3">
            <div className="aspect-square rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center p-4 overflow-hidden">
              {gallery[activeImgIdx] ? (
                <img
                  src={gallery[activeImgIdx]}
                  alt={displayName}
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <div className="text-slate-300 flex flex-col items-center gap-2">
                  <ImageIcon className="w-12 h-12" />
                  <span className="text-xs font-medium text-slate-400">No photo uploaded</span>
                </div>
              )}
            </div>
            {gallery.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {gallery.map((src, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActiveImgIdx(idx)}
                    className={`w-16 h-16 rounded-lg border-2 p-1 bg-white shrink-0 overflow-hidden cursor-pointer ${
                      idx === activeImgIdx ? 'border-purple-600' : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <img src={src} alt={`Angle ${idx + 1}`} className="w-full h-full object-contain" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-5">
            <div>
              <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Price</div>
              <div className="text-3xl font-extrabold text-slate-900 font-mono mt-1">
                {displayPrice > 0
                  ? `₹${displayPrice.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
                  : 'Custom Quote'}
              </div>
            </div>

            {specs.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Specifications</h4>
                <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 bg-slate-50/50">
                  {specs.map((spec, idx) => (
                    <div key={idx} className="px-3.5 py-2.5 flex items-center justify-between gap-4 text-xs">
                      <span className="text-slate-500 font-medium">{spec.label || 'Specification'}</span>
                      <span className="text-slate-900 font-bold text-right">{spec.value || '-'}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {variants.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Available Variants ({variants.length})
                </h4>
                <div className="flex flex-wrap gap-2">
                  {variants.map((v, idx) => (
                    <span
                      key={v.id || idx}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700"
                    >
                      {(v.colorCode || isColorComboVariant(v)) && (
                        <span
                          className="w-3 h-3 rounded-full border border-slate-300 shrink-0"
                          style={getVariantSwatchStyle(v)}
                        />
                      )}
                      <span>{v.size || v.color || v.sideStorage || v.electricOption || v.name}</span>
                      {Number(v.price) > 0 && (
                        <span className="text-emerald-700 font-mono">
                          ₹{Number(v.price).toLocaleString('en-IN')}
                        </span>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {description && (
              <div className="space-y-1.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Description</h4>
                <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">{description}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function CollectionTab({
  searchQuery = '',
  setActiveTab,
  canManageOverride,
  onSelectProduct
}: {
  searchQuery?: string;
  setActiveTab?: (tab: any) => void;
  canManageOverride?: boolean;
  onSelectProduct?: (product: Product) => void;
}) {
  const { profile } = useAuth();
  const isAuthorizedStaff = Boolean(
    profile?.isActive &&
    (profile.role === 'super_admin' ||
      profile.role === 'admin' ||
      profile.role === 'sales_executive')
  );
  const canManageQuotations =
    canManageOverride !== undefined
      ? canManageOverride && isAuthorizedStaff
      : profile?.isActive && (profile.role === 'super_admin' || profile.role === 'admin');
  const canManageProjects =
    canManageOverride !== undefined
      ? canManageOverride && isAuthorizedStaff
      : isAuthorizedStaff;

  const [quotations, setQuotations] = useState<SavedQuotation[]>([]);
  const [customProjects, setCustomProjects] = useState<CustomizedProject[]>([]);
  const [legacyProjectProducts, setLegacyProjectProducts] = useState<CustomizedProjectProduct[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<Product[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);

  // Customized Project modal states
  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<CustomizedProject | null>(null);
  const [projectToDelete, setProjectToDelete] = useState<CustomizedProject | null>(null);

  // Full Product Addition Modal states (NewProductModal)
  const [activeProductModalProject, setActiveProductModalProject] = useState<CustomizedProject | null>(null);
  const [editingFullProduct, setEditingFullProduct] = useState<Product | null>(null);
  const [fullProductToDelete, setFullProductToDelete] = useState<Product | null>(null);
  const [previewProduct, setPreviewProduct] = useState<{ product: Product; project: CustomizedProject } | null>(null);

  // Bulk Upload Modal state for Project
  const [bulkUploadProject, setBulkUploadProject] = useState<CustomizedProject | null>(null);

  // Legacy custom product edit/delete states (backward compatibility)
  const [legacyEditProject, setLegacyEditProject] = useState<CustomizedProject | null>(null);
  const [editingLegacyProduct, setEditingLegacyProduct] = useState<CustomizedProjectProduct | null>(null);
  const [legacyProductToDelete, setLegacyProductToDelete] = useState<CustomizedProjectProduct | null>(null);

  const [expandedProjectIds, setExpandedProjectIds] = useState<Record<string, boolean>>({});
  const [recentlyCreatedProject, setRecentlyCreatedProject] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    if (!canManageProjects) return;
    const unsubscribe = subscribeToQuotations(setQuotations);
    return () => unsubscribe();
  }, [canManageProjects]);

  useEffect(() => {
    if (!isAuthorizedStaff) {
      setCustomProjects([]);
      setLegacyProjectProducts([]);
      setVendors([]);
      return;
    }
    const unsubProjects = subscribeToCustomizedProjects(setCustomProjects);
    const unsubLegacyProducts = subscribeToCustomizedProjectProducts(setLegacyProjectProducts);
    const unsubProducts = subscribeToProducts(setCatalogProducts);
    const unsubVendors = canManageProjects ? subscribeToVendors(setVendors) : () => {};
    return () => {
      unsubProjects();
      unsubLegacyProducts();
      unsubProducts();
      unsubVendors();
    };
  }, [canManageProjects, isAuthorizedStaff]);

  const customizedQuotations = useMemo(
    () => quotations.filter((q) => isQuotationCustomized(q)),
    [quotations]
  );

  // Full catalog products belonging to customized projects
  const fullProjectProducts = useMemo(
    () => catalogProducts.filter((p) => Boolean(p?.customizedProjectId)),
    [catalogProducts]
  );

  const fullProductsByProjectId = useMemo(() => {
    const map: Record<string, Product[]> = {};
    fullProjectProducts.forEach((prod) => {
      const pid = prod.customizedProjectId;
      if (!pid) return;
      if (!map[pid]) map[pid] = [];
      map[pid].push(prod);
    });
    return map;
  }, [fullProjectProducts]);

  // Legacy custom products mapped by projectId
  const legacyProductsByProjectId = useMemo(() => {
    const map: Record<string, CustomizedProjectProduct[]> = {};
    legacyProjectProducts.forEach((prod) => {
      const pid = prod.projectId || 'default_custom_project';
      if (!map[pid]) map[pid] = [];
      map[pid].push(prod);
    });
    return map;
  }, [legacyProjectProducts]);

  // Merge saved customized_projects docs with any projects reconstructed from linked custom products
  // so projects and their custom products remain visible even if customized_projects query is delayed/unavailable
  const allProjects = useMemo(() => {
    const byId = new Map<string, CustomizedProject>();
    customProjects.forEach((proj) => {
      const id = proj.docId || proj.id;
      if (id) byId.set(id, proj);
    });

    fullProjectProducts.forEach((prod) => {
      const pid = prod.customizedProjectId;
      if (!pid || byId.has(pid)) return;
      const fallbackCover =
        prod.thumbnailData ||
        prod.productImageData ||
        prod.details?.productImageData ||
        prod.images?.[0] ||
        '';
      byId.set(pid, {
        id: pid,
        docId: pid,
        projectName: prod.customizedProjectName?.trim() || 'Customized Project',
        status: 'active',
        coverImage: fallbackCover || undefined,
        createdAt: prod.createdAt || null
      });
    });

    legacyProjectProducts.forEach((prod) => {
      const pid = prod.projectId || 'default_custom_project';
      if (byId.has(pid)) return;
      byId.set(pid, {
        id: pid,
        docId: pid,
        projectName: 'Customized Project',
        status: 'active',
        coverImage: prod.imageData || undefined,
        createdAt: prod.createdAt || null
      });
    });

    return Array.from(byId.values());
  }, [customProjects, fullProjectProducts, legacyProjectProducts]);

  // Filtered Customized Projects
  const filteredProjects = useMemo(() => {
    const sq = searchQuery.trim().toLowerCase();
    if (!sq) return allProjects;
    return allProjects.filter((proj) => {
      const projId = proj.docId || proj.id;
      const projFullProducts = fullProductsByProjectId[projId] || [];
      const projLegacyProducts = legacyProductsByProjectId[projId] || [];
      return (
        (proj.projectName || '').toLowerCase().includes(sq) ||
        (proj.clientName || '').toLowerCase().includes(sq) ||
        (proj.companyName || '').toLowerCase().includes(sq) ||
        (proj.location || '').toLowerCase().includes(sq) ||
        (proj.linkedQuotationNo || '').toLowerCase().includes(sq) ||
        (proj.description || '').toLowerCase().includes(sq) ||
        projFullProducts.some(
          (p) =>
            (p.name || p.productName || '').toLowerCase().includes(sq) ||
            (p.category || p.details?.category || '').toLowerCase().includes(sq) ||
            (p.specification || p.description || '').toLowerCase().includes(sq)
        ) ||
        projLegacyProducts.some(
          (p) =>
            (p.productName || '').toLowerCase().includes(sq) ||
            (p.category || '').toLowerCase().includes(sq) ||
            (p.specifications || '').toLowerCase().includes(sq)
        )
      );
    });
  }, [allProjects, fullProductsByProjectId, legacyProductsByProjectId, searchQuery]);

  const totalCustomProductsCount = fullProjectProducts.length + legacyProjectProducts.length;

  const totalCustomProductsValue = useMemo(() => {
    const fullTotal = fullProjectProducts.reduce((sum, p) => sum + getFullProductPrice(p), 0);
    const legacyTotal = legacyProjectProducts.reduce(
      (sum, p) => sum + (Number(p.unitPrice) || 0) * (Number(p.quantity) || 1),
      0
    );
    return fullTotal + legacyTotal;
  }, [fullProjectProducts, legacyProjectProducts]);

  const handleSaveProjectProduct = async (productData: any) => {
    if (!activeProductModalProject) return;
    const projId = activeProductModalProject.docId || activeProductModalProject.id;
    const resolvedName = productData.name || productData.productName || 'Untitled Custom Product';
    const normalizedData = {
      ...productData,
      name: resolvedName,
      productName: resolvedName,
      category: productData.category || 'Customize',
      customizedProjectId: projId,
      customizedProjectName: activeProductModalProject.projectName
    };

    try {
      if (editingFullProduct?.docId) {
        await updateProductData(editingFullProduct.docId, normalizedData);
      } else {
        await saveProduct(normalizedData);
      }
      setEditingFullProduct(null);
      setActiveProductModalProject(null);
    } catch (error) {
      console.error('Failed to save custom project product:', error);
      throw error;
    }
  };

  const handleConfirmDeleteProject = async () => {
    if (!projectToDelete) return;
    try {
      const targetId = projectToDelete.docId || projectToDelete.id;
      await deleteCustomizedProject(targetId);
      if (recentlyCreatedProject?.id === targetId) {
        setRecentlyCreatedProject(null);
      }
      setProjectToDelete(null);
    } catch (error) {
      console.error('Failed to delete customized project:', error);
    }
  };

  const handleConfirmDeleteFullProduct = async () => {
    if (!fullProductToDelete) return;
    try {
      const targetId = fullProductToDelete.docId || fullProductToDelete.id;
      await deleteProduct(targetId, fullProductToDelete.variants);
      setFullProductToDelete(null);
    } catch (error) {
      console.error('Failed to delete custom product:', error);
    }
  };

  const handleConfirmDeleteLegacyProduct = async () => {
    if (!legacyProductToDelete) return;
    try {
      await deleteCustomizedProjectProduct(
        legacyProductToDelete.docId || legacyProductToDelete.id
      );
      setLegacyProductToDelete(null);
    } catch (error) {
      console.error('Failed to delete custom product:', error);
    }
  };

  const getProjectStatusBadge = (status: CustomizedProject['status']) => {
    if (status === 'completed') return { variant: 'success' as const, label: 'Completed' };
    if (status === 'in_progress') return { variant: 'info' as const, label: 'In Progress' };
    return { variant: 'purple' as const, label: 'Active' };
  };

  const toggleProjectExpand = (projId: string) => {
    setExpandedProjectIds((prev) => ({ ...prev, [projId]: !prev[projId] }));
  };

  const openCreateProductModal = (project: CustomizedProject) => {
    setEditingFullProduct(null);
    setActiveProductModalProject(project);
  };

  const handleOpenProductView = (prod: Product, project: CustomizedProject) => {
    if (onSelectProduct) {
      onSelectProduct(prod);
    } else {
      setPreviewProduct({ product: prod, project });
    }
  };

  if (!isAuthorizedStaff) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center max-w-xl mx-auto my-8 shadow-xs">
        <div className="w-12 h-12 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center mx-auto mb-3">
          <Layers className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-bold text-slate-900">Private Client Collection</h2>
        <p className="text-sm text-slate-500 mt-2">
          Customized client projects contain private customer details and are accessible only to authorized SRK Modular staff.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 fade-in">
      {/* Page Header */}
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-purple-100 text-purple-700 border border-purple-200 flex items-center justify-center shrink-0">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-2xl font-bold text-slate-800">Customized Collection</h2>
            <p className="text-slate-500 text-sm">
              Create customized projects and add bespoke custom products for each project
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canManageProjects && (
            <button
              type="button"
              onClick={() => {
                setEditingProject(null);
                setIsProjectModalOpen(true);
              }}
              className="flex items-center gap-2 px-4 py-2 bg-purple-600 text-white rounded-lg text-sm font-semibold hover:bg-purple-700 transition-colors shadow-sm cursor-pointer"
            >
              <FolderPlus className="w-4 h-4" />
              Create Customized Project
            </button>
          )}
          {canManageQuotations && setActiveTab && (
            <button
              type="button"
              onClick={() => setActiveTab('Quotations')}
              className="flex items-center gap-2 px-4 py-2 bg-white text-slate-700 border border-slate-200 rounded-lg text-sm font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <FileText className="w-4 h-4 text-slate-500" />
              All Quotations
            </button>
          )}
        </div>
      </div>

      {/* Recently Created Project Prompt — Immediate CTA to Create Custom Product */}
      {recentlyCreatedProject && canManageProjects && (() => {
        const matchedProj = allProjects.find(
          (p) => (p.docId || p.id) === recentlyCreatedProject.id
        );
        return (
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-bold text-emerald-950">
                  Customized Project &ldquo;{recentlyCreatedProject.name}&rdquo; Created!
                </p>
                <p className="text-xs text-emerald-800">
                  Now add bespoke custom products specifically for this project.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {matchedProj && (
                <button
                  type="button"
                  onClick={() => {
                    openCreateProductModal(matchedProj);
                    setRecentlyCreatedProject(null);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm transition-colors cursor-pointer"
                >
                  <PackagePlus className="w-4 h-4" />
                  Create Custom Product for this Project
                </button>
              )}
              <button
                type="button"
                onClick={() => setRecentlyCreatedProject(null)}
                className="p-1.5 text-emerald-700 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer"
                aria-label="Dismiss"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        );
      })()}

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
            <FolderKanban className="w-3.5 h-3.5 text-purple-600" />
            Customized Projects
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{allProjects.length}</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
            <Package className="w-3.5 h-3.5 text-emerald-600" />
            Custom Products Created
          </div>
          <div className="text-2xl font-bold text-emerald-700 mt-1">{totalCustomProductsCount}</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Total Collection Value
          </div>
          <div className="text-2xl font-bold text-purple-700 mt-1 font-mono">
            ₹{totalCustomProductsValue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
        </div>
      </div>

      {/* Customized Projects & Their Custom Products */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
              <FolderKanban className="w-5 h-5 text-purple-600" />
              <span>Customized Projects</span>
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700">
                {filteredProjects.length}
              </span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Click any project card to view its custom products, or add new custom products with full specifications
            </p>
          </div>
          {canManageProjects && (
            <button
              type="button"
              onClick={() => {
                setEditingProject(null);
                setIsProjectModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded-lg text-xs font-bold transition-colors cursor-pointer"
            >
              <FolderPlus className="w-4 h-4" />
              <span>New Customized Project</span>
            </button>
          )}
        </div>

        {filteredProjects.length === 0 ? (
          <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center">
            <div className="w-12 h-12 rounded-2xl bg-purple-50 text-purple-600 border border-purple-100 flex items-center justify-center mx-auto mb-3">
              <FolderPlus className="w-6 h-6" />
            </div>
            <h4 className="text-base font-bold text-slate-800">
              {allProjects.length === 0
                ? 'No Customized Projects Yet'
                : 'No Customized Projects Match Your Search'}
            </h4>
            <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">
              Create your first customized project to start adding bespoke custom products with full photos, variants, and specifications.
            </p>
            {canManageProjects && (
              <button
                type="button"
                onClick={() => {
                  setEditingProject(null);
                  setIsProjectModalOpen(true);
                }}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold shadow-sm transition-colors cursor-pointer"
              >
                <FolderPlus className="w-4 h-4" />
                Create Customized Project
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {filteredProjects.map((project) => {
              const projId = project.docId || project.id;
              const projFullProducts = fullProductsByProjectId[projId] || [];
              const projLegacyProducts = legacyProductsByProjectId[projId] || [];
              const totalCount = projFullProducts.length + projLegacyProducts.length;
              const isExpanded = Boolean(expandedProjectIds[projId]);
              const projTotalValue =
                projFullProducts.reduce((sum, p) => sum + getFullProductPrice(p), 0) +
                projLegacyProducts.reduce(
                  (sum, p) => sum + (Number(p.unitPrice) || 0) * (Number(p.quantity) || 1),
                  0
                );
              const statusBadge = getProjectStatusBadge(project.status);

              return (
                <div
                  key={projId}
                  className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden hover:border-purple-300 hover:shadow-sm transition-all"
                >
                  {/* Project Header (click to show/hide custom products) */}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => toggleProjectExpand(projId)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleProjectExpand(projId);
                      }
                    }}
                    className={`p-5 bg-slate-50/70 hover:bg-purple-50/40 transition-colors cursor-pointer flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
                      isExpanded ? 'border-b border-slate-100' : ''
                    }`}
                  >
                    <div className="flex items-start gap-4 min-w-0">
                      {project.coverImage ? (
                        <img
                          src={project.coverImage}
                          alt={project.projectName}
                          className="w-16 h-16 rounded-xl object-cover border border-slate-200 shrink-0 bg-white"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-xl bg-purple-100 text-purple-700 border border-purple-200 flex items-center justify-center shrink-0">
                          <FolderKanban className="w-6 h-6" />
                        </div>
                      )}

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                            {project.projectName}
                          </h4>
                          <Badge variant={statusBadge.variant}>{statusBadge.label}</Badge>
                          {project.linkedQuotationNo && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-mono font-semibold">
                              <FileText className="w-3 h-3" />
                              {project.linkedQuotationNo}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 mt-1.5">
                          {project.clientName && (
                            <span className="font-semibold text-slate-800">{project.clientName}</span>
                          )}
                          {project.companyName && (
                            <span className="inline-flex items-center gap-1">
                              <Building className="w-3.5 h-3.5 text-slate-400" />
                              {project.companyName}
                            </span>
                          )}
                          {project.mobileNumber && (
                            <span className="inline-flex items-center gap-1">
                              <Phone className="w-3.5 h-3.5 text-slate-400" />
                              {project.mobileNumber}
                            </span>
                          )}
                          {project.location && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="w-3.5 h-3.5 text-slate-400" />
                              {project.location}
                            </span>
                          )}
                        </div>

                        {project.description && (
                          <p className="text-xs text-slate-500 mt-1.5 line-clamp-2">
                            {project.description}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Project Stats + Create Custom Product CTA */}
                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <div className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-right">
                        <div className="text-[10px] font-semibold text-slate-500 uppercase">
                          {totalCount} {totalCount === 1 ? 'Custom Product' : 'Custom Products'}
                        </div>
                        <div className="text-sm font-extrabold text-slate-900 font-mono">
                          ₹{projTotalValue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                        </div>
                      </div>

                      {canManageProjects && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openCreateProductModal(project);
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm transition-colors cursor-pointer"
                        >
                          <PackagePlus className="w-4 h-4" />
                          <span>Create Custom Product</span>
                        </button>
                      )}

                      {canManageProjects && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setBulkUploadProject(project);
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold shadow-sm transition-colors cursor-pointer"
                          title="Bulk Upload Products via Excel (.xlsx)"
                        >
                          <FileText className="w-4 h-4" />
                          <span>Bulk Upload</span>
                        </button>
                      )}

                      {canManageProjects && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingProject(project);
                            setIsProjectModalOpen(true);
                          }}
                          className="p-2 text-indigo-600 hover:bg-indigo-50 rounded-lg border border-slate-200 bg-white transition-colors cursor-pointer"
                          title="Edit Project"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                      )}

                      {canManageProjects && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setProjectToDelete(project);
                          }}
                          className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg border border-slate-200 bg-white transition-colors cursor-pointer"
                          title="Delete Project"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleProjectExpand(projId);
                        }}
                        className="p-2 text-slate-600 hover:bg-slate-100 rounded-lg border border-slate-200 bg-white transition-colors cursor-pointer"
                        title={isExpanded ? 'Hide Custom Products' : 'Show Custom Products'}
                      >
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Project Custom Products List */}
                  {isExpanded && (
                    <div className="p-5 bg-white">
                      {totalCount === 0 ? (
                        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center shrink-0">
                              <Package className="w-5 h-5" />
                            </div>
                            <div>
                              <p className="text-sm font-bold text-slate-800">
                                No custom products added to &ldquo;{project.projectName}&rdquo; yet
                              </p>
                              <p className="text-xs text-slate-500">
                                Click Create Custom Product to add tailored furniture items for this project.
                              </p>
                            </div>
                          </div>
                          {canManageProjects && (
                            <button
                              type="button"
                              onClick={() => openCreateProductModal(project)}
                              className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xs transition-colors cursor-pointer shrink-0"
                            >
                              <PackagePlus className="w-4 h-4" />
                              Create Custom Product
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                          {/* Full Catalog-Style Custom Products */}
                          {projFullProducts.map((prod) => {
                            const prodId = prod.docId || prod.id;
                            const displayName = prod.name || prod.productName || 'Untitled Product';
                            const displayCategory = prod.category || prod.details?.category || 'Customize';
                            const displayPrice = getFullProductPrice(prod);
                            const variantCount = (prod.variants || []).length;
                            const specs = (prod.specifications || prod.details?.specifications || []).filter(
                              (s) => s && (s.label?.trim() || s.value?.trim())
                            );
                            const rawDesc = (prod.description || prod.details?.description || prod.specification || '').trim();
                            const specsTextJoined = specs
                              .map((s) => `${s.label || 'Spec'}: ${s.value || ''}`.trim())
                              .join(' • ')
                              .toLowerCase();
                            const showDesc = Boolean(
                              rawDesc &&
                              rawDesc.toLowerCase() !== specsTextJoined &&
                              !specs.some(
                                (s) =>
                                  `${s.label}: ${s.value}`.trim().toLowerCase() === rawDesc.toLowerCase()
                              )
                            );

                            return (
                              <div
                                key={prodId}
                                onClick={() => handleOpenProductView(prod, project)}
                                className="rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-white hover:border-emerald-300 hover:shadow-md transition-all flex flex-col overflow-hidden cursor-pointer"
                              >
                                <ProjectProductThumb product={prod} />

                                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                                  <div className="space-y-2">
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0">
                                        <span className="inline-block px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 mb-1">
                                          {displayCategory}
                                        </span>
                                        <h5 className="font-bold text-slate-900 text-sm leading-snug">
                                          {displayName}
                                        </h5>
                                      </div>
                                      {variantCount > 0 && (
                                        <span className="px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200 text-[11px] font-bold shrink-0">
                                          {variantCount} {variantCount === 1 ? 'Variant' : 'Variants'}
                                        </span>
                                      )}
                                    </div>

                                    {specs.length > 0 && (
                                      <div className="space-y-1 text-xs text-slate-600">
                                        {specs.slice(0, 3).map((s, idx) => (
                                          <div key={idx} className="flex items-center justify-between gap-2 text-[11px]">
                                            <span className="text-slate-500 truncate">{s.label || 'Spec'}:</span>
                                            <span className="font-semibold text-slate-800 truncate">{s.value}</span>
                                          </div>
                                        ))}
                                      </div>
                                    )}

                                    {showDesc && (
                                      <p className="text-[11px] text-slate-500 leading-relaxed line-clamp-2 pt-1 border-t border-slate-200/70">
                                        {rawDesc}
                                      </p>
                                    )}
                                  </div>

                                  <div className="pt-2.5 border-t border-slate-200/80 flex items-center justify-between gap-2">
                                    <div className="font-mono">
                                      <div className="text-sm font-extrabold text-slate-900">
                                        {displayPrice > 0
                                          ? `₹${displayPrice.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
                                          : 'Custom Quote'}
                                      </div>
                                      {variantCount > 0 && displayPrice > 0 && (
                                        <div className="text-[10px] text-slate-500">Starting price</div>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleOpenProductView(prod, project);
                                        }}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer"
                                        title="View Product Details"
                                      >
                                        <Eye className="w-3.5 h-3.5" />
                                        View
                                      </button>
                                      {canManageProjects && (
                                        <>
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setEditingFullProduct(prod);
                                              setActiveProductModalProject(project);
                                            }}
                                            className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                                            title="Edit Custom Product"
                                          >
                                            <Edit3 className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setFullProductToDelete(prod);
                                            }}
                                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                            title="Delete Custom Product"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })}

                          {/* Legacy Custom Products (if any existed previously) */}
                          {projLegacyProducts.map((cp) => {
                            const cpId = cp.docId || cp.id;
                            const lineAmount =
                              (Number(cp.unitPrice) || 0) * (Number(cp.quantity) || 1);
                            return (
                              <div
                                key={cpId}
                                className="rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-white hover:border-emerald-200 hover:shadow-sm transition-all flex flex-col overflow-hidden"
                              >
                                {cp.imageData ? (
                                  <div className="h-44 bg-white border-b border-slate-100 flex items-center justify-center p-2 overflow-hidden">
                                    <img
                                      src={cp.imageData}
                                      alt={cp.productName}
                                      className="max-h-full max-w-full object-contain"
                                    />
                                  </div>
                                ) : (
                                  <div className="h-28 bg-slate-100/70 border-b border-slate-100 flex items-center justify-center text-slate-300">
                                    <ImageIcon className="w-8 h-8" />
                                  </div>
                                )}

                                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                                  <div className="space-y-2">
                                    <div className="flex items-start justify-between gap-2">
                                      <div>
                                        <span className="inline-block px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 mb-1">
                                          {cp.category}
                                        </span>
                                        <h5 className="font-bold text-slate-900 text-sm leading-snug">
                                          {cp.productName}
                                        </h5>
                                      </div>
                                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold font-mono shrink-0">
                                        Qty: {cp.quantity}
                                      </span>
                                    </div>

                                    <div className="space-y-1 text-xs text-slate-600">
                                      {cp.dimensions && (
                                        <div className="flex items-center gap-1.5">
                                          <Ruler className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                          <span>{cp.dimensions}</span>
                                        </div>
                                      )}
                                      {cp.materialFinish && (
                                        <div className="flex items-center gap-1.5">
                                          <Layers className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                          <span>{cp.materialFinish}</span>
                                        </div>
                                      )}
                                      {cp.color && (
                                        <div className="flex items-center gap-1.5">
                                          <Palette className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                          <span>{cp.color}</span>
                                        </div>
                                      )}
                                    </div>

                                    {cp.specifications && (
                                      <p className="text-[11px] text-slate-500 leading-relaxed line-clamp-3 pt-1 border-t border-slate-200/70">
                                        {cp.specifications}
                                      </p>
                                    )}
                                  </div>

                                  <div className="pt-2.5 border-t border-slate-200/80 flex items-center justify-between gap-2">
                                    <div className="font-mono">
                                      <div className="text-sm font-extrabold text-slate-900">
                                        ₹{lineAmount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                                      </div>
                                      <div className="text-[10px] text-slate-500">
                                        ₹{Number(cp.unitPrice || 0).toLocaleString('en-IN')} / unit
                                      </div>
                                    </div>

                                    {canManageProjects && (
                                      <div className="flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingLegacyProduct(cp);
                                            setLegacyEditProject(project);
                                          }}
                                          className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                                          title="Edit Custom Product"
                                        >
                                          <Edit3 className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setLegacyProductToDelete(cp)}
                                          className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                          title="Delete Custom Product"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Create / Edit Customized Project Modal */}
      <CreateCustomizedProjectModal
        isOpen={isProjectModalOpen}
        onClose={() => {
          setIsProjectModalOpen(false);
          setEditingProject(null);
        }}
        editingProject={editingProject}
        customizedQuotations={customizedQuotations}
        onCreated={(newProjId, newProjName) => {
          setRecentlyCreatedProject({ id: newProjId, name: newProjName });
        }}
      />

      {/* Full Product Detail Modal (used when viewing from Admin Portal) */}
      <CustomProductDetailModal
        product={previewProduct?.product || null}
        projectName={previewProduct?.project.projectName}
        onClose={() => setPreviewProduct(null)}
        canEdit={canManageProjects}
        onEdit={
          previewProduct
            ? () => {
                const { product, project } = previewProduct;
                setPreviewProduct(null);
                setEditingFullProduct(product);
                setActiveProductModalProject(project);
              }
            : undefined
        }
      />

      {/* Full Product Addition Window (NewProductModal) for Customized Project */}
      <NewProductModal
        isOpen={Boolean(activeProductModalProject)}
        onClose={() => {
          setActiveProductModalProject(null);
          setEditingFullProduct(null);
        }}
        onAddProduct={handleSaveProjectProduct}
        vendors={vendors}
        initialData={editingFullProduct}
        mode="catalog"
        defaultCategory="Customize"
        projectContextName={activeProductModalProject?.projectName}
      />

      {/* Bulk Product Upload Modal for Customized Project */}
      <BulkProductUploadModal
        isOpen={Boolean(bulkUploadProject)}
        onClose={() => setBulkUploadProject(null)}
        vendors={vendors}
        existingProducts={catalogProducts}
        defaultCategory="Customize"
        customizedProjectId={bulkUploadProject?.docId || bulkUploadProject?.id}
        projectContextName={bulkUploadProject?.projectName}
        onUploaded={() => {
          const pid = bulkUploadProject?.docId || bulkUploadProject?.id;
          if (pid) {
            setExpandedProjectIds((prev) => ({ ...prev, [pid]: true }));
          }
        }}
      />

      {/* Legacy Custom Product Modal (only when editing previously saved legacy entries) */}
      <CreateCustomProductModal
        isOpen={Boolean(legacyEditProject && editingLegacyProduct)}
        onClose={() => {
          setLegacyEditProject(null);
          setEditingLegacyProduct(null);
        }}
        project={legacyEditProject}
        editingProduct={editingLegacyProduct}
      />

      {/* Delete Project Confirmation Modal */}
      {projectToDelete && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-[95] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Delete Customized Project?</h3>
                <p className="text-xs text-slate-500">
                  Delete &ldquo;{projectToDelete.projectName}&rdquo; and all custom products inside it?
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setProjectToDelete(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteProject}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
              >
                Delete Project
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Full Custom Product Confirmation Modal */}
      {fullProductToDelete && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-[95] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Delete Custom Product?</h3>
                <p className="text-xs text-slate-500">
                  Remove &ldquo;{fullProductToDelete.name || fullProductToDelete.productName}&rdquo; from this project?
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setFullProductToDelete(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteFullProduct}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
              >
                Delete Product
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Legacy Custom Product Confirmation Modal */}
      {legacyProductToDelete && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-[95] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Delete Custom Product?</h3>
                <p className="text-xs text-slate-500">
                  Remove &ldquo;{legacyProductToDelete.productName}&rdquo; from this project?
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setLegacyProductToDelete(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteLegacyProduct}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
              >
                Delete Product
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
