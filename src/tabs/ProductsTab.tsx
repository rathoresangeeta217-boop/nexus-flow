import React, { useState, useEffect } from 'react';
import { Package, Plus, Edit, Eye, FileSpreadsheet, Trash2, Loader2, Star } from 'lucide-react';
import {
  subscribeToProducts,
  isReadyToShipProduct,
  saveProduct,
  updateProductData,
  deleteProduct,
  Product,
  parsePriceNumber,
  resolveVariantPriceMode,
  TableFilterType,
  resolveProductTableType,
  matchesTableTypeFilter,
  TableStyleOption,
  TABLE_STYLE_OPTIONS,
  resolveProductTableStyles,
  matchesTableStyleFilter,
  toggleExclusiveTableStyle,
  isColorComboVariant,
  getVariantSwatchStyle,
  sortBestSellersFirst
} from '../lib/products';
import { subscribeToVendors, Vendor } from '../lib/vendors';
import { NewProductModal } from '../components/NewProductModal';
import { ProductDetailModal } from '../components/ProductDetailModal';
import { BulkProductUploadModal } from '../components/BulkProductUploadModal';
import { useAuth } from '../contexts/AuthContext';
import { isAdminOrSuperAdmin } from '../lib/orders';

export function ProductsTab({ searchQuery = '' }: { searchQuery?: string }) {
  const { user, profile } = useAuth();
  const canDeleteProducts = isAdminOrSuperAdmin(profile, user);
  const [products, setProducts] = useState<Product[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isBulkUploadOpen, setIsBulkUploadOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<'All' | 'Ready to Ship'>('All');
  const [bestSellerOnly, setBestSellerOnly] = useState(false);
  const [tableTypeFilter, setTableTypeFilter] = useState<'All' | 'MD Table' | 'Manager Table'>('All');
  const [tableStyleFilter, setTableStyleFilter] = useState<'All' | TableStyleOption>('All');
  const [updatingProductId, setUpdatingProductId] = useState<string | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [selectedProductForDetail, setSelectedProductForDetail] = useState<Product | null>(null);
  const [productPendingDelete, setProductPendingDelete] = useState<Product | null>(null);
  const [isDeletingProduct, setIsDeletingProduct] = useState(false);

  useEffect(() => {
    const unsubProducts = subscribeToProducts(setProducts);
    const unsubVendors = subscribeToVendors(setVendors);
    return () => {
      unsubProducts();
      unsubVendors();
    };
  }, []);

  const handleAddProduct = async (productData: any) => {
    try {
      const normalizedData = {
        ...productData,
        name: productData.name || productData.productName || 'Untitled Product',
        productName: productData.name || productData.productName || 'Untitled Product'
      };
      if (selectedProduct && selectedProduct.docId) {
        await updateProductData(selectedProduct.docId, normalizedData);
      } else {
        await saveProduct(normalizedData);
      }
      setIsModalOpen(false);
      setSelectedProduct(null);
    } catch (error) {
      console.error("Error saving product:", error);
      throw error;
    }
  };

  const handleConfirmDeleteProduct = async () => {
    if (!productPendingDelete?.docId) return;
    setIsDeletingProduct(true);
    try {
      await deleteProduct(productPendingDelete.docId, productPendingDelete.variants);
      setProductPendingDelete(null);
    } catch (error) {
      console.error("Error deleting product:", error);
    } finally {
      setIsDeletingProduct(false);
    }
  };

  const handleToggleBestSeller = async (product: Product) => {
    const docId = product.docId || product.id;
    if (!docId) return;
    const nextVal = !product.isBestSeller;
    setUpdatingProductId(docId);
    try {
      await updateProductData(docId, {
        isBestSeller: nextVal,
        details: { ...(product.details || {}), isBestSeller: nextVal }
      });
      setSelectedProductForDetail(prev =>
        prev && (prev.docId || prev.id) === docId ? { ...prev, isBestSeller: nextVal } : prev
      );
    } catch (error) {
      console.error("Error updating Best Seller status:", error);
    } finally {
      setUpdatingProductId(null);
    }
  };

  const handleChangeTableType = async (product: Product, nextType: TableFilterType) => {
    const docId = product.docId || product.id;
    if (!docId) return;
    setUpdatingProductId(docId);
    try {
      await updateProductData(docId, {
        tableType: nextType,
        details: { ...(product.details || {}), tableType: nextType }
      });
      setSelectedProductForDetail(prev =>
        prev && (prev.docId || prev.id) === docId ? { ...prev, tableType: nextType } : prev
      );
    } catch (error) {
      console.error("Error updating Table Type:", error);
    } finally {
      setUpdatingProductId(null);
    }
  };

  const handleToggleTableStyle = async (product: Product, styleOption: TableStyleOption) => {
    const docId = product.docId || product.id;
    if (!docId) return;
    const existing = resolveProductTableStyles(product);
    const nextStyles = toggleExclusiveTableStyle(existing, styleOption);
    setUpdatingProductId(docId);
    try {
      await updateProductData(docId, {
        tableStyles: nextStyles,
        details: { ...(product.details || {}), tableStyles: nextStyles }
      });
      setSelectedProductForDetail(prev =>
        prev && (prev.docId || prev.id) === docId ? { ...prev, tableStyles: nextStyles } : prev
      );
    } catch (error) {
      console.error("Error updating Table Styles:", error);
    } finally {
      setUpdatingProductId(null);
    }
  };

  const readyToShipCount = products.filter(p => Boolean(p.docId) && isReadyToShipProduct(p)).length;
  const bestSellerCount = products.filter(p => Boolean(p.isBestSeller)).length;
  const mdTableCount = products.filter(p => matchesTableTypeFilter(p, 'MD Table')).length;
  const managerTableCount = products.filter(p => matchesTableTypeFilter(p, 'Manager Table')).length;
  const lShapeCount = products.filter(p => matchesTableStyleFilter(p, 'L-Shape')).length;
  const simpleStyleCount = products.filter(p => matchesTableStyleFilter(p, 'Simple')).length;
  const metalBaseCount = products.filter(p => matchesTableStyleFilter(p, 'Metal Base')).length;

  const filteredProducts = sortBestSellersFirst(products.filter(p => {
    const pName = (p.name || (p as any).productName || '').toLowerCase();
    const pCat = (p.category || p.details?.category || '').toLowerCase();
    const pTableType = resolveProductTableType(p).toLowerCase();
    const pStyleText = resolveProductTableStyles(p).join(' ').toLowerCase();
    const q = (searchQuery || '').toLowerCase();
    const matchesQuery = pName.includes(q) || pCat.includes(q) || pTableType.includes(q) || pStyleText.includes(q);
    if (!matchesQuery) return false;
    if (categoryFilter === 'Ready to Ship' && pCat.replace(/[^a-z0-9]/g, '') !== 'readytoship') {
      return false;
    }
    if (bestSellerOnly && !p.isBestSeller) {
      return false;
    }
    if (tableTypeFilter !== 'All' && !matchesTableTypeFilter(p, tableTypeFilter)) {
      return false;
    }
    if (tableStyleFilter !== 'All' && !matchesTableStyleFilter(p, tableStyleFilter)) {
      return false;
    }
    return true;
  }));

  return (
    <div className="h-full flex flex-col space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-xl font-bold text-slate-800 tracking-tight">Products Catalog</h2>
          <p className="text-sm text-slate-500 font-medium mt-1">Manage all products and catalog items</p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            onClick={() => setIsBulkUploadOpen(true)}
            className="px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-semibold hover:bg-emerald-700 transition-colors shadow-sm flex items-center cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 mr-2" />
            Bulk Upload (Excel)
          </button>
          <button 
            onClick={() => { setSelectedProduct(null); setIsModalOpen(true); }}
            className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-semibold hover:bg-indigo-700 transition-colors shadow-sm flex items-center cursor-pointer"
          >
            <Plus className="w-4 h-4 mr-2" />
            Add Product
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => {
            setCategoryFilter('All');
            setBestSellerOnly(false);
            setTableTypeFilter('All');
            setTableStyleFilter('All');
          }}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
            categoryFilter === 'All' && !bestSellerOnly && tableTypeFilter === 'All' && tableStyleFilter === 'All'
              ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
          }`}
        >
          All Products ({products.length})
        </button>
        <button
          type="button"
          onClick={() => setCategoryFilter(prev => prev === 'Ready to Ship' ? 'All' : 'Ready to Ship')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
            categoryFilter === 'Ready to Ship'
              ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
              : 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50'
          }`}
        >
          Ready to Ship ({readyToShipCount})
        </button>
        <button
          type="button"
          onClick={() => setBestSellerOnly(prev => !prev)}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
            bestSellerOnly
              ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
              : 'bg-white text-amber-700 border-amber-200 hover:bg-amber-50'
          }`}
        >
          <Star className={`w-3.5 h-3.5 ${bestSellerOnly ? 'fill-white text-white' : 'fill-amber-400 text-amber-500'}`} />
          Best Seller ({bestSellerCount})
        </button>

        <div className="h-5 w-px bg-slate-200 mx-1 hidden sm:block" />

        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Table Type:</span>
          <select
            value={tableTypeFilter}
            onChange={(e) => setTableTypeFilter(e.target.value as 'All' | 'MD Table' | 'Manager Table')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
              tableTypeFilter !== 'All'
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
            aria-label="Filter by Table Type"
          >
            <option value="All" className="bg-white text-slate-800">All Tables</option>
            <option value="MD Table" className="bg-white text-slate-800">MD Table ({mdTableCount})</option>
            <option value="Manager Table" className="bg-white text-slate-800">Manager Table ({managerTableCount})</option>
          </select>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Style:</span>
          <select
            value={tableStyleFilter}
            onChange={(e) => setTableStyleFilter(e.target.value as 'All' | TableStyleOption)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500 ${
              tableStyleFilter !== 'All'
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
            aria-label="Filter by Style"
          >
            <option value="All" className="bg-white text-slate-800">All Styles</option>
            <option value="L-Shape" className="bg-white text-slate-800">L-Shape ({lShapeCount})</option>
            <option value="Simple" className="bg-white text-slate-800">Simple ({simpleStyleCount})</option>
            <option value="Metal Base" className="bg-white text-slate-800">Metal Base ({metalBaseCount})</option>
          </select>
        </div>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden flex-1">
        <div className="overflow-x-auto h-full">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className="px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Product Name</th>
                <th className="px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Category</th>
                <th className="px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Price</th>
                <th className="px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider">Vendor</th>
                <th className="px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredProducts.map(product => (
                <tr key={product.docId || product.id} className="hover:bg-slate-50 transition-colors">
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div 
                      onClick={() => setSelectedProductForDetail(product)}
                      className="flex items-center cursor-pointer group"
                    >
                      <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center mr-3 overflow-hidden shrink-0 group-hover:ring-2 group-hover:ring-indigo-500/30 transition-all">
                         {(product.productImageData || product.details?.productImageData || product.images?.[0] || product.thumbnailData) ? (
                           <img src={product.productImageData || product.details?.productImageData || product.images?.[0] || product.thumbnailData} alt={product.name} className="w-full h-full object-cover" />
                         ) : (
                           <Package className="w-5 h-5 text-slate-400" />
                         )}
                      </div>
                      <div className="flex flex-col max-w-md">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-slate-800 text-sm group-hover:text-indigo-600 transition-colors">{product.name || (product as any).productName || 'Untitled'}</span>
                          {product.isBestSeller && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                              <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-600" />
                              Best Seller
                            </span>
                          )}
                          {resolveProductTableType(product) && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200">
                              {resolveProductTableType(product)}
                            </span>
                          )}
                          {resolveProductTableStyles(product).map((st) => (
                            <span key={st} className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                              {st}
                            </span>
                          ))}
                          {product.variants && product.variants.length > 0 && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                              {product.variants.length} variants
                            </span>
                          )}
                          {product.images && product.images.length > 1 && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                              📷 {product.images.length} photos
                            </span>
                          )}
                          {product.images && product.images.length >= 4 && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              📐 {product.images.length} Angles
                            </span>
                          )}
                        </div>

                        {/* Structured Specs or Typed Product Description */}
                        {(() => {
                          const specs = product.specifications || product.details?.specifications || [];
                          if (specs.length > 0) {
                            const specLine = specs
                              .filter(s => s.label && s.value)
                              .map(s => `${s.label}: ${s.value}`)
                              .join(' · ');
                            if (specLine) {
                              return (
                                <p className="text-xs text-slate-500 line-clamp-1 mt-0.5" title={specLine}>
                                  {specLine}
                                </p>
                              );
                            }
                          }
                          const typedDesc = product.description || product.details?.details || product.details?.description;
                          if (typedDesc) {
                            return (
                              <p className="text-xs text-slate-500 line-clamp-1 mt-0.5" title={typedDesc}>
                                {typedDesc}
                              </p>
                            );
                          }
                          return null;
                        })()}

                        {/* Color & Variant Options with Individual Prices */}
                        {product.variants && product.variants.length > 0 && (() => {
                          const baseNum = product.salesRate || parsePriceNumber(product.price || product.details?.perUnitPrice || product.details?.totalUnitPrice) || 0;
                          return (
                            <div className="text-xs text-slate-400 mt-1 flex items-center gap-1.5 flex-wrap">
                              {product.variants.slice(0, 4).map((v, vi) => {
                                const vPrice = parsePriceNumber(v.price);
                                const vMode = resolveVariantPriceMode(v, baseNum);
                                return (
                                  <span key={vi} className="inline-flex items-center gap-1 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200 text-[10px] font-medium text-slate-700">
                                    {(v.colorCode || isColorComboVariant(v)) && (
                                      <span className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0" style={getVariantSwatchStyle(v)} />
                                    )}
                                    <span>{v.color || v.size || v.name}</span>
                                    {vPrice > 0 && (
                                      <span className="text-indigo-600 font-bold">
                                        {vMode === 'addon' ? '+₹' : '₹'}{vPrice.toLocaleString()}
                                      </span>
                                    )}
                                  </span>
                                );
                              })}
                              {product.variants.length > 4 && <span className="text-[10px] font-semibold text-slate-400">+{product.variants.length - 4} more</span>}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-600">
                    {(() => {
                      const catLabel = product.category || product.details?.category || '-';
                      const isReady = catLabel.toLowerCase().replace(/[^a-z0-9]/g, '') === 'readytoship';
                      const currentTableType = resolveProductTableType(product);
                      const rowId = product.docId || product.id;
                      const isRowUpdating = updatingProductId === rowId;
                      return (
                        <div className="flex flex-col items-start gap-1.5">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold ${
                            isReady
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-800'
                          }`}>
                            {catLabel}
                          </span>
                          {product.docId && (
                            <select
                              value={currentTableType}
                              disabled={isRowUpdating}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => handleChangeTableType(product, e.target.value as TableFilterType)}
                              title="Select MD Table or Manager Table"
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded border cursor-pointer focus:outline-none focus:ring-1 focus:ring-indigo-500 ${
                                currentTableType
                                  ? 'bg-sky-50 text-sky-800 border-sky-200'
                                  : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300'
                              }`}
                            >
                              <option value="">Table Type: None</option>
                              <option value="MD Table">MD Table</option>
                              <option value="Manager Table">Manager Table</option>
                            </select>
                          )}
                          {product.docId && (
                            <div className="flex items-center gap-1 flex-wrap" onClick={(e) => e.stopPropagation()}>
                              {TABLE_STYLE_OPTIONS.map((styleOpt) => {
                                const isChecked = resolveProductTableStyles(product).includes(styleOpt);
                                return (
                                  <button
                                    key={styleOpt}
                                    type="button"
                                    disabled={isRowUpdating}
                                    onClick={() => handleToggleTableStyle(product, styleOpt)}
                                    title={`Toggle ${styleOpt} style filter`}
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                                      isChecked
                                        ? 'bg-indigo-600 text-white border-indigo-600'
                                        : 'bg-white text-slate-500 border-slate-200 hover:border-indigo-300 hover:text-indigo-700'
                                    }`}
                                  >
                                    {styleOpt}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-600 font-semibold">
                    {(() => {
                      const baseNum = product.salesRate || parsePriceNumber(product.price || product.details?.perUnitPrice || product.details?.totalUnitPrice) || 0;
                      const totalPrices = (product.variants || [])
                        .filter(v => resolveVariantPriceMode(v, baseNum) === 'total')
                        .map(v => parsePriceNumber(v.price))
                        .filter(p => p > 0);
                      if (totalPrices.length > 0) {
                        return (
                          <div>
                            <span className="text-xs text-slate-400 font-normal">From </span>
                            ₹{Math.min(...totalPrices).toLocaleString()}
                          </div>
                        );
                      }
                      return baseNum > 0 ? `₹${baseNum.toLocaleString()}` : (product.price || '-');
                    })()}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-600">
                    {product.vendorName || '-'}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {product.docId && (
                        <button
                          type="button"
                          disabled={updatingProductId === (product.docId || product.id)}
                          onClick={() => handleToggleBestSeller(product)}
                          title={product.isBestSeller ? 'Remove Best Seller mark' : 'Mark as Best Seller'}
                          className={`px-2 py-1 rounded-md text-[11px] font-bold border transition-colors cursor-pointer inline-flex items-center gap-1 ${
                            product.isBestSeller
                              ? 'bg-amber-500 text-white border-amber-600 hover:bg-amber-600'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-amber-50 hover:text-amber-700 hover:border-amber-200'
                          }`}
                        >
                          <Star className={`w-3.5 h-3.5 ${product.isBestSeller ? 'fill-white text-white' : 'text-amber-500'}`} />
                          <span>{product.isBestSeller ? 'Best Seller' : 'Mark Best'}</span>
                        </button>
                      )}
                      <button 
                        type="button"
                        onClick={() => setSelectedProductForDetail(product)}
                        title="View Product Page & Description"
                        className="text-slate-500 hover:text-indigo-600 p-1.5 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      <button 
                        type="button"
                        onClick={() => { setSelectedProduct(product); setIsModalOpen(true); }}
                        title="Edit Product"
                        className="text-indigo-600 hover:text-indigo-900 p-1.5 rounded-md hover:bg-indigo-50 transition-colors cursor-pointer"
                      >
                        <Edit className="w-4 h-4" />
                      </button>
                      {canDeleteProducts && product.docId && (
                        <button
                          type="button"
                          onClick={() => setProductPendingDelete(product)}
                          title="Delete Product"
                          className="text-rose-600 hover:text-rose-800 p-1.5 rounded-md hover:bg-rose-50 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </td>

                </tr>
              ))}
              {filteredProducts.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center text-slate-500">
                    No products found
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <NewProductModal 
        mode="catalog"
        isOpen={isModalOpen}
        onClose={() => { setIsModalOpen(false); setSelectedProduct(null); }}
        vendors={vendors}
        onAddProduct={handleAddProduct}
        initialData={selectedProduct}
      />

      <BulkProductUploadModal
        isOpen={isBulkUploadOpen}
        onClose={() => setIsBulkUploadOpen(false)}
        vendors={vendors}
        existingProducts={products}
      />

      <ProductDetailModal 
        isOpen={!!selectedProductForDetail}
        onClose={() => setSelectedProductForDetail(null)}
        product={selectedProductForDetail}
        vendor={selectedProductForDetail?.vendorId ? vendors.find(v => v.id === selectedProductForDetail.vendorId) || null : null}
        onToggleBestSeller={handleToggleBestSeller}
        onChangeTableType={handleChangeTableType}
        onToggleTableStyle={handleToggleTableStyle}
      />

      {productPendingDelete && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Delete Product?</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Are you sure you want to permanently delete <strong>{productPendingDelete.name || (productPendingDelete as any).productName || 'this product'}</strong> from the catalog?
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isDeletingProduct}
                onClick={() => setProductPendingDelete(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingProduct}
                onClick={handleConfirmDeleteProduct}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60 flex items-center gap-1.5"
              >
                {isDeletingProduct ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                <span>{isDeletingProduct ? 'Deleting...' : 'Yes, Delete Product'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
