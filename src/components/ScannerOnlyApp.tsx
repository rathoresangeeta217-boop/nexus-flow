import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  Download,
  Flashlight,
  FlashlightOff,
  ImagePlus,
  Loader2,
  MapPin,
  Package,
  RefreshCw,
  ScanLine,
  Volume2,
  VolumeX,
  WifiOff,
  X,
  AlertCircle,
  ExternalLink,
  User,
  Keyboard,
  History,
  ChevronRight,
} from 'lucide-react';
import {
  SHOWROOM_FLOOR_ZONES,
  ShowroomQrUnit,
  ShowroomStockItem,
  buildReadyToShipSku,
  buildUnitQrCode,
  createShowroomQrUnit,
  extractQrCodeFromScan,
  extractQrMetaFromScan,
  fetchShowroomQrFullDetails,
  findMatchingStockOrCatalogForQr,
  getIsoWeekKey,
  getWeekDateRangeLabel,
  parseUnitQrCode,
  recordShowroomScan,
  subscribeToShowroomQrUnits,
  subscribeToShowroomStock,
  updateShowroomQrUnit,
  upsertShowroomStockItem,
  extractProductIdFromShowroomRecord
} from '../lib/showroom';
import {
  Product,
  isReadyToShipProduct,
  parsePriceNumber,
  subscribeToProducts,
  loadProductMediaFromFirestore,
  isLikelyValidImageSrc
} from '../lib/products';
import { getProductFile, getProductImages } from '../lib/fileStorage';
import { getDynamicQrLink, parseScannedQrInput } from '../lib/qrLinks';
import { useAuth } from '../contexts/AuthContext';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { ShowroomQrDetailPage } from './ShowroomQrDetailPage';

interface SessionScanEntry {
  id: string;
  qrCode: string;
  productName: string;
  floorZone: string;
  unitNumber: number;
  status: 'verified' | 'found' | 'not_found' | 'sold';
  timestamp: string;
}

interface ScannedMatchState {
  status: 'found' | 'not_found';
  rawCode: string;
  normalizedCode: string;
  unit: ShowroomQrUnit | null;
  stockItem: ShowroomStockItem | null;
  catalogProduct: Product | null;
  errorMessage?: string;
}

const SESSION_SCANS_KEY = 'srk_scanner_only_session_v1';
const SCANNER_ACTOR_KEY = 'srk_scanner_only_actor_v1';

function playScanBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.13);
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 200);
  } catch {
    // ignore audio errors
  }
}

export function ScannerOnlyApp({
  onOpenProduct,
}: {
  onOpenProduct?: (productToken: string, initialProduct?: Product | null) => void;
} = {}) {
  const { profile } = useAuth();
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const currentWeekKey = useMemo(() => getIsoWeekKey(), []);
  const currentWeekRange = useMemo(() => getWeekDateRangeLabel(currentWeekKey), [currentWeekKey]);

  const [stockItems, setStockItems] = useState<ShowroomStockItem[]>([]);
  const [qrUnits, setQrUnits] = useState<ShowroomQrUnit[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<Product[]>([]);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string>('');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const [manualCode, setManualCode] = useState('');
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [scanResult, setScanResult] = useState<ScannedMatchState | null>(null);
  const [selectedFloorZone, setSelectedFloorZone] = useState<string>(SHOWROOM_FLOOR_ZONES[0]);
  const [completingStocking, setCompletingStocking] = useState(false);
  const [stockingDoneMessage, setStockingDoneMessage] = useState<string>('');
  const [stockingError, setStockingError] = useState<string>('');
  const [fullDetailCode, setFullDetailCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const params = new URLSearchParams(window.location.search);
      const qr = params.get('qr');
      return qr ? window.location.href : null;
    } catch {
      return null;
    }
  });
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [mobileTab, setMobileTab] = useState<'scan' | 'code' | 'history'>('scan');

  const [scannerActor, setScannerActor] = useState<string>(() => {
    try {
      return localStorage.getItem(SCANNER_ACTOR_KEY) || '';
    } catch {
      return '';
    }
  });

  const [sessionScans, setSessionScans] = useState<SessionScanEntry[]>(() => {
    try {
      const raw = localStorage.getItem(SESSION_SCANS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.slice(0, 30) : [];
    } catch {
      return [];
    }
  });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const lastDecodedRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });
  const handleScanRef = useRef<(raw: string) => Promise<void>>(async () => {});

  // Set page title for Scanner App
  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'SRK QR Scanner';
    return () => {
      document.title = prevTitle;
    };
  }, []);

  // Subscribe to public catalog products (works with ZERO login!).
  // Only subscribe to staff-only showroom stock/units when signed in as staff.
  useEffect(() => {
    const unsubProducts = subscribeToProducts(setCatalogProducts);
    if (!profile) {
      return () => {
        unsubProducts();
      };
    }
    const unsubStock = subscribeToShowroomStock(setStockItems);
    const unsubUnits = subscribeToShowroomQrUnits(setQrUnits);
    return () => {
      unsubStock();
      unsubUnits();
      unsubProducts();
    };
  }, [profile]);

  // Persist session scans & actor name
  useEffect(() => {
    try {
      localStorage.setItem(SESSION_SCANS_KEY, JSON.stringify(sessionScans.slice(0, 30)));
    } catch {
      // ignore storage errors
    }
  }, [sessionScans]);

  useEffect(() => {
    try {
      if (scannerActor.trim()) {
        localStorage.setItem(SCANNER_ACTOR_KEY, scannerActor.trim());
      }
    } catch {
      // ignore storage errors
    }
  }, [scannerActor]);

  const effectiveActor = useMemo(() => {
    if (scannerActor.trim()) return scannerActor.trim();
    if (profile?.displayName) return profile.displayName;
    if (profile?.email) return profile.email;
    return 'Showroom Staff';
  }, [scannerActor, profile]);

  const mergedStockItems = useMemo(() => {
    const catalogById = new Map<string, Product>();
    const catalogBySku = new Map<string, Product>();
    for (const p of catalogProducts) {
      if (!p) continue;
      if (p.docId) {
        catalogById.set(p.docId.toUpperCase(), p);
        catalogBySku.set(buildReadyToShipSku(p.docId).toUpperCase(), p);
      }
      if (p.id) {
        catalogById.set(p.id.toUpperCase(), p);
        catalogBySku.set(buildReadyToShipSku(p.id).toUpperCase(), p);
      }
    }

    const pickCatalogThumb = (prod?: Product): string => {
      if (!prod) return '';
      const candidates: Array<string | undefined> = [
        prod.productImageData,
        prod.thumbnailData,
        prod.details?.productImageData,
        ...(Array.isArray(prod.images) ? prod.images : []),
        ...(Array.isArray(prod.variants) ? prod.variants.map((v) => v?.imageData) : []),
      ];
      for (const c of candidates) {
        if (c && isLikelyValidImageSrc(c)) return c.trim();
      }
      return '';
    };

    const byKey = new Map<string, ShowroomStockItem>();
    for (const s of stockItems) {
      const rtsIdFromDoc =
        (s.docId && s.docId.startsWith('rts_') ? s.docId.slice(4) : '') ||
        (s.id && s.id.startsWith('rts_') ? s.id.slice(4) : '');
      const linked =
        (s.productId ? catalogById.get(s.productId.toUpperCase()) : undefined) ||
        (rtsIdFromDoc ? catalogById.get(rtsIdFromDoc.toUpperCase()) : undefined) ||
        (s.sku ? catalogBySku.get(s.sku.toUpperCase()) : undefined);
      const liveTitle = String(linked?.name || linked?.productName || '').trim();
      const resolvedProductId = s.productId || linked?.docId || linked?.id || rtsIdFromDoc || '';
      const validExistingImage = isLikelyValidImageSrc(s.imageData) ? s.imageData!.trim() : '';
      const resolvedImage = validExistingImage || pickCatalogThumb(linked);
      const synced: ShowroomStockItem = {
        ...s,
        ...(liveTitle ? { productName: liveTitle } : {}),
        ...(resolvedProductId ? { productId: resolvedProductId } : {}),
        imageData: resolvedImage,
      };
      byKey.set((synced.productId || synced.sku || synced.docId || synced.id).toUpperCase(), synced);
    }
    const rtsCatalog = catalogProducts.filter((p) => p && !p.customizedProjectId && isReadyToShipProduct(p));
    for (const prod of rtsCatalog) {
      const pid = prod.docId || prod.id;
      const sku = buildReadyToShipSku(pid);
      if (byKey.has(pid.toUpperCase()) || byKey.has(sku.toUpperCase())) continue;
      byKey.set(pid.toUpperCase(), {
        id: `rts_${pid}`,
        docId: `rts_${pid}`,
        productId: pid,
        productName: prod.name || prod.productName || 'Untitled Product',
        sku,
        category: prod.category || prod.details?.category || 'Ready to Ship',
        floorZone: SHOWROOM_FLOOR_ZONES[0],
        dimensions: prod.specification || '',
        finishColor: '',
        unitPrice:
          prod.salesRate ||
          parsePriceNumber(prod.price || prod.details?.perUnitPrice || prod.details?.totalUnitPrice) ||
          0,
        quantity: 0,
        minStockLevel: 2,
        status: 'out_of_stock',
        imageData: pickCatalogThumb(prod),
        notes: prod.description || '',
      });
    }
    return Array.from(byKey.values());
  }, [stockItems, catalogProducts]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setCameraStarting(false);
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const pushSessionLog = useCallback((entry: Omit<SessionScanEntry, 'id' | 'timestamp'>) => {
    setSessionScans((prev) => [
      {
        ...entry,
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
      },
      ...prev.slice(0, 29),
    ]);
  }, []);

  const handleDecodedQr = useCallback(
    async (rawInput: string) => {
      const trimmed = String(rawInput || '').trim();
      if (!trimmed) return;

      const normalized = extractQrCodeFromScan(trimmed);

      stopCamera();
      setStockingDoneMessage('');
      setStockingError('');

      if (soundEnabled) playScanBeep();
      try {
        if (navigator.vibrate) navigator.vibrate(60);
      } catch {
        // ignore vibration errors
      }

      // 0. Check Dynamic QR Links (qr_links/{code}) first so custom-linked stickers work in /scanner too
      const dynamicParsed = parseScannedQrInput(trimmed);
      if (dynamicParsed.code) {
        try {
          const dynLink = await getDynamicQrLink(dynamicParsed.code);
          if (dynLink && dynLink.productId) {
            const matchedDynProduct =
              catalogProducts.find((p) => p && (p.docId === dynLink.productId || p.id === dynLink.productId)) ||
              null;
            pushSessionLog({
              qrCode: dynLink.code,
              productName: matchedDynProduct?.name || dynLink.productName || dynLink.code,
              floorZone: SHOWROOM_FLOOR_ZONES[0],
              unitNumber: 1,
              status: 'found',
            });
            setManualCode('');
            setScanResult(null);
            if (onOpenProduct) {
              onOpenProduct(dynLink.productId, matchedDynProduct);
            } else {
              window.location.assign(`/product/${encodeURIComponent(dynLink.productId)}`);
            }
            return;
          }
        } catch {
          // fall through to standard showroom QR lookup
        }
      }

      // 1. If scanned QR is already a direct product/web URL without a showroom ?qr= code, open it directly
      if (/^https?:\/\//i.test(trimmed)) {
        try {
          const parsedUrl = new URL(trimmed);
          const hasQrParam = Boolean(parsedUrl.searchParams.get('qr'));
          if (!hasQrParam && !/^SRK-/i.test(normalized)) {
            window.location.assign(trimmed);
            return;
          }
        } catch {
          // fall through to showroom QR handling
        }
      }

      if (!normalized) return;

      // 2. Resolve matching unit, stock item, and catalog product locally first (0ms)
      const parsed = parseUnitQrCode(trimmed);
      const directMeta = extractQrMetaFromScan(trimmed);
      let matchedUnit =
        qrUnits.find((u) => u.qrCode.toUpperCase() === normalized) ||
        (parsed ? qrUnits.find((u) => u.qrCode.toUpperCase() === parsed.qrCode) : undefined) ||
        null;

      const catalogMatch = findMatchingStockOrCatalogForQr(
        trimmed,
        mergedStockItems,
        catalogProducts
      );

      let matchedStock =
        (matchedUnit
          ? mergedStockItems.find(
              (s) =>
                (s.docId || s.id) === matchedUnit!.stockDocId ||
                s.sku.toUpperCase() === matchedUnit!.productSku.toUpperCase() ||
                (matchedUnit!.productId && s.productId === matchedUnit!.productId)
            ) || null
          : null) ||
        catalogMatch?.stockItem ||
        null;

      let matchedCatalog =
        (directMeta.productId
          ? catalogProducts.find(
              (p) => p && (p.docId === directMeta.productId || p.id === directMeta.productId)
            ) || null
          : null) ||
        (matchedUnit
          ? catalogProducts.find(
              (p) =>
                (matchedUnit!.productId &&
                  (p.docId === matchedUnit!.productId || p.id === matchedUnit!.productId)) ||
                (p.docId &&
                  buildReadyToShipSku(p.docId).toUpperCase() === matchedUnit!.productSku.toUpperCase())
            ) || null
          : null) ||
        catalogMatch?.catalogProduct ||
        null;

      let targetProductToken =
        matchedCatalog?.docId ||
        matchedCatalog?.id ||
        directMeta.productId ||
        matchedUnit?.productId ||
        matchedStock?.productId ||
        catalogMatch?.meta?.productId ||
        '';

      // 3. Only query staff Firestore showroom tables if signed in and no productId was embedded/linked
      if (!targetProductToken && profile) {
        setIsLookingUp(true);
        try {
          const remote = await fetchShowroomQrFullDetails(trimmed, {
            stockItems: mergedStockItems,
            catalogProducts,
          });
          if (remote.unit) matchedUnit = remote.unit;
          if (remote.stockItem) matchedStock = remote.stockItem;
          if (remote.catalogProduct) matchedCatalog = remote.catalogProduct;
          targetProductToken =
            remote.catalogProduct?.docId ||
            remote.catalogProduct?.id ||
            remote.stockItem?.productId ||
            remote.unit?.productId ||
            remote.catalogProduct?.name ||
            '';
        } catch {
          // fallback below if offline/unmatched
        } finally {
          setIsLookingUp(false);
        }
      }

      const resolvedProductName =
        String(matchedCatalog?.name || matchedCatalog?.productName || '').trim() ||
        matchedStock?.productName ||
        matchedUnit?.productName ||
        catalogMatch?.meta?.productName ||
        normalized;
      const resolvedZone =
        matchedStock?.floorZone ||
        matchedUnit?.floorZone ||
        catalogMatch?.meta?.floorZone ||
        SHOWROOM_FLOOR_ZONES[0];

      pushSessionLog({
        qrCode: matchedUnit?.qrCode || normalized,
        productName: resolvedProductName,
        floorZone: resolvedZone,
        unitNumber: matchedUnit?.unitNumber || parsed?.unitNumber || 1,
        status:
          matchedUnit?.status === 'sold'
            ? 'sold'
            : matchedUnit?.lastScannedWeek === currentWeekKey
            ? 'verified'
            : 'found',
      });

      setManualCode('');
      setScanResult(null);

      // 4. Instant SPA navigation directly to the Product Page (no full page reload)
      if (targetProductToken) {
        if (onOpenProduct) {
          onOpenProduct(targetProductToken, matchedCatalog);
        } else {
          window.location.assign(`/product/${encodeURIComponent(targetProductToken)}`);
        }
        return;
      }

      // 5. If not linked yet and viewer is not signed in as staff -> clean "Not Linked" card with Scan Next
      if (!profile) {
        setScanResult({
          status: 'not_found',
          rawCode: trimmed,
          normalizedCode: normalized,
          unit: null,
          stockItem: null,
          catalogProduct: null,
          errorMessage:
            'This QR sticker is not linked to a product yet. Link it from the product page (Add QR Code) and scan again.',
        });
        return;
      }

      // 6. Fallback for signed-in staff on non-catalog manual showroom stock items -> Showroom QR Detail Page
      if (typeof window !== 'undefined') {
        try {
          const nextUrl = `/scan?qr=${encodeURIComponent(normalized)}`;
          if (window.location.pathname + window.location.search !== nextUrl) {
            window.history.pushState({ qr: trimmed }, '', nextUrl);
          }
        } catch {
          // ignore history errors
        }
      }
      setFullDetailCode(trimmed);
    },
    [
      stopCamera,
      soundEnabled,
      qrUnits,
      mergedStockItems,
      catalogProducts,
      currentWeekKey,
      pushSessionLog,
      profile,
      onOpenProduct,
    ]
  );

  handleScanRef.current = handleDecodedQr;

  const startCamera = useCallback(
    async (requestedFacing?: 'environment' | 'user') => {
      const targetFacing = requestedFacing || facingMode;
      stopCamera();
      setCameraError('');
      setCameraStarting(true);

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraStarting(false);
        setCameraError('Camera is unavailable in this browser. Use "Scan Photo" or type the QR code below.');
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: targetFacing },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        streamRef.current = stream;
        setCameraActive(true);
        setCameraStarting(false);

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
          const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
          setTorchSupported(Boolean(caps?.torch));
        } else {
          setTorchSupported(false);
        }

        let attachAttempts = 0;
        const attachAndDecode = () => {
          if (!streamRef.current) return;
          const video = videoRef.current;
          if (!video) {
            if (attachAttempts < 20) {
              attachAttempts += 1;
              requestAnimationFrame(attachAndDecode);
            }
            return;
          }
          video.setAttribute('playsinline', 'true');
          video.muted = true;
          video.srcObject = stream;
          video.play().catch(() => {});

          const BarcodeDetectorCtor = (window as unknown as { BarcodeDetector?: any }).BarcodeDetector;
          let nativeDetector: any = null;
          if (BarcodeDetectorCtor) {
            try {
              nativeDetector = new BarcodeDetectorCtor({
                formats: ['qr_code', 'code_128', 'code_39'],
              });
            } catch {
              nativeDetector = null;
            }
          }

          let lastFrameTime = 0;
          let frameIndex = 0;

          const tick = async (timestamp: number) => {
            if (!streamRef.current) return;
            const v = videoRef.current;

            if (v && v.readyState >= 2 && v.videoWidth > 0 && timestamp - lastFrameTime >= 55) {
              lastFrameTime = timestamp;
              frameIndex += 1;
              let decodedText = '';

              // 1. Try native BarcodeDetector first when supported (~10ms on Android Chrome)
              if (nativeDetector) {
                try {
                  const found = await nativeDetector.detect(v);
                  if (found && found.length > 0 && found[0].rawValue) {
                    decodedText = String(found[0].rawValue).trim();
                  }
                } catch {
                  // fall through to jsQR
                }
              }

              // 2. Fast jsQR fallback (center viewfinder crop on odd frames, compact full frame on even frames)
              if (!decodedText && (!nativeDetector || frameIndex % 3 === 0)) {
                try {
                  const canvas = canvasRef.current || document.createElement('canvas');
                  canvasRef.current = canvas;
                  const useCenterCrop = frameIndex % 2 === 1;
                  const vw = v.videoWidth;
                  const vh = v.videoHeight;
                  let sx = 0;
                  let sy = 0;
                  let sw = vw;
                  let sh = vh;
                  let maxDim = 540;

                  if (useCenterCrop) {
                    const cropSize = Math.round(Math.min(vw, vh) * 0.72);
                    sx = Math.round((vw - cropSize) / 2);
                    sy = Math.round((vh - cropSize) / 2);
                    sw = cropSize;
                    sh = cropSize;
                    maxDim = 380;
                  }

                  const scale = Math.min(1, maxDim / Math.max(sw, sh));
                  const w = Math.max(1, Math.round(sw * scale));
                  const h = Math.max(1, Math.round(sh * scale));
                  if (canvas.width !== w || canvas.height !== h) {
                    canvas.width = w;
                    canvas.height = h;
                  }
                  const ctx = canvas.getContext('2d', { willReadFrequently: true });
                  if (ctx) {
                    ctx.drawImage(v, sx, sy, sw, sh, 0, 0, w, h);
                    const imgData = ctx.getImageData(0, 0, w, h);
                    const result = jsQR(imgData.data, w, h, { inversionAttempts: 'dontInvert' });
                    if (result?.data) {
                      decodedText = result.data.trim();
                    }
                  }
                } catch {
                  // ignore frame decode error
                }
              }

              if (decodedText) {
                const now = Date.now();
                if (
                  decodedText !== lastDecodedRef.current.code ||
                  now - lastDecodedRef.current.time > 2500
                ) {
                  lastDecodedRef.current = { code: decodedText, time: now };
                  await handleScanRef.current(decodedText);
                  return;
                }
              }
            }

            if (streamRef.current) {
              rafRef.current = requestAnimationFrame(tick);
            }
          };

          rafRef.current = requestAnimationFrame(tick);
        };

        requestAnimationFrame(attachAndDecode);
      } catch (err: any) {
        setCameraStarting(false);
        setCameraActive(false);
        setCameraError(
          err?.name === 'NotAllowedError'
            ? 'Camera permission was blocked. Allow camera access or tap "Scan Photo" below.'
            : 'Unable to open camera. You can still use "Scan Photo" or type the QR code below.'
        );
      }
    },
    [facingMode, stopCamera]
  );

  // Keep camera automatically ON and ready to scan whenever on the scanner screen
  useEffect(() => {
    if (fullDetailCode) {
      stopCamera();
      return;
    }
    void startCamera(facingMode);
    return () => {
      stopCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullDetailCode]);

  // Resume camera automatically when returning to the Scan tab on mobile
  useEffect(() => {
    if (mobileTab === 'scan' && !fullDetailCode && !scanResult && !streamRef.current && !cameraStarting) {
      void startCamera(facingMode);
    }
  }, [mobileTab, fullDetailCode, scanResult, facingMode, cameraStarting, startCamera]);

  // Resume camera automatically when returning to the app tab/window on mobile
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && !fullDetailCode && !streamRef.current) {
        void startCamera(facingMode);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [fullDetailCode, facingMode, startCamera]);

  // Sync hardware/browser Back button between Product Page and live Scanner
  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const qr = params.get('qr');
      if (qr) {
        setFullDetailCode(window.location.href);
      } else {
        lastDecodedRef.current = { code: '', time: 0 };
        setFullDetailCode(null);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleToggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()?.[0];
    if (!track) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleFlipCamera = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (cameraActive) {
      void startCamera(next);
    }
  };

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setCameraError('');
    setIsLookingUp(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Could not read photo'));
        reader.readAsDataURL(file);
      });

      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Invalid image file'));
        el.src = dataUrl;
      });

      const canvas = document.createElement('canvas');
      const maxDim = 1200;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imageData.data, canvas.width, canvas.height, {
        inversionAttempts: 'attemptBoth',
      });

      if (!decoded?.data) {
        setIsLookingUp(false);
        setCameraError('No QR code found in that photo. Please hold the QR label steady and try again.');
        return;
      }

      await handleDecodedQr(decoded.data);
    } catch {
      setIsLookingUp(false);
      setCameraError('Could not decode QR code from that image. Please try another photo.');
    }
  };

  const handleCompleteStocking = async () => {
    if (!scanResult?.unit || completingStocking) return;
    setCompletingStocking(true);
    setStockingError('');
    try {
      const unit = scanResult.unit;
      const stock = scanResult.stockItem;
      const nowIso = new Date().toISOString();
      const targetZone = selectedFloorZone || unit.floorZone || SHOWROOM_FLOOR_ZONES[0];

      if (unit.docId) {
        await updateShowroomQrUnit(unit.docId, {
          lastScannedWeek: currentWeekKey,
          lastScannedAt: nowIso,
          lastScannedBy: effectiveActor,
          floorZone: targetZone,
        });
      }

      const resolvedStockingName =
        String(scanResult?.catalogProduct?.name || scanResult?.catalogProduct?.productName || '').trim() ||
        stock?.productName ||
        unit.productName;

      if (stock && (stock.floorZone !== targetZone || !stock.docId || stock.docId.startsWith('rts_'))) {
        try {
          const targetStockDocId =
            (stock.docId && !stock.docId.startsWith('rts_') ? stock.docId : '') ||
            (stock.productId ? `rts_${stock.productId}` : stock.id || unit.stockDocId);
          await upsertShowroomStockItem(targetStockDocId, {
            productId: stock.productId || unit.productId,
            productName: resolvedStockingName,
            sku: stock.sku || unit.productSku,
            category: stock.category || unit.category || 'Ready to Ship',
            floorZone: targetZone,
            dimensions: stock.dimensions || '',
            finishColor: stock.finishColor || '',
            unitPrice: Number(stock.unitPrice ?? unit.unitPrice) || 0,
            quantity: Number(stock.quantity) || 1,
            minStockLevel: Number(stock.minStockLevel) || 2,
            imageData: stock.imageData || unit.imageData || '',
            notes: stock.notes || '',
          });
        } catch {
          // keep stocking completion working even if optional stock zone sync skips
        }
      }

      await recordShowroomScan({
        code: unit.qrCode,
        stockItemId: stock ? stock.docId || stock.id : unit.stockDocId,
        qrUnitId: unit.docId || unit.id,
        productName: resolvedStockingName,
        category: unit.category || 'Ready to Ship',
        floorZone: targetZone,
        action: 'weekly_verify',
        quantityDelta: 0,
        previousQty: stock ? stock.quantity : undefined,
        resultingQty: stock ? stock.quantity : undefined,
        auditWeek: currentWeekKey,
        scannedBy: effectiveActor,
        notes: `Stocking verified via SRK Scanner App (${targetZone}) — 0 qty added`,
      });

      const updatedUnit: ShowroomQrUnit = {
        ...unit,
        floorZone: targetZone,
        lastScannedWeek: currentWeekKey,
        lastScannedAt: nowIso,
        lastScannedBy: effectiveActor,
      };
      setScanResult((prev) =>
        prev
          ? {
              ...prev,
              unit: updatedUnit,
              stockItem: prev.stockItem ? { ...prev.stockItem, floorZone: targetZone } : null,
            }
          : null
      );
      setStockingDoneMessage(`Stocking completed for ${currentWeekKey} in ${targetZone} (+0 qty).`);

      setSessionScans((prev) =>
        prev.map((entry, idx) =>
          idx === 0 && entry.qrCode === unit.qrCode
            ? { ...entry, status: 'verified', floorZone: targetZone }
            : entry
        )
      );
    } catch (err: any) {
      setStockingError(err?.message || 'Unable to save stocking right now. Please try again.');
    } finally {
      setCompletingStocking(false);
    }
  };

  const handleScanNext = () => {
    setScanResult(null);
    setStockingDoneMessage('');
    setStockingError('');
    setManualCode('');
    lastDecodedRef.current = { code: '', time: 0 };
    void startCamera(facingMode);
  };

  const verifiedTodayCount = useMemo(() => {
    const todayPrefix = new Date().toISOString().slice(0, 10);
    return sessionScans.filter(
      (s) => s.status === 'verified' && s.timestamp.startsWith(todayPrefix)
    ).length;
  }, [sessionScans]);

  const activeUnit = scanResult?.unit;
  const activeStock = scanResult?.stockItem;
  const activeCatalog = scanResult?.catalogProduct;
  const activeProductName =
    String(activeCatalog?.name || activeCatalog?.productName || '').trim() ||
    activeStock?.productName ||
    activeUnit?.productName ||
    'Showroom Product';

  const activeProductId = useMemo(
    () => extractProductIdFromShowroomRecord(activeUnit, activeStock, activeCatalog),
    [activeUnit, activeStock, activeCatalog]
  );

  const initialActiveImages = useMemo(() => {
    const rawList: Array<string | undefined> = [
      activeCatalog?.productImageData,
      activeCatalog?.thumbnailData,
      activeCatalog?.details?.productImageData,
      ...(activeCatalog?.images || []),
      ...(activeCatalog?.variants || []).map((v) => v?.imageData),
      activeStock?.imageData,
      activeUnit?.imageData
    ];
    const out: string[] = [];
    for (const u of rawList) {
      if (u && isLikelyValidImageSrc(u)) {
        const clean = u.trim();
        if (!out.includes(clean)) out.push(clean);
      }
    }
    return out;
  }, [activeStock, activeUnit, activeCatalog]);

  const [activeImageCandidates, setActiveImageCandidates] = useState<string[]>(initialActiveImages);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const fetchedMediaForProductRef = useRef<string>('');

  useEffect(() => {
    setActiveImageCandidates(initialActiveImages);
    setActiveImageIdx(0);
    fetchedMediaForProductRef.current = '';
  }, [initialActiveImages, activeProductId]);

  const needsActiveMediaFallback =
    Boolean(activeProductId) &&
    (activeImageCandidates.length === 0 || activeImageIdx >= activeImageCandidates.length);

  useEffect(() => {
    if (!needsActiveMediaFallback || !activeProductId) return;
    if (fetchedMediaForProductRef.current === activeProductId) return;
    fetchedMediaForProductRef.current = activeProductId;
    let cancelled = false;
    (async () => {
      const extras: string[] = [];
      const pushValid = (u?: string) => {
        if (u && isLikelyValidImageSrc(u)) {
          const clean = u.trim();
          if (!extras.includes(clean)) extras.push(clean);
        }
      };
      try {
        const [localPrimary, localGallery] = await Promise.all([
          getProductFile(activeProductId).catch(() => undefined),
          getProductImages(activeProductId).catch(() => [] as string[])
        ]);
        pushValid(localPrimary);
        (Array.isArray(localGallery) ? localGallery : []).forEach(pushValid);
      } catch {}
      try {
        const cloud = await loadProductMediaFromFirestore(activeProductId);
        pushValid(cloud.primaryImage);
        (cloud.images || []).forEach(pushValid);
        Object.values(cloud.variantImages || {}).forEach(pushValid);
      } catch {}
      if (!cancelled && extras.length > 0) {
        setActiveImageCandidates((prev) => Array.from(new Set([...prev, ...extras])));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [needsActiveMediaFallback, activeProductId]);

  const activeImage = activeImageCandidates[activeImageIdx] || '';
  const activePrice = Number(activeStock?.unitPrice ?? activeUnit?.unitPrice ?? 0);
  const isVerifiedThisWeek = Boolean(activeUnit && activeUnit.lastScannedWeek === currentWeekKey);
  const isSoldUnit = activeUnit?.status === 'sold';

  if (fullDetailCode) {
    const normalizedDetailCode = extractQrCodeFromScan(fullDetailCode) || fullDetailCode;
    return (
      <ShowroomQrDetailPage
        key={normalizedDetailCode}
        qrCode={fullDetailCode}
        autoVerifyOnOpen={false}
        isOverlay={true}
        backLabel="Scan Next QR"
        stockItems={mergedStockItems}
        catalogProducts={catalogProducts}
        onUnitMutated={() => {
          setSessionScans((prev) =>
            prev.map((entry, idx) =>
              idx === 0 && entry.qrCode.toUpperCase() === normalizedDetailCode.toUpperCase()
                ? { ...entry, status: 'verified' }
                : entry
            )
          );
        }}
        onClose={() => {
          lastDecodedRef.current = { code: '', time: 0 };
          setFullDetailCode(null);
          setScanResult(null);
          setManualCode('');
          if (typeof window !== 'undefined' && window.location.search) {
            try {
              window.history.replaceState({}, '', '/scan');
            } catch {
              // ignore history errors
            }
          }
        }}
      />
    );
  }

  return (
    <div className="min-h-dvh bg-slate-950 text-slate-100 flex flex-col font-sans select-none">
      {/* Compact Safe-Area Top App Bar (48px mobile / 56px desktop, clean single-row) */}
      <header className="sticky top-0 z-30 bg-slate-950/95 backdrop-blur-md border-b border-slate-800/80 pt-[env(safe-area-inset-top)]">
        <div className="h-12 lg:h-14 max-w-6xl mx-auto px-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
              <ScanLine className="w-4 h-4 text-emerald-400" />
            </div>
            <span className="text-base font-bold tracking-tight text-white whitespace-nowrap truncate">
              SRK Scanner
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              aria-label={soundEnabled ? 'Mute scan beep' : 'Enable scan beep'}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-slate-800/80 active:scale-95 transition-all cursor-pointer touch-manipulation"
            >
              {soundEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5 text-slate-500" />}
            </button>

            {!isInstalled && (
              <button
                type="button"
                onClick={() => {
                  if (isInstallable) {
                    void install();
                  } else {
                    setShowIOSGuide(true);
                  }
                }}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-slate-950 text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer touch-manipulation"
              >
                <Download className="w-4 h-4" />
                Install App
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Offline Banner */}
      {!isOnline && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-2 flex items-center justify-center gap-2 text-xs font-medium text-amber-200">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>Offline Mode — Using cached data until reconnected.</span>
        </div>
      )}

      {/* Main Responsive Content: Edge-to-edge comfortable camera on mobile, balanced 2-col on desktop */}
      <main
        className={`flex-1 flex flex-col w-full lg:max-w-6xl lg:mx-auto lg:px-4 lg:py-6 pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-8 ${
          mobileTab === 'scan' && !scanResult ? 'px-0 py-0' : 'px-4 py-4'
        }`}
      >
        <div className="flex-1 flex flex-col lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start">
          {/* Primary Column: Live Scanner OR Scanned Product Sheet */}
          <section
            className={`lg:col-span-7 flex-1 flex flex-col lg:block lg:space-y-4 ${
              mobileTab === 'history' && !scanResult ? 'hidden lg:block' : ''
            }`}
          >
            {!scanResult ? (
              <>
                {/* Live Camera Card (Full-bleed immersive on mobile Scan tab, clean card on desktop) */}
                <div
                  className={`flex-1 flex flex-col lg:block bg-black lg:bg-slate-900 lg:border lg:border-slate-800 lg:rounded-2xl overflow-hidden ${
                    mobileTab === 'code' ? 'hidden lg:block' : ''
                  }`}
                >
                  {/* Camera Viewfinder */}
                  <div className="relative flex-1 min-h-[calc(100dvh-7.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] lg:min-h-0 lg:aspect-video bg-black flex items-center justify-center overflow-hidden">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className={`w-full h-full object-cover ${cameraActive ? 'opacity-100' : 'opacity-0'}`}
                    />

                    {cameraActive && (
                      <>
                        {/* Subtle top & bottom gradient scrims for daylight legibility */}
                        <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-slate-950/75 via-slate-950/25 to-transparent" />
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-slate-950/95 via-slate-950/55 to-transparent" />

                        {/* Clean Top Prompt */}
                        <div className="pointer-events-none absolute top-4 inset-x-4 text-center">
                          <span className="inline-block bg-slate-950/70 backdrop-blur-sm text-slate-100 text-xs sm:text-sm font-medium px-3.5 py-1.5 rounded-xl">
                            Point camera at product QR code
                          </span>
                        </div>

                        {/* Centered Aim Reticle */}
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center pb-14 lg:pb-0">
                          <div className="relative w-60 h-60 sm:w-64 sm:h-64">
                            <span className="absolute top-0 left-0 w-10 h-10 border-t-4 border-l-4 border-emerald-400 rounded-tl-2xl" />
                            <span className="absolute top-0 right-0 w-10 h-10 border-t-4 border-r-4 border-emerald-400 rounded-tr-2xl" />
                            <span className="absolute bottom-0 left-0 w-10 h-10 border-b-4 border-l-4 border-emerald-400 rounded-bl-2xl" />
                            <span className="absolute bottom-0 right-0 w-10 h-10 border-b-4 border-r-4 border-emerald-400 rounded-br-2xl" />
                            <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 h-0.5 bg-emerald-400/85 shadow-[0_0_12px_rgba(16,185,129,0.9)]" />
                          </div>
                        </div>
                      </>
                    )}

                    {!cameraActive && !cameraStarting && !isLookingUp && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center space-y-5 bg-slate-950">
                        <div className="w-16 h-16 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-emerald-400">
                          <Camera className="w-8 h-8" />
                        </div>
                        <div className="space-y-1.5 max-w-xs">
                          <h2 className="text-lg font-bold text-white">Ready to Scan</h2>
                          <p className="text-sm text-slate-400 leading-relaxed">
                            Tap below to open the camera, or pick a QR photo from your phone.
                          </p>
                        </div>
                        <div className="w-full max-w-xs space-y-2.5">
                          <button
                            type="button"
                            onClick={() => void startCamera(facingMode)}
                            className="w-full min-h-[52px] px-6 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-slate-950 font-bold text-base inline-flex items-center justify-center gap-2 transition-all cursor-pointer touch-manipulation"
                          >
                            <Camera className="w-5 h-5" />
                            Start Camera
                          </button>
                          <button
                            type="button"
                            onClick={() => photoInputRef.current?.click()}
                            className="w-full min-h-[48px] px-5 py-2.5 rounded-2xl bg-slate-900 border border-slate-800 hover:bg-slate-800 active:scale-[0.98] text-slate-200 font-semibold text-sm inline-flex items-center justify-center gap-2 transition-all cursor-pointer touch-manipulation"
                          >
                            <ImagePlus className="w-4 h-4 text-emerald-400" />
                            Scan Photo from Gallery
                          </button>
                        </div>
                      </div>
                    )}

                    {(cameraStarting || isLookingUp) && (
                      <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center gap-3">
                        <Loader2 className="w-8 h-8 text-emerald-400 animate-spin" />
                        <span className="text-sm font-semibold text-slate-100">
                          {isLookingUp ? 'Opening product page...' : 'Starting camera...'}
                        </span>
                      </div>
                    )}

                    {/* Mobile Floating Thumb-Zone Controls inside bottom of viewfinder */}
                    {cameraActive && (
                      <div className="lg:hidden absolute inset-x-4 bottom-5 z-10 flex items-center justify-center gap-3">
                        <button
                          type="button"
                          onClick={() => photoInputRef.current?.click()}
                          className="min-h-[48px] px-4 rounded-2xl bg-slate-900/85 backdrop-blur-md border border-slate-700/80 text-white active:scale-95 text-xs font-semibold inline-flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0 touch-manipulation"
                        >
                          <ImagePlus className="w-4 h-4 text-emerald-400" />
                          Photo
                        </button>

                        {torchSupported && (
                          <button
                            type="button"
                            onClick={() => void handleToggleTorch()}
                            className={`min-h-[48px] px-4 rounded-2xl backdrop-blur-md border active:scale-95 text-xs font-semibold inline-flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0 touch-manipulation ${
                              torchOn
                                ? 'bg-amber-400 border-amber-300 text-slate-950 font-bold'
                                : 'bg-slate-900/85 border-slate-700/80 text-white'
                            }`}
                          >
                            {torchOn ? <FlashlightOff className="w-4 h-4" /> : <Flashlight className="w-4 h-4" />}
                            {torchOn ? 'Flash On' : 'Flash'}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={handleFlipCamera}
                          aria-label="Switch camera"
                          className="min-h-[48px] px-4 rounded-2xl bg-slate-900/85 backdrop-blur-md border border-slate-700/80 text-white active:scale-95 text-xs font-semibold inline-flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0 touch-manipulation"
                        >
                          <RefreshCw className="w-4 h-4" />
                          Flip
                        </button>

                        <button
                          type="button"
                          onClick={stopCamera}
                          aria-label="Pause camera"
                          className="min-h-[48px] min-w-[48px] rounded-2xl bg-slate-900/85 backdrop-blur-md border border-slate-700/80 text-rose-300 active:scale-95 flex items-center justify-center transition-all cursor-pointer shrink-0 touch-manipulation"
                        >
                          <CameraOff className="w-4 h-4" />
                        </button>
                      </div>
                    )}

                    {/* Error overlay banner inside viewfinder on mobile */}
                    {cameraError && (
                      <div className="lg:hidden absolute inset-x-4 top-4 z-20 p-3.5 rounded-2xl bg-slate-900/95 border border-amber-500/40 text-xs text-amber-200 flex items-start gap-2.5 shadow-lg">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                        <span className="flex-1 leading-relaxed">{cameraError}</span>
                        <button
                          type="button"
                          onClick={() => setCameraError('')}
                          aria-label="Dismiss message"
                          className="min-h-[32px] min-w-[32px] -mr-1 -mt-1 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Desktop Camera Action Controls */}
                  <div className="hidden lg:flex p-4 border-t border-slate-800 flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => (cameraActive ? stopCamera() : void startCamera(facingMode))}
                        className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          cameraActive
                            ? 'bg-slate-800 text-rose-300 hover:bg-slate-700'
                            : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400 font-bold'
                        }`}
                      >
                        {cameraActive ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                        {cameraActive ? 'Stop Camera' : 'Start Camera'}
                      </button>

                      <button
                        type="button"
                        onClick={handleFlipCamera}
                        className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <RefreshCw className="w-4 h-4" />
                        Flip
                      </button>

                      {torchSupported && cameraActive && (
                        <button
                          type="button"
                          onClick={() => void handleToggleTorch()}
                          className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            torchOn
                              ? 'bg-amber-400 text-slate-950 font-bold'
                              : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                          }`}
                        >
                          {torchOn ? <FlashlightOff className="w-4 h-4" /> : <Flashlight className="w-4 h-4" />}
                          {torchOn ? 'Flash On' : 'Flash'}
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <ImagePlus className="w-4 h-4 text-emerald-400" />
                      Scan Photo
                    </button>
                  </div>

                  {cameraError && (
                    <div className="hidden lg:flex mx-4 mb-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                      <span>{cameraError}</span>
                    </div>
                  )}

                  {/* Hidden photo file input shared across mobile & desktop */}
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handlePhotoFileChange}
                    className="hidden"
                  />
                </div>

                {/* Manual / USB Scanner Code Entry (Dedicated comfortable screen on Mobile Code tab, inline card on desktop) */}
                <div
                  className={`bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 ${
                    mobileTab === 'code' ? 'block' : 'hidden lg:block'
                  }`}
                >
                  <div className="lg:hidden space-y-1">
                    <h2 className="text-base font-bold text-white">Enter Product QR Code</h2>
                    <p className="text-xs text-slate-400">
                      Type the code printed below any QR tag to open the product page directly.
                    </p>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (manualCode.trim()) {
                        void handleDecodedQr(manualCode);
                      }
                    }}
                    className="space-y-3 lg:space-y-0 lg:flex lg:items-center lg:gap-2.5"
                  >
                    <div className="relative flex-1">
                      <input
                        type="text"
                        value={manualCode}
                        onChange={(e) => setManualCode(e.target.value)}
                        placeholder="e.g. SRK-RTS-XXXXXX-U001"
                        autoCapitalize="characters"
                        autoCorrect="off"
                        spellCheck={false}
                        className="w-full min-h-[50px] lg:min-h-[44px] pl-4 pr-10 py-3 lg:py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-base sm:text-sm font-mono uppercase text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/20 select-text"
                      />
                      {manualCode && (
                        <button
                          type="button"
                          onClick={() => setManualCode('')}
                          aria-label="Clear code"
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    <button
                      type="submit"
                      disabled={!manualCode.trim() || isLookingUp}
                      className="w-full lg:w-auto min-h-[50px] lg:min-h-[44px] px-6 py-3 lg:py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-40 text-slate-950 font-bold text-base sm:text-sm whitespace-nowrap transition-all cursor-pointer shrink-0 touch-manipulation"
                    >
                      {isLookingUp ? 'Opening...' : 'Open Product'}
                    </button>
                  </form>

                  {/* Salesperson Name inside Mobile Code Tab for clean organization */}
                  <div className="lg:hidden pt-4 border-t border-slate-800 space-y-2">
                    <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-slate-400" />
                      Salesperson Name (saved on this phone)
                    </label>
                    <input
                      type="text"
                      value={scannerActor}
                      onChange={(e) => setScannerActor(e.target.value)}
                      placeholder={profile?.displayName || 'Enter your name'}
                      className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-base text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400 select-text"
                    />
                  </div>
                </div>
              </>
            ) : scanResult.status === 'not_found' ? (
              /* Simplified Error State */
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center space-y-5">
                <div className="w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center mx-auto text-rose-400">
                  <AlertCircle className="w-7 h-7" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-lg font-bold text-white">QR Code Not Found</h2>
                  <p className="text-sm font-mono font-semibold text-rose-300 break-all">
                    {scanResult.normalizedCode}
                  </p>
                  <p className="text-sm text-slate-400 max-w-sm mx-auto">
                    {scanResult.errorMessage || 'Please scan a valid product QR code.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleScanNext}
                  className="w-full min-h-[52px] px-5 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-slate-950 font-bold text-base inline-flex items-center justify-center gap-2 transition-all cursor-pointer touch-manipulation"
                >
                  <Camera className="w-5 h-5" />
                  Scan Next QR
                </button>
              </div>
            ) : (
              /* Scanned Product Details & Complete Stocking Card */
              <div className="bg-white text-slate-900 rounded-2xl border border-slate-200 overflow-hidden shadow-xl">
                <div className="p-5 space-y-5">
                  {/* Product Header */}
                  <div className="flex items-start gap-4">
                    <div className="w-20 h-20 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center overflow-hidden shrink-0">
                      {activeImage ? (
                        <img
                          src={activeImage}
                          alt={activeProductName}
                          referrerPolicy="no-referrer"
                          onError={() => setActiveImageIdx((idx) => idx + 1)}
                          className="w-full h-full object-contain p-1"
                        />
                      ) : (
                        <Package className="w-7 h-7 text-slate-400" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <h2 className="text-lg font-bold text-slate-900 leading-snug">
                        {activeProductName}
                      </h2>
                      <div className="text-xs font-mono font-bold text-slate-700">
                        {activeUnit?.qrCode}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                        <span>Unit #{activeUnit?.unitNumber || 1}</span>
                        <span aria-hidden="true">·</span>
                        <span>{activeUnit?.category || 'Ready to Ship'}</span>
                        {activePrice > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              ₹{activePrice.toLocaleString('en-IN')}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Weekly Availability Status Row */}
                  <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-3 text-xs">
                    <span className="text-slate-500 font-medium">Weekly Audit ({currentWeekKey})</span>
                    {isSoldUnit ? (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-rose-700">
                        <AlertCircle className="w-4 h-4" />
                        Marked Sold
                      </span>
                    ) : isVerifiedThisWeek ? (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                        <CheckCircle2 className="w-4 h-4" />
                        Verified Available
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700">
                        <Clock className="w-4 h-4" />
                        Pending Stocking
                      </span>
                    )}
                  </div>

                  {/* Floor Zone Selector */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-slate-500" />
                      Floor Display Zone
                    </label>
                    <select
                      value={selectedFloorZone}
                      onChange={(e) => setSelectedFloorZone(e.target.value)}
                      className="w-full min-h-[48px] px-3.5 py-2.5 text-base sm:text-sm font-medium bg-slate-50 border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      {SHOWROOM_FLOOR_ZONES.map((zone) => (
                        <option key={zone} value={zone}>
                          {zone}
                        </option>
                      ))}
                      {!SHOWROOM_FLOOR_ZONES.includes(selectedFloorZone as any) && selectedFloorZone && (
                        <option value={selectedFloorZone}>{selectedFloorZone}</option>
                      )}
                    </select>
                  </div>

                  {stockingDoneMessage && (
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>{stockingDoneMessage}</span>
                    </div>
                  )}

                  {stockingError && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800 flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>{stockingError}</span>
                    </div>
                  )}

                  {/* Thumb-Friendly Primary & Secondary Actions */}
                  <div className="space-y-2.5 pt-1">
                    {!isSoldUnit && (
                      <button
                        type="button"
                        disabled={completingStocking}
                        onClick={() => void handleCompleteStocking()}
                        className="w-full min-h-[52px] px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-60 text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-all cursor-pointer touch-manipulation"
                      >
                        {completingStocking ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-5 h-5" />
                        )}
                        {completingStocking
                          ? 'Saving Stocking...'
                          : isVerifiedThisWeek
                          ? 'Update Zone & Re-Verify (+0 Qty)'
                          : 'Complete Stocking (+0 Qty)'}
                      </button>
                    )}

                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={handleScanNext}
                        className="min-h-[48px] px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 active:scale-[0.98] text-white font-semibold text-sm inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap touch-manipulation"
                      >
                        <Camera className="w-4 h-4" />
                        Scan Next QR
                      </button>

                      <button
                        type="button"
                        onClick={() => setFullDetailCode(scanResult.rawCode)}
                        className="min-h-[48px] px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-[0.98] text-slate-800 font-semibold text-sm inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap touch-manipulation"
                      >
                        <ExternalLink className="w-4 h-4" />
                        Full Details
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Secondary Column: Visible on Mobile History tab & always visible on Desktop */}
          <aside
            className={`lg:col-span-5 space-y-4 ${
              mobileTab === 'history' ? 'block' : 'hidden lg:block'
            }`}
          >
            {/* Compact Audit Summary */}
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <div className="text-xs text-slate-400">Verified Today</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-white mt-1">
                  {verifiedTodayCount}
                </div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <div className="text-xs text-slate-400">Audit Week</div>
                <div className="text-sm font-bold font-mono tabular-nums text-emerald-400 mt-1.5">
                  {currentWeekKey}
                </div>
                <div className="text-[11px] text-slate-400 truncate mt-0.5">{currentWeekRange}</div>
              </div>
            </div>

            {/* Salesperson Name (desktop sidebar) */}
            <div className="hidden lg:block bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-2">
              <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-slate-400" />
                Salesperson Name
              </label>
              <input
                type="text"
                value={scannerActor}
                onChange={(e) => setScannerActor(e.target.value)}
                placeholder={profile?.displayName || 'Enter your name (saved on this phone)'}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400 select-text"
              />
            </div>

            {/* Recent Scans List (Generous 64px touch rows) */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
              <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-100">
                  Recent Scans <span className="font-mono tabular-nums text-slate-400">({sessionScans.length})</span>
                </h3>
                {sessionScans.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSessionScans([])}
                    className="min-h-[36px] px-2.5 text-xs font-semibold text-slate-400 hover:text-slate-200 cursor-pointer touch-manipulation"
                  >
                    Clear
                  </button>
                )}
              </div>

              {sessionScans.length === 0 ? (
                <div className="px-4 py-10 text-center text-sm text-slate-500">
                  Scanned product QR tags will appear here.
                </div>
              ) : (
                <div className="divide-y divide-slate-800/80 lg:max-h-80 overflow-y-auto">
                  {sessionScans.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => void handleDecodedQr(entry.qrCode)}
                      className="w-full min-h-[64px] px-4 py-3.5 text-left hover:bg-slate-800/60 active:bg-slate-800 transition-colors flex items-center justify-between gap-3 cursor-pointer touch-manipulation"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-white truncate">
                          {entry.productName}
                        </div>
                        <div className="text-xs text-slate-400 font-mono truncate mt-0.5">
                          {entry.qrCode} · {entry.floorZone}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <div
                            className={`text-xs font-semibold ${
                              entry.status === 'verified'
                                ? 'text-emerald-400'
                                : entry.status === 'not_found' || entry.status === 'sold'
                                ? 'text-rose-400'
                                : 'text-amber-300'
                            }`}
                          >
                            {entry.status === 'verified'
                              ? 'Verified'
                              : entry.status === 'sold'
                              ? 'Sold'
                              : entry.status === 'not_found'
                              ? 'Not Found'
                              : 'Opened'}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                            {new Date(entry.timestamp).toLocaleTimeString('en-IN', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-600" />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>

      {/* Fixed Thumb-Zone Bottom Navigation Bar (Mobile Only) */}
      <nav
        aria-label="Scanner navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-slate-950/95 backdrop-blur-md border-t border-slate-800/90 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-3 h-16">
          <button
            type="button"
            onClick={() => {
              setScanResult(null);
              setMobileTab('scan');
            }}
            className={`flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer touch-manipulation ${
              mobileTab === 'scan' ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ScanLine className="w-5 h-5" />
            <span className="text-[11px] font-semibold tracking-tight">Scan</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileTab('code')}
            className={`flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer touch-manipulation ${
              mobileTab === 'code' ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Keyboard className="w-5 h-5" />
            <span className="text-[11px] font-semibold tracking-tight">Type Code</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileTab('history')}
            className={`flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer touch-manipulation ${
              mobileTab === 'history' ? 'text-emerald-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <History className="w-5 h-5" />
            <span className="text-[11px] font-semibold tracking-tight tabular-nums">
              {sessionScans.length > 0 ? `History (${sessionScans.length})` : 'History'}
            </span>
          </button>
        </div>
      </nav>

      {/* Install App Guide Bottom Sheet (iOS Safari + Android Chrome fallback) */}
      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-slate-900 border-t sm:border border-slate-700 px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:p-5 space-y-4 text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 bg-slate-700 rounded-full mx-auto sm:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Install SRK Scanner App</h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                aria-label="Close install instructions"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Install as a standalone app on your phone Home Screen — opens straight into the camera scanner with no login required.
            </p>
            {isIOS ? (
              <ol className="space-y-2.5 text-sm text-slate-300 list-decimal list-inside leading-relaxed">
                <li>
                  Tap the <strong className="text-white">Share</strong> button at the bottom of Safari.
                </li>
                <li>
                  Scroll down and tap <strong className="text-white">Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong className="text-white">Add</strong> — tap the <strong className="text-white">SRK Scan</strong> icon anytime to scan immediately.
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-sm text-slate-300 list-decimal list-inside leading-relaxed">
                <li>
                  Tap the <strong className="text-white">⋮ menu</strong> at the top-right corner of Chrome.
                </li>
                <li>
                  Tap <strong className="text-white">Install app</strong> (or <strong className="text-white">Add to Home screen</strong>).
                </li>
                <li>
                  Tap <strong className="text-white">Install</strong> — the <strong className="text-white">SRK Scan</strong> app icon will appear on your Home Screen ready to scan with no login.
                </li>
              </ol>
            )}
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full min-h-[50px] rounded-2xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.98] text-slate-950 font-bold text-base transition-all cursor-pointer touch-manipulation"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
