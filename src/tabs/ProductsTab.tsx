import React, { useState, useEffect } from 'react';
import { Package, Plus, Edit, Eye, FileSpreadsheet, Trash2, Loader2 } from 'lucide-react';
import { subscribeToProducts, isReadyToShipProduct, saveProduct, updateProductData, deleteProduct, Product, parsePriceNumber, resolveVariantPriceMode } from '../lib/products';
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
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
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

  const readyToShipCount = products.filter(p => Boolean(p.docId) && isReadyToShipProduct(p)).length;

  const filteredProducts = products.filter(p => {
    const pName = (p.name || (p as any).productName || '').toLowerCase();
    const pCat = (p.category || p.details?.category || '').toLowerCase();
    const q = (searchQuery || '').toLowerCase();
    const matchesQuery = pName.includes(q) || pCat.includes(q);
    if (!matchesQuery) return false;
    if (categoryFilter === 'Ready to Ship') {
      return pCat.replace(/[^a-z0-9]/g, '') === 'readytoship';
    }
    return true;
  });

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
          onClick={() => setCategoryFilter('All')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
            categoryFilter === 'All'
              ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
          }`}
        >
          All Products ({products.length})
        </button>
        <button
          type="button"
          onClick={() => setCategoryFilter('Ready to Ship')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
            categoryFilter === 'Ready to Ship'
              ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
              : 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50'
          }`}
        >
          Ready to Ship ({readyToShipCount})
        </button>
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
                                    {v.colorCode && <span className="w-2 h-2 rounded-full border border-slate-300" style={{ backgroundColor: v.colorCode }} />}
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
                      return (
                        <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold ${
                          isReady
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-slate-100 text-slate-800'
                        }`}>
                          {catLabel}
                        </span>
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
