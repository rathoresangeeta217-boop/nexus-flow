import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Truck,
  PackageCheck,
  Package,
  Users,
  UserPlus,
  Phone,
  Briefcase,
  Wrench,
  Search,
  X,
  ArrowRight,
  CheckCircle2,
  Clock,
  Calendar,
} from 'lucide-react';
import { StatCard } from '../components/StatCard';
import { Badge } from '../components/Badge';
import { subscribeToOrders, Order } from '../lib/orders';
import {
  Installer,
  subscribeToInstallers,
  deleteInstaller,
  getInstallers,
  saveInstaller,
} from '../lib/installers';
import { DispatchView } from '../components/DispatchView';
import { InstallerModal } from '../components/InstallerModal';

type InstallSection = 'pending' | 'scheduled' | 'history' | 'team';

const PENDING_INSTALL_STATUSES = ['Installation Pending'];
const IN_PROGRESS_INSTALL_STATUSES = ['Installation In Progress'];
const HISTORY_INSTALL_STATUSES = ['Installation Complete', 'Completed'];

export function InstallationTab({ searchQuery = '' }: { searchQuery?: string }) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [installers, setInstallers] = useState<Installer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [activeSection, setActiveSection] = useState<InstallSection>('pending');
  const [localSearch, setLocalSearch] = useState('');
  const [installerFilter, setInstallerFilter] = useState<string>('all');
  const [isInstallerModalOpen, setIsInstallerModalOpen] = useState(false);
  const [selectedInstaller, setSelectedInstaller] = useState<Installer | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);

  const showToast = (msg: string) => {
    const toast = document.createElement('div');
    toast.textContent = msg;
    toast.className =
      'fixed bottom-5 right-5 z-[200] bg-slate-900 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-xl transition-all border border-slate-700';
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 3800);
  };

  useEffect(() => {
    const migrateInstallers = async () => {
      const hasMigrated = localStorage.getItem('migrated_installers_v2');
      if (!hasMigrated) {
        try {
          const currentInstallers = await getInstallers();
          for (const installer of currentInstallers) {
            if (installer.id) {
              await deleteInstaller(installer.id);
            }
          }

          const newInstallers = [
            { name: 'Tek chand', mobileNumber: '', designation: 'Installer', portfolio: '' },
            { name: 'Pawan jangid', mobileNumber: '', designation: 'Installer', portfolio: '' },
            { name: 'Pankaj', mobileNumber: '', designation: 'Installer', portfolio: '' },
          ];

          for (const installer of newInstallers) {
            await saveInstaller(installer);
          }

          localStorage.setItem('migrated_installers_v2', 'true');
        } catch (error) {
          console.error('Migration failed:', error);
        }
      }
    };

    migrateInstallers();
  }, []);

  useEffect(() => {
    let installersUnsubscribe: () => void;
    const unsubscribe = subscribeToOrders((fetchedOrders) => {
      setOrders(fetchedOrders);
      setIsLoading(false);
      setSelectedOrder((current) => {
        if (!current) return null;
        return fetchedOrders.find((o) => o.id === current.id || o.docId === current.docId) || current;
      });
    });
    installersUnsubscribe = subscribeToInstallers((fetchedInstallers) => {
      setInstallers(fetchedInstallers);
    });
    return () => {
      unsubscribe();
      if (installersUnsubscribe) installersUnsubscribe();
    };
  }, []);

  const openInstallView = (order: Order) => {
    setSelectedOrder(order);
  };

  const getInstallBuckets = useMemo(() => {
    const pending: Order[] = [];
    const inProgress: Order[] = [];
    const history: Order[] = [];

    for (const o of orders) {
      const hasInstallationProduct = o.details?.products?.some((p) => p.requiresInstallation) || false;
      const isInstallationStatus = [
        'Installation Pending',
        'Installation In Progress',
        'Installation Complete',
      ].includes(o.status);

      const isReadyForInstall =
        isInstallationStatus ||
        (hasInstallationProduct && ['Dispatched', 'Out for Delivery', 'Delivered', 'Completed'].includes(o.status));

      if (!isReadyForInstall) continue;

      if (IN_PROGRESS_INSTALL_STATUSES.includes(o.status)) {
        inProgress.push(o);
      } else if (
        HISTORY_INSTALL_STATUSES.includes(o.status) ||
        (!isInstallationStatus && hasInstallationProduct && o.status === 'Completed')
      ) {
        history.push(o);
      } else if (
        PENDING_INSTALL_STATUSES.includes(o.status) ||
        (!isInstallationStatus && hasInstallationProduct && ['Dispatched', 'Out for Delivery', 'Delivered'].includes(o.status))
      ) {
        pending.push(o);
      }
    }

    return { pending, inProgress, history };
  }, [orders]);

  const displayedOrders = useMemo(() => {
    if (activeSection === 'team') return [];
    const base =
      activeSection === 'pending'
        ? getInstallBuckets.pending
        : activeSection === 'scheduled'
        ? getInstallBuckets.inProgress
        : getInstallBuckets.history;

    const q = (localSearch || searchQuery).trim().toLowerCase();

    return base.filter((o) => {
      if (installerFilter !== 'all') {
        const assigned = (o.details?.installerName || '').trim().toLowerCase();
        if (assigned !== installerFilter.toLowerCase()) return false;
      }

      if (q) {
        const matchesId = o.id?.toLowerCase().includes(q) || o.docId?.toLowerCase().includes(q);
        const matchesCustomer = o.customer?.toLowerCase().includes(q);
        const matchesProject = o.project?.toLowerCase().includes(q);
        const matchesInstaller = (o.details?.installerName || '').toLowerCase().includes(q);
        if (!matchesId && !matchesCustomer && !matchesProject && !matchesInstaller) return false;
      }
      return true;
    });
  }, [activeSection, getInstallBuckets, localSearch, searchQuery, installerFilter]);

  const handleInstallStageChanged = (target: 'pending' | 'scheduled' | 'history', message?: string) => {
    setSelectedOrder(null);
    setActiveSection(target);
    setInstallerFilter('all');
    if (message) showToast(message);
  };

  const getOrderInstallSummary = (order: Order) => {
    const installProducts = order.details?.products?.filter((p) => p.requiresInstallation) || [];
    const hasDispatchInfo = installProducts.some(
      (p) => p.isDispatched || (p.dispatchedQuantity !== undefined && p.dispatchedQuantity > 0)
    );
    const activeProducts = hasDispatchInfo
      ? installProducts.filter((p) => p.isDispatched || (p.dispatchedQuantity && p.dispatchedQuantity > 0))
      : installProducts;

    const totalInstallQty = activeProducts.reduce((sum, p) => {
      const q =
        p.dispatchedQuantity !== undefined && p.dispatchedQuantity !== null && Number(p.dispatchedQuantity) > 0
          ? Number(p.dispatchedQuantity)
          : Number(p.quantity || 1);
      return sum + q;
    }, 0);

    const isPartial = activeProducts.some(
      (p) =>
        p.dispatchedQuantity !== undefined &&
        p.dispatchedQuantity !== null &&
        p.dispatchedQuantity > 0 &&
        p.dispatchedQuantity < p.quantity
    );

    return {
      itemCount: activeProducts.length,
      totalInstallQty,
      isPartial,
    };
  };

  return (
    <>
      <AnimatePresence mode="wait">
        {selectedOrder ? (
          <motion.div key="dispatch-view">
            <DispatchView
              order={selectedOrder}
              onBack={() => setSelectedOrder(null)}
              isInstallationView={true}
              onStageChanged={handleInstallStageChanged}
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
            {/* Header */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <div>
                <h2 className="text-xl font-bold text-slate-800 tracking-tight">Installation</h2>
                <p className="text-sm text-slate-500 font-medium mt-0.5">
                  Select an installer in Pending → Track in In Progress → Confirm Completion to History.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveSection(activeSection === 'team' ? 'pending' : 'team')}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  activeSection === 'team'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200'
                }`}
              >
                <Users className="w-4 h-4" />
                <span>Installation Team ({installers.length})</span>
              </button>
            </div>

            {/* Interactive 3-Stage Workflow Strip (Matches DispatchedTab) */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => {
                  setActiveSection('pending');
                  setInstallerFilter('all');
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
                      Select installation employee &amp; assign
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-2xl font-black text-slate-900 block leading-none">
                    {getInstallBuckets.pending.length}
                  </span>
                  <span className="text-[10px] font-semibold text-slate-500">orders</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveSection('scheduled');
                  setInstallerFilter('all');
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
                      Step 2 • In Progress
                    </p>
                    <p className="text-xs text-slate-600 truncate mt-0.5">
                      Assigned to installer → Click Confirm Done
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-2xl font-black text-slate-900 block leading-none">
                    {getInstallBuckets.inProgress.length}
                  </span>
                  <span className="text-[10px] font-semibold text-slate-500">orders</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveSection('history');
                  setInstallerFilter('all');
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
                      Completed &amp; submitted installations
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-2xl font-black text-slate-900 block leading-none">
                    {getInstallBuckets.history.length}
                  </span>
                  <span className="text-[10px] font-semibold text-slate-500">orders</span>
                </div>
              </button>
            </div>

            {/* Stats Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
              <StatCard
                title="Pending Installs"
                value={getInstallBuckets.pending.length.toString()}
                icon={<Wrench className="w-4 sm:w-5 h-4 sm:h-5" />}
                colorClass="bg-amber-50 text-amber-600"
              />
              <StatCard
                title="In Progress"
                value={getInstallBuckets.inProgress.length.toString()}
                icon={<Truck className="w-4 sm:w-5 h-4 sm:h-5" />}
                colorClass="bg-indigo-50 text-indigo-600"
              />
              <StatCard
                title="Completed"
                value={getInstallBuckets.history.length.toString()}
                icon={<PackageCheck className="w-4 sm:w-5 h-4 sm:h-5" />}
                colorClass="bg-emerald-50 text-emerald-600"
              />
              <StatCard
                title="Installers"
                value={installers.length.toString()}
                icon={<Users className="w-4 sm:w-5 h-4 sm:h-5" />}
                colorClass="bg-purple-50 text-purple-600"
              />
            </div>

            {/* Main Section Card */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex-1 flex flex-col"
            >
              <div className="bg-white rounded-t-xl border border-slate-200 px-4 sm:px-6 py-4 space-y-3">
                <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="font-bold text-slate-800 text-base">
                      {activeSection === 'pending'
                        ? 'Pending Installation'
                        : activeSection === 'scheduled'
                        ? 'In Progress Installations'
                        : activeSection === 'team'
                        ? 'Installation Team'
                        : 'Completed Installation History'}
                    </h2>
                    {activeSection !== 'team' && (
                      <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                        {displayedOrders.length} shown
                      </span>
                    )}
                  </div>

                  {activeSection === 'team' ? (
                    <button
                      onClick={() => {
                        setSelectedInstaller(null);
                        setIsInstallerModalOpen(true);
                      }}
                      className="flex items-center px-3.5 py-2 bg-indigo-600 text-white text-xs sm:text-sm font-semibold rounded-lg hover:bg-indigo-700 transition-colors cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4 mr-2" />
                      Add Installer
                    </button>
                  ) : (
                    <div className="relative w-full lg:w-72">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={localSearch}
                        onChange={(e) => setLocalSearch(e.target.value)}
                        placeholder="Search order ID, customer, installer..."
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
                  )}
                </div>

                {/* Filter by Installer Employee on In Progress & History */}
                {(activeSection === 'scheduled' || activeSection === 'history') && installers.length > 0 && (
                  <div className="flex items-center gap-2 flex-wrap pt-1">
                    <button
                      type="button"
                      onClick={() => setInstallerFilter('all')}
                      className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                        installerFilter === 'all'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      All Installers
                    </button>
                    {installers.map((inst) => (
                      <button
                        key={inst.id || inst.name}
                        type="button"
                        onClick={() => setInstallerFilter(inst.name)}
                        className={`px-3 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                          installerFilter.toLowerCase() === inst.name.toLowerCase()
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-indigo-50 hover:text-indigo-700'
                        }`}
                      >
                        {inst.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex-1 bg-white border-x border-b border-slate-200 overflow-hidden rounded-b-xl">
                {activeSection === 'team' ? (
                  <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 overflow-y-auto max-h-[600px]">
                    {installers.length === 0 ? (
                      <div className="col-span-full py-12 text-center text-slate-500">
                        No installers added yet. Click "Add Installer" to get started.
                      </div>
                    ) : (
                      installers.map((installer) => (
                        <motion.div
                          key={installer.id}
                          initial={{ opacity: 0, scale: 0.95 }}
                          animate={{ opacity: 1, scale: 1 }}
                          className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm hover:shadow-md transition-shadow flex flex-col"
                        >
                          <div className="p-5 flex items-start gap-4 border-b border-slate-100">
                            {installer.imageUrl ? (
                              <img
                                src={installer.imageUrl}
                                alt={installer.name}
                                className="w-16 h-16 rounded-full object-cover bg-slate-100"
                              />
                            ) : (
                              <div className="w-16 h-16 rounded-full bg-indigo-50 flex items-center justify-center text-indigo-500">
                                <Users className="w-8 h-8" />
                              </div>
                            )}
                            <div>
                              <h3 className="font-bold text-slate-800 text-lg">{installer.name}</h3>
                              <p className="text-sm text-indigo-600 font-medium">
                                {installer.designation || 'Installer'}
                              </p>
                              <div className="flex items-center text-slate-500 mt-1 text-sm">
                                <Phone className="w-3.5 h-3.5 mr-1.5" />
                                {installer.mobileNumber || 'No phone'}
                              </div>
                            </div>
                          </div>
                          {installer.portfolio && (
                            <div className="p-4 bg-slate-50 flex-1">
                              <div className="flex items-center text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
                                <Briefcase className="w-3.5 h-3.5 mr-1.5" />
                                Portfolio &amp; Experience
                              </div>
                              <p className="text-sm text-slate-600 line-clamp-3 whitespace-pre-wrap">
                                {installer.portfolio}
                              </p>
                            </div>
                          )}
                          <div className="p-3 bg-white border-t border-slate-100 flex justify-end gap-2">
                            <button
                              onClick={() => {
                                setSelectedInstaller(installer);
                                setIsInstallerModalOpen(true);
                              }}
                              className="px-3 py-1.5 text-xs font-semibold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 rounded-md transition-colors cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              onClick={async () => {
                                if (confirmingDeleteId === installer.id) {
                                  if (installer.id) await deleteInstaller(installer.id);
                                  setConfirmingDeleteId(null);
                                } else {
                                  setConfirmingDeleteId(installer.id || null);
                                  setTimeout(() => setConfirmingDeleteId(null), 3000);
                                }
                              }}
                              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                                confirmingDeleteId === installer.id
                                  ? 'bg-red-600 text-white hover:bg-red-700'
                                  : 'text-red-600 bg-red-50 hover:bg-red-100'
                              }`}
                            >
                              {confirmingDeleteId === installer.id ? 'Click again to confirm' : 'Remove'}
                            </button>
                          </div>
                        </motion.div>
                      ))
                    )}
                  </div>
                ) : (
                  <>
                    {/* MOBILE CARDS (< md) */}
                    <div className="md:hidden">
                      {isLoading ? (
                        <div className="p-8 text-center text-sm text-slate-500">Loading orders...</div>
                      ) : displayedOrders.length === 0 ? (
                        <div className="p-8 text-center text-sm text-slate-500">No orders found.</div>
                      ) : (
                        <div className="divide-y divide-slate-100 bg-slate-50/40 p-2.5 space-y-2.5">
                          {displayedOrders.map((order) => {
                            const summary = getOrderInstallSummary(order);
                            return (
                              <div
                                key={order.docId || order.id}
                                className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs space-y-2.5"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick={() => openInstallView(order)}
                                    className="font-bold text-sm text-indigo-600 cursor-pointer"
                                  >
                                    #{order.id}
                                  </button>
                                  <Badge
                                    variant={
                                      order.status === 'Completed' || order.status === 'Installation Complete'
                                        ? 'success'
                                        : order.status === 'Installation In Progress'
                                        ? 'indigo'
                                        : 'warning'
                                    }
                                  >
                                    {order.status}
                                  </Badge>
                                </div>

                                <div onClick={() => openInstallView(order)} className="cursor-pointer space-y-1">
                                  <p className="font-bold text-slate-900 text-sm truncate">{order.customer}</p>
                                  <div className="flex items-center justify-between text-xs text-slate-500">
                                    <span>
                                      {summary.totalInstallQty} install units • {order.date}
                                    </span>
                                    <span className="font-bold text-slate-900">{order.amount}</span>
                                  </div>
                                  {order.details?.installerName && (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                                      <Users className="w-3 h-3" />
                                      {order.details.installerName}
                                      {order.details.installationDate ? ` • ${order.details.installationDate}` : ''}
                                    </span>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  onClick={() => openInstallView(order)}
                                  className={`w-full py-2 px-3 text-xs font-bold rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                                    activeSection === 'pending'
                                      ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                                      : activeSection === 'scheduled'
                                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                      : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                                  }`}
                                >
                                  <span>
                                    {activeSection === 'pending'
                                      ? 'Assign Installer'
                                      : activeSection === 'scheduled'
                                      ? 'Confirm Installation Complete'
                                      : 'View Details'}
                                  </span>
                                  <ArrowRight className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* DESKTOP TABLE (md+) */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead className="bg-slate-50 text-[11px] font-bold text-slate-500 uppercase">
                          <tr>
                            <th className="px-5 py-3 border-b border-slate-200">Order ID</th>
                            <th className="px-5 py-3 border-b border-slate-200">Customer</th>
                            <th className="px-5 py-3 border-b border-slate-200">Order Date</th>
                            <th className="px-5 py-3 border-b border-slate-200">Install Items</th>
                            {activeSection !== 'pending' && (
                              <th className="px-5 py-3 border-b border-slate-200">Assigned Installer</th>
                            )}
                            <th className="px-5 py-3 border-b border-slate-200">Amount</th>
                            <th className="px-5 py-3 border-b border-slate-200">Status</th>
                            <th className="px-5 py-3 border-b border-slate-200 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {isLoading ? (
                            <tr>
                              <td
                                colSpan={activeSection !== 'pending' ? 8 : 7}
                                className="px-6 py-10 text-center text-slate-500"
                              >
                                Loading orders...
                              </td>
                            </tr>
                          ) : displayedOrders.length === 0 ? (
                            <tr>
                              <td
                                colSpan={activeSection !== 'pending' ? 8 : 7}
                                className="px-6 py-10 text-center text-slate-500"
                              >
                                No orders found in this section.
                              </td>
                            </tr>
                          ) : (
                            displayedOrders.map((order, i) => {
                              const summary = getOrderInstallSummary(order);
                              return (
                                <motion.tr
                                  initial={{ opacity: 0 }}
                                  animate={{ opacity: 1 }}
                                  transition={{ delay: Math.min(0.25, 0.025 * i) }}
                                  key={`${order.docId || order.id || 'k'}-${i}`}
                                  className="hover:bg-slate-50 transition-colors cursor-pointer"
                                  onClick={() => openInstallView(order)}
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
                                  <td className="px-5 py-4 whitespace-nowrap text-sm text-slate-600">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-semibold text-slate-800 text-xs">
                                        {summary.totalInstallQty} Units
                                      </span>
                                      {summary.isPartial && (
                                        <span className="text-[10px] font-bold bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded border border-amber-200">
                                          Partial
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  {activeSection !== 'pending' && (
                                    <td className="px-5 py-4 whitespace-nowrap">
                                      {order.details?.installerName ? (
                                        <div className="flex flex-col gap-0.5">
                                          <span className="inline-flex items-center gap-1 text-xs font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md w-fit">
                                            <Users className="w-3 h-3 text-indigo-600" />
                                            {order.details.installerName}
                                          </span>
                                          {order.details.installationDate && (
                                            <span className="text-[10px] text-slate-500 flex items-center gap-1">
                                              <Calendar className="w-2.5 h-2.5" />
                                              {order.details.installationDate}
                                            </span>
                                          )}
                                        </div>
                                      ) : (
                                        <span className="text-xs text-slate-400 italic">Unassigned</span>
                                      )}
                                    </td>
                                  )}
                                  <td className="px-5 py-4 whitespace-nowrap text-sm text-slate-800 font-semibold">
                                    {order.amount}
                                  </td>
                                  <td className="px-5 py-4 whitespace-nowrap">
                                    <Badge
                                      variant={
                                        order.status === 'Completed' || order.status === 'Installation Complete'
                                          ? 'success'
                                          : order.status === 'Installation In Progress'
                                          ? 'indigo'
                                          : 'warning'
                                      }
                                    >
                                      {order.status}
                                    </Badge>
                                  </td>
                                  <td
                                    className="px-5 py-4 whitespace-nowrap text-right text-sm font-medium"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => openInstallView(order)}
                                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                                        activeSection === 'pending'
                                          ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                                          : activeSection === 'scheduled'
                                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                          : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200'
                                      }`}
                                    >
                                      <span>
                                        {activeSection === 'pending'
                                          ? 'Select Installer'
                                          : activeSection === 'scheduled'
                                          ? 'Confirm Done'
                                          : 'View Details'}
                                      </span>
                                      <ArrowRight className="w-3 h-3" />
                                    </button>
                                  </td>
                                </motion.tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <InstallerModal
        isOpen={isInstallerModalOpen}
        onClose={() => setIsInstallerModalOpen(false)}
        installer={selectedInstaller}
      />
    </>
  );
}
