import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Truck, MapPin, PackageCheck, AlertCircle, MoreHorizontal, Filter, Package, AlertTriangle, FileText, Check, X, RotateCcw } from 'lucide-react';
import { StatCard } from '../components/StatCard';
import { Badge } from '../components/Badge';
import { subscribeToOrders, saveOrder, resetOrderToPendingDispatch, Order } from '../lib/orders';
import { DispatchView } from '../components/DispatchView';
import { useAuth } from '../contexts/AuthContext';

export function DispatchedTab({ searchQuery = '' }: { searchQuery?: string }) {
  const { profile } = useAuth();
  const canResetOrder = !profile || profile.role !== 'sales_executive';
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [activeSection, setActiveSection] = useState<'pending' | 'scheduled' | 'history'>('pending');
  const [activeMenuOrderId, setActiveMenuOrderId] = useState<string | null>(null);
  const [orderPendingReset, setOrderPendingReset] = useState<Order | null>(null);
  const [isResettingOrder, setIsResettingOrder] = useState(false);

  const confirmResetToPendingDispatch = async () => {
    if (!orderPendingReset) return;
    const targetOrder = orderPendingReset;
    setIsResettingOrder(true);
    try {
      await resetOrderToPendingDispatch(targetOrder);
      setOrderPendingReset(null);
      setActiveSection('pending');
      const toast = document.createElement('div');
      toast.textContent = `Order #${targetOrder.id} reset to Pending Dispatch`;
      toast.className = 'fixed bottom-5 right-5 z-[200] bg-slate-900 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-xl transition-all border border-slate-700';
      document.body.appendChild(toast);
      setTimeout(() => toast.remove(), 3500);
    } catch (err: any) {
      console.error('Failed to reset order to pending dispatch:', err);
      const toast = document.createElement('div');
      toast.textContent = `Could not reset Order #${targetOrder.id}: ${err?.message || 'Permission or network error'}`;
      toast.className = 'fixed bottom-5 right-5 z-[200] bg-rose-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-xl transition-all border border-rose-500';
      document.body.appendChild(toast);
      setTimeout(() => toast.remove(), 4500);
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

  useEffect(() => {
    const unsubscribe = subscribeToOrders((fetchedOrders) => {
      setOrders(fetchedOrders);
      setIsLoading(false);
      setSelectedOrder(current => {
        if (!current) return null;
        return fetchedOrders.find(o => o.id === current.id || o.docId === current.docId) || current;
      });
    });
    return () => unsubscribe();
  }, []);

  const openDispatchView = (order: Order) => {
    setSelectedOrder(order);
  };

  // Stats
  
  const scheduledStatuses = ['Scheduled Dispatched', 'Shipped', 'Out for Delivery'];
  const historyStatuses = ['Dispatched', 'Installation Pending', 'Installation In Progress', 'Installation Complete', 'Installation Scheduled', 'Delivered', 'Completed'];
  const isPendingDispatchOrder = (status?: string) =>
    !scheduledStatuses.includes(status || '') && !historyStatuses.includes(status || '');

  const displayedOrders = orders.filter(o => {
    if (activeSection === 'pending') {
      if (!isPendingDispatchOrder(o.status)) return false;
    } else if (activeSection === 'scheduled') {
      if (!scheduledStatuses.includes(o.status)) return false;
    } else {
      if (!historyStatuses.includes(o.status)) return false;
    }
    
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matchesId = o.id?.toLowerCase().includes(q) || o.docId?.toLowerCase().includes(q);
      const matchesCustomer = o.customer?.toLowerCase().includes(q);
      const matchesProject = o.project?.toLowerCase().includes(q);
      if (!matchesId && !matchesCustomer && !matchesProject) return false;
    }
    return true;
  });

  const pendingCount = orders.filter(o => isPendingDispatchOrder(o.status)).length;
  const scheduledCount = orders.filter(o => scheduledStatuses.includes(o.status)).length;
  const historyCount = orders.filter(o => historyStatuses.includes(o.status)).length;

  return (
    <AnimatePresence mode="wait">
      {selectedOrder ? (
        <motion.div key="dispatch-view">
          <DispatchView 
            order={selectedOrder} 
            onBack={() => setSelectedOrder(null)} 
          />
        </motion.div>
      ) : (
        <motion.div 
          key="list-view"
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -20 }}
          className="space-y-6 pb-8"
        >
          {/* Action Bar */}
          <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
            <div>
              <h2 className="text-xl font-bold text-slate-800 tracking-tight">Logistics & Dispatch</h2>
              <p className="text-sm text-slate-500 font-medium mt-1">Track outgoing shipments and scheduled dispatches.</p>
            </div>
          </div>

          {/* Stats Grid - 2 cols on mobile, 4 on desktop */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-6">
            <StatCard 
              title="Pending Dispatch" 
              value={pendingCount.toString()} 
              icon={<AlertCircle className="w-4 sm:w-5 h-4 sm:h-5" />}
              colorClass="bg-amber-50 text-amber-600"
            />
            <StatCard 
              title="Scheduled" 
              value={scheduledCount.toString()} 
              icon={<Truck className="w-4 sm:w-5 h-4 sm:h-5" />}
              colorClass="bg-blue-50 text-blue-600"
            />
            <StatCard 
              title="Dispatch History" 
              value={historyCount.toString()} 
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

          {/* Main Table */}
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="flex-1 flex flex-col"
          >
            
          {/* Section Tabs */}
          <div className="flex bg-slate-100 p-1 rounded-xl w-full max-w-xl text-xs sm:text-sm">
            <button
              onClick={() => setActiveSection('pending')}
              className={`flex-1 py-1.5 sm:py-2 font-semibold rounded-lg transition-colors ${
                activeSection === 'pending' 
                  ? 'bg-white text-indigo-700 shadow-sm font-bold' 
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Pending ({pendingCount})
            </button>
            <button
              onClick={() => setActiveSection('scheduled')}
              className={`flex-1 py-1.5 sm:py-2 font-semibold rounded-lg transition-colors ${
                activeSection === 'scheduled' 
                  ? 'bg-white text-indigo-700 shadow-sm font-bold' 
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Scheduled ({scheduledCount})
            </button>
            <button
              onClick={() => setActiveSection('history')}
              className={`flex-1 py-1.5 sm:py-2 font-semibold rounded-lg transition-colors ${
                activeSection === 'history' 
                  ? 'bg-white text-indigo-700 shadow-sm font-bold' 
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              History ({historyCount})
            </button>
          </div>

            <div className="bg-white rounded-t-xl border border-slate-200 flex flex-col lg:flex-row items-start lg:items-center justify-between px-4 sm:px-6 py-4 gap-4 mt-4">
              <h2 className="font-bold text-slate-800">{activeSection === 'pending' ? 'Pending Dispatch' : activeSection === 'scheduled' ? 'Scheduled Dispatches' : 'Dispatch History'}</h2>
              <div className="flex gap-2">
                <button className="px-3 py-1 border border-slate-300 rounded text-xs font-medium text-slate-600 bg-white hover:bg-slate-50">
                  <Filter className="w-3.5 h-3.5 mr-1.5 inline" /> Filters
                </button>
              </div>
            </div>

            <div className="flex-1 bg-white border-x border-b border-slate-200 overflow-visible rounded-b-xl">
              {/* MOBILE DISPATCH CARDS (< md) */}
              <div className="md:hidden">
                {isLoading ? (
                  <div className="p-8 text-center text-sm text-slate-500">Loading orders...</div>
                ) : displayedOrders.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500">No orders found.</div>
                ) : (
                  <div className="divide-y divide-slate-100 bg-slate-50/40 p-2.5 space-y-2.5">
                    {displayedOrders.map((order) => (
                      <div
                        key={order.docId || order.id}
                        className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs space-y-2.5"
                      >
                        <div className="flex items-center justify-between">
                          <button
                            type="button"
                            onClick={() => openDispatchView(order)}
                            className="font-bold text-sm text-indigo-600 hover:text-indigo-800 cursor-pointer"
                          >
                            #{order.id}
                          </button>
                          <div className="flex flex-col items-end gap-1">
                            <Badge variant={
                              order.status === 'Delivered' ? 'success' : 
                              order.status === 'Completed' || order.status === 'Installation Complete' ? 'success' : 
                              order.status === 'Out for Delivery' ? 'purple' :
                              order.status === 'Scheduled Dispatched' ? 'indigo' :
                              order.status === 'Dispatched' ? 'success' : 
                              order.status === 'Installation In Progress' ? 'purple' :
                              order.status === 'Installation Pending' ? 'warning' :
                              order.status === 'New' ? 'info' : 'warning'
                            }>
                              {order.status}
                            </Badge>
                            {order.details?.scheduledReason && (
                              <span className="text-[9px] font-black text-amber-900 bg-amber-100 border border-amber-300 px-1 rounded">
                                {order.details.scheduledReason}
                              </span>
                            )}
                          </div>
                        </div>

                        <div onClick={() => openDispatchView(order)} className="cursor-pointer">
                          <p className="font-bold text-slate-900 text-sm truncate">{order.customer}</p>
                          <div className="flex items-center justify-between mt-1 text-xs text-slate-500">
                            <span>{order.items} Items • {order.date}</span>
                            <span className="font-bold text-slate-900">{order.amount}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => openDispatchView(order)}
                            className="flex-1 py-2 px-3 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold rounded-lg text-center transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                          >
                            <Truck className="w-3.5 h-3.5" />
                            <span>Dispatch / Details</span>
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
                    ))}
                  </div>
                )}
              </div>

              {/* DESKTOP DISPATCH TABLE (md+) */}
              <div className="hidden md:block overflow-x-auto overflow-y-visible">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-50 text-[11px] font-bold text-slate-500 uppercase">
                    <tr>
                      <th className="px-6 py-3 border-b border-slate-200">Order ID</th>
                      <th className="px-6 py-3 border-b border-slate-200">Customer</th>
                      <th className="px-6 py-3 border-b border-slate-200">Date</th>
                      <th className="px-6 py-3 border-b border-slate-200">Items</th>
                      <th className="px-6 py-3 border-b border-slate-200">Amount</th>
                      <th className="px-6 py-3 border-b border-slate-200">Status</th>
                      <th className="px-6 py-3 border-b border-slate-200 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {isLoading ? (
                      <tr><td colSpan={7} className="px-6 py-8 text-center text-slate-500">Loading orders...</td></tr>
                    ) : displayedOrders.length === 0 ? (
                      <tr><td colSpan={7} className="px-6 py-8 text-center text-slate-500">No orders found.</td></tr>
                    ) : (
                      displayedOrders.map((order, i) => (
                        <motion.tr 
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          transition={{ delay: 0.05 * i }}
                          key={`${order.docId || order.id || "k"}-${i}`} 
                          className="hover:bg-slate-50 transition-colors cursor-pointer"
                          onClick={() => openDispatchView(order)}
                        >
                          <td className="px-6 py-4 whitespace-nowrap text-sm font-bold text-indigo-600 hover:text-indigo-800">{order.id}</td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-800 font-semibold">{order.customer}</td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-500">{order.date}</td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-600">{order.items} Items</td>
                          <td className="px-6 py-4 whitespace-nowrap text-sm text-slate-800 font-semibold">{order.amount}</td>
                          <td className="px-6 py-4 whitespace-nowrap">
                            <div className="flex flex-col gap-1 items-start">
                              <Badge variant={
                                order.status === 'Delivered' ? 'success' : 
                                order.status === 'Completed' || order.status === 'Installation Complete' ? 'success' : 
                                order.status === 'Out for Delivery' ? 'purple' :
                                order.status === 'Scheduled Dispatched' ? 'indigo' :
                                order.status === 'Dispatched' ? 'success' : 
                                order.status === 'Installation In Progress' ? 'purple' :
                                order.status === 'Installation Pending' ? 'warning' :
                                order.status === 'New' ? 'info' : 'warning'
                              }>
                                {order.status}
                              </Badge>
                              {order.details?.scheduledReason && (
                                <span className="text-[10px] font-black text-amber-900 bg-amber-100 border border-amber-300 px-1.5 py-0.5 rounded shadow-2xs">
                                  {order.details.scheduledReason}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium relative" onClick={(e) => e.stopPropagation()}>
                            <div className="inline-flex items-center justify-end gap-2">
                              {canResetOrder && activeSection !== 'pending' && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActiveMenuOrderId(null);
                                    setOrderPendingReset(order);
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold transition-colors cursor-pointer"
                                  title="Reset order to Pending Dispatch"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Reset to Pending</span>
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
                              <div className="fixed sm:absolute right-6 top-12 z-50 w-64 bg-white rounded-xl shadow-2xl border border-slate-200 py-2 text-left text-xs space-y-1 animate-fadeIn">
                                <div className="px-3 py-1.5 border-b border-slate-100 font-bold text-slate-800 flex items-center justify-between">
                                  <span>Order Actions #{order.id}</span>
                                  <button onClick={() => setActiveMenuOrderId(null)} className="text-slate-400 hover:text-slate-600 p-0.5 rounded">
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>

                                <button 
                                  onClick={() => { setActiveMenuOrderId(null); openDispatchView(order); }}
                                  className="w-full px-3 py-1.5 hover:bg-indigo-50/70 flex items-center gap-2 text-indigo-700 font-bold cursor-pointer transition-colors"
                                >
                                  <Truck className="w-3.5 h-3.5 text-indigo-600" /> Dispatch / Order Details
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
                                        { code: 'UNSATISFACTION', label: '4. UNSATISFACTION' }
                                      ].map(item => (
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
                                          {order.details?.scheduledReason === item.code && <Check className="w-3.5 h-3.5 text-amber-700" />}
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
                      ))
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
                      This will move <strong>#{orderPendingReset.id}</strong> ({orderPendingReset.customer}) back to <strong>Pending Dispatch</strong> and clear its scheduled/dispatched quantities, delivery challans, and approval flags.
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
