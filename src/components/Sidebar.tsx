import { motion } from 'motion/react';
import { 
  ShoppingCart, 
  ShoppingBag, 
  Factory, 
  Truck, 
  CreditCard,
  Settings,
  HelpCircle,
  Hexagon,
  BarChart3
} from 'lucide-react';
import { TabName, ShowroomSubTab } from '../types';
import { cn } from '../lib/utils';
import { useAuth } from '../contexts/AuthContext';
import {
  Users,
  LogOut,
  Wrench,
  FileText,
  Package,
  Boxes,
  Store,
  LayoutDashboard,
  Receipt,
  QrCode,
  ChevronDown
} from 'lucide-react';

const navigation = [
  { name: 'Orders', icon: ShoppingCart, section: 'Operations' },
  { name: 'Purchase', icon: ShoppingBag, section: 'Operations' },
  { name: 'Inventory', icon: Boxes, section: 'Operations' },
  { name: 'Products', icon: Package, section: 'Operations' },
  { name: 'Quotations', icon: FileText, section: 'Operations' },
  { name: 'Showroom', icon: Store, section: 'Operations' },
  { name: 'Production', icon: Factory, section: 'Operations' },
  { name: 'Dispatched', icon: Truck, section: 'Operations' },
  { name: 'Installation', icon: Wrench, section: 'Operations' },
  { name: 'Payments', icon: CreditCard, section: 'Operations' },
  { name: 'Analytics', icon: BarChart3, section: 'Analytics' },
] as const;

const showroomSubTabs: Array<{ id: ShowroomSubTab; label: string; icon: any }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'stock', label: 'Stock', icon: Boxes },
  { id: 'billing', label: 'Billing', icon: Receipt },
  { id: 'scans', label: 'Scans', icon: QrCode },
];

export function Sidebar({
  activeTab,
  setActiveTab,
  showroomSubTab = 'overview',
  setShowroomSubTab
}: {
  activeTab: TabName;
  setActiveTab: (tab: TabName) => void;
  showroomSubTab?: ShowroomSubTab;
  setShowroomSubTab?: (sub: ShowroomSubTab) => void;
}) {
  const { user, profile, signOut } = useAuth();
  return (
        <div className="w-64 bg-slate-900 flex flex-col h-full shrink-0 shadow-xl">
      <div className="p-6 border-b border-slate-800">
        <div className="flex items-center gap-3">
          <div className="font-black text-3xl tracking-tighter" style={{ fontFamily: 'Arial, sans-serif' }}>
            <span style={{ color: '#dca45a' }}>S</span>
            <span style={{ color: '#c33b3b' }}>R</span>
            <span style={{ color: '#dca45a' }}>K</span>
          </div>
          <span className="text-white font-bold text-lg tracking-tight uppercase">Modular</span>
        </div>
        
      </div>
      
            <nav className="flex-1 p-4 space-y-1 overflow-y-auto custom-scrollbar">
        {['Operations', 'Analytics'].map((section) => {
          const filteredNav = navigation.filter(n => {
            if (n.section !== section) return false;
            if (n.name === 'Installation' || n.name === 'Inventory') return true; // All members
            if (profile?.role === 'super_admin') return true;
            if (profile?.role === 'admin') return n.name !== 'Analytics';
            if (profile?.role === 'sales_executive') {
              return n.name === 'Orders' || n.name === 'Showroom' || n.name === 'Payments' || n.name === 'Dispatched';
            }
            return false;
          });

          const showUsers = section === 'Analytics' && profile?.role === 'super_admin';

          if (filteredNav.length === 0 && !showUsers) return null;

          return (
            <div key={section} className="mb-4 first:mt-0 mt-6">
              <div className="text-slate-500 text-[10px] font-bold uppercase tracking-widest px-3 mb-2">
                {section}
              </div>
              {filteredNav.map((item) => {
                const isActive = activeTab === item.name;
                const isShowroom = item.name === 'Showroom';
                return (
                  <div key={item.name} className="contents">
                    <button
                      onClick={() => setActiveTab(item.name as TabName)}
                      className={cn(
                        "w-full flex items-center justify-between gap-3 px-3 py-2.5 transition-colors group cursor-pointer",
                        isActive 
                          ? "bg-indigo-600/10 border-r-4 border-indigo-500 text-indigo-400 font-medium" 
                          : "text-slate-400 hover:bg-slate-800 font-medium"
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {isActive && (
                          <motion.div
                            layoutId="activeTabIndicator"
                            className="hidden"
                            initial={false}
                          />
                        )}
                        <item.icon className={cn(
                          "w-5 h-5 flex-shrink-0 transition-colors opacity-80",
                          isActive ? "text-indigo-400" : "text-slate-400"
                        )} />
                        <span className="truncate">{item.name}</span>
                      </div>
                      {isShowroom && (
                        <ChevronDown
                          className={cn(
                            "w-4 h-4 shrink-0 transition-transform",
                            isActive ? "rotate-180 text-indigo-400" : "text-slate-500"
                          )}
                        />
                      )}
                    </button>

                    {isShowroom && isActive && (
                      <div className="pl-7 pr-2 py-1 space-y-0.5 bg-slate-950/40">
                        {showroomSubTabs.map((sub) => {
                          const SubIcon = sub.icon;
                          const isSubActive = showroomSubTab === sub.id;
                          return (
                            <button
                              key={sub.id}
                              type="button"
                              onClick={() => {
                                setActiveTab('Showroom');
                                setShowroomSubTab?.(sub.id);
                              }}
                              className={cn(
                                "w-full flex items-center gap-2.5 px-3 py-1.5 rounded-md text-xs transition-colors cursor-pointer whitespace-nowrap",
                                isSubActive
                                  ? "bg-indigo-600/20 text-indigo-300 font-semibold"
                                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/70 font-medium"
                              )}
                            >
                              <SubIcon className="w-3.5 h-3.5 shrink-0 opacity-85" />
                              <span>{sub.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
              
              {showUsers && (
                 <button
                    onClick={() => setActiveTab('Users' as TabName)}
                    className={cn(
                      "w-full flex items-center gap-3 px-3 py-2.5 transition-colors group mt-1",
                      activeTab === 'Users' 
                        ? "bg-indigo-600/10 border-r-4 border-indigo-500 text-indigo-400 font-medium" 
                        : "text-slate-400 hover:bg-slate-800 font-medium"
                    )}
                  >
                    <Users className={cn(
                      "w-5 h-5 flex-shrink-0 transition-colors opacity-80",
                      activeTab === 'Users' ? "text-indigo-400" : "text-slate-400"
                    )} />
                    <span>Users</span>
                  </button>
              )}
            </div>
          );
        })}
      </nav>
      <div className="p-4 bg-slate-950 border-t border-slate-900">
        <div className="flex items-center justify-between p-2 rounded-lg bg-slate-800/50 hover:bg-slate-800 transition-colors group cursor-pointer">
          <div className="flex items-center gap-3 overflow-hidden">
            <div className="w-8 h-8 rounded-full bg-indigo-500 flex items-center justify-center text-white shrink-0 font-bold overflow-hidden">
              {user?.photoURL ? (
                <img src={user.photoURL} alt="Profile" className="w-full h-full object-cover" />
              ) : (
                profile?.displayName?.charAt(0).toUpperCase() || 'U'
              )}
            </div>
            <div className="overflow-hidden text-left flex-1">
              <p className="text-xs text-white font-medium truncate">{profile?.displayName}</p>
              <p className="text-[10px] text-slate-400 truncate capitalize">{profile?.role}</p>
            </div>
          </div>
          <button 
            onClick={signOut}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-700 rounded-md transition-colors"
            title="Sign Out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
