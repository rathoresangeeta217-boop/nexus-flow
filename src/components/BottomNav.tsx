import {
  ShoppingCart,
  ShoppingBag,
  Boxes,
  Package,
  FileText,
  Store,
  Factory,
  Truck,
  Wrench,
  CreditCard,
  Wallet,
  BarChart3,
  Users,
  Menu,
} from 'lucide-react';
import { TabName } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { getEffectiveAllowedTabs, PortalTabName } from '../lib/users';
import { cn } from '../lib/utils';

interface BottomNavProps {
  activeTab: TabName;
  setActiveTab: (tab: TabName) => void;
  onOpenMenu?: () => void;
}

const TAB_META: Record<PortalTabName, { icon: any; label: string }> = {
  Orders: { icon: ShoppingCart, label: 'Orders' },
  Purchase: { icon: ShoppingBag, label: 'Purchase' },
  Inventory: { icon: Boxes, label: 'Inventory' },
  Products: { icon: Package, label: 'Products' },
  Quotations: { icon: FileText, label: 'Quotes' },
  Showroom: { icon: Store, label: 'Showroom' },
  Production: { icon: Factory, label: 'Production' },
  Dispatched: { icon: Truck, label: 'Dispatched' },
  Installation: { icon: Wrench, label: 'Install' },
  Payments: { icon: CreditCard, label: 'Payments' },
  Expenses: { icon: Wallet, label: 'Expenses' },
  Analytics: { icon: BarChart3, label: 'Analytics' },
  Users: { icon: Users, label: 'Users' },
};

const QUICK_ACCESS_PRIORITY: PortalTabName[] = [
  'Orders',
  'Quotations',
  'Production',
  'Dispatched',
  'Payments',
  'Expenses',
  'Installation',
  'Inventory',
  'Showroom',
  'Products',
  'Purchase',
  'Analytics',
  'Users',
];

export function BottomNav({ activeTab, setActiveTab, onOpenMenu }: BottomNavProps) {
  const { profile } = useAuth();

  const allowedSet = new Set(getEffectiveAllowedTabs(profile));
  const primaryTabs = QUICK_ACCESS_PRIORITY.filter((tab) => allowedSet.has(tab))
    .slice(0, 4)
    .map((tab) => ({
      name: tab as TabName,
      icon: TAB_META[tab].icon,
      label: TAB_META[tab].label,
    }));

  const isMoreActive = !primaryTabs.some((t) => t.name === activeTab);

  return (
    <nav className="bg-white border-t border-slate-200 px-2 py-1.5 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] flex items-center justify-around safe-area-pb">
      {primaryTabs.map((item) => {
        const isActive = activeTab === item.name;
        return (
          <button
            key={item.name}
            type="button"
            onClick={() => setActiveTab(item.name)}
            className={cn(
              "flex flex-col items-center justify-center flex-1 py-1.5 px-1 rounded-xl transition-all cursor-pointer min-h-[44px]",
              isActive 
                ? "text-indigo-600 font-bold" 
                : "text-slate-500 hover:text-slate-800"
            )}
          >
            <div className={cn(
              "p-1 rounded-lg transition-transform",
              isActive ? "bg-indigo-50 scale-105" : ""
            )}>
              <item.icon className={cn(
                "w-5 h-5",
                isActive ? "text-indigo-600 stroke-[2.2]" : "text-slate-500"
              )} />
            </div>
            <span className={cn(
              "text-[10px] tracking-tight mt-0.5",
              isActive ? "font-bold text-indigo-700" : "font-medium text-slate-500"
            )}>
              {item.label}
            </span>
          </button>
        );
      })}

      {/* "More / Menu" Button that triggers full Mobile Drawer */}
      <button
        type="button"
        onClick={onOpenMenu}
        className={cn(
          "flex flex-col items-center justify-center flex-1 py-1.5 px-1 rounded-xl transition-all cursor-pointer min-h-[44px]",
          isMoreActive 
            ? "text-indigo-600 font-bold" 
            : "text-slate-500 hover:text-slate-800"
        )}
      >
        <div className={cn(
          "p-1 rounded-lg transition-transform",
          isMoreActive ? "bg-indigo-50 scale-105" : ""
        )}>
          <Menu className={cn(
            "w-5 h-5",
            isMoreActive ? "text-indigo-600 stroke-[2.2]" : "text-slate-500"
          )} />
        </div>
        <span className={cn(
          "text-[10px] tracking-tight mt-0.5",
          isMoreActive ? "font-bold text-indigo-700" : "font-medium text-slate-500"
        )}>
          {isMoreActive ? activeTab : 'More'}
        </span>
      </button>
    </nav>
  );
}
