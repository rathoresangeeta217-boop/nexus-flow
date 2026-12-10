import React, { useState, useRef, useEffect } from 'react';
import { motion } from 'motion/react';
import { 
  ShoppingCart, 
  TrendingUp, 
  Clock, 
  CheckCircle2, 
  MoreHorizontal, 
  Filter, 
  Plus, 
  FileText, 
  Download, 
  Loader2, 
  X, 
  Truck, 
  Calendar, 
  AlertTriangle, 
  Trash2, 
  Check, 
  Paperclip, 
  Upload, 
  FileCheck2,
  LayoutGrid,
  List,
  ChevronDown,
  ChevronUp,
  RotateCcw
} from 'lucide-react';
import { StatCard } from '../components/StatCard';
import { Badge } from '../components/Badge';
import { NewOrderModal } from '../components/NewOrderModal';
import { OrderDetailsModal } from '../components/OrderDetailsModal';
import { UploadDrawingChecklistModal } from '../components/UploadDrawingChecklistModal';
import { subscribeToOrders, saveOrder, deleteOrder, resetOrderToPendingDispatch, Order, filterOrdersForUser, isSalesExecutiveUser, getCanonicalSalespersonName } from '../lib/orders';
import { BASELINE_ORDERS } from '../lib/ordersCache';
import { useAuth } from '../contexts/AuthContext';
import { saveOrderFiles } from '../lib/fileStorage';
import { generatePaymentReminderPDF } from '../lib/pdfHelper';
import { getPaymentForOrder } from '../lib/payments';

export function OrdersTab({ searchQuery = '' }: { searchQuery?: string }) {
  const { user, profile } = useAuth();
  const isSalesExec = isSalesExecutiveUser(profile, user);
  const canonicalSalesperson = getCanonicalSalespersonName(profile, user);
  const canResetOrder = !isSalesExec;
  const [orderPendingReset, setOrderPendingReset] = useState<Order | null>(null);
  const [isResettingOrder, setIsResettingOrder] = useState(false);
  const [orderPendingDelete, setOrderPendingDelete] = useState<Order | null>(null);
  const [isDeletingOrder, setIsDeletingOrder] = useState(false);
  const [orders, setOrders] = useState<Order[]>(() => filterOrdersForUser(BASELINE_ORDERS, profile, user));
  const [isLoading, setIsLoading] = useState(false);
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [dateFilter, setDateFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [salespersonFilter, setSalespersonFilter] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [activeMenuOrderId, setActiveMenuOrderId] = useState<string | null>(null);
  
  const SALESPEOPLE = [
    'Khushboo Modi',
    'Abhilasha verma',
    'Anshuman Singh',
    'Bhawna Khandelwal',
  ];

  const [isEmployeeModalOpen, setIsEmployeeModalOpen] = useState(false);
  const [selectedEmployee, setSelectedEmployee] = useState('');
  const [orderActionError, setOrderActionError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState<string | undefined>();
  const [uploadedFileData, setUploadedFileData] = useState<string | undefined>();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const effectiveSelectedEmployee = isSalesExec
    ? (selectedEmployee || canonicalSalesperson || profile?.displayName || '')
    : selectedEmployee;

  useEffect(() => {
    if (isSalesExec) {
      const resolved = canonicalSalesperson || profile?.displayName || '';
      if (resolved && selectedEmployee !== resolved) {
        setSelectedEmployee(resolved);
      }
    }
  }, [isSalesExec, canonicalSalesperson, profile?.displayName]);
  const [selectedOrder, setSelectedOrder] = useState<any | null>(null);
  const [isDocUploadModalOpen, setIsDocUploadModalOpen] = useState(false);
  const [orderForDocUpload, setOrderForDocUpload] = useState<Order | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 15;
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [showStats, setShowStats] = useState(true);

  useEffect(() => {
    setCurrentPage(1);
  }, [dateFilter, statusFilter, salespersonFilter, startDate, endDate, searchQuery]);

  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('firestore-quota-exceeded', onQuota);
    return () => window.removeEventListener('firestore-quota-exceeded', onQuota);
  }, []);

  useEffect(() => {
    let isMounted = true;

    const unsubscribe = subscribeToOrders((fetchedOrders) => {
      if (!isMounted) return;
      const scoped = filterOrdersForUser(fetchedOrders || [], profile, user);
      setOrders(scoped);
      setIsLoading(false);
      setSelectedOrder(current => {
        if (!current) return null;
        return scoped.find(o => o.id === current.id || o.docId === current.docId) || null;
      });
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [profile?.uid, profile?.role, user?.uid]);

  const visibleOrders = filterOrdersForUser(orders, profile, user);

  const handleNewOrderClick = () => {
    setOrderActionError(null);
    if (isSalesExec) {
      setSelectedEmployee(canonicalSalesperson || profile?.displayName || '');
    }
    setIsEmployeeModalOpen(true);
  };

  const handleProceedWithoutFile = () => {
    if (!effectiveSelectedEmployee) return;
    setUploadedFileName(undefined);
    setUploadedFileData(undefined);
    setIsEmployeeModalOpen(false);
    setIsModalOpen(true);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const file = e.target.files[0];
      setUploadedFileName(file.name);
      setIsEmployeeModalOpen(false);

      const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|heic|heif)$/i.test(file.name);

      if (isImage) {
        const reader = new FileReader();
        reader.onload = (event) => {
          const rawDataUrl = event.target?.result as string;
          const img = new Image();
          img.onload = () => {
            try {
              const canvas = document.createElement('canvas');
              let width = img.width;
              let height = img.height;
              const maxDimension = 1200;

              if (width > height && width > maxDimension) {
                height = Math.round((height * maxDimension) / width);
                width = maxDimension;
              } else if (height > maxDimension) {
                width = Math.round((width * maxDimension) / height);
                height = maxDimension;
              }

              canvas.width = width;
              canvas.height = height;
              const ctx = canvas.getContext('2d');
              ctx?.drawImage(img, 0, 0, width, height);

              const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.8);
              setUploadedFileData(compressedDataUrl);
            } catch {
              setUploadedFileData(rawDataUrl);
            }
            setIsModalOpen(true);
          };
          img.onerror = () => {
            // Fallback to raw data URL if browser cannot decode image onto canvas (e.g. HEIC)
            setUploadedFileData(rawDataUrl);
            setIsModalOpen(true);
          };
          img.src = rawDataUrl;
        };
        reader.onerror = () => {
          console.error('Failed to read image file');
          setUploadedFileData(undefined);
          setIsModalOpen(true);
        };
        reader.readAsDataURL(file);
      } else {
        const reader = new FileReader();
        reader.onload = () => {
          setUploadedFileData(reader.result as string);
          setIsModalOpen(true);
        };
        reader.onerror = () => {
          console.error('Failed to read file');
          setUploadedFileData(undefined);
          setIsModalOpen(true);
        };
        reader.readAsDataURL(file);
      }

      e.target.value = '';
    }
  };

  const handleAddOrder = async (newOrder: any) => {
    // Extract file data to avoid Firebase size limits
    const { poFileData, drawingFileData, checklistFileData, ...orderDetails } = newOrder;
    const assignedEmployee = isSalesExec
      ? (canonicalSalesperson || profile?.displayName || orderDetails.employeeName || effectiveSelectedEmployee || '')
      : (orderDetails.employeeName || effectiveSelectedEmployee || '');

    const orderData: Order = {
      id: `ORD-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}`,
      customer: orderDetails.companyName || orderDetails.customerName || 'Unknown Customer',
      amount: orderDetails.totalAmount || '₹0.00',
      date: orderDetails.orderDate ? new Date(orderDetails.orderDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      status: 'New Order',
      items: Number(orderDetails.totalItems) || 0,
      employee: assignedEmployee,
      createdAt: new Date().toISOString(),
      details: {
        ...orderDetails,
        employeeName: assignedEmployee,
      }
    };
    
    try {
      setOrderActionError(null);
      await saveOrder(orderData);
      
      // Save files to IndexedDB
      await saveOrderFiles(orderData.id, {
        quotationFileData: uploadedFileData,
        poFileData: poFileData,
        drawingFileData: drawingFileData,
        checklistFileData: checklistFileData
      });
      
      // Give option to upload drawing and checklist immediately after adding the order
      setOrderForDocUpload(orderData);
      setIsDocUploadModalOpen(true);

    } catch (error: any) {
      console.error('Error saving order:', error);
      setOrderActionError(`Failed to save order: ${error?.message || 'Unknown error'}`);
    }
  };

  const handleDeleteOrder = async (docId: string) => {
    try {
      setOrderActionError(null);
      await deleteOrder(docId);
      setSelectedOrder(null);
    } catch (error: any) {
      console.error('Error deleting order:', error);
      setOrderActionError(`Failed to delete order: ${error?.message || 'Unknown error'}`);
    }
  };

  const handleSelectScheduledReason = async (order: Order, reason: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveMenuOrderId(null);
    try {
      const updated = {
        ...order,
        docId: order.docId || order.id,
        details: {
          ...(order.details || {}),
          scheduledReason: reason
        }
      };
      if (reason && (!order.status || order.status === 'New Order' || order.status === 'New')) {
        updated.status = 'Scheduled Dispatched';
      }
      await saveOrder(updated);

      const toast = document.createElement('div');
      toast.textContent = reason 
        ? `Scheduled Reason updated to "${reason}" for Order #${order.id}` 
        : `Scheduled Reason cleared for Order #${order.id}`;
      toast.className = 'fixed bottom-5 right-5 z-[200] bg-slate-900 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-xl transition-all border border-slate-700';
      document.body.appendChild(toast);
      setTimeout(() => toast.remove(), 3000);
    } catch (err) {
      console.error('Failed to update scheduled reason:', err);
    }
  };

  const normalizeFilterSalesperson = (name: string) => {
    const cleaned = String(name || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (cleaned.includes('khushboo') || cleaned.includes('khushbu') || cleaned.includes('khuhboo')) return 'khushboo';
    if (cleaned.includes('abhilasha')) return 'abhilasha';
    return cleaned;
  };

  const uniqueSalesPersons = Array.from(
    new Set(visibleOrders.map(o => o.details?.employeeName || o.employee).filter(Boolean))
  ).sort();

  const filteredOrders = visibleOrders.filter(order => {
    if (!isSalesExec && salespersonFilter !== 'all') {
      const orderEmp = order.details?.employeeName || order.employee || '';
      if (orderEmp !== salespersonFilter && normalizeFilterSalesperson(orderEmp) !== normalizeFilterSalesperson(salespersonFilter)) {
        return false;
      }
    }
    if (statusFilter !== 'all') {
      if (statusFilter === 'New Order' && (order.status === 'New Order' || order.status === 'New')) {
        // match legacy
      } else if (order.status !== statusFilter) {
        return false;
      }
    }
    
    if (dateFilter !== 'all') {
      const now = new Date();
      let orderDate = null;
      
      if (order.date) {
        orderDate = new Date(order.date);
      } else if (order.createdAt?.seconds) {
        orderDate = new Date(order.createdAt.seconds * 1000);
      }
      
      if (orderDate && !isNaN(orderDate.getTime())) {
        if (dateFilter === 'day') {
          if (orderDate.toDateString() !== now.toDateString()) return false;
        } else if (dateFilter === 'month') {
          if (orderDate.getMonth() !== now.getMonth() || orderDate.getFullYear() !== now.getFullYear()) return false;
        } else if (dateFilter === 'lastMonth') {
          let expectedMonth = now.getMonth() - 1;
          let expectedYear = now.getFullYear();
          if (expectedMonth < 0) {
            expectedMonth = 11;
            expectedYear -= 1;
          }
          if (orderDate.getMonth() !== expectedMonth || orderDate.getFullYear() !== expectedYear) return false;
        } else if (dateFilter === 'year') {
          if (orderDate.getFullYear() !== now.getFullYear()) return false;
        } else if (dateFilter === 'custom') {
          if (startDate) {
            const s = new Date(startDate);
            s.setHours(0, 0, 0, 0);
            if (orderDate < s) return false;
          }
          if (endDate) {
            const e = new Date(endDate);
            e.setHours(23, 59, 59, 999);
            if (orderDate > e) return false;
          }
        }
      }
    }
    
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchesId = order.id?.toLowerCase().includes(q) || order.docId?.toLowerCase().includes(q);
      const matchesCustomer = order.customer?.toLowerCase().includes(q);
      const matchesProject = order.project?.toLowerCase().includes(q);
      const matchesEmployee =
        order.employee?.toLowerCase().includes(q) ||
        order.details?.employeeName?.toLowerCase().includes(q);
      if (!matchesId && !matchesCustomer && !matchesProject && !matchesEmployee) return false;
    }
    
    return true;
  }).sort((a, b) => {
    // Helper to get a comparable date time
    const getTime = (order) => {
      if (order.createdAt?.seconds) {
        return order.createdAt.seconds * 1000;
      }
      if (order.date) {
        const d = new Date(order.date);
        if (!isNaN(d.getTime())) return d.getTime();
      }
      return 0; // fallback
    };
    
    return getTime(b) - getTime(a); // Descending order (newest first)
  });

  const totalEntries = filteredOrders.length;
  const totalPages = Math.max(1, Math.ceil(totalEntries / pageSize));
  const validCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = totalEntries === 0 ? 0 : (validCurrentPage - 1) * pageSize + 1;
  const endIndex = Math.min(validCurrentPage * pageSize, totalEntries);
  const paginatedOrders = filteredOrders.slice((validCurrentPage - 1) * pageSize, validCurrentPage * pageSize);

      const getOrdersStats = () => {
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    const lastMonthDate = new Date(currentYear, currentMonth - 1, 1);
    
    let thisMonthCount = 0;
    let lastMonthCount = 0;
    let lifetimeRevenue = 0;
    let thisMonthRevenue = 0;
    let lastMonthRevenue = 0;
    const lifetimeCount = filteredOrders.length;
    
    filteredOrders.forEach(order => {
      let orderDate;
      if (order.date) {
        orderDate = new Date(order.date);
      } else if (order.createdAt?.seconds) {
        orderDate = new Date(order.createdAt.seconds * 1000);
      }

      // Parse amount properly - take the total amount directly
      const amountStr = String(order.amount || order.details?.totalAmount || '0')
        .replace(/Rs\.?\s*/g, '')
        .replace(/₹\s*/g, '')
        .replace(/[^0-9.]/g, '');
      const amount = parseFloat(amountStr) || 0;

      lifetimeRevenue += amount;
      
      if (orderDate && !isNaN(orderDate.getTime())) {
        if (orderDate.getMonth() === currentMonth && orderDate.getFullYear() === currentYear) {
          thisMonthCount++;
          thisMonthRevenue += amount;
        } else if (orderDate.getMonth() === lastMonthDate.getMonth() && orderDate.getFullYear() === lastMonthDate.getFullYear()) {
          lastMonthCount++;
          lastMonthRevenue += amount;
        }
      }
    });

    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    const currentDay = Math.max(1, now.getDate());
    
    const projectedCount = Math.round((thisMonthCount / currentDay) * daysInMonth);
    const projectedRevenue = Math.round((thisMonthRevenue / currentDay) * daysInMonth);

    // Calculate trends
    let thisMonthTrend = 0;
    if (lastMonthCount > 0) {
      thisMonthTrend = ((thisMonthCount - lastMonthCount) / lastMonthCount) * 100;
    }
    
    let projectedTrend = 0;
    if (thisMonthCount > 0) { 
       projectedTrend = ((projectedCount - thisMonthCount) / thisMonthCount) * 100;
    }
    
    let thisMonthRevTrend = 0;
    if (lastMonthRevenue > 0) {
      thisMonthRevTrend = ((thisMonthRevenue - lastMonthRevenue) / lastMonthRevenue) * 100;
    }
    
    let projectedRevTrend = 0;
    if (thisMonthRevenue > 0) {
      projectedRevTrend = ((projectedRevenue - thisMonthRevenue) / thisMonthRevenue) * 100;
    }
    
    const formatCurrency = (val) => {
      if (val >= 10000000) return `₹${(val / 10000000).toFixed(2)}Cr`;
      if (val >= 100000) return `₹${(val / 100000).toFixed(2)} Lac`;
      return `₹${val.toLocaleString('en-IN')}`;
    };

    return {
      lifetime: lifetimeCount,
      thisMonth: thisMonthCount,
      lastMonth: lastMonthCount,
      projected: projectedCount || thisMonthCount,
      thisMonthTrend,
      projectedTrend,
      
      lifetimeRev: formatCurrency(lifetimeRevenue),
      thisMonthRev: formatCurrency(thisMonthRevenue),
      lastMonthRev: formatCurrency(lastMonthRevenue),
      projectedRev: formatCurrency(projectedRevenue || thisMonthRevenue),
      thisMonthRevTrend,
      projectedRevTrend
    };
  };

  const stats = getOrdersStats();

  return (
    <div className="space-y-6 pb-8">
      {orderActionError && (
        <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center justify-between gap-3 text-xs font-medium">
          <span>{orderActionError}</span>
          <button
            type="button"
            onClick={() => setOrderActionError(null)}
            className="p-1 text-rose-500 hover:bg-rose-100 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {isEmployeeModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white rounded-2xl shadow-xl w-full max-w-md flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-200 bg-slate-50">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-800">Select Salesperson</h2>
                <p className="text-xs text-slate-500 mt-0.5">Choose who this order belongs to, then upload the quotation.</p>
              </div>
              <button
                type="button"
                onClick={() => setIsEmployeeModalOpen(false)}
                className="p-2 text-slate-400 hover:bg-slate-200 rounded-full transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 sm:p-6 space-y-4">
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">Salesperson</label>
              {isSalesExec ? (
                <div className="space-y-2">
                  <div className="w-full px-4 py-3 border border-indigo-200 bg-indigo-50/70 text-indigo-900 font-bold rounded-xl flex items-center justify-between">
                    <span>{effectiveSelectedEmployee || 'Sales Executive'}</span>
                    <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />
                  </div>
                  <p className="text-xs text-slate-500">
                    Orders you upload are automatically assigned to your account.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2">
                  {SALESPEOPLE.map((person) => {
                    const isSelected = effectiveSelectedEmployee === person;
                    return (
                      <button
                        key={person}
                        type="button"
                        onClick={() => setSelectedEmployee(person)}
                        className={`w-full px-4 py-3 rounded-xl border text-left flex items-center justify-between transition-all cursor-pointer ${
                          isSelected
                            ? 'border-indigo-600 bg-indigo-50 text-indigo-900 shadow-2xs ring-2 ring-indigo-500/20'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <span className="text-sm font-semibold">{person}</span>
                        <span
                          className={`w-5 h-5 rounded-full flex items-center justify-center border transition-colors ${
                            isSelected
                              ? 'bg-indigo-600 border-indigo-600 text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="px-5 sm:px-6 py-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 bg-slate-50">
              <button
                type="button"
                onClick={handleProceedWithoutFile}
                disabled={!effectiveSelectedEmployee}
                className="text-xs font-semibold text-slate-600 hover:text-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed py-1.5 text-left sm:text-center cursor-pointer transition-colors"
              >
                Enter manually without file
              </button>
              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsEmployeeModalOpen(false)}
                  className="px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                {effectiveSelectedEmployee ? (
                  <label
                    htmlFor="order-quotation-file-input"
                    className="px-4 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-colors flex items-center gap-2 cursor-pointer shadow-xs"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Upload Quotation</span>
                  </label>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="px-4 py-2.5 text-sm font-semibold text-white bg-indigo-600 rounded-xl opacity-50 cursor-not-allowed flex items-center gap-2"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Upload Quotation</span>
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}

      <NewOrderModal 
        isOpen={isModalOpen} 
        onClose={() => {
          setIsModalOpen(false);
          setUploadedFileName(undefined);
          setUploadedFileData(undefined);
        }} 
        fileName={uploadedFileName} 
        fileData={uploadedFileData}
        onAddOrder={handleAddOrder}
        employeeName={effectiveSelectedEmployee}
      />

      <OrderDetailsModal 
        isOpen={!!selectedOrder} 
        onClose={() => setSelectedOrder(null)} 
        order={selectedOrder} 
        onDelete={() => selectedOrder?.docId && handleDeleteOrder(selectedOrder.docId)}
      />

      <UploadDrawingChecklistModal
        isOpen={isDocUploadModalOpen}
        onClose={() => {
          setIsDocUploadModalOpen(false);
          setOrderForDocUpload(null);
        }}
        order={orderForDocUpload}
        onSuccess={(updatedOrder) => {
          setOrders(prev => prev.map(o => (o.id === updatedOrder.id || o.docId === updatedOrder.docId) ? updatedOrder : o));
          if (selectedOrder && (selectedOrder.id === updatedOrder.id || selectedOrder.docId === updatedOrder.docId)) {
            setSelectedOrder(updatedOrder);
          }
        }}
      />

      {/* Firestore Quota Notice Banner */}
      {quotaExceeded && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            <div className="text-xs">
              <span className="font-bold">Firestore Daily Free Quota Limit Reached.</span> Operating safely in offline persistence mode with all cached orders loaded. New orders are saved locally and will sync when quota resets tomorrow.
            </div>
          </div>
          <a
            href="https://console.firebase.google.com/project/gen-lang-client-0388415499/firestore/databases/ai-studio-nexusflowenterpr-71986131-a5cc-4eb8-8637-e19c6c912d2c/data?openUpgradeDialog=true"
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-bold text-amber-900 underline hover:text-amber-950 shrink-0"
          >
            Upgrade in Firebase Console
          </a>
        </div>
      )}

      {/* Action Bar */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-800 tracking-tight">Dashboard</h2>
          <p className="text-xs sm:text-sm text-slate-500 font-medium">Manage and track customer orders across the pipeline.</p>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
          {/* Mobile View Toggle and Stats Toggle */}
          <div className="flex items-center gap-1.5 md:hidden">
            <button
              type="button"
              onClick={() => setShowStats(!showStats)}
              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors"
              title="Show/Hide Stats"
            >
              {showStats ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              <span>Stats</span>
            </button>

            <div className="flex bg-slate-100 p-0.5 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`p-1.5 rounded-md transition-all ${
                  viewMode === 'cards' ? 'bg-white text-indigo-600 shadow-2xs font-bold' : 'text-slate-500'
                }`}
                title="Card View"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`p-1.5 rounded-md transition-all ${
                  viewMode === 'table' ? 'bg-white text-indigo-600 shadow-2xs font-bold' : 'text-slate-500'
                }`}
                title="Table View"
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <button 
            onClick={handleNewOrderClick}
            className="px-3.5 sm:px-4 py-2 bg-indigo-600 text-white rounded-lg text-xs sm:text-sm font-semibold hover:bg-indigo-700 transition-colors shadow-sm flex items-center shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4 mr-1.5" />
            <span>New Order</span>
          </button>
          <input 
            id="order-quotation-file-input"
            type="file" 
            ref={fileInputRef}
            className="sr-only" 
            accept=".pdf,.doc,.docx,.xls,.xlsx,image/*" 
            onChange={handleFileChange}
          />
        </div>
      </div>

      {/* Stats Grid - 2 columns on mobile, 4 on desktop */}
      {showStats && (
        <div className="space-y-3 sm:space-y-6">
          <div className={`grid grid-cols-2 ${(dateFilter === 'all' || dateFilter === 'month' || dateFilter === 'lastMonth') ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-2.5 sm:gap-6`}>
            <StatCard 
              title="Total Orders" 
              value={stats.lifetime.toLocaleString()} 
              icon={<ShoppingCart className="w-4 sm:w-5 h-4 sm:h-5" />}
              colorClass="bg-blue-50 text-blue-600"
            />
            <StatCard 
              title="Orders (This Mo)" 
              value={stats.thisMonth.toLocaleString()} 
              trend={stats.lastMonth > 0 ? { value: parseFloat(Math.abs(stats.thisMonthTrend).toFixed(1)), isPositive: stats.thisMonthTrend >= 0, label: 'from last month' } : undefined}
              icon={<ShoppingCart className="w-4 sm:w-5 h-4 sm:h-5" />}
              colorClass="bg-emerald-50 text-emerald-600"
            />
            <StatCard 
              title="Orders (Last Mo)" 
              value={stats.lastMonth.toLocaleString()} 
              icon={<ShoppingCart className="w-4 sm:w-5 h-4 sm:h-5" />}
              colorClass="bg-amber-50 text-amber-600"
            />
            {(dateFilter === 'all' || dateFilter === 'month' || dateFilter === 'lastMonth') && (
              <StatCard 
                title="Projected (This Mo)" 
                value={stats.projected.toLocaleString()} 
                trend={{ value: parseFloat(Math.abs(stats.projectedTrend).toFixed(1)), isPositive: stats.projectedTrend >= 0, label: 'vs current' }}
                icon={<ShoppingCart className="w-4 sm:w-5 h-4 sm:h-5" />}
                colorClass="bg-indigo-50 text-indigo-600"
              />
            )}
          </div>

          <div className={`grid grid-cols-2 ${(dateFilter === 'all' || dateFilter === 'month' || dateFilter === 'lastMonth') ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-2.5 sm:gap-6`}>
            <StatCard 
              title="Total Revenue" 
              value={stats.lifetimeRev} 
              icon={<TrendingUp className="w-4 sm:w-5 h-4 sm:h-5" />}
              colorClass="bg-blue-50 text-blue-600"
            />
            <StatCard 
              title="Revenue (This Mo)" 
              value={stats.thisMonthRev} 
              trend={stats.lastMonthRev !== '₹0' && stats.lastMonthRev !== '₹0 Lac' && stats.lastMonthRev !== '₹0.00 Lac' ? { value: parseFloat(Math.abs(stats.thisMonthRevTrend).toFixed(1)), isPositive: stats.thisMonthRevTrend >= 0, label: 'from last month' } : undefined}
              icon={<TrendingUp className="w-4 sm:w-5 h-4 sm:h-5" />}
              colorClass="bg-emerald-50 text-emerald-600"
            />
            <StatCard 
              title="Revenue (Last Mo)" 
              value={stats.lastMonthRev} 
              icon={<TrendingUp className="w-4 sm:w-5 h-4 sm:h-5" />}
              colorClass="bg-amber-50 text-amber-600"
            />
            {(dateFilter === 'all' || dateFilter === 'month' || dateFilter === 'lastMonth') && (
              <StatCard 
                title="Projected Rev" 
                value={stats.projectedRev} 
                trend={{ value: parseFloat(Math.abs(stats.projectedRevTrend).toFixed(1)), isPositive: stats.projectedRevTrend >= 0, label: 'vs current' }}
                icon={<TrendingUp className="w-4 sm:w-5 h-4 sm:h-5" />}
                colorClass="bg-indigo-50 text-indigo-600"
              />
            )}
          </div>
        </div>
      )}

      {/* Main Table */}
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1 }}
        className="flex-1 flex flex-col"
      >
        <div className="bg-white rounded-t-xl border border-slate-200 flex flex-col lg:flex-row items-start lg:items-center justify-between px-3 sm:px-6 py-3.5 sm:py-4 gap-3">
          <div className="flex items-center justify-between w-full lg:w-auto">
            <h2 className="font-bold text-slate-800 text-sm sm:text-base">Recent Sales Orders</h2>
            {/* View Mode Switcher on Mobile/Tablet */}
            <div className="flex bg-slate-100 p-0.5 rounded-lg border border-slate-200 md:hidden">
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`px-2 py-1 rounded text-xs font-bold transition-all ${
                  viewMode === 'cards' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-500'
                }`}
              >
                Cards
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`px-2 py-1 rounded text-xs font-bold transition-all ${
                  viewMode === 'table' ? 'bg-white text-indigo-700 shadow-2xs' : 'text-slate-500'
                }`}
              >
                Table
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 items-center w-full lg:w-auto">
            {dateFilter === 'custom' && (
              <div className="flex gap-1.5 items-center w-full sm:w-auto">
                <input 
                  type="date" 
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="px-2 py-1.5 border border-slate-300 rounded-lg text-xs font-medium text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 flex-1 sm:flex-none"
                />
                <span className="text-xs text-slate-500">to</span>
                <input 
                  type="date" 
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="px-2 py-1.5 border border-slate-300 rounded-lg text-xs font-medium text-slate-700 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 flex-1 sm:flex-none"
                />
              </div>
            )}
            {isSalesExec ? (
              <div className="px-3 py-1.5 border border-indigo-200 bg-indigo-50 text-indigo-700 rounded-lg text-xs font-semibold flex items-center min-h-[36px]">
                My Orders: {profile?.displayName || canonicalSalesperson}
              </div>
            ) : (
              <select 
                value={salespersonFilter}
                onChange={(e) => setSalespersonFilter(e.target.value)}
                className="px-2.5 sm:px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer flex-1 sm:flex-none min-h-[36px]"
              >
                <option value="all">All Salespersons</option>
                {uniqueSalesPersons.map((sp) => (
                  <option key={sp as string} value={sp as string}>{sp}</option>
                ))}
              </select>
            )}
            <select 
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 sm:px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer flex-1 sm:flex-none min-h-[36px]"
            >
              <option value="all">All Statuses</option>
              <option value="New Order">New Order</option>
              <option value="Purchase">Purchase</option>
              <option value="Production">Production</option>
              <option value="Scheduled Dispatched">Scheduled Dispatched</option>
              <option value="Dispatched">Dispatched</option>
              <option value="Installation Scheduled">Installation Scheduled</option>
              <option value="Installation Complete">Installation Complete</option>
            </select>
            <select 
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="px-2.5 sm:px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer flex-1 sm:flex-none min-h-[36px]"
            >
              <option value="all">All Dates</option>
              <option value="day">Today</option>
              <option value="month">This Month</option>
              <option value="lastMonth">Last Month</option>
              <option value="year">This Year</option>
              <option value="custom">Custom Range</option>
            </select>
            <button onClick={() => {
              const headers = ['Order ID', 'Customer', 'Amount', 'Date', 'Status'];
              const csvContent = [
                headers.join(','),
                ...filteredOrders.map(order => 
                  `${order.id},"${order.customer}",${order.amount.replace(/,/g, '')},${order.date},${order.status}`
                )
              ].join('\n');
              const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
              const link = document.createElement('a');
              const url = URL.createObjectURL(blob);
              link.setAttribute('href', url);
              link.setAttribute('download', 'orders_export.csv');
              link.style.visibility = 'hidden';
              document.body.appendChild(link);
              link.click();
              document.body.removeChild(link);
            }} className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 flex items-center justify-center cursor-pointer min-h-[36px] w-full sm:w-auto">
              <Download className="w-3.5 h-3.5 mr-1.5 inline" /> Export Excel
            </button>
          </div>
        </div>

        <div className="flex-1 bg-white border-x border-b border-slate-200 overflow-hidden rounded-b-xl">
          {/* MOBILE CARDS VIEW (Shown on small screens when viewMode === 'cards') */}
          <div className={viewMode === 'cards' ? 'md:hidden' : 'hidden'}>
            {isLoading ? (
              <div className="p-8 text-center text-slate-500">
                <Loader2 className="w-7 h-7 text-indigo-500 animate-spin mx-auto mb-2" />
                <p className="text-sm">Loading orders...</p>
              </div>
            ) : filteredOrders.length === 0 ? (
              <div className="p-8 text-center text-slate-500 text-sm">
                No orders found matching the selected filters.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 bg-slate-50/40 p-2.5 space-y-2.5">
                {paginatedOrders.map((order) => {
                  const hasDrawing = !!order.details?.drawingFileName;
                  const hasChecklist = !!order.details?.checklistFileName;
                  const hasPo = !!order.details?.poFileName;
                  const hasOc = !!order.details?.ocFileName;

                  return (
                    <motion.div
                      key={order.docId || order.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs hover:shadow-xs transition-shadow space-y-3"
                    >
                      {/* Card Header */}
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedOrder(order)}
                          className="font-bold text-sm text-indigo-600 hover:text-indigo-800 text-left cursor-pointer"
                        >
                          #{order.id}
                        </button>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <Badge variant={
                            order.status === 'Installation Complete' ? 'success' : 
                            order.status === 'Installation Scheduled' ? 'info' :
                            order.status === 'Dispatched' ? 'success' : 
                            order.status === 'Scheduled Dispatched' ? 'indigo' :
                            order.status === 'Production' ? 'warning' :
                            order.status === 'Purchase' ? 'purple' :
                            (order.status === 'New Order' || order.status === 'New') ? 'default' : 'default'
                          }>
                            {order.status === 'New' ? 'New Order' : order.status}
                          </Badge>
                          {order.details?.scheduledReason && (
                            <span className="text-[9px] font-black text-amber-900 bg-amber-100 border border-amber-300 px-1 rounded">
                              {order.details.scheduledReason}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Customer & Amount */}
                      <div className="flex items-baseline justify-between gap-2" onClick={() => setSelectedOrder(order)}>
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-slate-900 text-sm truncate">{order.customer}</p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {order.details?.employeeName || 'No rep'} • {order.items} units • {order.date}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-extrabold text-slate-900 text-sm sm:text-base">{order.amount}</p>
                        </div>
                      </div>

                      {/* Delivery Date Tag */}
                      {order.details?.deliveryDate && (
                        <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900 bg-amber-50 border border-amber-200 px-2 py-1 rounded-lg">
                          <Truck className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          <span>Delivery: {new Date(order.details.deliveryDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                        </div>
                      )}

                      {/* Document Status Badges */}
                      <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-slate-100">
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded flex items-center gap-1 ${hasPo ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-400'}`}>
                          <Paperclip className="w-2.5 h-2.5" /> PO
                        </span>
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded flex items-center gap-1 ${hasDrawing ? 'bg-amber-50 text-amber-700 border border-amber-200' : 'bg-slate-100 text-slate-400'}`}>
                          <FileText className="w-2.5 h-2.5" /> Drawing
                        </span>
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded flex items-center gap-1 ${hasChecklist ? 'bg-indigo-50 text-indigo-700 border border-indigo-200' : 'bg-slate-100 text-slate-400'}`}>
                          <Check className="w-2.5 h-2.5" /> Checklist
                        </span>
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded flex items-center gap-1 ${hasOc ? 'bg-pink-50 text-pink-700 border border-pink-200' : 'bg-slate-100 text-slate-400'}`}>
                          <FileCheck2 className="w-2.5 h-2.5" /> QC
                        </span>
                      </div>

                      {/* Card Action Buttons */}
                      <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => setSelectedOrder(order)}
                          className="flex-1 py-2 px-3 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold rounded-lg text-center transition-colors cursor-pointer"
                        >
                          View Details
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOrderForDocUpload(order);
                            setIsDocUploadModalOpen(true);
                          }}
                          className="py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
                          title="Manage Documents"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>Docs</span>
                        </button>
                        {!isSalesExec && (
                          <button
                            type="button"
                            onClick={() => setOrderPendingDelete(order)}
                            className="py-2 px-2.5 bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-bold rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
                            title="Delete Order"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </div>

          {/* DESKTOP TABLE VIEW (Shown on md+ or when Table viewMode is selected) */}
          <div className={`overflow-x-auto ${viewMode === 'cards' ? 'hidden md:block' : 'block'}`}>
            <table className="w-full text-left border-collapse min-w-[900px]">
              <thead className="bg-slate-50 text-[11px] font-bold text-slate-500 uppercase">
                <tr>
                  <th className="px-6 py-3 border-b border-slate-200">Order ID</th>
                  <th className="px-6 py-3 border-b border-slate-200">Customer</th>
                  <th className="px-6 py-3 border-b border-slate-200">Date</th>
                  <th className="px-6 py-3 border-b border-slate-200">Delivery Date</th>
                  <th className="px-6 py-3 border-b border-slate-200">Salesperson</th>
                  <th className="px-6 py-3 border-b border-slate-200">Items</th>
                  <th className="px-6 py-3 border-b border-slate-200">Total Amount</th>
                  <th className="px-6 py-3 border-b border-slate-200">Status</th>
                  <th className="px-6 py-3 border-b border-slate-200">Drawing & Checklist</th>
                  <th className="px-6 py-3 border-b border-slate-200 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {isLoading ? (
                  <tr>
                    <td colSpan={10} className="px-6 py-12 text-center text-slate-500">
                      <div className="flex flex-col items-center justify-center">
                        <Loader2 className="w-8 h-8 text-indigo-500 animate-spin mb-4" />
                        <p>Loading orders...</p>
                      </div>
                    </td>
                  </tr>
                ) : filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-6 py-12 text-center text-slate-500">
                      No orders found matching the selected filters.
                    </td>
                  </tr>
                ) : (
                  paginatedOrders.map((order, i) => (
                    <motion.tr 
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                    transition={{ delay: 0.1 + i * 0.05 }}
                    key={`${order.docId || order.id || 'k'}-${i}`} 
                    className="hover:bg-slate-50 transition-colors cursor-pointer"
                    onClick={() => setSelectedOrder(order)}
                  >
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-bold text-indigo-600 hover:text-indigo-800 cursor-pointer">{order.id}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-800 font-semibold">{order.customer}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-500 font-medium">{order.date}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-semibold text-slate-700">
                    {order.details?.deliveryDate ? (
                      <span className="inline-flex items-center gap-1 bg-amber-50 text-amber-900 border border-amber-200 px-2 py-0.5 rounded text-xs font-extrabold">
                        <Truck className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        {new Date(order.details.deliveryDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                      </span>
                    ) : (
                      <span className="text-slate-400 font-normal italic text-xs">—</span>
                    )}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-600 font-medium">{order.details?.employeeName || '—'}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-600 font-medium">{order.items} units</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-800 font-bold">{order.amount}</td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="flex flex-col gap-1 items-start">
                      <Badge variant={
                        order.status === 'Installation Complete' ? 'success' : 
                        order.status === 'Installation Scheduled' ? 'info' :
                        order.status === 'Dispatched' ? 'success' : 
                        order.status === 'Scheduled Dispatched' ? 'indigo' :
                        order.status === 'Production' ? 'warning' :
                        order.status === 'Purchase' ? 'purple' :
                        (order.status === 'New Order' || order.status === 'New') ? 'default' : 'default'
                      }>
                        {order.status === 'New' ? 'New Order' : order.status}
                      </Badge>
                      {order.details?.scheduledReason && (
                        <span className="text-[10px] font-black text-amber-900 bg-amber-100 border border-amber-300 px-1.5 py-0.5 rounded shadow-2xs">
                          {order.details.scheduledReason}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    {order.details?.drawingFileName && order.details?.checklistFileName ? (
                      <button 
                        onClick={() => { setOrderForDocUpload(order); setIsDocUploadModalOpen(true); }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 transition-colors cursor-pointer"
                        title="Drawing & Checklist attached. Click to view or replace."
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Attached</span>
                      </button>
                    ) : order.details?.drawingFileName ? (
                      <button 
                        onClick={() => { setOrderForDocUpload(order); setIsDocUploadModalOpen(true); }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 transition-colors cursor-pointer"
                        title="Drawing attached, checklist pending. Click to upload checklist."
                      >
                        <Paperclip className="w-3.5 h-3.5 text-amber-600" />
                        <span>Checklist Pending</span>
                      </button>
                    ) : order.details?.checklistFileName ? (
                      <button 
                        onClick={() => { setOrderForDocUpload(order); setIsDocUploadModalOpen(true); }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 transition-colors cursor-pointer"
                        title="Checklist attached, drawing pending. Click to upload drawing."
                      >
                        <FileCheck2 className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Drawing Pending</span>
                      </button>
                    ) : (
                      <button 
                        onClick={() => { setOrderForDocUpload(order); setIsDocUploadModalOpen(true); }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold text-slate-600 bg-slate-50 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-300 border border-slate-200 transition-colors cursor-pointer shadow-2xs"
                        title="Upload Drawing & Customer Checklist"
                      >
                        <Upload className="w-3.5 h-3.5 text-slate-400" />
                        <span>+ Upload Docs</span>
                      </button>
                    )}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium relative" onClick={(e) => e.stopPropagation()}>
                    <div className="inline-flex items-center justify-end gap-1">
                      {!isSalesExec && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveMenuOrderId(null);
                            setOrderPendingDelete(order);
                          }}
                          className="text-rose-500 hover:text-rose-700 p-1.5 rounded-md hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Delete Order"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                      <button 
                        onClick={() => setActiveMenuOrderId(activeMenuOrderId === (order.docId || order.id) ? null : (order.docId || order.id))}
                        className="text-slate-500 hover:text-indigo-600 p-1.5 rounded-md hover:bg-indigo-50 transition-colors cursor-pointer"
                        title="Actions & Scheduled Reason"
                      >
                        <MoreHorizontal className="w-5 h-5" />
                      </button>
                    </div>

                    {activeMenuOrderId === (order.docId || order.id) && (
                      <div className="absolute right-6 top-12 z-50 w-56 bg-white rounded-xl shadow-2xl border border-slate-200 py-2 text-left text-xs space-y-1 animate-fadeIn">
                        <div className="px-3 py-1.5 border-b border-slate-100 font-bold text-slate-800 flex items-center justify-between">
                          <span>Order Actions #{order.id}</span>
                          <button onClick={() => setActiveMenuOrderId(null)} className="text-slate-400 hover:text-slate-600 p-0.5 rounded">
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <button 
                          onClick={() => { setActiveMenuOrderId(null); setSelectedOrder(order); }}
                          className="w-full px-3 py-1.5 hover:bg-indigo-50/70 flex items-center gap-2 text-indigo-700 font-bold cursor-pointer transition-colors"
                        >
                          <FileText className="w-3.5 h-3.5 text-indigo-600" /> View Order Details
                        </button>

                        <button 
                          onClick={() => { setActiveMenuOrderId(null); setOrderForDocUpload(order); setIsDocUploadModalOpen(true); }}
                          className="w-full px-3 py-1.5 hover:bg-indigo-50/70 flex items-center gap-2 text-indigo-700 font-bold cursor-pointer transition-colors"
                        >
                          <FileCheck2 className="w-3.5 h-3.5 text-indigo-600" /> Upload Drawing & Checklist
                        </button>

                        <button 
                          onClick={async () => { 
                            setActiveMenuOrderId(null); 
                            const pData = await getPaymentForOrder(order.id, order.docId);
                            generatePaymentReminderPDF(order, pData);
                          }}
                          className="w-full px-3 py-1.5 hover:bg-amber-50 flex items-center gap-2 text-amber-800 font-bold cursor-pointer transition-colors"
                        >
                          <Download className="w-3.5 h-3.5 text-amber-600" /> Payment Reminder Notice
                        </button>

                        {canResetOrder && !['New Order', 'New', 'Pending'].includes(order.status) && (
                          <button
                            onClick={() => {
                              setActiveMenuOrderId(null);
                              setOrderPendingReset(order);
                            }}
                            className="w-full px-3 py-1.5 hover:bg-rose-50 flex items-center gap-2 text-rose-700 font-bold cursor-pointer transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5 text-rose-600" /> Reset to Pending Dispatch
                          </button>
                        )}

                        {!isSalesExec && (
                          <div className="border-t border-slate-100 pt-1">
                            <button 
                              onClick={() => { setActiveMenuOrderId(null); setOrderPendingDelete(order); }}
                              className="w-full px-3 py-1.5 hover:bg-rose-50 text-rose-600 font-semibold flex items-center gap-2 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5 text-rose-600" /> Delete Order
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </td>
                </motion.tr>
              )))}
              </tbody>
            </table>
          </div>
          <div className="px-4 sm:px-6 py-3.5 bg-white flex flex-col sm:flex-row items-center justify-between gap-3 text-xs sm:text-sm text-slate-500 font-medium border-t border-slate-100">
            <span>
              Showing {totalEntries === 0 ? 0 : startIndex} to {endIndex} of {totalEntries.toLocaleString()} entries
            </span>
            {totalPages > 1 && (
              <div className="flex items-center gap-1 flex-wrap justify-center">
                <button
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  disabled={validCurrentPage === 1}
                  className="px-3 py-1 border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-50 transition-colors text-xs font-semibold cursor-pointer"
                >
                  Prev
                </button>
                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .filter(p => p === 1 || p === totalPages || Math.abs(p - validCurrentPage) <= 2)
                  .reduce((acc: (number | string)[], pageNum, i, arr) => {
                    if (i > 0 && pageNum - (arr[i - 1] as number) > 1) {
                      acc.push('...');
                    }
                    acc.push(pageNum);
                    return acc;
                  }, [])
                  .map((p, idx) =>
                    p === '...' ? (
                      <span key={`dots-${idx}`} className="px-2 py-1 text-slate-400 text-xs">...</span>
                    ) : (
                      <button
                        key={p}
                        onClick={() => setCurrentPage(Number(p))}
                        className={`px-3 py-1 border rounded text-xs font-semibold transition-colors cursor-pointer ${
                          validCurrentPage === p
                            ? 'border-indigo-600 bg-indigo-50 text-indigo-700 shadow-sm'
                            : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                        }`}
                      >
                        {p}
                      </button>
                    )
                  )}
                <button
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  disabled={validCurrentPage === totalPages}
                  className="px-3 py-1 border border-slate-200 rounded hover:bg-slate-50 disabled:opacity-50 transition-colors text-xs font-semibold cursor-pointer"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        </div>
      </motion.div>

      {orderPendingReset && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Reset Order to Pending Dispatch?</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  This will reset <strong>#{orderPendingReset.id}</strong> ({orderPendingReset.customer}) back to <strong>New Order / Pending Dispatch</strong> and clear its scheduled quantities, challans, and installation tracking fields.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isResettingOrder}
                onClick={() => setOrderPendingReset(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isResettingOrder}
                onClick={async () => {
                  setIsResettingOrder(true);
                  try {
                    await resetOrderToPendingDispatch(orderPendingReset);
                    setOrderPendingReset(null);
                  } catch (err: any) {
                    console.error('Reset failed:', err);
                  } finally {
                    setIsResettingOrder(false);
                  }
                }}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60 flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isResettingOrder ? 'Resetting...' : 'Yes, Reset to Pending'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {orderPendingDelete && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Delete Order?</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Are you sure you want to permanently delete <strong>#{orderPendingDelete.id}</strong> ({orderPendingDelete.customer})? This action cannot be undone.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isDeletingOrder}
                onClick={() => setOrderPendingDelete(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingOrder}
                onClick={async () => {
                  setIsDeletingOrder(true);
                  try {
                    await handleDeleteOrder(orderPendingDelete.docId || orderPendingDelete.id);
                    setOrderPendingDelete(null);
                  } finally {
                    setIsDeletingOrder(false);
                  }
                }}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60 flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isDeletingOrder ? 'Deleting...' : 'Yes, Delete Order'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
