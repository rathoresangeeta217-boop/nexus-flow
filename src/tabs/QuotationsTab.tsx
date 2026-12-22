import React, { useState, useEffect } from 'react';
import {
  Package,
  FileText,
  Download,
  Edit3,
  Trash2,
  Phone,
  Mail,
  Building,
  AlertTriangle,
  ShieldCheck,
  Sparkles,
  Layers,
  FileSpreadsheet,
  ReceiptText,
  ClipboardCheck,
  ShoppingCart,
  CheckCircle2,
  Loader2,
  X
} from 'lucide-react';
import { Badge } from '../components/Badge';
import { CreateQuotationModal } from '../components/CreateQuotationModal';
import {
  QuotationInvoiceModal,
  InvoiceDocumentMode
} from '../components/QuotationInvoiceModal';
import { QuotationChecklistModal } from '../components/QuotationChecklistModal';
import { subscribeToProducts, Product } from '../lib/products';
import { useAuth } from '../contexts/AuthContext';
import {
  subscribeToQuotations,
  SavedQuotation,
  QuotationStatus,
  isQuotationCustomized,
  resolveSignerInfo,
  updateQuotation,
  deleteQuotation
} from '../lib/quotations';
import {
  saveOrder,
  Order,
  OrderProduct,
  isSalesExecutiveUser,
  getCanonicalSalespersonName
} from '../lib/orders';
import { canAccessTab } from '../lib/users';
import { generateQuotationPDF, QuotationData } from '../lib/pdfHelper';

export function QuotationsTab({
  searchQuery = '',
  setActiveTab
}: {
  searchQuery?: string;
  setActiveTab?: (tab: any) => void;
}) {
  const { user, profile } = useAuth();
  const currentSigner = resolveSignerInfo(profile, user);
  const [quotations, setQuotations] = useState<SavedQuotation[]>([]);
  const [isCreateQuotationModalOpen, setIsCreateQuotationModalOpen] = useState(false);
  const [editingQuotation, setEditingQuotation] = useState<SavedQuotation | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [quotationToDelete, setQuotationToDelete] = useState<SavedQuotation | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [invoiceModalState, setInvoiceModalState] = useState<{
    quotation: SavedQuotation;
    mode: InvoiceDocumentMode;
  } | null>(null);
  const [checklistQuotation, setChecklistQuotation] = useState<SavedQuotation | null>(null);
  const [sendingOrderId, setSendingOrderId] = useState<string | null>(null);
  const [orderNotice, setOrderNotice] = useState<{
    type: 'success' | 'error';
    message: string;
    orderId?: string;
  } | null>(null);

  useEffect(() => {
    const unsub = subscribeToProducts(setProducts);
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeToQuotations(setQuotations);
    return () => unsubscribe();
  }, []);

  const filteredQuotations = quotations.filter((q) => {
    const sq = searchQuery.trim().toLowerCase();
    if (!sq) return true;
    return (
      (q.quotationNo || '').toLowerCase().includes(sq) ||
      (q.piNo || '').toLowerCase().includes(sq) ||
      (q.taxInvoiceNo || '').toLowerCase().includes(sq) ||
      (q.buyerName || '').toLowerCase().includes(sq) ||
      (q.companyName || '').toLowerCase().includes(sq) ||
      (q.mobileNumber || '').toLowerCase().includes(sq) ||
      (q.email || '').toLowerCase().includes(sq) ||
      (q.gstNumber || '').toLowerCase().includes(sq) ||
      (q.items || []).some(
        (it) =>
          (it.productName || '').toLowerCase().includes(sq) ||
          (it.category || '').toLowerCase().includes(sq)
      )
    );
  });

  const handleDownloadSavedPDF = async (q: SavedQuotation) => {
    setDownloadingId(q.id);
    try {
      const pdfData: QuotationData = {
        quotationNo: q.quotationNo,
        quotationDate: q.quotationDate
          ? new Date(q.quotationDate).toLocaleDateString('en-GB', {
              day: '2-digit',
              month: 'short',
              year: 'numeric'
            })
          : new Date().toLocaleDateString('en-GB'),
        validTillDate: q.validTillDate
          ? new Date(q.validTillDate).toLocaleDateString('en-GB', {
              day: '2-digit',
              month: 'short',
              year: 'numeric'
            })
          : '',
        customerName: q.buyerName,
        companyName: q.companyName || '',
        gstNumber: q.gstNumber || '',
        customerAddress: q.address || '',
        customerMobile: q.mobileNumber,
        customerEmail: q.email || '',
        signedByName: q.signedByName || currentSigner.name,
        signedByEmail: q.signedByEmail || currentSigner.email,
        signedAt: q.signedAt,
        items: (q.items || []).map((it) => {
          const matchedProduct = products.find(
            (p) => p.id === it.productId || p.docId === it.productId
          );
          const matchedVariant = matchedProduct?.variants?.find(
            (v) => v && v.id === it.variantId
          );
          return {
            product: matchedProduct || { name: it.productName, category: it.category },
            selectedVariant: matchedVariant,
            variantIds: it.variantIds,
            selectedOptionsSummary: (it.defaultSpecs || '').trim(),
            unitPrice: it.unitPrice,
            quantity: it.quantity,
            discountPct: it.discountPct || 0,
            amount: it.amount
          };
        }),
        subtotal: q.subtotal || 0,
        discountTotal: q.discountTotal || 0,
        gstRate: typeof q.gstRate === 'number' ? q.gstRate : 18,
        gstAmount: q.gstAmount || 0,
        grandTotal: q.grandTotal || 0,
        notes: q.notes,
        paymentTerms: q.paymentTerms
      };
      await generateQuotationPDF(pdfData);
    } catch (error) {
      console.error('Failed to regenerate quotation PDF:', error);
    } finally {
      setDownloadingId(null);
    }
  };

  const handleStatusChange = async (q: SavedQuotation, nextStatus: QuotationStatus) => {
    try {
      const updates: Partial<SavedQuotation> = { status: nextStatus };
      if (nextStatus === 'customized') {
        updates.isCustomized = true;
      }
      await updateQuotation(q.docId || q.id, updates);
    } catch (error) {
      console.error('Failed to update quotation status:', error);
    }
  };

  const handleToggleCustomized = async (q: SavedQuotation) => {
    const currentlyCustomized = isQuotationCustomized(q);
    const nextCustomized = !currentlyCustomized;
    try {
      const updates: Partial<SavedQuotation> = { isCustomized: nextCustomized };
      if (!nextCustomized && q.status === 'customized') {
        updates.status = 'sent';
      }
      await updateQuotation(q.docId || q.id, updates);
    } catch (error) {
      console.error('Failed to update customized flag:', error);
    }
  };

  const handleConfirmDelete = async () => {
    if (!quotationToDelete) return;
    try {
      await deleteQuotation(quotationToDelete.docId || quotationToDelete.id);
      setQuotationToDelete(null);
    } catch (error) {
      console.error('Failed to delete quotation:', error);
    }
  };

  const navigateToOrdersWithSearch = (orderId?: string) => {
    if (!canAccessTab(profile, 'Orders')) return;
    if (orderId && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('navigate', { detail: { tab: 'Orders', search: orderId } }));
      return;
    }
    setActiveTab?.('Orders');
  };

  const handleSendToOrder = async (q: SavedQuotation) => {
    if (sendingOrderId) return;

    // If already converted, jump directly to that order in the Orders tab
    if (q.convertedOrderId) {
      navigateToOrdersWithSearch(q.convertedOrderId);
      return;
    }

    setSendingOrderId(q.id);
    setOrderNotice(null);
    try {
      const now = new Date();
      const orderId = `ORD-${now.getFullYear()}-${Date.now().toString().slice(-4)}${String(
        Math.floor(Math.random() * 1000)
      ).padStart(3, '0')}`;

      const formattedTotal = `₹${Number(q.grandTotal || 0).toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      })}`;

      const orderProducts: OrderProduct[] = (q.items || []).map((it, idx) => {
        const matchedProduct = products.find(
          (p) => p.id === it.productId || p.docId === it.productId
        );
        const matchedVariant = matchedProduct?.variants?.find(
          (v) => v && (v.id === it.variantId || (it.variantIds || []).includes(v.id)) && v.size
        );
        const opt = it.optionalSpecs || {};
        const sizeFromSpec =
          opt.Size || opt.size || opt.Dimensions || opt.dimensions || '';
        return {
          id: it.id || `qitem-${idx + 1}`,
          name: it.productName || 'Product',
          quantity: Number(it.quantity) || 1,
          isDispatched: false,
          requiresInstallation: true,
          dispatchedQuantity: 0,
          scheduledQuantity: 0,
          size: sizeFromSpec || matchedVariant?.size || '',
          rate: `₹${Number(it.unitPrice || 0).toLocaleString('en-IN', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
          })}`,
          amount: `₹${Number(it.amount || 0).toLocaleString('en-IN', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
          })}`,
          description: [it.variantLabel, it.defaultSpecs, it.remarks].filter(Boolean).join(' • '),
          details: {
            category: it.category,
            productId: it.productId,
            variantId: it.variantId,
            variantIds: it.variantIds,
            hsnCode: it.hsnCode,
            discountPct: it.discountPct || 0,
            optionalSpecs: it.optionalSpecs
          }
        };
      });

      const totalItemsCount =
        orderProducts.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0) ||
        orderProducts.length;

      const assignedEmployee = isSalesExecutiveUser(profile, user)
        ? getCanonicalSalespersonName(profile, user) || profile?.displayName || currentSigner.name
        : q.signedByName || profile?.displayName || currentSigner.name;

      const bankMeta = q.invoiceMeta;
      const bankSummary = [
        bankMeta?.bankAccountName,
        bankMeta?.bankName,
        bankMeta?.bankAccountNo ? `A/C: ${bankMeta.bankAccountNo}` : '',
        bankMeta?.bankIfsc ? `IFSC: ${bankMeta.bankIfsc}` : '',
        bankMeta?.bankBranch
      ]
        .filter(Boolean)
        .join(', ');

      const newOrder: Order = {
        id: orderId,
        customer: (q.companyName || q.buyerName || 'Unknown Customer').trim(),
        amount: formattedTotal,
        date: now.toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric'
        }),
        status: 'New Order',
        items: totalItemsCount,
        project: q.quotationNo,
        employee: assignedEmployee,
        createdAt: now.toISOString(),
        details: {
          customerName: q.buyerName || '',
          companyName: q.companyName || '',
          mobileNumber: q.mobileNumber || '',
          email: q.email || '',
          address: q.address || '',
          gst: q.gstNumber || '',
          totalAmount: formattedTotal,
          employeeName: assignedEmployee,
          quotationFileName: `${q.quotationNo}.pdf`,
          bankDetails: bankSummary || undefined,
          placeOfSupply: q.invoiceMeta?.placeOfSupply || undefined,
          sourceQuotationId: q.docId || q.id,
          sourceQuotationNo: q.quotationNo,
          products: orderProducts
        }
      };

      const savedOrderDocId = await saveOrder(newOrder);

      await updateQuotation(q.docId || q.id, {
        status: 'converted',
        convertedOrderId: orderId,
        convertedOrderDocId: savedOrderDocId,
        convertedToOrderAt: now.toISOString()
      });

      setOrderNotice({
        type: 'success',
        message: `Quotation ${q.quotationNo} sent to Orders as ${orderId}.`,
        orderId
      });

      if (canAccessTab(profile, 'Orders')) {
        setActiveTab?.('Orders');
      }
    } catch (error: any) {
      console.error('Failed to send quotation to orders:', error);
      setOrderNotice({
        type: 'error',
        message: error?.message || 'Failed to create order from quotation. Please try again.'
      });
    } finally {
      setSendingOrderId(null);
    }
  };

  const totalQuotedValue = quotations.reduce((sum, q) => sum + (Number(q.grandTotal) || 0), 0);
  const approvedCount = quotations.filter(
    (q) => q.status === 'approved' || q.status === 'converted'
  ).length;
  const customizedCount = quotations.filter((q) => isQuotationCustomized(q)).length;

  return (
    <div className="space-y-6 fade-in">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h2 className="text-2xl font-bold text-slate-800">Quotations</h2>
          <p className="text-slate-500 mt-1">
            Create commercial quotations and mark customized ones for the Collection page
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setActiveTab?.('Showroom')}
            className="flex items-center gap-2 px-4 py-2 bg-purple-600 text-white rounded-lg text-sm font-semibold hover:bg-purple-700 transition-colors shadow-sm cursor-pointer"
          >
            <Layers className="w-4 h-4" />
            <span>Showroom</span>
          </button>
          <button
            onClick={() => {
              setEditingQuotation(null);
              setIsCreateQuotationModalOpen(true);
            }}
            className="flex items-center gap-2 px-4 py-2 bg-emerald-600 text-white rounded-lg text-sm font-semibold hover:bg-emerald-700 transition-colors shadow-sm cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            Create Quotation
          </button>
          <button
            onClick={() => setActiveTab?.('Storefront')}
            className="bg-indigo-600 text-white px-4 py-2 rounded-lg font-medium hover:bg-indigo-700 transition-colors flex items-center gap-2 cursor-pointer"
          >
            <Package className="w-4 h-4" />
            Products
          </button>
        </div>
      </div>

      {/* Send to Order Feedback Banner */}
      {orderNotice && (
        <div
          className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 text-sm font-medium ${
            orderNotice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {orderNotice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span className="truncate">{orderNotice.message}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {orderNotice.type === 'success' && orderNotice.orderId && canAccessTab(profile, 'Orders') && (
              <button
                type="button"
                onClick={() => navigateToOrdersWithSearch(orderNotice.orderId)}
                className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Open Orders
              </button>
            )}
            <button
              type="button"
              onClick={() => setOrderNotice(null)}
              className="p-1 rounded-md hover:bg-black/5 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Total Quotations
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{quotations.length}</div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Total Quoted Value
          </div>
          <div className="text-2xl font-bold text-indigo-600 mt-1 font-mono">
            ₹{totalQuotedValue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Approved / Converted
          </div>
          <div className="text-2xl font-bold text-emerald-600 mt-1">{approvedCount}</div>
        </div>
      </div>

      {/* Quotations Table */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-slate-500 bg-slate-50 uppercase border-b border-slate-200">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Quotation No & Date</th>
                <th className="px-5 py-3.5 font-semibold">Buyer Details</th>
                <th className="px-5 py-3.5 font-semibold">Products & Categories</th>
                <th className="px-5 py-3.5 font-semibold">Grand Total</th>
                <th className="px-5 py-3.5 font-semibold">Status</th>
                <th className="px-5 py-3.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredQuotations.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center text-slate-500">
                    {quotations.length === 0
                      ? 'No quotations created yet. Click "Create Quotation" to create your first quotation.'
                      : `No quotations found matching "${searchQuery}".`}
                  </td>
                </tr>
              ) : (
                filteredQuotations.map((q) => {
                  const uniqueCategories = Array.from(
                    new Set((q.items || []).map((i) => i.category).filter(Boolean))
                  );
                  return (
                    <tr key={q.id} className="hover:bg-slate-50/80 transition-colors align-top">
                      <td className="px-5 py-4 whitespace-nowrap">
                        <div className="font-bold text-indigo-600 font-mono">{q.quotationNo}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{q.quotationDate || 'N/A'}</div>
                        {q.validTillDate && (
                          <div className="text-[11px] text-slate-400">
                            Valid till {q.validTillDate}
                          </div>
                        )}
                        {q.signedByName && (
                          <div className="inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-700">
                            <ShieldCheck className="w-3 h-3 shrink-0" />
                            <span>E-Signed: {q.signedByName}</span>
                          </div>
                        )}
                        {(q.piNo || q.taxInvoiceNo || q.checklistGeneratedAt || q.convertedOrderId) && (
                          <div className="flex flex-col items-start gap-1 mt-1.5">
                            {q.convertedOrderId && (
                              <button
                                type="button"
                                onClick={() => navigateToOrdersWithSearch(q.convertedOrderId)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-violet-50 hover:bg-violet-100 border border-violet-200 text-[10px] font-mono font-semibold text-violet-800 cursor-pointer transition-colors"
                                title="View linked Order in Orders tab"
                              >
                                <ShoppingCart className="w-2.5 h-2.5 shrink-0" />
                                <span>Order: {q.convertedOrderId}</span>
                              </button>
                            )}
                            {q.piNo && (
                              <button
                                type="button"
                                onClick={() => setInvoiceModalState({ quotation: q, mode: 'pi' })}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 hover:bg-amber-100 border border-amber-200 text-[10px] font-mono font-semibold text-amber-800 cursor-pointer transition-colors"
                                title="Open Proforma Invoice (PI)"
                              >
                                <FileSpreadsheet className="w-2.5 h-2.5 shrink-0" />
                                <span>PI: {q.piNo}</span>
                              </button>
                            )}
                            {q.taxInvoiceNo && (
                              <button
                                type="button"
                                onClick={() =>
                                  setInvoiceModalState({ quotation: q, mode: 'tax_invoice' })
                                }
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[10px] font-mono font-semibold text-emerald-800 cursor-pointer transition-colors"
                                title="Open Tally GST Tax Invoice"
                              >
                                <ReceiptText className="w-2.5 h-2.5 shrink-0" />
                                <span>INV: {q.taxInvoiceNo}</span>
                              </button>
                            )}
                            {q.checklistGeneratedAt && (
                              <button
                                type="button"
                                onClick={() => setChecklistQuotation(q)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-[10px] font-semibold text-indigo-800 cursor-pointer transition-colors"
                                title="Open Saved Product Checklist"
                              >
                                <ClipboardCheck className="w-2.5 h-2.5 shrink-0" />
                                <span>Checklist Ready</span>
                              </button>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="px-5 py-4">
                        <div className="font-bold text-slate-900">{q.buyerName}</div>
                        {q.companyName && (
                          <div className="text-xs text-slate-600 flex items-center gap-1 mt-0.5">
                            <Building className="w-3 h-3 text-slate-400 shrink-0" />
                            <span>{q.companyName}</span>
                          </div>
                        )}
                        <div className="text-xs text-slate-600 flex items-center gap-1 mt-0.5">
                          <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                          <span>{q.mobileNumber}</span>
                        </div>
                        {q.email && (
                          <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                            <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                            <span>{q.email}</span>
                          </div>
                        )}
                        {q.gstNumber && (
                          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                            GST: {q.gstNumber}
                          </div>
                        )}
                      </td>

                      <td className="px-5 py-4">
                        <div className="flex flex-wrap gap-1 mb-1">
                          {uniqueCategories.map((cat) => (
                            <span
                              key={cat}
                              className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200"
                            >
                              {cat}
                            </span>
                          ))}
                        </div>
                        <div className="text-xs text-slate-700 font-medium">
                          {(q.items || []).length} {(q.items || []).length === 1 ? 'item' : 'items'}
                        </div>
                        <div className="text-[11px] text-slate-500 line-clamp-2 max-w-xs">
                          {(q.items || [])
                            .map((i) => `${i.productName} (×${i.quantity})`)
                            .join(', ')}
                        </div>
                      </td>

                      <td className="px-5 py-4 whitespace-nowrap">
                        <div className="font-bold text-slate-900 font-mono">
                          ₹
                          {Number(q.grandTotal || 0).toLocaleString('en-IN', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2
                          })}
                        </div>
                        <div className="text-[11px] text-slate-500">Incl. {q.gstRate ?? 18}% GST</div>
                      </td>

                      <td className="px-5 py-4 whitespace-nowrap">
                        <div className="flex flex-col gap-1.5 items-start">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Badge
                              variant={
                                q.status === 'approved' || q.status === 'converted'
                                  ? 'success'
                                  : q.status === 'customized'
                                  ? 'purple'
                                  : q.status === 'sent'
                                  ? 'info'
                                  : 'warning'
                              }
                            >
                              {q.status === 'approved'
                                ? 'Approved'
                                : q.status === 'converted'
                                ? 'Converted'
                                : q.status === 'customized'
                                ? 'Customized'
                                : q.status === 'sent'
                                ? 'Sent'
                                : 'Draft'}
                            </Badge>
                          </div>
                          <select
                            value={q.status}
                            onChange={(e) =>
                              handleStatusChange(q, e.target.value as QuotationStatus)
                            }
                            className="text-[11px] bg-white border border-slate-200 rounded-md px-1.5 py-0.5 text-slate-600 cursor-pointer"
                          >
                            <option value="draft">Draft</option>
                            <option value="sent">Sent</option>
                            <option value="customized">Customized</option>
                            <option value="approved">Approved</option>
                            <option value="converted">Converted</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => handleToggleCustomized(q)}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors cursor-pointer ${
                              isQuotationCustomized(q)
                                ? 'bg-purple-50 text-purple-700 border-purple-300 hover:bg-purple-100'
                                : 'bg-white text-slate-500 border-slate-200 hover:border-purple-300 hover:text-purple-700'
                            }`}
                            title={
                              isQuotationCustomized(q)
                                ? 'Shown on Collection page — click to remove'
                                : 'Click to mark as Customized and show on Collection page'
                            }
                          >
                            <Sparkles className="w-3 h-3 shrink-0" />
                            <span>{isQuotationCustomized(q) ? 'Customized ✓' : 'Select Customized'}</span>
                          </button>
                        </div>
                      </td>

                      <td className="px-5 py-4 text-right whitespace-nowrap">
                        <div className="inline-flex flex-col items-end gap-1.5">
                          <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                            <button
                              type="button"
                              onClick={() => handleSendToOrder(q)}
                              disabled={sendingOrderId === q.id}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg transition-colors cursor-pointer disabled:opacity-60 ${
                                q.convertedOrderId
                                  ? 'text-violet-800 bg-violet-50 hover:bg-violet-100 border border-violet-200'
                                  : 'text-white bg-indigo-600 hover:bg-indigo-700 shadow-xs'
                              }`}
                              title={
                                q.convertedOrderId
                                  ? `Already sent as ${q.convertedOrderId} — click to view in Orders`
                                  : 'Convert this quotation into a new order in the Orders tab'
                              }
                            >
                              {sendingOrderId === q.id ? (
                                <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                              ) : q.convertedOrderId ? (
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              ) : (
                                <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span>
                                {sendingOrderId === q.id
                                  ? 'Sending...'
                                  : q.convertedOrderId
                                  ? 'View Order'
                                  : 'Send to Order'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setChecklistQuotation(q)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg transition-colors cursor-pointer"
                              title="Create & Download A4 Portrait Product Checklist PDF"
                            >
                              <ClipboardCheck className="w-3.5 h-3.5 shrink-0" />
                              <span>Checklist</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setInvoiceModalState({ quotation: q, mode: 'pi' })}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors cursor-pointer"
                              title="Generate Professional Proforma Invoice (PI) PDF"
                            >
                              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                              <span>PI</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setInvoiceModalState({ quotation: q, mode: 'tax_invoice' })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors cursor-pointer"
                              title="Generate Tally Format GST Tax Invoice PDF"
                            >
                              <ReceiptText className="w-3.5 h-3.5 shrink-0" />
                              <span>Tax Invoice</span>
                            </button>
                          </div>
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDownloadSavedPDF(q)}
                              disabled={downloadingId === q.id}
                              className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                              title="Download A4 Commercial Quotation PDF"
                            >
                              <Download className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingQuotation(q);
                                setIsCreateQuotationModalOpen(true);
                              }}
                              className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                              title="Edit Quotation"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setQuotationToDelete(q)}
                              className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                              title="Delete Quotation"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Quotation Modal */}
      <CreateQuotationModal
        isOpen={isCreateQuotationModalOpen}
        onClose={() => {
          setIsCreateQuotationModalOpen(false);
          setEditingQuotation(null);
        }}
        allProducts={products}
        editingQuotation={editingQuotation}
      />

      {/* Proforma Invoice (PI) & Tally Tax Invoice Modal */}
      <QuotationInvoiceModal
        quotation={invoiceModalState?.quotation || null}
        initialMode={invoiceModalState?.mode || 'pi'}
        onClose={() => setInvoiceModalState(null)}
        signerName={currentSigner.name}
        signerEmail={currentSigner.email}
      />

      {/* Product Production Checklist Modal (A4 Portrait, 1 Product per Page) */}
      <QuotationChecklistModal
        quotation={checklistQuotation}
        products={products}
        onClose={() => setChecklistQuotation(null)}
        signerName={currentSigner.name}
      />

      {/* Delete Confirmation Modal */}
      {quotationToDelete && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-[90] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Delete Quotation?</h3>
                <p className="text-xs text-slate-500">
                  Remove {quotationToDelete.quotationNo} for {quotationToDelete.buyerName}?
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setQuotationToDelete(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
              >
                Delete Quotation
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
