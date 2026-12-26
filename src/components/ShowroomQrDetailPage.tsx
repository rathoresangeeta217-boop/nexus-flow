import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Tag,
  MapPin,
  QrCode,
  Package,
  Download,
  Copy,
  Check,
  Receipt,
  Store,
  Layers,
  Ruler,
  Palette,
  Info,
  RotateCcw,
  AlertTriangle,
  ClipboardCheck
} from 'lucide-react';
import QRCode from 'qrcode';
import { useAuth } from '../contexts/AuthContext';
import {
  ShowroomQrUnit,
  ShowroomStockItem,
  ShowroomScanLog,
  fetchShowroomQrFullDetails,
  buildShowroomQrScanUrl,
  extractQrCodeFromScan,
  getIsoWeekKey,
  getWeekDateRangeLabel,
  updateShowroomQrUnit,
  upsertShowroomStockItem,
  recordShowroomScan,
  SHOWROOM_FLOOR_ZONES,
  renderQrLabelPngDataUrl,
  extractProductIdFromShowroomRecord,
  findMatchingStockOrCatalogForQr
} from '../lib/showroom';
import {
  Product,
  loadProductMediaFromFirestore,
  parsePriceNumber,
  isLikelyValidImageSrc,
  isColorComboVariant,
  getVariantSwatchStyle,
  matchesTableStyleFilter
} from '../lib/products';
import { getProductFile, getProductImages } from '../lib/fileStorage';

interface ShowroomQrDetailPageProps {
  qrCode: string;
  auditWeek?: string;
  autoVerifyOnOpen?: boolean;
  isOverlay?: boolean;
  backLabel?: string;
  stockItems?: ShowroomStockItem[];
  catalogProducts?: Product[];
  onClose?: () => void;
  onBillProduct?: (stockItem: ShowroomStockItem) => void;
  onUnitMutated?: () => void;
}

function formatDateTime(ts: any): string {
  if (!ts) return 'Just now';
  try {
    const d = typeof ts?.toDate === 'function' ? ts.toDate() : new Date(ts);
    if (Number.isNaN(d.getTime())) return 'Just now';
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return 'Just now';
  }
}

export function ShowroomQrDetailPage({
  qrCode,
  auditWeek,
  autoVerifyOnOpen = false,
  isOverlay = false,
  backLabel,
  stockItems,
  catalogProducts,
  onClose,
  onBillProduct,
  onUnitMutated
}: ShowroomQrDetailPageProps) {
  const { profile, user } = useAuth();
  const displayQrCode = useMemo(() => extractQrCodeFromScan(qrCode) || qrCode, [qrCode]);
  const targetWeek = auditWeek || getIsoWeekKey();
  const weekRangeLabel = useMemo(() => getWeekDateRangeLabel(targetWeek), [targetWeek]);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [unit, setUnit] = useState<ShowroomQrUnit | null>(null);
  const [stockItem, setStockItem] = useState<ShowroomStockItem | null>(null);
  const [catalogProduct, setCatalogProduct] = useState<Product | null>(null);
  const [unitScans, setUnitScans] = useState<ShowroomScanLog[]>([]);
  const [galleryImages, setGalleryImages] = useState<string[]>([]);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [qrDataUrl, setQrDataUrl] = useState('');

  const [verifyBanner, setVerifyBanner] = useState<string>('');
  const [staffNameInput, setStaffNameInput] = useState(
    () => profile?.displayName || profile?.email || ''
  );
  const [selectedFloorZone, setSelectedFloorZone] = useState<string>(SHOWROOM_FLOOR_ZONES[0]);
  const [scanNoteInput, setScanNoteInput] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const canManage = Boolean(
    user &&
      profile?.isActive &&
      (profile.role === 'super_admin' ||
        profile.role === 'admin' ||
        profile.role === 'sales_executive')
  );

  useEffect(() => {
    if (profile?.displayName || profile?.email) {
      setStaffNameInput((prev) => prev || profile.displayName || profile.email || '');
    }
  }, [profile]);

  // Load full product & QR unit details from Firestore
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg('');
    setVerifyBanner('');
    setActiveImageIdx(0);

    (async () => {
      try {
        const res = await fetchShowroomQrFullDetails(qrCode, {
          stockItems,
          catalogProducts
        });
        if (cancelled) return;

        let resolvedUnit = res.unit;
        let resolvedScans = res.unitScans;

        const initialZone =
          res.stockItem?.floorZone || resolvedUnit?.floorZone || SHOWROOM_FLOOR_ZONES[0];
        setSelectedFloorZone(initialZone);

        if (
          autoVerifyOnOpen &&
          resolvedUnit &&
          resolvedUnit.docId &&
          resolvedUnit.status === 'available'
        ) {
          const actor = profile?.displayName || profile?.email || 'Salesperson (QR Scan)';
          const nowIso = new Date().toISOString();
          const alreadyVerified = resolvedUnit.lastScannedWeek === targetWeek;

          if (!alreadyVerified) {
            await updateShowroomQrUnit(resolvedUnit.docId, {
              lastScannedWeek: targetWeek,
              lastScannedAt: nowIso,
              lastScannedBy: actor
            });
            resolvedUnit = {
              ...resolvedUnit,
              lastScannedWeek: targetWeek,
              lastScannedAt: nowIso,
              lastScannedBy: actor
            };
          }

          const newScanId = await recordShowroomScan({
            code: resolvedUnit.qrCode,
            stockItemId: res.stockItem?.docId || resolvedUnit.stockDocId,
            qrUnitId: resolvedUnit.docId,
            productName: resolvedUnit.productName,
            category: resolvedUnit.category,
            floorZone: resolvedUnit.floorZone,
            action: 'weekly_verify',
            quantityDelta: 0,
            previousQty: res.stockItem?.quantity,
            resultingQty: res.stockItem?.quantity,
            auditWeek: targetWeek,
            scannedBy: actor,
            notes: `Stocking completed for ${targetWeek} (0 qty added)`
          });

          resolvedScans = [
            {
              id: newScanId,
              docId: newScanId,
              code: resolvedUnit.qrCode,
              stockItemId: res.stockItem?.docId || resolvedUnit.stockDocId,
              qrUnitId: resolvedUnit.docId,
              productName: resolvedUnit.productName,
              category: resolvedUnit.category,
              floorZone: resolvedUnit.floorZone,
              action: 'weekly_verify',
              quantityDelta: 0,
              previousQty: res.stockItem?.quantity,
              resultingQty: res.stockItem?.quantity,
              auditWeek: targetWeek,
              scannedBy: actor,
              notes: `Stocking completed for ${targetWeek} (0 qty added)`,
              createdAt: nowIso
            },
            ...resolvedScans
          ];

          setVerifyBanner(
            `Stocking completed for ${targetWeek} — unit verified available (+0 Qty).`
          );
          onUnitMutated?.();
        } else if (
          resolvedUnit &&
          resolvedUnit.status === 'available' &&
          resolvedUnit.lastScannedWeek === targetWeek
        ) {
          setVerifyBanner(
            `Stocking already completed for ${targetWeek} by ${resolvedUnit.lastScannedBy || 'Staff'} (+0 Qty).`
          );
        }

        setUnit(resolvedUnit);
        setStockItem(res.stockItem);
        setCatalogProduct(res.catalogProduct);
        setUnitScans(resolvedScans);

        // Gather all valid available product images (immediate + lazy local & cloud media)
        const initialImgs: string[] = [];
        const addImg = (src?: string) => {
          if (src && isLikelyValidImageSrc(src)) {
            const clean = src.trim();
            if (!initialImgs.includes(clean)) {
              initialImgs.push(clean);
            }
          }
        };
        addImg(res.catalogProduct?.productImageData);
        addImg(res.catalogProduct?.thumbnailData);
        addImg(res.catalogProduct?.details?.productImageData);
        (res.catalogProduct?.images || []).forEach(addImg);
        (res.catalogProduct?.details?.images || []).forEach(addImg);
        (res.catalogProduct?.variants || []).forEach((v) => addImg(v?.imageData));
        addImg(res.stockItem?.imageData);
        addImg(resolvedUnit?.imageData);
        setFailedImages({});
        setGalleryImages(initialImgs);

        const prodId = extractProductIdFromShowroomRecord(
          resolvedUnit,
          res.stockItem,
          res.catalogProduct
        );
        if (prodId) {
          const appendImages = (extras: Array<string | undefined>, prepend = false) => {
            const validExtras = extras
              .filter((u): u is string => Boolean(u && isLikelyValidImageSrc(u)))
              .map((u) => u.trim());
            if (validExtras.length === 0) return;
            setGalleryImages((prev) => {
              const merged = prepend ? [...validExtras, ...prev] : [...prev, ...validExtras];
              return Array.from(new Set(merged));
            });
          };

          try {
            const [localImg, localGallery] = await Promise.all([
              getProductFile(prodId).catch(() => undefined),
              getProductImages(prodId).catch(() => [] as string[])
            ]);
            if (!cancelled) {
              appendImages([localImg, ...(Array.isArray(localGallery) ? localGallery : [])], true);
            }
          } catch {
            // ignore local cache miss
          }
          try {
            const cloudMedia = await loadProductMediaFromFirestore(prodId);
            if (!cancelled) {
              appendImages([
                cloudMedia.primaryImage,
                ...(cloudMedia.images || []),
                ...Object.values(cloudMedia.variantImages || {})
              ]);
            }
          } catch {
            // ignore cloud media miss
          }
        }
      } catch (err: any) {
        if (!cancelled) {
          setErrorMsg(err?.message || 'Unable to load product QR details.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [qrCode, targetWeek, autoVerifyOnOpen]);

  // If catalogProducts arrive asynchronously after initial mount, match and hydrate missing images
  useEffect(() => {
    if (!catalogProducts || catalogProducts.length === 0) return;
    if (catalogProduct && galleryImages.length > 0) return;
    const match = findMatchingStockOrCatalogForQr(qrCode, stockItems || [], catalogProducts);
    const resolvedCat =
      catalogProduct ||
      match?.catalogProduct ||
      (() => {
        const pid = extractProductIdFromShowroomRecord(unit, stockItem, null);
        return pid ? catalogProducts.find((p) => (p.docId || p.id) === pid) || null : null;
      })();
    if (!resolvedCat) return;
    if (!catalogProduct) setCatalogProduct(resolvedCat);

    const extras: string[] = [];
    const pushIfValid = (src?: string) => {
      if (src && isLikelyValidImageSrc(src)) {
        const clean = src.trim();
        if (!extras.includes(clean)) extras.push(clean);
      }
    };
    pushIfValid(resolvedCat.productImageData);
    pushIfValid(resolvedCat.thumbnailData);
    pushIfValid(resolvedCat.details?.productImageData);
    (resolvedCat.images || []).forEach(pushIfValid);
    (resolvedCat.details?.images || []).forEach(pushIfValid);
    const isCatSimple = matchesTableStyleFilter(resolvedCat, 'Simple');
    (resolvedCat.variants || []).forEach((v) => {
      if (isCatSimple && (v?.variantType === 'side_storage' || Boolean(v?.sideStorage))) return;
      pushIfValid(v?.imageData);
    });

    if (extras.length > 0) {
      setGalleryImages((prev) => Array.from(new Set([...prev, ...extras])));
    } else {
      const pid = resolvedCat.docId || resolvedCat.id;
      if (pid) {
        void loadProductMediaFromFirestore(pid).then((cloudMedia) => {
          const cloudImgs = [
            cloudMedia.primaryImage,
            ...(cloudMedia.images || []),
            ...Object.values(cloudMedia.variantImages || {})
          ].filter((u): u is string => Boolean(u && isLikelyValidImageSrc(u)));
          if (cloudImgs.length > 0) {
            setGalleryImages((prev) => Array.from(new Set([...prev, ...cloudImgs])));
          }
        });
      }
    }
  }, [catalogProducts, stockItems, qrCode, catalogProduct, unit, stockItem, galleryImages.length]);

  const visibleGalleryImages = useMemo(
    () => galleryImages.filter((src) => !failedImages[src]),
    [galleryImages, failedImages]
  );

  const productName =
    String(catalogProduct?.name || catalogProduct?.productName || '').trim() ||
    stockItem?.productName ||
    unit?.productName ||
    'Showroom Product';

  // Render scannable URL QR code for this unit
  useEffect(() => {
    const code = unit?.qrCode || displayQrCode;
    if (!code) return;
    let cancelled = false;
    const scanUrl = buildShowroomQrScanUrl(code, {
      productId: unit?.productId || stockItem?.productId,
      productName,
      unitPrice: Number(stockItem?.unitPrice ?? unit?.unitPrice) || 0,
      floorZone: stockItem?.floorZone || unit?.floorZone,
      category: stockItem?.category || unit?.category
    });
    QRCode.toDataURL(scanUrl, {
      width: 220,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' }
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [unit?.qrCode, unit?.productId, productName, unit?.unitPrice, unit?.floorZone, unit?.category, stockItem?.productId, stockItem?.unitPrice, stockItem?.floorZone, stockItem?.category, qrCode]);

  const productCategory =
    stockItem?.category ||
    unit?.category ||
    catalogProduct?.category ||
    catalogProduct?.details?.category ||
    'Ready to Ship';

  const floorZone = selectedFloorZone || stockItem?.floorZone || unit?.floorZone || SHOWROOM_FLOOR_ZONES[0];

  const resolvedPrice =
    Number(stockItem?.unitPrice) ||
    Number(unit?.unitPrice) ||
    (typeof catalogProduct?.salesRate === 'number' ? catalogProduct.salesRate : 0) ||
    parsePriceNumber(catalogProduct?.price) ||
    parsePriceNumber(catalogProduct?.details?.totalUnitPrice) ||
    parsePriceNumber(catalogProduct?.details?.perUnitPrice) ||
    0;

  const dimensions =
    stockItem?.dimensions ||
    catalogProduct?.specification ||
    catalogProduct?.details?.specification ||
    (catalogProduct?.details as any)?.size ||
    (catalogProduct?.details as any)?.dimensions ||
    '';

  const finishColor = stockItem?.finishColor || '';

  const descriptionText =
    catalogProduct?.description ||
    catalogProduct?.details?.description ||
    catalogProduct?.details?.details ||
    stockItem?.notes ||
    '';

  const specificationsList = useMemo(() => {
    const list: Array<{ label: string; value: string }> = [];
    const seen = new Set<string>();
    const pushSpec = (label: string, value?: string) => {
      const cleanVal = (value || '').trim();
      if (!cleanVal) return;
      const key = label.trim().toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push({ label: label.trim(), value: cleanVal });
    };

    pushSpec('Dimensions / Spec', dimensions);
    pushSpec('Finish / Color', finishColor);
    pushSpec('Floor Display Zone', floorZone);
    pushSpec('Category', productCategory);
    if (catalogProduct?.details?.measuringMetric) {
      pushSpec('Measuring Metric', catalogProduct.details.measuringMetric);
    }
    if (catalogProduct?.vendorName || catalogProduct?.details?.vendorName) {
      pushSpec('Manufacturer / Source', catalogProduct.vendorName || catalogProduct.details?.vendorName);
    }
    (catalogProduct?.specifications || []).forEach((s) => pushSpec(s.label, s.value));
    (catalogProduct?.details?.specifications || []).forEach((s) => pushSpec(s.label, s.value));

    return list;
  }, [dimensions, finishColor, floorZone, productCategory, catalogProduct]);

  const isSimpleTableStyle = matchesTableStyleFilter(catalogProduct, 'Simple');
  const variants = (catalogProduct?.variants || []).filter(
    (v) => v && !(isSimpleTableStyle && (v.variantType === 'side_storage' || Boolean(v.sideStorage)))
  );

  // Primary Action: Complete Stocking (verifies availability for current week, +0 qty added)
  const handleCompleteStocking = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!unit?.docId || actionBusy) return;
    setActionBusy(true);
    try {
      const actor =
        staffNameInput.trim() || profile?.displayName || profile?.email || 'Salesperson';
      const nowIso = new Date().toISOString();
      const targetZone = selectedFloorZone || unit.floorZone || SHOWROOM_FLOOR_ZONES[0];

      await updateShowroomQrUnit(unit.docId, {
        status: 'available',
        floorZone: targetZone,
        lastScannedWeek: targetWeek,
        lastScannedAt: nowIso,
        lastScannedBy: actor
      });

      const scanId = await recordShowroomScan({
        code: unit.qrCode,
        stockItemId: stockItem?.docId || unit.stockDocId,
        qrUnitId: unit.docId,
        productName,
        category: productCategory,
        floorZone: targetZone,
        action: 'weekly_verify',
        quantityDelta: 0,
        previousQty: stockItem?.quantity,
        resultingQty: stockItem?.quantity,
        auditWeek: targetWeek,
        scannedBy: actor,
        notes:
          scanNoteInput.trim() ||
          `Stocking completed in ${targetZone} for ${targetWeek} (0 qty added)`
      });

      setUnit((prev) =>
        prev
          ? {
              ...prev,
              status: 'available',
              floorZone: targetZone,
              lastScannedWeek: targetWeek,
              lastScannedAt: nowIso,
              lastScannedBy: actor
            }
          : prev
      );
      setUnitScans((prev) => [
        {
          id: scanId,
          docId: scanId,
          code: unit.qrCode,
          stockItemId: stockItem?.docId || unit.stockDocId,
          qrUnitId: unit.docId,
          productName,
          category: productCategory,
          floorZone: targetZone,
          action: 'weekly_verify',
          quantityDelta: 0,
          previousQty: stockItem?.quantity,
          resultingQty: stockItem?.quantity,
          auditWeek: targetWeek,
          scannedBy: actor,
          notes:
            scanNoteInput.trim() ||
            `Stocking completed in ${targetZone} for ${targetWeek} (0 qty added)`,
          createdAt: nowIso
        },
        ...prev
      ]);
      setScanNoteInput('');
      setVerifyBanner(
        `Stocking completed by ${actor} for ${targetWeek} — unit verified available (+0 Qty).`
      );
      onUnitMutated?.();
    } finally {
      setActionBusy(false);
    }
  };

  const handleMarkSoldFromPage = async () => {
    if (!unit?.docId || actionBusy) return;
    setActionBusy(true);
    try {
      const actor =
        staffNameInput.trim() || profile?.displayName || profile?.email || 'Staff';
      const nowIso = new Date().toISOString();

      await updateShowroomQrUnit(unit.docId, {
        status: 'sold',
        soldAt: nowIso,
        soldBy: actor
      });

      let nextQty: number | undefined = stockItem?.quantity;
      if (stockItem) {
        const prevQty = Math.max(0, Number(stockItem.quantity) || 0);
        nextQty = Math.max(0, prevQty - 1);
        await upsertShowroomStockItem(stockItem.docId || stockItem.id, {
          sku: stockItem.sku,
          productId: stockItem.productId || '',
          productName: stockItem.productName,
          category: stockItem.category || 'Ready to Ship',
          floorZone: stockItem.floorZone || SHOWROOM_FLOOR_ZONES[0],
          dimensions: stockItem.dimensions || '',
          finishColor: stockItem.finishColor || '',
          quantity: nextQty,
          minStockLevel: stockItem.minStockLevel || 2,
          unitPrice: Number(stockItem.unitPrice) || 0,
          costPrice: Number(stockItem.costPrice) || 0,
          imageData: stockItem.imageData || '',
          notes: stockItem.notes || '',
          createdBy: stockItem.createdBy || actor,
          hasExistingDoc: true
        });
        setStockItem((prev) => (prev ? { ...prev, quantity: nextQty! } : prev));
      }

      const scanId = await recordShowroomScan({
        code: unit.qrCode,
        stockItemId: stockItem?.docId || unit.stockDocId,
        qrUnitId: unit.docId,
        productName,
        category: productCategory,
        floorZone,
        action: 'marked_sold',
        quantityDelta: -1,
        previousQty: stockItem?.quantity,
        resultingQty: nextQty,
        auditWeek: targetWeek,
        scannedBy: actor,
        notes: 'Confirmed sold from QR product details page (-1 qty)'
      });

      setUnit((prev) =>
        prev ? { ...prev, status: 'sold', soldAt: nowIso, soldBy: actor } : prev
      );
      setUnitScans((prev) => [
        {
          id: scanId,
          docId: scanId,
          code: unit.qrCode,
          stockItemId: stockItem?.docId || unit.stockDocId,
          qrUnitId: unit.docId,
          productName,
          category: productCategory,
          floorZone,
          action: 'marked_sold',
          quantityDelta: -1,
          previousQty: stockItem?.quantity,
          resultingQty: nextQty,
          auditWeek: targetWeek,
          scannedBy: actor,
          notes: 'Confirmed sold from QR product details page (-1 qty)',
          createdAt: nowIso
        },
        ...prev
      ]);
      setVerifyBanner('Marked as Sold and deducted 1 unit from showroom stock.');
      onUnitMutated?.();
    } finally {
      setActionBusy(false);
    }
  };

  const handleRestoreFromPage = async () => {
    if (!unit?.docId || actionBusy) return;
    setActionBusy(true);
    try {
      const actor =
        staffNameInput.trim() || profile?.displayName || profile?.email || 'Staff';
      const nowIso = new Date().toISOString();

      await updateShowroomQrUnit(unit.docId, {
        status: 'available',
        lastScannedWeek: targetWeek,
        lastScannedAt: nowIso,
        lastScannedBy: actor,
        soldAt: '',
        soldBy: '',
        billNo: ''
      });

      if (stockItem) {
        const nextQty = Math.max(0, Number(stockItem.quantity) || 0) + 1;
        await upsertShowroomStockItem(stockItem.docId || stockItem.id, {
          sku: stockItem.sku,
          productId: stockItem.productId || '',
          productName: stockItem.productName,
          category: stockItem.category || 'Ready to Ship',
          floorZone: stockItem.floorZone || SHOWROOM_FLOOR_ZONES[0],
          dimensions: stockItem.dimensions || '',
          finishColor: stockItem.finishColor || '',
          quantity: nextQty,
          minStockLevel: stockItem.minStockLevel || 2,
          unitPrice: Number(stockItem.unitPrice) || 0,
          costPrice: Number(stockItem.costPrice) || 0,
          imageData: stockItem.imageData || '',
          notes: stockItem.notes || '',
          createdBy: stockItem.createdBy || actor,
          hasExistingDoc: true
        });
        setStockItem((prev) => (prev ? { ...prev, quantity: nextQty } : prev));
      }

      setUnit((prev) =>
        prev
          ? {
              ...prev,
              status: 'available',
              lastScannedWeek: targetWeek,
              lastScannedAt: nowIso,
              lastScannedBy: actor,
              soldAt: '',
              soldBy: ''
            }
          : prev
      );
      setVerifyBanner(`Restored and completed stocking for ${targetWeek} (+1 qty).`);
      onUnitMutated?.();
    } finally {
      setActionBusy(false);
    }
  };

  const handleCopyScanUrl = async () => {
    const code = unit?.qrCode || displayQrCode;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(
        buildShowroomQrScanUrl(code, {
          productId: unit?.productId || stockItem?.productId,
          productName: stockItem?.productName || unit?.productName,
          unitPrice: Number(stockItem?.unitPrice ?? unit?.unitPrice) || 0,
          floorZone: stockItem?.floorZone || unit?.floorZone,
          category: stockItem?.category || unit?.category
        })
      );
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadQrPng = async () => {
    if (!qrDataUrl || !unit) return;
    try {
      const labeledPng = await renderQrLabelPngDataUrl(qrDataUrl, unit.qrCode);
      const link = document.createElement('a');
      link.download = `QR-${unit.qrCode}.png`;
      link.href = labeledPng;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      // ignore download errors
    }
  };

  const handleExitExternal = () => {
    if (onClose) {
      onClose();
      return;
    }
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', '/');
      window.location.reload();
    }
  };

  const handleOpenAdmin = () => {
    if (onClose) {
      onClose();
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.href = '/admin';
    }
  };

  const wrapperClass = isOverlay
    ? 'fixed inset-0 z-50 bg-slate-50 overflow-y-auto'
    : 'min-h-screen bg-slate-50 text-slate-900';

  const isStockingCompleted =
    unit?.status === 'available' && unit?.lastScannedWeek === targetWeek;

  return (
    <div className={wrapperClass}>
      {/* Clean 3-Zone Top Bar */}
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {isOverlay && onClose ? (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                {backLabel || 'Back to Scans'}
              </button>
            ) : (
              <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
                SRK Modular Showroom
              </span>
            )}
          </div>

          <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500 whitespace-nowrap">
            <span>Weekly Stocking QR</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono font-semibold text-slate-700">{unit?.qrCode || displayQrCode}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {(catalogProduct?.docId || catalogProduct?.id || stockItem?.productId || unit?.productId) && (
              <button
                type="button"
                onClick={() => {
                  const pid =
                    catalogProduct?.docId ||
                    catalogProduct?.id ||
                    stockItem?.productId ||
                    unit?.productId ||
                    '';
                  if (pid) {
                    window.location.assign(`/product/${encodeURIComponent(pid)}`);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg whitespace-nowrap cursor-pointer"
              >
                <Package className="w-3.5 h-3.5" />
                Product Page
              </button>
            )}
            {!isOverlay && (
              <>
                <button
                  type="button"
                  onClick={handleExitExternal}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  Storefront
                </button>
                <button
                  type="button"
                  onClick={handleOpenAdmin}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <Store className="w-3.5 h-3.5" />
                  Showroom Panel
                </button>
              </>
            )}
            {isOverlay && (
              <button
                type="button"
                onClick={handleCopyScanUrl}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap cursor-pointer"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedLink ? 'Link Copied' : 'Copy QR Link'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-24 space-y-6">
        {loading ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-6 h-96 rounded-xl border border-slate-200 bg-white animate-pulse" />
            <div className="lg:col-span-6 h-96 rounded-xl border border-slate-200 bg-white animate-pulse" />
          </div>
        ) : errorMsg ? (
          <div className="bg-white border border-rose-200 rounded-xl p-8 text-center max-w-md mx-auto space-y-3">
            <AlertTriangle className="w-8 h-8 text-rose-600 mx-auto" />
            <h2 className="text-base font-bold text-slate-900">Could Not Load Product</h2>
            <p className="text-xs text-slate-600">Please try scanning the QR code again.</p>
            <button
              type="button"
              onClick={handleExitExternal}
              className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg cursor-pointer"
            >
              {isOverlay ? 'Back to Scanner' : 'Go Home'}
            </button>
          </div>
        ) : !unit && !stockItem ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-md mx-auto space-y-3">
            <QrCode className="w-10 h-10 text-slate-300 mx-auto" />
            <h2 className="text-lg font-bold text-slate-900">QR Code Not Found</h2>
            <p className="text-sm text-slate-500">
              This QR code does not match any product. Please try scanning again.
            </p>
            <div className="text-xs font-mono text-slate-400">{displayQrCode}</div>
            <button
              type="button"
              onClick={handleExitExternal}
              className="px-4 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg cursor-pointer"
            >
              {isOverlay ? 'Scan Again' : 'Go to Storefront'}
            </button>
          </div>
        ) : (
          <>
            {/* Status Verification Strip */}
            <div
              className={`rounded-xl border px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 ${
                unit?.status === 'sold'
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : isStockingCompleted
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div className="flex items-center gap-2.5 text-sm font-semibold">
                {unit?.status === 'sold' ? (
                  <Tag className="w-4 h-4 text-rose-700 shrink-0" />
                ) : isStockingCompleted ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                ) : (
                  <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                )}
                <span>
                  {verifyBanner ||
                    (unit?.status === 'sold'
                      ? `Confirmed Sold${unit.billNo ? ` · Bill ${unit.billNo}` : ''}`
                      : isStockingCompleted
                      ? `Stocking Completed (${targetWeek}) — Verified Available (+0 Qty)`
                      : `Pending Weekly Stocking (${targetWeek}) — Review details and click "Complete Stocking" below`)}
                </span>
              </div>
              <div className="text-xs font-mono tabular-nums opacity-80">
                {weekRangeLabel}
              </div>
            </div>

            {/* 2-Column Editorial Product Details Split */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* LEFT: Product Image Gallery */}
              <div className="lg:col-span-6 space-y-3">
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden aspect-[4/3] flex items-center justify-center p-6">
                  {visibleGalleryImages.length > 0 ? (
                    (() => {
                      const activeSrc = visibleGalleryImages[activeImageIdx] || visibleGalleryImages[0];
                      return (
                        <img
                          src={activeSrc}
                          alt={productName}
                          referrerPolicy="no-referrer"
                          onError={() => {
                            setFailedImages((prev) => ({ ...prev, [activeSrc]: true }));
                            setActiveImageIdx(0);
                          }}
                          className="w-full h-full object-contain"
                        />
                      );
                    })()
                  ) : (
                    <div className="text-center space-y-2 text-slate-400">
                      <Package className="w-12 h-12 mx-auto text-slate-300" />
                      <p className="text-xs">No product photo uploaded</p>
                    </div>
                  )}
                </div>

                {visibleGalleryImages.length > 1 && (
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {visibleGalleryImages.map((src, idx) => (
                      <button
                        key={`${idx}-${src.slice(0, 24)}`}
                        type="button"
                        onClick={() => setActiveImageIdx(idx)}
                        className={`w-16 h-16 rounded-lg border bg-white p-1 shrink-0 overflow-hidden transition-colors cursor-pointer ${
                          activeImageIdx === idx
                            ? 'border-indigo-600 ring-2 ring-indigo-100'
                            : 'border-slate-200 hover:border-slate-400'
                        }`}
                      >
                        <img
                          src={src}
                          alt={`${productName} view ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          onError={() => {
                            setFailedImages((prev) => ({ ...prev, [src]: true }));
                          }}
                          className="w-full h-full object-contain"
                        />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* RIGHT: Contiguous Product Identity, Pricing, Stock & Quick Actions */}
              <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-indigo-700">{productCategory}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      {floorZone}
                    </span>
                    {unit && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono font-semibold text-slate-700">
                          Unit #{unit.unitNumber}
                        </span>
                      </>
                    )}
                  </div>

                  <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight leading-tight text-balance">
                    {productName}
                  </h1>
                </div>

                {/* Price Baseline */}
                <div className="pt-4 border-t border-slate-200 flex flex-wrap items-baseline justify-between gap-3">
                  <div>
                    <div className="text-xs text-slate-500">Showroom Price</div>
                    <div className="text-3xl font-mono font-bold text-slate-900 tabular-nums mt-0.5">
                      {resolvedPrice > 0
                        ? `₹${resolvedPrice.toLocaleString('en-IN')}`
                        : 'Custom Pricing'}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-slate-500">Weekly Stocking Status</div>
                    <div
                      className={`text-sm font-bold mt-0.5 ${
                        unit?.status === 'sold'
                          ? 'text-rose-700'
                          : isStockingCompleted
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {unit?.status === 'sold'
                        ? 'Confirmed Sold'
                        : isStockingCompleted
                        ? 'Stocking Completed'
                        : 'Pending Stocking'}
                    </div>
                  </div>
                </div>

                {/* Flat 3-Column Unit & Stock Metrics */}
                <div className="grid grid-cols-3 border border-slate-200 rounded-lg divide-x divide-slate-200 text-center">
                  <div className="p-3">
                    <div className="text-[11px] text-slate-500">Showroom Stock</div>
                    <div className="text-lg font-mono font-bold text-slate-900 tabular-nums mt-0.5">
                      {stockItem ? stockItem.quantity : '-'}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-[11px] text-slate-500">Unit Serial</div>
                    <div className="text-sm font-mono font-bold text-indigo-700 tabular-nums mt-1">
                      {unit ? `Unit #${unit.unitNumber}` : '-'}
                    </div>
                  </div>
                  <div className="p-3">
                    <div className="text-[11px] text-slate-500">Qty Added on Scan</div>
                    <div className="text-lg font-mono font-bold text-emerald-700 tabular-nums mt-0.5">
                      +0
                    </div>
                  </div>
                </div>

                {/* Codes Metadata */}
                <div className="space-y-1.5 text-xs text-slate-600 pt-1">
                  <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                    <span className="text-slate-500">Unit QR Code</span>
                    <span className="font-mono font-bold text-slate-900">{unit?.qrCode || qrCode}</span>
                  </div>
                  <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                    <span className="text-slate-500">Product SKU</span>
                    <span className="font-mono font-semibold text-slate-800">
                      {stockItem?.sku || unit?.productSku || '-'}
                    </span>
                  </div>
                  {unit?.generatedAt && (
                    <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                      <span className="text-slate-500">QR Tag Generated</span>
                      <span className="font-mono tabular-nums text-slate-700">
                        {formatDateTime(unit.generatedAt)}
                        {unit.generatedBy ? ` · ${unit.generatedBy}` : ''}
                      </span>
                    </div>
                  )}
                  {unit?.lastScannedAt && (
                    <div className="flex items-center justify-between py-1.5">
                      <span className="text-slate-500">Last Stocking Check</span>
                      <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                        {formatDateTime(unit.lastScannedAt)}
                        {unit.lastScannedBy ? ` · ${unit.lastScannedBy}` : ''}
                      </span>
                    </div>
                  )}
                </div>

                {/* Secondary Staff Tools */}
                {unit && (
                  <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center gap-2">
                    {canManage && onBillProduct && stockItem && unit.status === 'available' && (
                      <button
                        type="button"
                        onClick={() => onBillProduct(stockItem)}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        Bill Product
                      </button>
                    )}
                    {canManage && unit.status === 'available' && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={handleMarkSoldFromPage}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        <Tag className="w-3.5 h-3.5" />
                        Mark Sold (-1 Qty)
                      </button>
                    )}
                    {canManage && unit.status === 'sold' && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={handleRestoreFromPage}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Restore &amp; Complete Stocking (+1 Qty)
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Full Specifications, Description & Variants */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-8 space-y-6">
                {/* Specifications Grid */}
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 flex items-center gap-2">
                    <Layers className="w-4 h-4 text-slate-500" />
                    <h2 className="text-sm font-bold text-slate-900">
                      Complete Product Specifications
                    </h2>
                  </div>

                  {specificationsList.length === 0 && !descriptionText ? (
                    <div className="p-6 text-xs text-slate-500">
                      No additional technical specifications recorded for this product yet.
                    </div>
                  ) : (
                    <div className="p-5 space-y-5">
                      {specificationsList.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3">
                          {specificationsList.map((spec) => (
                            <div
                              key={spec.label}
                              className="flex items-baseline justify-between gap-3 py-2 border-b border-slate-100 text-xs"
                            >
                              <span className="text-slate-500 flex items-center gap-1.5 shrink-0">
                                {spec.label.toLowerCase().includes('dimension') ? (
                                  <Ruler className="w-3.5 h-3.5 text-slate-400" />
                                ) : spec.label.toLowerCase().includes('color') ||
                                  spec.label.toLowerCase().includes('finish') ? (
                                  <Palette className="w-3.5 h-3.5 text-slate-400" />
                                ) : null}
                                {spec.label}
                              </span>
                              <span className="font-semibold text-slate-900 text-right">
                                {spec.value}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {descriptionText && (
                        <div className="pt-2 space-y-1.5">
                          <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                            <Info className="w-3.5 h-3.5 text-slate-400" />
                            Product Description &amp; Showroom Notes
                          </div>
                          <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                            {descriptionText}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Variants & Sizes Table (if available on catalog product) */}
                {variants.length > 0 && (
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-200">
                      <h2 className="text-sm font-bold text-slate-900">
                        Available Sizes, Colors &amp; Variants ({variants.length})
                      </h2>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
                            <th className="py-2.5 px-4">Variant</th>
                            <th className="py-2.5 px-4">Size / Option</th>
                            <th className="py-2.5 px-4">Color / Finish</th>
                            <th className="py-2.5 px-4 text-right">Price</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 text-xs">
                          {variants.map((v, idx) => {
                            const vPrice = parsePriceNumber(v.price);
                            return (
                              <tr key={v.id || idx} className="hover:bg-slate-50/70">
                                <td className="py-2.5 px-4 font-semibold text-slate-900">
                                  <div className="flex items-center gap-2">
                                    {v.imageData && (
                                      <img
                                        src={v.imageData}
                                        alt={v.name || v.sideStorage || 'Variant'}
                                        referrerPolicy="no-referrer"
                                        className="w-9 h-6 rounded object-cover border border-slate-200 shrink-0"
                                      />
                                    )}
                                    <span>{v.name || v.groupName || `Option ${idx + 1}`}</span>
                                  </div>
                                </td>
                                <td className="py-2.5 px-4 text-slate-600">
                                  {v.size || v.sideStorage || v.electricOption || '-'}
                                </td>
                                <td className="py-2.5 px-4 text-slate-600">
                                  {v.color ? (
                                    <span className="inline-flex items-center gap-1.5">
                                      {(v.colorCode || isColorComboVariant(v)) && (
                                        <span
                                          className="w-3 h-3 rounded-sm border border-slate-300 inline-block"
                                          style={getVariantSwatchStyle(v)}
                                        />
                                      )}
                                      {v.color}
                                    </span>
                                  ) : (
                                    '-'
                                  )}
                                </td>
                                <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                                  {vPrice > 0 ? `₹${vPrice.toLocaleString('en-IN')}` : '-'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>

              {/* Right Column: Unit QR Card + Unit Scan History */}
              <div className="lg:col-span-4 space-y-6">
                {unit && (
                  <div className="bg-white border border-slate-200 rounded-xl p-5 text-center space-y-3">
                    {qrDataUrl && (
                      <img
                        src={qrDataUrl}
                        alt={`QR tag for ${unit.qrCode}`}
                        className="w-44 h-44 mx-auto object-contain bg-white p-1"
                      />
                    )}
                    <div className="font-mono text-sm font-bold tracking-wider text-slate-900">
                      {unit.qrCode}
                    </div>
                    <div className="flex items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleDownloadQrPng}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download QR
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyScanUrl}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                      >
                        {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedLink ? 'Copied' : 'Copy Link'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200">
                    <h2 className="text-xs font-bold text-slate-900">
                      Unit Stocking &amp; Scan History ({unitScans.length})
                    </h2>
                  </div>
                  {unitScans.length === 0 ? (
                    <div className="p-5 text-center text-xs text-slate-500">
                      No stocking checks recorded for this unit yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200 max-h-72 overflow-y-auto">
                      {unitScans.map((s) => (
                        <div key={s.docId || s.id} className="px-4 py-2.5 text-xs space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">
                              {s.action === 'qr_generated'
                                ? 'QR Generated (+1 Qty)'
                                : s.action === 'weekly_verify'
                                ? 'Stocking Completed (0 Qty)'
                                : s.action === 'marked_sold'
                                ? 'Marked Sold (-1 Qty)'
                                : s.action}
                            </span>
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {formatDateTime(s.createdAt)}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {s.scannedBy}
                            {s.auditWeek ? ` · ${s.auditWeek}` : ''}
                          </div>
                          {s.notes && (
                            <div className="text-[11px] text-slate-500 truncate">{s.notes}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* DEDICATED COMPLETE STOCKING CARD BELOW PRODUCT DETAILS */}
            {unit && unit.status === 'available' && (
              <form
                onSubmit={handleCompleteStocking}
                className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                        isStockingCompleted
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-indigo-50 text-indigo-700'
                      }`}
                    >
                      <ClipboardCheck className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-slate-900">
                        {isStockingCompleted
                          ? `Stocking Completed for ${targetWeek}`
                          : `Weekly Showroom Stocking (${targetWeek})`}
                      </h2>
                      <p className="text-xs text-slate-500">
                        Confirm this physical unit is present in the showroom. Completing stocking marks it available without adding extra quantity (+0 Qty).
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Salesperson Name
                    </label>
                    <input
                      type="text"
                      value={staffNameInput}
                      onChange={(e) => setStaffNameInput(e.target.value)}
                      placeholder="Enter salesperson name"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Confirmed Floor Zone
                    </label>
                    <select
                      value={selectedFloorZone}
                      onChange={(e) => setSelectedFloorZone(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      {SHOWROOM_FLOOR_ZONES.map((z) => (
                        <option key={z} value={z}>
                          {z}
                        </option>
                      ))}
                      {!SHOWROOM_FLOOR_ZONES.includes(selectedFloorZone as any) && selectedFloorZone && (
                        <option value={selectedFloorZone}>{selectedFloorZone}</option>
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Stocking Remark (Optional)
                    </label>
                    <input
                      type="text"
                      value={scanNoteInput}
                      onChange={(e) => setScanNoteInput(e.target.value)}
                      placeholder="Display condition or bay note..."
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-500">
                    Unit <span className="font-mono font-semibold text-slate-800">{unit.qrCode}</span> · Stock stays at{' '}
                    <span className="font-mono font-bold text-slate-900 tabular-nums">
                      {stockItem ? stockItem.quantity : '-'}
                    </span>{' '}
                    (+0 qty)
                  </div>
                  <button
                    type="submit"
                    disabled={actionBusy}
                    className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-bold rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                      isStockingCompleted
                        ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                        : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {actionBusy
                      ? 'Completing Stocking...'
                      : isStockingCompleted
                      ? 'Stocking Completed · Update Check'
                      : 'Complete Stocking'}
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </main>

      {/* Compact Sticky Bottom Bar for 1-Tap Complete Stocking on Mobile & Desktop */}
      {!loading && unit && unit.status === 'available' && (
        <div className="fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-slate-200 px-4 py-3">
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 truncate">
                {productName} · Unit #{unit.unitNumber}
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {isStockingCompleted
                  ? `Stocking completed for ${targetWeek} (+0 Qty)`
                  : `Ready to confirm weekly stocking for ${targetWeek} (+0 Qty)`}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {isStockingCompleted && isOverlay && onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  Scan Next
                </button>
              )}
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => handleCompleteStocking()}
                className={`inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                  isStockingCompleted
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                <CheckCircle2 className="w-4 h-4" />
                {actionBusy
                  ? 'Saving...'
                  : isStockingCompleted
                  ? 'Stocking Completed'
                  : 'Complete Stocking'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
