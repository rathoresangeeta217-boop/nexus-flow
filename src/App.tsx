
import React, { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import { ScanLine } from 'lucide-react';
import { Sidebar } from './components/Sidebar';
import { BottomNav } from './components/BottomNav';
import { Header } from './components/Header';
import { MobileDrawer } from './components/MobileDrawer';
import { StorefrontTab } from './tabs/StorefrontTab';
import { VendorQuoteForm } from './components/VendorQuoteForm';
import { TabName, ShowroomSubTab } from './types';
import { AdminApprovalView } from './components/AdminApprovalView';
import { ShowroomQrDetailPage } from './components/ShowroomQrDetailPage';
import { DynamicQrRedirectPage } from './components/DynamicQrRedirectPage';
import { ScannerOnlyApp } from './components/ScannerOnlyApp';
import { useAuth } from './contexts/AuthContext';
import { AuthView } from './components/AuthView';
import { subscribeToOrders, Order } from './lib/orders';
import { Product } from './lib/products';
import { canAccessTab, getFirstAllowedTab, UserProfile } from './lib/users';

function safeGetLocalStorage(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeSetLocalStorage(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage access errors inside restricted iframes
  }
}

function lazyTab<T extends React.ComponentType<any>>(loader: () => Promise<T>) {
  return React.lazy(async () => {
    try {
      const mod = await loader();
      return { default: mod };
    } catch (err) {
      if (typeof window !== 'undefined') {
        try {
          const key = 'srk_chunk_reload_at';
          const last = Number(window.sessionStorage.getItem(key) || 0);
          if (Date.now() - last > 15_000) {
            window.sessionStorage.setItem(key, String(Date.now()));
            window.location.reload();
          }
        } catch {
          // Ignore storage access errors inside restricted iframes
        }
      }
      throw err;
    }
  });
}

const OrdersTab = lazyTab(() => import('./tabs/OrdersTab').then((m) => m.OrdersTab));
const PurchaseTab = lazyTab(() => import('./tabs/PurchaseTab').then((m) => m.PurchaseTab));
const ProductsTab = lazyTab(() => import('./tabs/ProductsTab').then((m) => m.ProductsTab));
const QuotationsTab = lazyTab(() => import('./tabs/QuotationsTab').then((m) => m.QuotationsTab));
const ShowroomTab = lazyTab(() => import('./tabs/ShowroomTab').then((m) => m.ShowroomTab));
const ProductionTab = lazyTab(() => import('./tabs/ProductionTab').then((m) => m.ProductionTab));
const DispatchedTab = lazyTab(() => import('./tabs/DispatchedTab').then((m) => m.DispatchedTab));
const InstallationTab = lazyTab(() => import('./tabs/InstallationTab').then((m) => m.InstallationTab));
const PaymentsTab = lazyTab(() => import('./tabs/PaymentsTab').then((m) => m.PaymentsTab));
const ExpensesTab = lazyTab(() => import('./tabs/ExpensesTab').then((m) => m.ExpensesTab));
const AnalyticsTab = lazyTab(() => import('./tabs/AnalyticsTab').then((m) => m.AnalyticsTab));
const InventoryTab = lazyTab(() => import('./tabs/InventoryTab').then((m) => m.InventoryTab));
const UsersTab = lazyTab(() => import('./tabs/UsersTab').then((m) => m.UsersTab));

const MAX_WARM_TABS = 3;

const isAdminLoginUrl = (pathname: string) => /^\/adminlogin\/?$/i.test(pathname);
const isAdminPanelUrl = (pathname: string) => /^\/admin(\/|$)/i.test(pathname) && !isAdminLoginUrl(pathname);
const isScannerOnlyUrl = (pathname: string) => /^\/(scan|scanner)\/?$/i.test(pathname);
const isProductUrl = (pathname: string) => /^\/product\/[^/?#]+\/?$/i.test(pathname);

const TabLoadingFallback = (
  <div className="w-full py-20 flex flex-col items-center justify-center text-slate-400 gap-2">
    <div className="w-7 h-7 rounded-full border-2 border-slate-200 border-t-indigo-600 animate-spin" />
    <span className="text-xs font-medium">Loading view...</span>
  </div>
);

const CachedTabPane = React.memo(function CachedTabPane({
  tab,
  isActive,
  searchQuery,
  profile,
  showroomSubTab,
  onShowroomSubTabChange,
  onSelectTab,
  onOpenAdminLogin,
  onOpenAdminPanel,
  scannedProduct,
  scannedToken,
  onReturnToScanner,
}: {
  tab: TabName;
  isActive: boolean;
  searchQuery: string;
  profile?: UserProfile | null;
  showroomSubTab: ShowroomSubTab;
  onShowroomSubTabChange: (sub: ShowroomSubTab) => void;
  onSelectTab: (tab: TabName) => void;
  onOpenAdminLogin: () => void;
  onOpenAdminPanel: (tab?: TabName) => void;
  scannedProduct?: Product | null;
  scannedToken?: string;
  onReturnToScanner: () => void;
}) {
  if (tab === 'Storefront') {
    return (
      <div className={isActive ? 'block w-full min-h-full' : 'hidden'}>
        <StorefrontTab
          setActiveTab={onSelectTab}
          onOpenAdminLogin={onOpenAdminLogin}
          onOpenAdminPanel={onOpenAdminPanel}
          initialProduct={scannedProduct}
          initialProductToken={scannedToken}
        />
        {isActive && scannedToken && (
          <button
            type="button"
            onClick={onReturnToScanner}
            className="fixed right-4 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] z-50 min-h-[48px] px-4 py-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 active:scale-95 text-white border border-slate-700/80 shadow-xl text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer touch-manipulation"
          >
            <ScanLine className="w-4 h-4 text-emerald-400" />
            Scan Next
          </button>
        )}
      </div>
    );
  }

  return (
    <div className={isActive ? 'block w-full min-h-full p-3 sm:p-5 lg:p-8 pb-24 lg:pb-8' : 'hidden'}>
      <div className="max-w-[1600px] mx-auto min-h-full">
        <Suspense fallback={TabLoadingFallback}>
          {tab === 'Orders' && canAccessTab(profile, 'Orders') && <OrdersTab searchQuery={searchQuery} />}
          {tab === 'Purchase' && canAccessTab(profile, 'Purchase') && <PurchaseTab searchQuery={searchQuery} />}
          {tab === 'Inventory' && canAccessTab(profile, 'Inventory') && <InventoryTab searchQuery={searchQuery} />}
          {tab === 'Products' && canAccessTab(profile, 'Products') && <ProductsTab searchQuery={searchQuery} />}
          {tab === 'Quotations' && canAccessTab(profile, 'Quotations') && (
            <QuotationsTab searchQuery={searchQuery} setActiveTab={onSelectTab} />
          )}
          {tab === 'Showroom' && canAccessTab(profile, 'Showroom') && (
            <ShowroomTab
              searchQuery={searchQuery}
              activeSubTab={showroomSubTab}
              onSubTabChange={onShowroomSubTabChange}
              setActiveTab={onSelectTab}
            />
          )}
          {tab === 'Production' && canAccessTab(profile, 'Production') && <ProductionTab searchQuery={searchQuery} />}
          {tab === 'Installation' && canAccessTab(profile, 'Installation') && <InstallationTab searchQuery={searchQuery} />}
          {tab === 'Dispatched' && canAccessTab(profile, 'Dispatched') && <DispatchedTab searchQuery={searchQuery} />}
          {tab === 'Payments' && canAccessTab(profile, 'Payments') && <PaymentsTab searchQuery={searchQuery} />}
          {tab === 'Expenses' && canAccessTab(profile, 'Expenses') && <ExpensesTab searchQuery={searchQuery} />}
          {tab === 'Analytics' && canAccessTab(profile, 'Analytics') && <AnalyticsTab />}
          {(tab as string) === 'Users' && canAccessTab(profile, 'Users') && <UsersTab />}
        </Suspense>
      </div>
    </div>
  );
});

export default function App() {
  const { user, profile, loading, isAdminSession, markAdminLoginSession } = useAuth();
  const [currentPath, setCurrentPath] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [activeTab, setActiveTab] = useState<TabName>(() => {
    const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';
    if (isAdminLoginUrl(pathname) || isAdminPanelUrl(pathname)) {
      const saved = safeGetLocalStorage('srk_active_tab');
      if (saved === 'Collection') return 'Showroom';
      if (saved && saved !== 'Storefront') return saved as TabName;
      return 'Orders';
    }
    return 'Storefront';
  });
  const [warmTabs, setWarmTabs] = useState<TabName[]>(() => [activeTab]);
  const [showroomSubTab, setShowroomSubTab] = useState<ShowroomSubTab>(() => {
    const saved = safeGetLocalStorage('srk_showroom_subtab');
    if (saved === 'overview' || saved === 'stock' || saved === 'scans') {
      return saved;
    }
    return 'overview';
  });

  const [scannedProductLaunch, setScannedProductLaunch] = useState<{
    token: string;
    product?: Product | null;
  } | null>(null);

  const handleSelectTab = useCallback((nextTab: TabName) => {
    setActiveTab(nextTab);
    setSearchQuery('');
    setWarmTabs((prev) => {
      if (prev[0] === nextTab) return prev;
      return [nextTab, ...prev.filter((t) => t !== nextTab)].slice(0, MAX_WARM_TABS);
    });
  }, []);

  const handleOpenScannedProduct = useCallback((productToken: string, initialProduct?: Product | null) => {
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
    handleSelectTab('Storefront');
  }, [handleSelectTab]);

  const handleReturnToScanner = useCallback(() => {
    setScannedProductLaunch(null);
    if (typeof window !== 'undefined') {
      try {
        window.history.replaceState({}, '', '/scan');
      } catch {
        // ignore history errors
      }
    }
    setCurrentPath('/scan');
  }, []);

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
        handleSelectTab('Storefront');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [handleSelectTab]);

  const handleOpenAdminLogin = useCallback(() => {
    if (typeof window !== 'undefined') {
      try {
        window.history.pushState({}, '', '/adminlogin');
      } catch {}
    }
    setCurrentPath('/adminlogin');
  }, []);

  const handleOpenAdminPanel = useCallback((targetTab?: TabName) => {
    if (typeof window !== 'undefined') {
      try {
        window.history.pushState({}, '', '/admin');
      } catch {}
    }
    setCurrentPath('/admin');
    const fallbackTab = getFirstAllowedTab(profile) || 'Orders';
    handleSelectTab(targetTab && targetTab !== 'Storefront' ? targetTab : fallbackTab);
  }, [handleSelectTab, profile]);

  const handleReturnToStorefront = useCallback(() => {
    try {
      localStorage.setItem('srk_active_tab', 'Storefront');
    } catch {}
    if (typeof window !== 'undefined') {
      try {
        window.history.pushState({}, '', '/');
      } catch {}
    }
    handleSelectTab('Storefront');
    setCurrentPath('/');
  }, [handleSelectTab]);

  const prevActiveTabRef = useRef<TabName>(activeTab);

  useEffect(() => {
    if (activeTab) {
      safeSetLocalStorage('srk_active_tab', activeTab);
      setWarmTabs((prev) => {
        if (prev[0] === activeTab) return prev;
        return [activeTab, ...prev.filter((t) => t !== activeTab)].slice(0, MAX_WARM_TABS);
      });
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
    safeSetLocalStorage('srk_showroom_subtab', showroomSubTab);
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
      const firstAllowed = getFirstAllowedTab(profile) || 'Orders';
      setActiveTab((prev) => (prev === 'Storefront' ? firstAllowed : prev));
    }
  }, [currentPath, user, profile, loading, markAdminLoginSession]);

  const [quoteId, setQuoteId] = useState<string | null>(null);
  const [quoteToken, setQuoteToken] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [approvalOrderId, setApprovalOrderId] = useState<string | null>(null);
  const [scannedQrCode, setScannedQrCode] = useState<string | null>(null);
  const [qrLandingProduct, setQrLandingProduct] = useState<{ token: string; qrCode: string } | null>(null);
  const [dynamicQrRouteCode, setDynamicQrRouteCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const m = window.location.pathname.match(/^\/q\/([^/?#]+)\/?$/i);
    return m && m[1] ? decodeURIComponent(m[1]).trim().toUpperCase() : null;
  });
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
      handleSelectTab(tab);
      if (search) {
        setTimeout(() => setSearchQuery(search), 10);
      }
    };
    window.addEventListener('navigate', handleNavigate as EventListener);
    return () => window.removeEventListener('navigate', handleNavigate as EventListener);
  }, [handleSelectTab]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const qId = params.get('quoteId');
    const qToken = params.get('token');
    const aId = params.get('approveChallan');
    const qrParam = params.get('qr');
    const pidParam = params.get('pid');
    const nameParam = params.get('n');
    const viewParam = params.get('view');
    if (qId) {
      setQuoteId(qId);
      setQuoteToken(qToken || '');
    }
    if (aId) {
      setApprovalOrderId(aId);
    }
    if (qrParam) {
      const cleanQr = qrParam.trim().toUpperCase();
      const productToken = (pidParam || nameParam || '').trim();
      if (productToken && viewParam !== 'tag') {
        // Scanning a product QR code via Google Lens / phone camera opens the live Storefront Product Page directly
        setQrLandingProduct({ token: productToken, qrCode: cleanQr });
      } else {
        setScannedQrCode(window.location.href);
      }
    }
  }, []);

  if (isScannerOnlyUrl(currentPath)) {
    return <ScannerOnlyApp onOpenProduct={handleOpenScannedProduct} />;
  }

  const requiresAuthSplash =
    isAdminLoginUrl(currentPath) || isAdminPanelUrl(currentPath) || isAdminSession;

  if (loading && requiresAuthSplash && !isProductUrl(currentPath) && !qrLandingProduct && !dynamicQrRouteCode) {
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

  if (dynamicQrRouteCode) {
    return (
      <DynamicQrRedirectPage
        qrCode={dynamicQrRouteCode}
        onResolvedProduct={(productId, code) => {
          setDynamicQrRouteCode(null);
          setQrLandingProduct({ token: productId, qrCode: code });
        }}
        onGoHome={() => {
          setDynamicQrRouteCode(null);
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, '', '/');
            setCurrentPath('/');
          }
        }}
      />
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

  if (qrLandingProduct) {
    const isStaffViewer = Boolean(user && profile && profile.isActive);
    return (
      <>
        <StorefrontTab
          setActiveTab={setActiveTab}
          onOpenAdminLogin={handleOpenAdminLogin}
          onOpenAdminPanel={handleOpenAdminPanel}
          initialProductToken={qrLandingProduct.token}
        />
        {isStaffViewer && (
          <button
            type="button"
            onClick={() => {
              setScannedQrCode(qrLandingProduct.qrCode);
              setQrLandingProduct(null);
            }}
            className="fixed right-4 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] z-50 min-h-[44px] px-4 py-2 rounded-2xl bg-slate-900 hover:bg-slate-800 active:scale-95 text-white border border-slate-700/80 shadow-xl text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer touch-manipulation"
          >
            <ScanLine className="w-4 h-4 text-emerald-400" />
            Showroom Tag ({qrLandingProduct.qrCode})
          </button>
        )}
      </>
    );
  }

  if (approvalOrderId) {
    return <AdminApprovalView orderId={approvalOrderId} />;
  }

  if (quoteId) {
    return <VendorQuoteForm quoteId={quoteId} quoteToken={quoteToken} />;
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

  // Handle active tab fallback if user does not have access to the currently selected tab
  const firstAllowedTab = getFirstAllowedTab(profile);
  let currentTab = activeTab;
  if (profile && activeTab !== 'Storefront' && !canAccessTab(profile, activeTab)) {
    if (firstAllowedTab) {
      currentTab = firstAllowedTab;
    }
  }
  const hasCurrentTabAccess = currentTab === 'Storefront' || canAccessTab(profile, currentTab);

  const visibleWarmTabs = (warmTabs.includes(currentTab)
    ? warmTabs
    : [currentTab, ...warmTabs].slice(0, MAX_WARM_TABS)
  )
    .slice()
    .sort();

  return (
    <div className="flex h-screen bg-slate-50 text-slate-900 overflow-hidden font-sans selection:bg-indigo-100 selection:text-indigo-900">
      {currentTab !== 'Storefront' && (
        <div className="hidden lg:flex shrink-0">
          <Sidebar
            activeTab={currentTab}
            setActiveTab={handleSelectTab}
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
            {visibleWarmTabs.map((tabName) => {
              const isTabActive = tabName === currentTab;
              return (
                <CachedTabPane
                  key={tabName}
                  tab={tabName}
                  isActive={isTabActive}
                  searchQuery={isTabActive ? searchQuery : ''}
                  profile={profile}
                  showroomSubTab={tabName === 'Showroom' ? showroomSubTab : 'overview'}
                  onShowroomSubTabChange={setShowroomSubTab}
                  onSelectTab={handleSelectTab}
                  onOpenAdminLogin={handleOpenAdminLogin}
                  onOpenAdminPanel={handleOpenAdminPanel}
                  scannedProduct={tabName === 'Storefront' ? scannedProductLaunch?.product : undefined}
                  scannedToken={tabName === 'Storefront' ? scannedProductLaunch?.token : undefined}
                  onReturnToScanner={handleReturnToScanner}
                />
              );
            })}

            {/* Fallback if user has no permitted tabs or does not have access to the selected tab */}
            {!hasCurrentTabAccess && (
              <div className="bg-white rounded-2xl p-8 border border-slate-200 text-center max-w-lg mx-auto mt-12 shadow-sm">
                <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto mb-3">
                  <span className="text-xl font-bold">!</span>
                </div>
                <h3 className="text-lg font-bold text-slate-800 mb-1">Access Restricted</h3>
                <p className="text-sm text-slate-500 mb-6">
                  {firstAllowedTab
                    ? `Your account does not have permission to view the ${currentTab} tab.`
                    : 'No portal tabs are currently enabled for your account. Please contact an administrator.'}
                </p>
                <button
                  onClick={() => handleSelectTab(firstAllowedTab || 'Storefront')}
                  className="px-5 py-2.5 bg-indigo-600 text-white rounded-xl text-sm font-semibold hover:bg-indigo-700 transition-colors shadow-sm cursor-pointer"
                >
                  {firstAllowedTab ? `Go to ${firstAllowedTab}` : 'Return to Storefront'}
                </button>
              </div>
            )}
          </div>
        </main>
        <div className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200">
          {currentTab !== 'Storefront' && (
            <BottomNav 
              activeTab={currentTab} 
              setActiveTab={handleSelectTab} 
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
        setActiveTab={handleSelectTab}
        showroomSubTab={showroomSubTab}
        setShowroomSubTab={setShowroomSubTab}
        orders={orders}
      />
    </div>
  );
}
