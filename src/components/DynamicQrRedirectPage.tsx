import React, { useEffect, useMemo, useState } from 'react';
import { QrCode, Search, Link2, Loader2, ArrowRight, Package, CheckCircle2 } from 'lucide-react';
import {
  DynamicQrLink,
  getDynamicQrLink,
  linkQrCodeToProduct,
  sanitizeQrCodeId,
} from '../lib/qrLinks';
import { Product, subscribeToProducts } from '../lib/products';
import { useAuth } from '../contexts/AuthContext';

interface DynamicQrRedirectPageProps {
  qrCode: string;
  onResolvedProduct: (productId: string, qrCode: string) => void;
  onGoHome: () => void;
}

export function DynamicQrRedirectPage({
  qrCode,
  onResolvedProduct,
  onGoHome,
}: DynamicQrRedirectPageProps) {
  const { user, profile } = useAuth();
  const cleanCode = useMemo(() => sanitizeQrCodeId(qrCode), [qrCode]);
  const isStaff = Boolean(
    user &&
      profile?.isActive &&
      (profile.role === 'super_admin' ||
        profile.role === 'admin' ||
        profile.role === 'sales_executive')
  );

  const [checking, setChecking] = useState(true);
  const [notLinked, setNotLinked] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Quick staff linking right when scanning a blank sticker with Google Lens!
  const [catalog, setCatalog] = useState<Product[]>([]);
  const [searchText, setSearchText] = useState('');
  const [linkingId, setLinkingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setChecking(true);
    setNotLinked(false);
    setErrorMsg('');

    (async () => {
      try {
        const link: DynamicQrLink | null = await getDynamicQrLink(cleanCode);
        if (cancelled) return;
        if (link && link.productId) {
          onResolvedProduct(link.productId, link.code);
          return;
        }
        setNotLinked(true);
      } catch (err: any) {
        if (!cancelled) {
          setErrorMsg(err?.message || 'Could not look up this QR code right now.');
        }
      } finally {
        if (!cancelled) setChecking(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [cleanCode]);

  useEffect(() => {
    if (!notLinked || !isStaff) return;
    const unsub = subscribeToProducts((prods) => setCatalog(prods));
    return () => unsub();
  }, [notLinked, isStaff]);

  const filteredCatalog = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const list = catalog.filter((p) => !p.customizedProjectId);
    if (!q) return list.slice(0, 30);
    return list
      .filter(
        (p) =>
          (p.name || '').toLowerCase().includes(q) ||
          (p.category || '').toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [catalog, searchText]);

  const handleQuickAssign = async (prod: Product) => {
    const pid = prod.docId || prod.id;
    if (!pid) return;
    setLinkingId(pid);
    try {
      await linkQrCodeToProduct({
        code: cleanCode,
        productId: pid,
        productName: prod.name || (prod as any).productName || 'Product',
        productCategory: prod.category || prod.details?.category || '',
        linkedBy: profile?.displayName || profile?.email || '',
      });
      onResolvedProduct(pid, cleanCode);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to link QR code.');
    } finally {
      setLinkingId(null);
    }
  };

  if (checking) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 text-center">
        <div className="w-14 h-14 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-lg mb-4">
          <Loader2 className="w-7 h-7 animate-spin" />
        </div>
        <p className="text-base font-bold text-slate-800">Opening Product Page...</p>
        <p className="text-xs font-mono text-slate-500 mt-1">{cleanCode}</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-lg overflow-hidden">
        <div className="p-6 border-b border-slate-100 bg-slate-50/70 text-center">
          <div className="w-12 h-12 rounded-2xl bg-indigo-100 text-indigo-600 flex items-center justify-center mx-auto mb-3">
            <QrCode className="w-6 h-6" />
          </div>
          <span className="inline-block font-mono text-xs font-extrabold px-2.5 py-1 rounded-full bg-slate-900 text-white mb-2">
            {cleanCode}
          </span>
          <h1 className="text-lg font-bold text-slate-900">
            {errorMsg ? 'Unable to Open QR Link' : 'QR Sticker Not Linked Yet'}
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            {errorMsg
              ? errorMsg
              : isStaff
              ? 'Select a product below to link this sticker immediately — future Google Lens scans will open that product page directly.'
              : 'This SRK Modular Furniture sticker has not been assigned to a product yet.'}
          </p>
        </div>

        <div className="p-5 space-y-4">
          {isStaff && notLinked && (
            <div className="space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Search product by name or category..."
                  className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {filteredCatalog.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    {catalog.length === 0 ? 'Loading products...' : 'No matching products found.'}
                  </div>
                ) : (
                  filteredCatalog.map((prod) => {
                    const pid = prod.docId || prod.id;
                    const busy = linkingId === pid;
                    return (
                      <button
                        key={pid}
                        type="button"
                        disabled={Boolean(linkingId)}
                        onClick={() => handleQuickAssign(prod)}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-indigo-50/70 transition-colors flex items-center justify-between gap-3 cursor-pointer disabled:opacity-60"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {prod.thumbnailData || prod.productImageData ? (
                            <img
                              src={prod.thumbnailData || prod.productImageData}
                              alt={prod.name}
                              className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                              <Package className="w-4 h-4 text-slate-400" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-800 truncate">{prod.name}</p>
                            <p className="text-[11px] text-slate-500 truncate">{prod.category || 'Product'}</p>
                          </div>
                        </div>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-bold shrink-0">
                          {busy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Link2 className="w-3.5 h-3.5" />
                          )}
                          {busy ? 'Linking...' : 'Link'}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={onGoHome}
            className="w-full py-2.5 px-4 bg-slate-900 hover:bg-black text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <span>Browse SRK Modular Catalog</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
