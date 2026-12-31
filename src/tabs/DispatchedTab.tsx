import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Truck,
  PackageCheck,
  AlertCircle,
  MoreHorizontal,
  Package,
  AlertTriangle,
  FileText,
  Check,
  X,
  RotateCcw,
  Wrench,
  Calendar,
  ArrowRight,
  Search,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { StatCard } from '../components/StatCard';
import { Badge } from '../components/Badge';
import { subscribeToOrders, saveOrder, resetOrderToPendingDispatch, Order } from '../lib/orders';
import { DispatchView } from '../components/DispatchView';
import { useAuth } from '../contexts/AuthContext';

type DispatchSection = 'pending' | 'scheduled' | 'history';
type DispatchQuickFilter = 'all' | 'challan_ready';

const SCHEDULED_STATUSES = ['Scheduled Dispatched', 'Shipped', 'Out for Delivery'];
const HISTORY_STATUSES = [
  'Dispatched',
  'Installation Pending',
  'Installation In Progress',
  'Installation Complete',
  'Installation Scheduled',
  'Delivered',
  'Completed',
];

const isPendingDispatchOrder = (status?: string) =>
  !SCHEDULED_STATUSES.includes(status || '') && !HISTORY_STATUSES.includes(status || '');

const parseAnyDate = (val: any): Date | null => {
  if (!val) return null;
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  if (typeof val === 'object') {
    if (typeof val.toDate === 'function') {
      const d = val.toDate();
      return isNaN(d.getTime()) ? null : d;
    }
    if (typeof val.seconds === 'number') return new Date(val.seconds * 1000);
    if (typeof val._seconds === 'number') return new Date(val._seconds * 1000);
  }
  const d = new Date(val);
  return isNaN(d.getTime()) ? null : d;
};

const formatShortDate = (val: any): string => {
  const d = parseAnyDate(val);
  if (!d) return '-';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const getOrderDispatchMeta = (order: Order) => {
  const products = Array.isArray(order.details?.products) ? order.details.products : [];
  const challans = Array.isArray(order.details?.deliveryChallans) ? order.details.deliveryChallans : [];
  const archived = Array.isArray(order.details?.archivedChallans) ? order.details.archivedChallans : [];

  const totalUnits = products.reduce((sum, p) => sum + Math.max(1, Number(p.quantity) || 1), 0) || order.items || 0;
  const selectedUnits = products.reduce((sum, p) => {
    const qty = Math.max(1, Number(p.quantity) || 1);
    if (p.isDispatched) {
      const dq = Number(p.dispatchedQuantity) || qty;
      return sum + Math.min(qty, dq);
    }
    if ((Number(p.dispatchedQuantity) || 0) > 0) {
      return sum + Math.min(qty, Number(p.dispatchedQuantity) || 0);
    }
    return sum;
  }, 0);

  const challanUnits = challans.reduce(
    (sum, ch) => sum + (ch.items || []).reduce((s, it) => s + (Number(it.quantity) || 0), 0),
    0
  );

  const effectiveDispatchedUnits = Math.max(selectedUnits, challanUnits);
  const isPartial =
    totalUnits > 0 && effectiveDispatchedUnits > 0 && effectiveDispatchedUnits < totalUnits;

  const installationItemsCount = products.filter((p) => p.requiresInstallation).length;
  const hasInstallation =
    installationItemsCount > 0 || (order.status || '').includes('Installation');

  const hasChallanDownloaded =
    order.details?.challanDownloadedForCurrentBatch !== undefined
      ? Boolean(order.details.challanDownloadedForCurrentBatch)
      : challans.length > 0;

  // Earliest challan or recorded dispatch date
  const allChallanDates = [...archived, ...challans]
    .map((c) => parseAnyDate(c.createdAt))
    .filter((d): d is Date => Boolean(d))
    .sort((a, b) => a.getTime() - b.getTime());

  const firstChallanDate =
    parseAnyDate(order.details?.firstChallanDate) ||
    allChallanDates[0] ||
    (HISTORY_STATUSES.includes(order.status)
      ? parseAnyDate(order.details?.dispatchedConfirmedAt) ||
        parseAnyDate(order.details?.deliveryDate) ||
        parseAnyDate(order.details?.challanApprovedAt) ||
        parseAnyDate(order.updatedAt)
      : null);

  return {
    totalItemsCount: products.length || order.items || 0,
    totalUnits,
    effectiveDispatchedUnits,
    isPartial,
    hasInstallation,
    installationItemsCount,
    hasChallanDownloaded,
    challansCount: challans.length,
    firstChallanDate,
  };
};

export function DispatchedTab({ searchQuery = '' }: { searchQuery?: string }) {
  const { profile } = useAuth();
  const canResetOrder = !profile || profile.role !== 'sales_executive';
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [activeSection, setActiveSection] = useState<DispatchSection>('pending');
  const [quickFilter, setQuickFilter] = useState<DispatchQuickFilter>('all');
  const [localSearch, setLocalSearch] = useState('');
  const [activeMenuOrderId, setActiveMenuOrderId] = useState<string | null>(null);
  const [orderPendingReset, setOrderPendingReset] = useState<Order | null>(null);
  const [isResettingOrder, setIsResettingOrder] = useState(false);

  const showToast = (msg: string, isError = false) => {
    const toast = document.createElement('div');
    toast.textContent = msg;
    toast.className = isError
      ? 'fixed bottom-5 right-5 z-[200] bg-rose-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-xl transition-all border border-rose-500'
      : 'fixed bottom-5 right-5 z-[200] bg-slate-900 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-xl transition-all border border-slate-700';
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 3800);
  };

  const confirmResetToPendingDispatch = async () => {
    if (!orderPendingReset) return;
    const targetOrder = orderPendingReset;
    setIsResettingOrder(true);
    try {
      await resetOrderToPendingDispatch(targetOrder);
      setOrderPendingReset(null);
      setActiveSection('pending');
      showToast(`Order #${targetOrder.id} reset to Pending Dispatch (challan history archived).`);
    } catch (err: any) {
      console.error('Failed to reset order to pending dispatch:', err);
      showToast(
        `Could not reset Order #${targetOrder.id}: ${err?.message || 'Permission or network error'}`,
        true
      );
    } finally {
      setIsResettingOrder(false);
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
          scheduledReason: reason,
        },
      };
      if (reason && (!order.status || order.status === 'New Order' || order.status === 'New')) {
        updated.status = 'Scheduled Dispatched';
      }
      await saveOrder(updated);
      showToast(
        reason
          ? `Scheduled Reason updated to "${reason}" for Order #${order.id}`
          : `Scheduled Reason cleared for Order #${order.id}`
      );
    } catch (err) {
      console.error('Failed to update scheduled reason:', err);
    }
  };

  useEffect(() => {
    const unsubscribe = subscribeToOrders((fetchedOrders) => {
      setOrders(fetchedOrders);
      setIsLoading(false);
      setSelectedOrder((current) => {
        if (!current) return null;
        return fetchedOrders.find((o) => o.id === current.id || o.docId === current.docId) || current;
      });
    });
    return () => unsubscribe();
  }, []);

  const openDispatchView = (order: Order) => {
    setSelectedOrder(order);
  };

  const pendingOrders = useMemo(
    () => orders.filter((o) => isPendingDispatchOrder(o.status)),
    [orders]
  );
  const scheduledOrders = useMemo(
    () => orders.filter((o) => SCHEDULED_STATUSES.includes(o.status)),
    [orders]
  );
  const historyOrders = useMemo(
    () => orders.filter((o) => HISTORY_STATUSES.includes(o.status)),
    [orders]
  );

  const displayedOrders = useMemo(() => {
    const base =
      activeSection === 'pending'
        ? pendingOrders
        : activeSection === 'scheduled'
        ? scheduledOrders
        : historyOrders;

    const q = (localSearch || searchQuery).trim().toLowerCase();

    return base.filter((o) => {
      if (q) {
        const matchesId = o.id?.toLowerCase().includes(q) || o.docId?.toLowerCase().includes(q);
        const matchesCustomer = o.customer?.toLowerCase().includes(q);
        const matchesProject = o.project?.toLowerCase().includes(q);
        const matchesEmployee = (o.employee || o.details?.employeeName || '').toLowerCase().includes(q);
        if (!matchesId && !matchesCustomer && !matchesProject && !matchesEmployee) return false;
      }

      if (quickFilter === 'challan_ready') {
        const meta = getOrderDispatchMeta(o);
        if (!meta.hasChallanDownloaded) return false;
      }

      return true;
    });
  }, [activeSection, pendingOrders, scheduledOrders, historyOrders, localSearch, searchQuery, quickFilter]);

  const handleStageChanged = (targetStage: DispatchSection, message?: string) => {
    setSelectedOrder(null);
    setActiveSection(targetStage);
    setQuickFilter('all');
    if (message) showToast(message);
  };

  return (
    <AnimatePresence mode="wait">
      {selectedOrder ? (
        <motion.div key="dispatch-view">
          <DispatchView
            order={selectedOrder}
            onBack={() => setSelectedOrder(null)}
            onStageChanged={handleStageChanged}
          />
        </motion.div>
      ) : (
        <motion.div
          key="list-view"
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -20 }}
          className="space-y-5 pb-8"
        >
          {/* Header & Workflow Guide */}
          <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
            <div>
              <h2 className="text-xl font-bold text-slate-800 tracking-tight">Logistics & Dispatch</h2>
              <p className="text-sm text-slate-500 font-medium mt-0.5">
                Select items & installation in Pending → Download Challan & Reminder in Scheduled → Confirm Dispatch to History & Installation.
              </p>
            </div>
          </div>

          {/* Interactive 3-Stage Workflow Strip */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => {
                setActiveSection('pending');
                setQuickFilter('all');
              }}
              className={`text-left p-4 rounded-xl border-2 transition-all cursor-pointer flex items-center justify-between gap-3 ${
                activeSection === 'pending'
                  ? 'bg-amber-50/70 border-amber-400 shadow-sm ring-2 ring-amber-200/60'
                  : 'bg-white border-slate-200 hover:border-amber-300 hover:bg-amber-50/30'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 font-black text-sm border border-amber-200">
                  1
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-amber-800">
                    Step 1 • Pending
                  </p>
                  <p className="text-xs text-slate-600 truncate mt-0.5">
                    Select items, Full/Partial qty & installation
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className="text-2xl font-black text-slate-900 block leading-none">
                  {pendingOrders.length}
                </span>
                <span className="text-[10px] font-semibold text-slate-500">orders</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveSection('scheduled');
                setQuickFilter('all');
              }}
              className={`text-left p-4 rounded-xl border-2 transition-all cursor-pointer flex items-center justify-between gap-3 ${
                activeSection === 'scheduled'
                  ? 'bg-indigo-50/70 border-indigo-500 shadow-sm ring-2 ring-indigo-200/60'
                  : 'bg-white border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/30'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0 font-black text-sm border border-indigo-200">
                  2
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-indigo-800">
                    Step 2 • Scheduled
                  </p>
                  <p className="text-xs text-slate-600 truncate mt-0.5">
                    Challan, Payment Reminder & Confirm Dispatch
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className="text-2xl font-black text-slate-900 block leading-none">
                  {scheduledOrders.length}
                </span>
                <span className="text-[10px] font-semibold text-slate-500">orders</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveSection('history');
                setQuickFilter('all');
              }}
              className={`text-left p-4 rounded-xl border-2 transition-all cursor-pointer flex items-center justify-between gap-3 ${
                activeSection === 'history'
                  ? 'bg-emerald-50/70 border-emerald-500 shadow-sm ring-2 ring-emerald-200/60'
                  : 'bg-white border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/30'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 font-black text-sm border border-emerald-200">
                  3
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-emerald-800">
                    Step 3 • History
                  </p>
                  <p className="text-xs text-slate-600 truncate mt-0.5">
                    Confirmed dispatches & sent to Installation
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <span className="text-2xl font-black text-slate-900 block leading-none">
                  {historyOrders.length}
                </span>
                <span className="text-[10px] font-semibold text-slate-500">orders</span>
              </div>
            </button>
          </div>

          {/* Stats Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
            <StatCard
              title="Pending Dispatch"
              value={pendingOrders.length.toString()}
              icon={<AlertCircle className="w-4 sm:w-5 h-4 sm:h-5" />}
              colorClass="bg-amber-50 text-amber-600"
            />
            <StatCard
              title="Scheduled"
              value={scheduledOrders.length.toString()}
              icon={<Truck className="w-4 sm:w-5 h-4 sm:h-5" />}
              colorClass="bg-blue-50 text-blue-600"
            />
            <StatCard
              title="Dispatch History"
              value={historyOrders.length.toString()}
              icon={<PackageCheck className="w-4 sm:w-5 h-4 sm:h-5" />}
              colorClass="bg-emerald-50 text-emerald-600"
            />
            <StatCard
              title="Total Orders"
              value={orders.length.toString()}
              icon={<Package className="w-4 sm:w-5 h-4 sm:h-5" />}
              colorClass="bg-indigo-50 text-indigo-600"
            />
          </div>

          {/* Main Section Card */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex-1 flex flex-col"
          >
            {/* Toolbar: Title, Quick Filter Pills & Search */}
            <div className="bg-white rounded-t-xl border border-slate-200 px-4 sm:px-6 py-4 space-y-3">
              <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h2 className="font-bold text-slate-800 text-base">
                    {activeSection === 'pending'
                      ? 'Pending Dispatch Orders'
                      : activeSection === 'scheduled'
                      ? 'Scheduled for Dispatch'
                      : 'Confirmed Dispatch History'}
                  </h2>
                  <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                    {displayedOrders.length} shown
                  </span>
                </div>

                {/* Search Box */}
                <div className="relative w-full lg:w-72">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={localSearch}
                    onChange={(e) => setLocalSearch(e.target.value)}
                    placeholder="Search order ID, customer, employee..."
                    className="w-full pl-9 pr-8 py-1.5 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
                  />
                  {localSearch && (
                    <button
                      type="button"
                      onClick={() => setLocalSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Quick Filter Pills (Scheduled only) */}
              {activeSection === 'scheduled' && (
                <div className="flex items-center gap-2 flex-wrap pt-1">
                  <button
                    type="button"
                    onClick={() => setQuickFilter('all')}
                    className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                      quickFilter === 'all'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickFilter('challan_ready')}
                    className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                      quickFilter === 'challan_ready'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-emerald-50 hover:text-emerald-700'
                    }`}
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    Challan Downloaded
                  </button>
                </div>
              )}
            </div>

            <div className="flex-1 bg-white border-x border-b border-slate-200 overflow-visible rounded-b-xl">
              {/* MOBILE CARDS (< md) */}
              <div className="md:hidden">
                {isLoading ? (
                  <div className="p-8 text-center text-sm text-slate-500">Loading orders...</div>
                ) : displayedOrders.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No orders found in this section.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 bg-slate-50/40 p-2.5 space-y-2.5">
                    {displayedOrders.map((order) => {
                      const meta = getOrderDispatchMeta(order);
                      return (
                        <div
                          key={order.docId || order.id}
                          className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => openDispatchView(order)}
                              className="font-bold text-sm text-indigo-600 hover:text-indigo-800 cursor-pointer"
                            >
                              #{order.id}
                            </button>
                            <div className="flex flex-col items-end gap-1">
                              <Badge
                                variant={
                                  order.status === 'Delivered' ||
                                  order.status === 'Completed' ||
                                  order.status === 'Installation Complete' ||
                                  order.status === 'Dispatched'
                                    ? 'success'
                                    : order.status === 'Out for Delivery' ||
                                      order.status === 'Installation In Progress'
                                    ? 'purple'
                                    : order.status === 'Scheduled Dispatched'
                                    ? 'indigo'
                                    : order.status === 'New'
                                    ? 'info'
                                    : 'warning'
                                }
                              >
                                {order.status}
                              </Badge>
                              {order.details?.scheduledReason && (
                                <span className="text-[9px] font-black text-amber-900 bg-amber-100 border border-amber-300 px-1.5 py-0.5 rounded">
                                  {order.details.scheduledReason}
                                </span>
                              )}
                            </div>
                          </div>

                          <div onClick={() => openDispatchView(order)} className="cursor-pointer space-y-1.5">
                            <p className="font-bold text-slate-900 text-sm truncate">{order.customer}</p>
                            <div className="flex items-center justify-between text-xs text-slate-500">
                              <span>
                                {meta.totalItemsCount} Items ({meta.totalUnits} qty) • {order.date}
                              </span>
                              <span className="font-bold text-slate-900">{order.amount}</span>
                            </div>

                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                              {meta.hasInstallation && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                                  <Wrench className="w-2.5 h-2.5" />
                                  Install ({meta.installationItemsCount || 'Yes'})
                                </span>
                              )}
                              {meta.isPartial && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-50 text-purple-800 border border-purple-200">
                                  Partial ({meta.effectiveDispatchedUnits}/{meta.totalUnits})
                                </span>
                              )}
                              {activeSection === 'scheduled' && (
                                <span
                                  className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                    meta.hasChallanDownloaded
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-slate-100 text-slate-600 border-slate-200'
                                  }`}
                                >
                                  {meta.hasChallanDownloaded ? (
                                    <>
                                      <CheckCircle2 className="w-2.5 h-2.5" /> Challan Downloaded
                                    </>
                                  ) : (
                                    <>
                                      <Clock className="w-2.5 h-2.5" /> Challan Pending
                                    </>
                                  )}
                                </span>
                              )}
                              {activeSection === 'history' && meta.firstChallanDate && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                                  <Calendar className="w-2.5 h-2.5" />
                                  1st Challan: {formatShortDate(meta.firstChallanDate)}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                            <button
                              type="button"
                              onClick={() => openDispatchView(order)}
                              className={`flex-1 py-2 px-3 text-xs font-bold rounded-lg text-center transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                                activeSection === 'pending'
                                  ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'
                                  : activeSection === 'scheduled'
                                  ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                                  : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                              }`}
                            >
                              <Truck className="w-3.5 h-3.5" />
                              <span>
                                {activeSection === 'pending'
                                  ? 'Select Items & Schedule'
                                  : activeSection === 'scheduled'
                                  ? meta.hasChallanDownloaded
                                    ? 'Confirm Dispatch'
                                    : 'Challan & Confirm'
                                  : 'View History / Challans'}
                              </span>
                            </button>
                            {canResetOrder && activeSection !== 'pending' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOrderPendingReset(order);
                                }}
                                className="py-2 px-3 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1"
                                title="Reset to Pending Dispatch"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Reset</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* DESKTOP TABLE (md+) */}
              <div className="hidden md:block overflow-x-auto overflow-y-visible">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-50 text-[11px] font-bold text-slate-500 uppercase">
                    <tr>
                      <th className="px-5 py-3 border-b border-slate-200">Order ID</th>
                      <th className="px-5 py-3 border-b border-slate-200">Customer</th>
                      <th className="px-5 py-3 border-b border-slate-200">Order Date</th>
                      {activeSection === 'history' && (
                        <th className="px-5 py-3 border-b border-slate-200">First Challan Date</th>
                      )}
                      <th className="px-5 py-3 border-b border-slate-200">Items & Flags</th>
                      <th className="px-5 py-3 border-b border-slate-200">Amount</th>
                      <th className="px-5 py-3 border-b border-slate-200">Status</th>
                      <th className="px-5 py-3 border-b border-slate-200 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {isLoading ? (
                      <tr>
                        <td
                          colSpan={activeSection === 'history' ? 8 : 7}
                          className="px-6 py-10 text-center text-slate-500"
                        >
                          Loading orders...
                        </td>
                      </tr>
                    ) : displayedOrders.length === 0 ? (
                      <tr>
                        <td
                          colSpan={activeSection === 'history' ? 8 : 7}
                          className="px-6 py-10 text-center text-slate-500"
                        >
                          No orders found in this section.
                        </td>
                      </tr>
                    ) : (
                      displayedOrders.map((order, i) => {
                        const meta = getOrderDispatchMeta(order);
                        return (
                          <motion.tr
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ delay: Math.min(0.3, 0.025 * i) }}
                            key={`${order.docId || order.id || 'k'}-${i}`}
                            className="hover:bg-slate-50/90 transition-colors cursor-pointer"
                            onClick={() => openDispatchView(order)}
                          >
                            <td className="px-5 py-4 whitespace-nowrap text-sm font-bold text-indigo-600 hover:text-indigo-800">
                              {order.id}
                            </td>
                            <td className="px-5 py-4 text-sm text-slate-800 font-semibold max-w-[230px] truncate">
                              {order.customer}
                            </td>
                            <td className="px-5 py-4 whitespace-nowrap text-xs text-slate-500 font-medium">
                              {order.date}
                            </td>
                            {activeSection === 'history' && (
                              <td className="px-5 py-4 whitespace-nowrap text-xs font-semibold text-slate-700">
                                {meta.firstChallanDate ? (
                                  <span className="inline-flex items-center gap-1 text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                                    <Calendar className="w-3 h-3 text-emerald-600" />
                                    {formatShortDate(meta.firstChallanDate)}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">-</span>
                                )}
                              </td>
                            )}
                            <td className="px-5 py-4 whitespace-nowrap">
                              <div className="flex flex-col gap-1 items-start">
                                <span className="text-xs font-semibold text-slate-700">
                                  {meta.totalItemsCount} items • {meta.totalUnits} qty
                                </span>
                                <div className="flex flex-wrap gap-1">
                                  {meta.isPartial && (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-50 text-purple-800 border border-purple-200">
                                      Partial ({meta.effectiveDispatchedUnits}/{meta.totalUnits})
                                    </span>
                                  )}
                                  {meta.hasInstallation && (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                                      <Wrench className="w-2.5 h-2.5" />
                                      Installation
                                    </span>
                                  )}
                                  {activeSection === 'scheduled' && (
                                    <span
                                      className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                                        meta.hasChallanDownloaded
                                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                          : 'bg-slate-100 text-slate-600 border-slate-200'
                                      }`}
                                    >
                                      {meta.hasChallanDownloaded ? 'Challan ✓' : 'Challan Pending'}
                                    </span>
                                  )}
                                  {activeSection === 'history' && meta.challansCount > 0 && (
                                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                                      {meta.challansCount} Challan{meta.challansCount === 1 ? '' : 's'}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="px-5 py-4 whitespace-nowrap text-sm text-slate-800 font-semibold">
                              {order.amount}
                            </td>
                            <td className="px-5 py-4 whitespace-nowrap">
                              <div className="flex flex-col gap-1 items-start">
                                <Badge
                                  variant={
                                    order.status === 'Delivered' ||
                                    order.status === 'Completed' ||
                                    order.status === 'Installation Complete' ||
                                    order.status === 'Dispatched'
                                      ? 'success'
                                      : order.status === 'Out for Delivery' ||
                                        order.status === 'Installation In Progress'
                                      ? 'purple'
                                      : order.status === 'Scheduled Dispatched'
                                      ? 'indigo'
                                      : order.status === 'New'
                                      ? 'info'
                                      : 'warning'
                                  }
                                >
                                  {order.status}
                                </Badge>
                                {order.details?.scheduledReason && (
                                  <span className="text-[10px] font-black text-amber-900 bg-amber-100 border border-amber-300 px-1.5 py-0.5 rounded shadow-2xs">
                                    {order.details.scheduledReason}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td
                              className="px-5 py-4 whitespace-nowrap text-right text-sm font-medium relative"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => openDispatchView(order)}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                                    activeSection === 'pending'
                                      ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                                      : activeSection === 'scheduled'
                                      ? meta.hasChallanDownloaded
                                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                        : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200'
                                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200'
                                  }`}
                                >
                                  <span>
                                    {activeSection === 'pending'
                                      ? 'Select & Schedule'
                                      : activeSection === 'scheduled'
                                      ? meta.hasChallanDownloaded
                                        ? 'Confirm Dispatch'
                                        : 'Challan / Confirm'
                                      : 'View Details'}
                                  </span>
                                  <ArrowRight className="w-3 h-3" />
                                </button>

                                {canResetOrder && activeSection !== 'pending' && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setActiveMenuOrderId(null);
                                      setOrderPendingReset(order);
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold transition-colors cursor-pointer"
                                    title="Reset order to Pending Dispatch"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                  </button>
                                )}

                                <button
                                  onClick={() =>
                                    setActiveMenuOrderId(
                                      activeMenuOrderId === (order.docId || order.id)
                                        ? null
                                        : order.docId || order.id
                                    )
                                  }
                                  className="text-slate-500 hover:text-indigo-600 p-1.5 rounded-md hover:bg-indigo-50 transition-colors cursor-pointer"
                                  title="More Actions & Scheduled Reason"
                                >
                                  <MoreHorizontal className="w-4 h-4" />
                                </button>
                              </div>

                              {activeMenuOrderId === (order.docId || order.id) && (
                                <div className="fixed sm:absolute right-6 top-12 z-50 w-64 bg-white rounded-xl shadow-2xl border border-slate-200 py-2 text-left text-xs space-y-1">
                                  <div className="px-3 py-1.5 border-b border-slate-100 font-bold text-slate-800 flex items-center justify-between">
                                    <span>Order Actions #{order.id}</span>
                                    <button
                                      onClick={() => setActiveMenuOrderId(null)}
                                      className="text-slate-400 hover:text-slate-600 p-0.5 rounded"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>

                                  <button
                                    onClick={() => {
                                      setActiveMenuOrderId(null);
                                      openDispatchView(order);
                                    }}
                                    className="w-full px-3 py-1.5 hover:bg-indigo-50/70 flex items-center gap-2 text-indigo-700 font-bold cursor-pointer transition-colors"
                                  >
                                    <Truck className="w-3.5 h-3.5 text-indigo-600" /> Open Dispatch Window
                                  </button>

                                  {canResetOrder && activeSection !== 'pending' && (
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setActiveMenuOrderId(null);
                                        setOrderPendingReset(order);
                                      }}
                                      className="w-full px-3 py-1.5 hover:bg-rose-50 flex items-center gap-2 text-rose-700 font-bold cursor-pointer transition-colors"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5 text-rose-600" /> Reset to Pending Dispatch
                                    </button>
                                  )}

                                  {activeSection === 'scheduled' && (
                                    <div className="border-t border-slate-100 my-1 pt-1.5 px-3">
                                      <p className="text-[10px] font-black text-amber-900 uppercase tracking-wider mb-1 flex items-center gap-1">
                                        <AlertTriangle className="w-3 h-3 text-amber-600" /> Set Scheduled Reason:
                                      </p>
                                      <div className="space-y-0.5">
                                        {[
                                          { code: 'CUSTOMER ISSUE', label: '1. CUSTOMER ISSUE' },
                                          { code: 'LOGISTIC ISSUE', label: '2. LOGISTIC ISSUE' },
                                          { code: 'PAYMENT DELAY', label: '3. PAYMENT DELAY' },
                                          { code: 'UNSATISFACTION', label: '4. UNSATISFACTION' },
                                        ].map((item) => (
                                          <button
                                            key={item.code}
                                            onClick={(e) => handleSelectScheduledReason(order, item.code, e)}
                                            className={`w-full text-left px-2 py-1.5 rounded font-bold transition-all text-[11px] cursor-pointer flex items-center justify-between ${
                                              order.details?.scheduledReason === item.code
                                                ? 'bg-amber-100 text-amber-950 font-black border border-amber-300'
                                                : 'hover:bg-amber-50 text-slate-700'
                                            }`}
                                          >
                                            <span>{item.label}</span>
                                            {order.details?.scheduledReason === item.code && (
                                              <Check className="w-3.5 h-3.5 text-amber-700" />
                                            )}
                                          </button>
                                        ))}
                                        {order.details?.scheduledReason && (
                                          <button
                                            onClick={(e) => handleSelectScheduledReason(order, '', e)}
                                            className="w-full text-left px-2 py-1 hover:bg-rose-50 text-rose-600 rounded font-semibold text-[10px] cursor-pointer mt-1"
                                          >
                                            ✕ Clear Scheduled Reason
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>
                          </motion.tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </motion.div>

          {/* In-App Confirmation Modal for Reset to Pending Dispatch */}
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
                      This will move <strong>#{orderPendingReset.id}</strong> ({orderPendingReset.customer}) back to{' '}
                      <strong>Pending Dispatch</strong> so items can be re-scheduled. Past challan history and First Challan Date are preserved in the archive.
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
                    onClick={() => void confirmResetToPendingDispatch()}
                    className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60 flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{isResettingOrder ? 'Resetting...' : 'Yes, Reset to Pending'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
