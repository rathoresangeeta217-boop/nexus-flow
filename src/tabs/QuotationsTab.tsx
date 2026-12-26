import React, { useState, useEffect, useMemo } from 'react';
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
  X,
  Copy,
  Users,
  ChevronDown,
  ChevronRight,
  Plus,
  History,
  ArrowLeft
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
  deleteQuotation,
  QuotationRevisionSnapshot,
  QuotationClientPrefill,
  ClientQuotationGroup,
  getQuotationRevisionNo,
  snapshotQuotation,
  formatQuotationDisplayDate,
  groupQuotationsByClient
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
  const [duplicatingQuotation, setDuplicatingQuotation] = useState<SavedQuotation | null>(null);
  const [prefillClient, setPrefillClient] = useState<QuotationClientPrefill | null>(null);
  const [viewMode, setViewMode] = useState<'clients' | 'all' | 'revised'>('clients');
  const [focusedClientKey, setFocusedClientKey] = useState<string | null>(null);
  const [collapsedClientKeys, setCollapsedClientKeys] = useState<Record<string, boolean>>({});
  const [products, setProducts] = useState<Product[]>([]);
  const [quotationToDelete, setQuotationToDelete] = useState<SavedQuotation | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [expandedRevisionsIds, setExpandedRevisionsIds] = useState<Record<string, boolean>>({});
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

  const allClientGroups = useMemo(() => groupQuotationsByClient(quotations), [quotations]);

  const quotationToClientGroup = useMemo(() => {
    const map = new Map<string, ClientQuotationGroup>();
    allClientGroups.forEach((group) => {
      group.quotations.forEach((q) => map.set(q.id, group));
    });
    return map;
  }, [allClientGroups]);

  const matchesSearch = (q: SavedQuotation, sq: string) => {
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
  };

  const filteredQuotations = useMemo(() => {
    const sq = searchQuery.trim().toLowerCase();
    return quotations.filter((q) => matchesSearch(q, sq));
  }, [quotations, searchQuery]);

  const revisedQuotations = useMemo(
    () => filteredQuotations.filter((q) => getQuotationRevisionNo(q) > 1),
    [filteredQuotations]
  );

  const visibleClientGroups = useMemo(() => {
    const sq = searchQuery.trim().toLowerCase();
    let groups = allClientGroups;
    if (focusedClientKey) {
      groups = groups.filter((g) => g.groupKey === focusedClientKey);
    }
    if (!sq) return groups;
    return groups.filter(
      (g) =>
        g.displayName.toLowerCase().includes(sq) ||
        (g.companyName || '').toLowerCase().includes(sq) ||
        g.mobiles.some((m) => m.toLowerCase().includes(sq)) ||
        (g.email || '').toLowerCase().includes(sq) ||
        (g.gstNumber || '').toLowerCase().includes(sq) ||
        g.quotations.some((q) => matchesSearch(q, sq))
    );
  }, [allClientGroups, focusedClientKey, searchQuery]);

  const focusedClientGroup = useMemo(
    () => (focusedClientKey ? allClientGroups.find((g) => g.groupKey === focusedClientKey) || null : null),
    [allClientGroups, focusedClientKey]
  );

  const openNewQuotationModal = (clientPrefill?: QuotationClientPrefill | null) => {
    setEditingQuotation(null);
    setDuplicatingQuotation(null);
    setPrefillClient(clientPrefill || null);
    setIsCreateQuotationModalOpen(true);
  };

  const openEditQuotationModal = (q: SavedQuotation) => {
    setDuplicatingQuotation(null);
    setPrefillClient(null);
    setEditingQuotation(q);
    setIsCreateQuotationModalOpen(true);
  };

  const openDuplicateQuotationModal = (q: SavedQuotation) => {
    setEditingQuotation(null);
    setPrefillClient(null);
    setDuplicatingQuotation(q);
    setIsCreateQuotationModalOpen(true);
  };

  const openClientFocus = (groupKey: string) => {
    setFocusedClientKey(groupKey);
    setViewMode('clients');
    setCollapsedClientKeys((prev) => ({ ...prev, [groupKey]: false }));
  };

  const toggleClientCollapsed = (groupKey: string) => {
    setCollapsedClientKeys((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }));
  };

  const allVisibleCollapsed =
    visibleClientGroups.length > 0 &&
    visibleClientGroups.every((g) => Boolean(collapsedClientKeys[g.groupKey]));

  const handleToggleAllClients = () => {
    const nextState: Record<string, boolean> = {};
    const collapseTarget = !allVisibleCollapsed;
    visibleClientGroups.forEach((g) => {
      nextState[g.groupKey] = collapseTarget;
    });
    setCollapsedClientKeys((prev) => ({ ...prev, ...nextState }));
  };

  const handleDownloadSavedPDF = async (q: SavedQuotation, revision?: QuotationRevisionSnapshot) => {
    // `revision` = an older saved version; when omitted, the current (latest) version is used.
    const src: QuotationRevisionSnapshot = revision || snapshotQuotation(q);
    setDownloadingId(`${q.id}-r${src.revisionNo}`);
    try {
      const pdfData: QuotationData = {
        quotationNo: q.quotationNo,
        revisionNo: src.revisionNo,
        revisionDate: formatQuotationDisplayDate(src.revisionDate),
        quotationDate: src.quotationDate
          ? new Date(src.quotationDate).toLocaleDateString('en-GB', {
              day: '2-digit',
              month: 'short',
              year: 'numeric'
            })
          : new Date().toLocaleDateString('en-GB'),
        validTillDate: src.validTillDate
          ? new Date(src.validTillDate).toLocaleDateString('en-GB', {
              day: '2-digit',
              month: 'short',
              year: 'numeric'
            })
          : '',
        customerName: src.buyerName,
        companyName: src.companyName || '',
        gstNumber: src.gstNumber || '',
        customerAddress: src.address || '',
        customerMobile: src.mobileNumber,
        customerEmail: src.email || '',
        signedByName: src.signedByName || currentSigner.name,
        signedByEmail: src.signedByEmail || currentSigner.email,
        signedAt: src.signedAt,
        items: (src.items || []).map((it) => {
          const matchedProduct = products.find(
            (p) => p.id === it.productId || p.docId === it.productId
          );
          const matchedVariant = matchedProduct?.variants?.find(
            (v) => v && v.id === it.variantId
          );
          return {
            product: matchedProduct
              ? { ...matchedProduct, name: it.productName, productName: it.productName }
              : { name: it.productName, category: it.category },
            selectedVariant: matchedVariant,
            variantIds: it.variantIds,
            selectedOptionsSummary: (it.defaultSpecs || '').trim(),
            ...(it.imageRemoved ? { skipImage: true } : it.imageSrc ? { imageSrc: it.imageSrc } : {}),
            unitPrice: it.unitPrice,
            quantity: it.quantity,
            discountPct: it.discountPct || 0,
            amount: it.amount
          };
        }),
        subtotal: src.subtotal || 0,
        discountTotal: src.discountTotal || 0,
        overallDiscountType: src.overallDiscountType || 'amount',
        overallDiscountValue: src.overallDiscountValue || 0,
        overallDiscountAmount: src.overallDiscountAmount || 0,
        transportationCharges: src.transportationCharges || 0,
        loadingUnloadingCharges: src.loadingUnloadingCharges || 0,
        installationCharges: src.installationCharges || 0,
        gstRate: typeof src.gstRate === 'number' ? src.gstRate : 18,
        gstAmount: src.gstAmount || 0,
        grandTotal: src.grandTotal || 0,
        notes: src.notes,
        paymentTerms: src.paymentTerms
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
  const totalRevisedCount = quotations.filter((q) => getQuotationRevisionNo(q) > 1).length;
  const multiQuoteClientCount = allClientGroups.filter((g) => g.quotations.length > 1).length;

  const fmtMoney = (v: number) =>
    `₹${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

  const renderQuotationRow = (
    q: SavedQuotation,
    options: { hideBuyerColumn?: boolean; defaultExpandRevisions?: boolean } = {}
  ) => {
    const { hideBuyerColumn = false, defaultExpandRevisions = false } = options;
    const uniqueCategories = Array.from(
      new Set((q.items || []).map((i) => i.category).filter(Boolean))
    );
    const currentRevNo = getQuotationRevisionNo(q);
    const olderRevisions = [...(q.revisions || [])].sort((a, b) => b.revisionNo - a.revisionNo);
    const isRevisionsOpen =
      expandedRevisionsIds[q.id] !== undefined
        ? expandedRevisionsIds[q.id]
        : defaultExpandRevisions;
    const toggleRevisions = () =>
      setExpandedRevisionsIds((prev) => ({ ...prev, [q.id]: !isRevisionsOpen }));
    const clientGroup = quotationToClientGroup.get(q.id);

    return (
      <tr key={q.id} className="hover:bg-slate-50/80 transition-colors align-top">
        <td className="px-5 py-4 whitespace-nowrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            <div className="font-bold text-indigo-600 font-mono">{q.quotationNo}</div>
            {currentRevNo > 1 && (
              <span className="px-1.5 py-0.5 rounded bg-orange-100 border border-orange-300 text-[10px] font-bold text-orange-800">
                Revision {currentRevNo}
              </span>
            )}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{q.quotationDate || 'N/A'}</div>
          {currentRevNo > 1 && q.revisionDate && (
            <div className="text-[11px] text-orange-700">
              Revised on {formatQuotationDisplayDate(q.revisionDate)}
            </div>
          )}
          {currentRevNo > 1 && (
            <div className="mt-1.5">
              <button
                type="button"
                onClick={toggleRevisions}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-50 hover:bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-700 cursor-pointer transition-colors"
                title="Show all revisions with download buttons"
              >
                <History className="w-2.5 h-2.5 shrink-0" />
                <span>
                  {isRevisionsOpen ? 'Hide' : 'Show'} revisions ({currentRevNo})
                </span>
              </button>
              {isRevisionsOpen && (
                <div className="mt-1.5 w-64 rounded-lg border border-slate-200 bg-white divide-y divide-slate-100 shadow-xs">
                  {[
                    { snap: snapshotQuotation(q), isCurrent: true },
                    ...olderRevisions.map((snap) => ({ snap, isCurrent: false }))
                  ].map(({ snap, isCurrent }) => {
                    const key = `${q.id}-r${snap.revisionNo}`;
                    return (
                      <div key={key} className="flex items-center justify-between gap-2 px-2 py-1.5">
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-slate-800">
                            Revision {snap.revisionNo}
                            {snap.revisionNo === 1 ? ' (Original)' : ''}
                            {isCurrent && (
                              <span className="ml-1 text-[9px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-1">
                                Current
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {formatQuotationDisplayDate(snap.revisionDate) || '—'} ·{' '}
                            {fmtMoney(snap.grandTotal)} · {(snap.items || []).length} items
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDownloadSavedPDF(q, isCurrent ? undefined : snap)}
                          disabled={downloadingId === key}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-md cursor-pointer disabled:opacity-50 shrink-0"
                          title={`Download Revision ${snap.revisionNo} PDF`}
                        >
                          {downloadingId === key ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Download className="w-3 h-3" />
                          )}
                          <span>PDF</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          {q.validTillDate && (
            <div className="text-[11px] text-slate-400 mt-0.5">Valid till {q.validTillDate}</div>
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
                  onClick={() => setInvoiceModalState({ quotation: q, mode: 'tax_invoice' })}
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

        {!hideBuyerColumn && (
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
              <div className="text-[11px] font-mono text-slate-500 mt-0.5">GST: {q.gstNumber}</div>
            )}
            {clientGroup && clientGroup.quotations.length > 1 && (
              <button
                type="button"
                onClick={() => openClientFocus(clientGroup.groupKey)}
                className="inline-flex items-center gap-1 mt-1.5 px-2 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-[10px] font-bold text-indigo-700 cursor-pointer transition-colors"
                title="View all quotations for this client together"
              >
                <Users className="w-3 h-3 shrink-0" />
                <span>All {clientGroup.quotations.length} quotes for client</span>
              </button>
            )}
          </td>
        )}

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
            {(q.items || []).map((i) => `${i.productName} (×${i.quantity})`).join(', ')}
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
              onChange={(e) => handleStatusChange(q, e.target.value as QuotationStatus)}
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
                onClick={() => setInvoiceModalState({ quotation: q, mode: 'tax_invoice' })}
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
                onClick={() => openDuplicateQuotationModal(q)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-colors cursor-pointer"
                title="Duplicate this quotation with a fresh Quotation No"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>Duplicate</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadSavedPDF(q)}
                disabled={downloadingId === `${q.id}-r${currentRevNo}`}
                className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                title={
                  currentRevNo > 1
                    ? `Download Revision ${currentRevNo} (latest) Quotation PDF`
                    : 'Download A4 Commercial Quotation PDF'
                }
              >
                <Download className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => openEditQuotationModal(q)}
                className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                title="Edit / Revise Quotation"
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
  };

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
            onClick={() => openNewQuotationModal(null)}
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
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => {
            setFocusedClientKey(null);
            setViewMode('clients');
          }}
          className={`text-left bg-white p-4 rounded-xl border shadow-xs transition-all cursor-pointer ${
            viewMode === 'clients' && !focusedClientKey
              ? 'border-indigo-400 ring-2 ring-indigo-100'
              : 'border-slate-200 hover:border-indigo-200'
          }`}
        >
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Unique Clients
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-bold text-indigo-700">{allClientGroups.length}</span>
            {multiQuoteClientCount > 0 && (
              <span className="text-[11px] font-semibold text-indigo-600">
                ({multiQuoteClientCount} with multiple quotes)
              </span>
            )}
          </div>
        </button>
        <button
          type="button"
          onClick={() => {
            setFocusedClientKey(null);
            setViewMode('all');
          }}
          className={`text-left bg-white p-4 rounded-xl border shadow-xs transition-all cursor-pointer ${
            viewMode === 'all'
              ? 'border-indigo-400 ring-2 ring-indigo-100'
              : 'border-slate-200 hover:border-indigo-200'
          }`}
        >
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Total Quotations
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-bold text-slate-900">{quotations.length}</span>
            <span className="text-[11px] font-semibold text-emerald-600">
              {approvedCount} approved / converted
            </span>
          </div>
        </button>
        <button
          type="button"
          onClick={() => {
            setFocusedClientKey(null);
            setViewMode('revised');
          }}
          className={`text-left bg-white p-4 rounded-xl border shadow-xs transition-all cursor-pointer ${
            viewMode === 'revised'
              ? 'border-orange-400 ring-2 ring-orange-100'
              : 'border-slate-200 hover:border-orange-200'
          }`}
        >
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Revised Quotations
          </div>
          <div className="text-2xl font-bold text-orange-600 mt-1">{totalRevisedCount}</div>
        </button>
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Total Quoted Value
          </div>
          <div className="text-2xl font-bold text-indigo-600 mt-1 font-mono">
            ₹{totalQuotedValue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
        </div>
      </div>

      {/* View Mode Tabs & Centralized Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200">
          <button
            type="button"
            onClick={() => {
              setFocusedClientKey(null);
              setViewMode('clients');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              viewMode === 'clients'
                ? 'bg-white text-indigo-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Clients (Centralized)</span>
            <span className="px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[10px]">
              {allClientGroups.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setFocusedClientKey(null);
              setViewMode('all');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              viewMode === 'all'
                ? 'bg-white text-indigo-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>All Quotations</span>
            <span className="px-1.5 py-0.5 rounded-md bg-slate-200/80 text-slate-700 text-[10px]">
              {quotations.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setFocusedClientKey(null);
              setViewMode('revised');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              viewMode === 'revised'
                ? 'bg-white text-orange-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Revised Only</span>
            <span className="px-1.5 py-0.5 rounded-md bg-orange-100 text-orange-800 text-[10px]">
              {totalRevisedCount}
            </span>
          </button>
        </div>

        {viewMode === 'clients' && visibleClientGroups.length > 0 && !focusedClientKey && (
          <button
            type="button"
            onClick={handleToggleAllClients}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
          >
            {allVisibleCollapsed ? (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Expand All Clients</span>
              </>
            ) : (
              <>
                <ChevronRight className="w-3.5 h-3.5" />
                <span>Collapse All Clients</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Single-Client Focus Banner */}
      {focusedClientGroup && (
        <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setFocusedClientKey(null)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-indigo-100 border border-indigo-200 text-xs font-bold text-indigo-800 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>All Clients</span>
            </button>
            <div className="min-w-0">
              <div className="text-sm font-bold text-indigo-950 truncate">
                {focusedClientGroup.displayName}
                {focusedClientGroup.companyName ? ` · ${focusedClientGroup.companyName}` : ''}
              </div>
              <div className="text-xs text-indigo-700">
                Showing all <strong>{focusedClientGroup.quotations.length}</strong> centralized{' '}
                {focusedClientGroup.quotations.length === 1 ? 'quotation' : 'quotations'} for this client
                {focusedClientGroup.primaryMobile ? ` · ${focusedClientGroup.primaryMobile}` : ''}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              openNewQuotationModal({
                buyerName: focusedClientGroup.displayName,
                mobileNumber: focusedClientGroup.primaryMobile,
                companyName: focusedClientGroup.companyName,
                email: focusedClientGroup.email,
                gstNumber: focusedClientGroup.gstNumber,
                address: focusedClientGroup.address
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Quote for Client</span>
          </button>
        </div>
      )}

      {/* Content Area: Centralized By Client / All Quotations / Revised Only */}
      {viewMode === 'clients' ? (
        visibleClientGroups.length === 0 ? (
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 px-6 py-12 text-center text-slate-500 text-sm">
            {quotations.length === 0
              ? 'No quotations created yet. Click "Create Quotation" to create your first quotation.'
              : `No clients or quotations found matching "${searchQuery}".`}
          </div>
        ) : (
          <div className="space-y-4">
            {visibleClientGroups.map((group) => {
              const isCollapsed = !focusedClientKey && Boolean(collapsedClientKeys[group.groupKey]);
              const initials = group.displayName
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((w) => w[0]?.toUpperCase() || '')
                .join('') || 'C';
              return (
                <div
                  key={group.groupKey}
                  className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden"
                >
                  {/* Client Header */}
                  <div className="px-4 sm:px-5 py-3.5 bg-slate-50/90 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => toggleClientCollapsed(group.groupKey)}
                      className="flex items-center gap-3 text-left min-w-0 flex-1 cursor-pointer group"
                    >
                      <span className="p-1 rounded-md text-slate-500 group-hover:bg-slate-200/70 transition-colors shrink-0">
                        {isCollapsed ? (
                          <ChevronRight className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </span>
                      <div className="w-9 h-9 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center shrink-0 shadow-xs">
                        {initials}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900 text-sm truncate">
                            {group.displayName}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                              group.quotations.length > 1
                                ? 'bg-indigo-100 text-indigo-800 border-indigo-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {group.quotations.length}{' '}
                            {group.quotations.length === 1 ? 'Quotation' : 'Quotations'}
                          </span>
                          {group.revisedCount > 0 && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-100 text-orange-800 border border-orange-200">
                              {group.revisedCount} Revised
                            </span>
                          )}
                          {group.convertedCount > 0 && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                              {group.convertedCount} Order{group.convertedCount > 1 ? 's' : ''}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-600 mt-0.5">
                          {group.companyName && (
                            <span className="inline-flex items-center gap-1">
                              <Building className="w-3 h-3 text-slate-400" />
                              {group.companyName}
                            </span>
                          )}
                          {group.mobiles.length > 0 && (
                            <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                              <Phone className="w-3 h-3 text-slate-400" />
                              {group.mobiles.join(', ')}
                            </span>
                          )}
                          {group.email && (
                            <span className="inline-flex items-center gap-1 text-slate-500">
                              <Mail className="w-3 h-3 text-slate-400" />
                              {group.email}
                            </span>
                          )}
                          {group.gstNumber && (
                            <span className="font-mono text-[11px] text-slate-500">
                              GST: {group.gstNumber}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-2.5 flex-wrap shrink-0">
                      <div className="text-right pr-1">
                        <div className="text-xs font-bold text-slate-900 font-mono">
                          {fmtMoney(group.totalValue)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {group.quotations.length > 1 ? 'Combined total' : 'Quoted value'}
                          {group.latestDate ? ` · ${formatQuotationDisplayDate(group.latestDate)}` : ''}
                        </div>
                      </div>
                      {!focusedClientKey && group.quotations.length > 1 && (
                        <button
                          type="button"
                          onClick={() => openClientFocus(group.groupKey)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-indigo-700 transition-colors cursor-pointer"
                          title="Open dedicated view for only this client's quotations"
                        >
                          <Users className="w-3.5 h-3.5" />
                          <span>Client View</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          openNewQuotationModal({
                            buyerName: group.displayName,
                            mobileNumber: group.primaryMobile,
                            companyName: group.companyName,
                            email: group.email,
                            gstNumber: group.gstNumber,
                            address: group.address
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition-colors cursor-pointer shadow-xs"
                        title={`Create another quotation for ${group.displayName}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>New Quote</span>
                      </button>
                    </div>
                  </div>

                  {/* Client's Quotations Table */}
                  {!isCollapsed && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm text-left">
                        <thead className="text-[11px] text-slate-500 bg-slate-50/50 uppercase border-b border-slate-200">
                          <tr>
                            <th className="px-5 py-2.5 font-semibold">Quotation No & Revisions</th>
                            <th className="px-5 py-2.5 font-semibold">Products & Categories</th>
                            <th className="px-5 py-2.5 font-semibold">Grand Total</th>
                            <th className="px-5 py-2.5 font-semibold">Status</th>
                            <th className="px-5 py-2.5 font-semibold text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {group.quotations.map((q) =>
                            renderQuotationRow(q, { hideBuyerColumn: true })
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : (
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
                {(viewMode === 'revised' ? revisedQuotations : filteredQuotations).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-12 text-center text-slate-500">
                      {viewMode === 'revised'
                        ? 'No revised quotations yet. Edit any existing quotation and save a change to create Revision 2.'
                        : quotations.length === 0
                        ? 'No quotations created yet. Click "Create Quotation" to create your first quotation.'
                        : `No quotations found matching "${searchQuery}".`}
                    </td>
                  </tr>
                ) : (
                  (viewMode === 'revised' ? revisedQuotations : filteredQuotations).map((q) =>
                    renderQuotationRow(q, {
                      defaultExpandRevisions: viewMode === 'revised'
                    })
                  )
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit / Duplicate Quotation Modal */}
      <CreateQuotationModal
        isOpen={isCreateQuotationModalOpen}
        onClose={() => {
          setIsCreateQuotationModalOpen(false);
          setEditingQuotation(null);
          setDuplicatingQuotation(null);
          setPrefillClient(null);
        }}
        allProducts={products}
        editingQuotation={editingQuotation}
        duplicatingQuotation={duplicatingQuotation}
        prefillClient={prefillClient}
        existingQuotations={quotations}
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
