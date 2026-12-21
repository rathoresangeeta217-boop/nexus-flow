
import { useState, useEffect, useRef } from 'react';
import { ScanLine } from 'lucide-react';
import { Sidebar } from './components/Sidebar';
import { BottomNav } from './components/BottomNav';
import { Header } from './components/Header';
import { MobileDrawer } from './components/MobileDrawer';
import { OrdersTab } from './tabs/OrdersTab';
import { PurchaseTab } from './tabs/PurchaseTab';
import { ProductsTab } from './tabs/ProductsTab';
import { QuotationsTab } from './tabs/QuotationsTab';
import { ShowroomTab } from './tabs/ShowroomTab';
import { StorefrontTab } from './tabs/StorefrontTab';
import { ProductionTab } from './tabs/ProductionTab';
import { DispatchedTab } from './tabs/DispatchedTab';
import { InstallationTab } from './tabs/InstallationTab';
import { PaymentsTab } from './tabs/PaymentsTab';
import { AnalyticsTab } from './tabs/AnalyticsTab';
import { VendorQuoteForm } from './components/VendorQuoteForm';
import { InventoryTab } from './tabs/InventoryTab';
import { TabName, ShowroomSubTab } from './types';
import { AdminApprovalView } from './components/AdminApprovalView';
import { ShowroomQrDetailPage } from './components/ShowroomQrDetailPage';
import { ScannerOnlyApp } from './components/ScannerOnlyApp';
import { useAuth } from './contexts/AuthContext';
import { AuthView } from './components/AuthView';
import { UsersTab } from './tabs/UsersTab';
import { subscribeToOrders, Order } from './lib/orders';
import { Product } from './lib/products';

const isAdminLoginUrl = (pathname: string) => /^\/adminlogin\/?$/i.test(pathname);
const isAdminPanelUrl = (pathname: string) => /^\/admin(\/|$)/i.test(pathname) && !isAdminLoginUrl(pathname);
const isScannerOnlyUrl = (pathname: string) => /^\/(scan|scanner)\/?$/i.test(pathname);
const isProductUrl = (pathname: string) => /^\/product\/[^/?#]+\/?$/i.test(pathname);

export default function App() {
  const { user, profile, loading, isAdminSession, markAdminLoginSession } = useAuth();
  const [currentPath, setCurrentPath] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [activeTab, setActiveTab] = useState<TabName>(() => {
    const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
    if (isAdminLoginUrl(pathname) || isAdminPanelUrl(pathname)) {
      const saved = localStorage.getItem('srk_active_tab');
      if (saved === 'Collection') return 'Showroom';
      if (saved && saved !== 'Storefront') return saved as TabName;
      return 'Orders';
    }
    return 'Storefront';
  });
  const [showroomSubTab, setShowroomSubTab] = useState<ShowroomSubTab>(() => {
    const saved = typeof window !== 'undefined' ? localStorage.getItem('srk_showroom_subtab') : null;
    if (saved === 'overview' || saved === 'stock' || saved === 'scans') {
      return saved;
    }
    return 'overview';
  });

  const [scannedProductLaunch, setScannedProductLaunch] = useState<{
    token: string;
    product?: Product | null;
  } | null>(null);

  const handleOpenScannedProduct = (productToken: string, initialProduct?: Product | null) => {
    const cleanToken = String(productToken || '').trim();
    if (!cleanToken) return;
    const nextPath = `/product/${encodeURIComponent(cleanToken)}`;
    if (typeof window !== 'undefined') {
      try {
        window.history.pushState({ fromScan: true }, '', nextPath);
      } catch {
        // ignore history errors
      }
    }
    setScannedProductLaunch({ token: cleanToken, product: initialProduct || null });
    setCurrentPath(nextPath);
    setActiveTab('Storefront');
  };

  const handleReturnToScanner = () => {
    setScannedProductLaunch(null);
    if (typeof window !== 'undefined') {
      try {
        window.history.replaceState({}, '', '/scan');
      } catch {
        // ignore history errors
      }
    }
    setCurrentPath('/scan');
  };

  useEffect(() => {
    const handlePopState = () => {
      const nextPath = window.location.pathname;
      setCurrentPath(nextPath);
      if (!isProductUrl(nextPath)) {
        setScannedProductLaunch(null);
      }
      if (isAdminLoginUrl(nextPath) || isAdminPanelUrl(nextPath)) {
        setActiveTab(prev => (prev === 'Storefront' ? 'Orders' : prev));
      } else {
        setActiveTab('Storefront');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleOpenAdminLogin = () => {
    if (typeof window !== 'undefined') {
      try {
        window.history.pushState({}, '', '/adminlogin');
      } catch {}
    }
    setCurrentPath('/adminlogin');
  };

  const handleOpenAdminPanel = (targetTab?: TabName) => {
    if (typeof window !== 'undefined') {
      try {
        window.history.pushState({}, '', '/admin');
      } catch {}
    }
    setCurrentPath('/admin');
    setActiveTab(targetTab && targetTab !== 'Storefront' ? targetTab : 'Orders');
  };

  const handleReturnToStorefront = () => {
    try {
      localStorage.setItem('srk_active_tab', 'Storefront');
    } catch {}
    if (typeof window !== 'undefined') {
      try {
        window.history.pushState({}, '', '/');
      } catch {}
    }
    setActiveTab('Storefront');
    setCurrentPath('/');
  };

  const prevActiveTabRef = useRef<TabName>(activeTab);

  useEffect(() => {
    if (activeTab) {
      localStorage.setItem('srk_active_tab', activeTab);
    }
    const prevTab = prevActiveTabRef.current;
    prevActiveTabRef.current = activeTab;
    if (
      typeof window !== 'undefined' &&
      prevTab !== 'Storefront' &&
      activeTab === 'Storefront' &&
      isAdminPanelUrl(window.location.pathname)
    ) {
      window.history.replaceState({}, '', '/');
      setCurrentPath('/');
    }
  }, [activeTab]);

  useEffect(() => {
    localStorage.setItem('srk_showroom_subtab', showroomSubTab);
  }, [showroomSubTab]);

  // After signing in via /adminlogin or /admin, mark admin session and enter the Admin Panel
  useEffect(() => {
    if (loading) return;
    if ((isAdminLoginUrl(currentPath) || isAdminPanelUrl(currentPath)) && user && profile && profile.isActive) {
      markAdminLoginSession();
      if (isAdminLoginUrl(currentPath)) {
        window.history.replaceState({}, '', '/admin');
        setCurrentPath('/admin');
      }
      setActiveTab(prev => (prev === 'Storefront' ? 'Orders' : prev));
    }
  }, [currentPath, user, profile, loading, markAdminLoginSession]);

  const [quoteId, setQuoteId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [approvalOrderId, setApprovalOrderId] = useState<string | null>(null);
  const [scannedQrCode, setScannedQrCode] = useState<string | null>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);

  useEffect(() => {
    if (isScannerOnlyUrl(currentPath) || isProductUrl(currentPath)) return;
    if (!user || !isAdminSession) return;
    const unsubscribe = subscribeToOrders(setOrders);
    return () => unsubscribe();
  }, [currentPath, user, isAdminSession]);
  

  useEffect(() => {
    const handleNavigate = (e: CustomEvent) => {
      const { tab, search } = e.detail;
      setActiveTab(tab);
      
      setTimeout(() => setSearchQuery(search || ''), 10);
    };
    window.addEventListener('navigate', handleNavigate as EventListener);
    return () => window.removeEventListener('navigate', handleNavigate as EventListener);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const qId = params.get('quoteId');
    const aId = params.get('approveChallan');
    const qrParam = params.get('qr');
    if (qId) {
      setQuoteId(qId);
    }
    if (aId) {
      setApprovalOrderId(aId);
    }
    if (qrParam) {
      setScannedQrCode(qrParam.trim().toUpperCase());
    }
  }, []);

  // Reset search query when changing tabs
  useEffect(() => {
    setSearchQuery('');
  }, [activeTab]);

  if (isScannerOnlyUrl(currentPath)) {
    return <ScannerOnlyApp onOpenProduct={handleOpenScannedProduct} />;
  }

  const requiresAuthSplash =
    isAdminLoginUrl(currentPath) || isAdminPanelUrl(currentPath) || isAdminSession;

  if (loading && requiresAuthSplash && !isProductUrl(currentPath)) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <div className="w-12 h-12 rounded-2xl bg-indigo-600 flex items-center justify-center shadow-lg animate-pulse mb-3">
          <div className="w-6 h-6 rounded-lg bg-white transform rotate-45" />
        </div>
        <p className="text-slate-700 font-bold text-sm tracking-wide">SRK Modular Furniture co.</p>
        <span className="text-xs text-slate-400 mt-1">Starting showroom visualizer...</span>
      </div>
    );
  }

  if (scannedQrCode) {
    return (
      <ShowroomQrDetailPage
        qrCode={scannedQrCode}
        autoVerifyOnOpen={false}
        onClose={() => {
          setScannedQrCode(null);
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, '', '/');
          }
        }}
      />
    );
  }

  if (approvalOrderId) {
    return <AdminApprovalView orderId={approvalOrderId} />;
  }

  if (quoteId) {
    return <VendorQuoteForm quoteId={quoteId} />;
  }

  const isAuthenticatedAdmin = Boolean(user && profile && profile.isActive);
  const onAdminLoginRoute = isAdminLoginUrl(currentPath);
  const onAdminRoute = isAdminPanelUrl(currentPath);

  // Show Admin Login screen whenever visiting /adminlogin (not logged in) or accessing admin tabs without auth
  if (onAdminLoginRoute && !isAuthenticatedAdmin) {
    return <AuthView onReturnToStorefront={handleReturnToStorefront} />;
  }

  if ((onAdminRoute || activeTab !== 'Storefront') && (!isAuthenticatedAdmin || !isAdminSession)) {
    if (onAdminRoute || onAdminLoginRoute) {
      return <AuthView onReturnToStorefront={handleReturnToStorefront} />;
    }
    // Public root URL '/' without an admin login session always shows the public Storefront
    return (
      <>
        <StorefrontTab
          setActiveTab={setActiveTab}
          onOpenAdminLogin={handleOpenAdminLogin}
          onOpenAdminPanel={handleOpenAdminPanel}
          initialProduct={scannedProductLaunch?.product}
          initialProductToken={scannedProductLaunch?.token}
        />
        {scannedProductLaunch && (
          <button
            type="button"
            onClick={handleReturnToScanner}
            className="fixed right-4 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] z-50 min-h-[48px] px-4 py-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 active:scale-95 text-white border border-slate-700/80 shadow-xl text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer touch-manipulation"
          >
            <ScanLine className="w-4 h-4 text-emerald-400" />
            Scan Next
          </button>
        )}
      </>
    );
  }

  // Handle active tab fallback if a role doesn't have access to current tab
  let currentTab = activeTab;
  if (profile) {
    if (profile.role === 'employee' && activeTab !== 'Installation' && activeTab !== 'Storefront' && activeTab !== 'Inventory') {
       currentTab = 'Installation';
    } else if (profile.role === 'sales_executive' && (activeTab === 'Purchase' || activeTab === 'Production' || activeTab === 'Analytics' || activeTab === 'Users')) { 
       currentTab = 'Orders';
    } else if (profile.role === 'admin' && (activeTab === 'Analytics' || activeTab === 'Users')) { 
       currentTab = 'Orders';
    }
  }

  return (
    <div className="flex h-screen bg-slate-50 text-slate-900 overflow-hidden font-sans selection:bg-indigo-100 selection:text-indigo-900">
      {currentTab !== 'Storefront' && (
        <div className="hidden lg:flex shrink-0">
          <Sidebar
            activeTab={currentTab}
            setActiveTab={setActiveTab}
            showroomSubTab={showroomSubTab}
            setShowroomSubTab={setShowroomSubTab}
          />
        </div>
      )}
      <div className="flex-1 flex flex-col h-screen overflow-hidden">
        {currentTab !== 'Storefront' && (
          <Header 
            activeTab={currentTab} 
            searchQuery={searchQuery} 
            onSearchChange={setSearchQuery} 
            onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          />
        )}
        <main className="flex-1 overflow-y-auto p-0 pb-12 custom-scrollbar">
          <div className="w-full min-h-full">
            <div className={currentTab === 'Orders' ? 'block w-full min-h-full p-3 sm:p-5 lg:p-8 pb-24 lg:pb-8' : 'hidden'}>
              <div className="max-w-[1600px] mx-auto min-h-full">
                {(profile?.role === 'super_admin' || profile?.role === 'admin' || profile?.role === 'sales_executive') && <OrdersTab searchQuery={searchQuery} />}
              </div>
            </div>
            <div className={currentTab === 'Purchase' ? 'block w-full min-h-full p-3 sm:p-5 lg:p-8 pb-24 lg:pb-8' : 'hidden'}>
              <div className="max-w-[1600px] mx-auto min-h-full">
                {(profile?.role === 'super_admin' || profile?.role === 'admin') && <PurchaseTab searchQuery={searchQuery} />}
              </div>
            </div>
            <div className={currentTab === 'Inventory' ? 'block w-full min-h-full p-3 sm:p-5 lg:p-8 pb-24 lg:pb-8' : 'hidden'}>
              <div className="max-w-[1600px] mx-auto min-h-full">
                <InventoryTab searchQuery={searchQuery} />
              </div>
            </div>
            <div className={currentTab === 'Products' ? 'block w-full min-h-full p-3 sm:p-5 lg:p-8 pb-24 lg:pb-8' : 'hidden'}>
              <div className="max-w-[1600px] mx-auto min-h-full">
                {(profile?.role === 'super_admin' || profile?.role === 'admin') && <ProductsTab searchQuery={searchQuery} />}
              </div>
            </div>
            <div className={currentTab === 'Quotations' ? 'block w-full min-h-full p-3 sm:p-5 lg:p-8 pb-24 lg:pb-8' : 'hidden'}>
              <div className="max-w-[1600px] mx-auto min-h-full">
                {(profile?.role === 'super_admin' || profile?.role === 'admin') && <QuotationsTab searchQuery={searchQuery} setActiveTab={setActiveTab} />}
              </div>
            </div>
            <div className={currentTab === 'Showroom' ? 'block w-full min-h-full p-3 sm:p-5 lg:p-8 pb-24 lg:pb-8' : 'hidden'}>
              <div className="max-w-[1600px] mx-auto min-h-full">
                {(profile?.role === 'super_admin' || profile?.role === 'admin' || profile?.role === 'sales_executive') && (
                  <ShowroomTab
                    searchQuery={searchQuery}
                    activeSubTab={showroomSubTab}
                    onSubTabChange={setShowroomSubTab}
                    setActiveTab={setActiveTab}
                  />
                )}
              </div>
            </div>
            <div className={currentTab === 'Storefront' ? 'block w-full min-h-full' : 'hidden'}>
              <StorefrontTab
                setActiveTab={setActiveTab}
                onOpenAdminLogin={handleOpenAdminLogin}
                onOpenAdminPanel={handleOpenAdminPanel}
                initialProduct={scannedProductLaunch?.product}
                initialProductToken={scannedProductLaunch?.token}
              />
              {scannedProductLaunch && (
                <button
                  type="button"
                  onClick={handleReturnToScanner}
                  className="fixed right-4 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] z-50 min-h-[48px] px-4 py-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 active:scale-95 text-white border border-slate-700/80 shadow-xl text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer touch-manipulation"
                >
                  <ScanLine className="w-4 h-4 text-emerald-400" />
                  Scan Next
                </button>
              )}
            </div>
            <div className={currentTab === 'Production' ? 'block w-full min-h-full p-3 sm:p-5 lg:p-8 pb-24 lg:pb-8' : 'hidden'}>
              <div className="max-w-[1600px] mx-auto min-h-full">
                {(profile?.role === 'super_admin' || profile?.role === 'admin') && <ProductionTab searchQuery={searchQuery} />}
              </div>
            </div>
            <div className={currentTab === 'Installation' ? 'block w-full min-h-full p-3 sm:p-5 lg:p-8 pb-24 lg:pb-8' : 'hidden'}>
              <div className="max-w-[1600px] mx-auto min-h-full">
                <InstallationTab searchQuery={searchQuery} />
              </div>
            </div>
            <div className={currentTab === 'Dispatched' ? 'block w-full min-h-full p-3 sm:p-5 lg:p-8 pb-24 lg:pb-8' : 'hidden'}>
              <div className="max-w-[1600px] mx-auto min-h-full">
                {(profile?.role === 'super_admin' || profile?.role === 'admin' || profile?.role === 'sales_executive') && <DispatchedTab searchQuery={searchQuery} />}
              </div>
            </div>
            <div className={currentTab === 'Payments' ? 'block w-full min-h-full p-3 sm:p-5 lg:p-8 pb-24 lg:pb-8' : 'hidden'}>
              <div className="max-w-[1600px] mx-auto min-h-full">
                {(profile?.role === 'super_admin' || profile?.role === 'admin' || profile?.role === 'sales_executive') && <PaymentsTab searchQuery={searchQuery} />}
              </div>
            </div>
            <div className={currentTab === 'Analytics' ? 'block w-full min-h-full p-3 sm:p-5 lg:p-8 pb-24 lg:pb-8' : 'hidden'}>
              <div className="max-w-[1600px] mx-auto min-h-full">
                {profile?.role === 'super_admin' && <AnalyticsTab />}
              </div>
            </div>
            <div className={currentTab === 'Users' ? 'block w-full min-h-full p-3 sm:p-5 lg:p-8 pb-24 lg:pb-8' : 'hidden'}>
              <div className="max-w-[1600px] mx-auto min-h-full">
                {profile?.role === 'super_admin' && <UsersTab />}
              </div>
            </div>

            {/* Fallback if user's role does not have access to the selected tab */}
            {currentTab !== 'Storefront' && currentTab !== 'Installation' && currentTab !== 'Inventory' && (!profile || (profile.role !== 'super_admin' && profile.role !== 'admin' && profile.role !== 'sales_executive')) && (
              <div className="bg-white rounded-2xl p-8 border border-slate-200 text-center max-w-lg mx-auto mt-12 shadow-sm">
                <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-3">
                  <span className="text-xl font-bold">!</span>
                </div>
                <h3 className="text-lg font-bold text-slate-800 mb-1">Access Restricted</h3>
                <p className="text-sm text-slate-500 mb-6">Your current role does not have permission to view the {currentTab} portal.</p>
                <button
                  onClick={() => setActiveTab('Storefront')}
                  className="px-5 py-2.5 bg-indigo-600 text-white rounded-xl text-sm font-semibold hover:bg-indigo-700 transition-colors shadow-sm cursor-pointer"
                >
                  Return to Storefront
                </button>
              </div>
            )}
          </div>
        </main>
        <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200">
          {currentTab !== 'Storefront' && (
            <BottomNav 
              activeTab={currentTab} 
              setActiveTab={setActiveTab} 
              onOpenMenu={() => setIsMobileMenuOpen(true)}
            />
          )}
        </div>
      </div>

      {/* Slide-out Mobile Navigation Drawer */}
      <MobileDrawer
        isOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
        activeTab={currentTab}
        setActiveTab={setActiveTab}
        showroomSubTab={showroomSubTab}
        setShowroomSubTab={setShowroomSubTab}
        orders={orders}
      />
    </div>
  );
}
