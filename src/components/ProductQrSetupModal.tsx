import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import {
  X,
  QrCode,
  Camera,
  CameraOff,
  Download,
  Copy,
  Check,
  Trash2,
  Printer,
  Sparkles,
  ExternalLink,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Link2,
  Upload,
} from 'lucide-react';
import {
  DynamicQrLink,
  ParsedScannedQr,
  buildDynamicQrUrl,
  downloadDynamicQrSheetPdf,
  downloadSingleDynamicQrPng,
  getDynamicQrLink,
  getQrLinksForProduct,
  linkQrCodeToProduct,
  parseScannedQrInput,
  suggestDynamicQrCode,
  unlinkQrCode,
} from '../lib/qrLinks';
import { Product } from '../lib/products';

interface ProductQrSetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  product: Product | null;
  productSlug?: string;
  staffName?: string;
  onLinksChanged?: (links: DynamicQrLink[]) => void;
}

export function ProductQrSetupModal({
  isOpen,
  onClose,
  product,
  productSlug,
  staffName,
  onLinksChanged,
}: ProductQrSetupModalProps) {
  const productId = product?.docId || product?.id || '';
  const productName = product?.name || (product as any)?.productName || 'Product';
  const productCategory = product?.category || product?.details?.category || '';

  const [activeTab, setActiveTab] = useState<'scan' | 'create' | 'sheet'>('scan');
  const [linkedQrs, setLinkedQrs] = useState<DynamicQrLink[]>([]);
  const [qrPreviews, setQrPreviews] = useState<Record<string, string>>({});
  const [loadingLinks, setLoadingLinks] = useState(false);

  // Camera scanner state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  // Scan/manual input state
  const [manualCode, setManualCode] = useState('');
  const [parsedScan, setParsedScan] = useState<ParsedScannedQr | null>(null);
  const [existingAssignment, setExistingAssignment] = useState<DynamicQrLink | null>(null);
  const [isLinking, setIsLinking] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Create new QR state
  const [newQrCodeInput, setNewQrCodeInput] = useState('');

  // Print blank sticker sheet state
  const [sheetPrefix, setSheetPrefix] = useState('SRK');
  const [sheetStart, setSheetStart] = useState('1');
  const [sheetCount, setSheetCount] = useState('30');
  const [isGeneratingSheet, setIsGeneratingSheet] = useState(false);

  const stopCamera = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setNotice(null);
      setParsedScan(null);
      setExistingAssignment(null);
      setManualCode('');
      setCameraError('');
      return;
    }
    setNewQrCodeInput(suggestDynamicQrCode(productName));
  }, [isOpen, productId]);

  useEffect(() => {
    return () => stopCamera();
  }, []);

  // Load currently linked QR codes for this product
  const refreshLinks = async () => {
    if (!productId) return;
    setLoadingLinks(true);
    try {
      const list = await getQrLinksForProduct(productId);
      setLinkedQrs(list);
      onLinksChanged?.(list);

      const previews: Record<string, string> = {};
      for (const item of list) {
        try {
          previews[item.code] = await QRCode.toDataURL(buildDynamicQrUrl(item.code), {
            width: 180,
            margin: 1,
            color: { dark: '#0F172A', light: '#FFFFFF' },
          });
        } catch {}
      }
      setQrPreviews(previews);
    } catch (err) {
      console.error('Failed to load product QR links:', err);
    } finally {
      setLoadingLinks(false);
    }
  };

  useEffect(() => {
    if (isOpen && productId) {
      void refreshLinks();
    }
  }, [isOpen, productId]);

  const handleConfirmLink = async (rawCode: string, preParsed?: ParsedScannedQr) => {
    if (!productId) return;
    const parsed = preParsed || parseScannedQrInput(rawCode);
    if (!parsed.code) {
      setNotice({ type: 'error', text: 'Please scan or enter a valid QR code (e.g. SRK-001).' });
      return;
    }
    setIsLinking(true);
    setNotice(null);
    try {
      const saved = await linkQrCodeToProduct({
        code: parsed.code,
        productId,
        productName,
        productCategory,
        productSlug,
        linkedBy: staffName,
        googleLensReady: parsed.googleLensReady,
        sourceDomain: parsed.sourceDomain,
      });
      await refreshLinks();
      setParsedScan(null);
      setExistingAssignment(null);
      setManualCode('');
      setNewQrCodeInput(suggestDynamicQrCode(productName));
      setNotice({
        type: 'success',
        text: parsed.googleLensReady
          ? `Linked ${saved.code} to "${productName}"! Ready for Google Lens & SRK Scanner.`
          : `Linked ${saved.code} to "${productName}"! Scans in SRK Scanner (/scanner) right away. (Tap PNG below if you also want a new sticker for Google Lens.)`,
      });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Failed to link QR code.' });
    } finally {
      setIsLinking(false);
    }
  };

  const inspectScannedText = async (rawText: string, autoLink = true) => {
    const parsed = parseScannedQrInput(rawText);
    setParsedScan(parsed);
    setManualCode(parsed.code || rawText);
    setExistingAssignment(null);
    setNotice(null);
    if (!parsed.code) {
      setNotice({
        type: 'error',
        text: 'Could not read a valid QR code from that sticker. Please try again or type the code below.',
      });
      return;
    }
    let existing: DynamicQrLink | null = null;
    try {
      existing = await getDynamicQrLink(parsed.code);
      if (existing) setExistingAssignment(existing);
    } catch {}

    // Auto-link immediately if it isn't already assigned to a different product!
    if (autoLink && (!existing || existing.productId === productId)) {
      await handleConfirmLink(rawText, parsed);
    }
  };

  const startCamera = async () => {
    setCameraError('');
    setNotice(null);
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (!videoRef.current) return;
        videoRef.current.srcObject = stream;
        void videoRef.current.play().catch(() => {});

        const tick = () => {
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (!video || !canvas || !streamRef.current) return;
          if (video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'attemptBoth',
              });
              if (decoded && decoded.data) {
                stopCamera();
                void inspectScannedText(decoded.data, true);
                return;
              }
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      }, 100);
    } catch (err: any) {
      setCameraError(
        err?.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow camera access or upload a photo of the QR sticker.'
          : 'Could not start camera. You can upload a photo of the QR or type the code below.'
      );
      stopCamera();
    }
  };

  const handleScanImageFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCameraError('');
    setNotice(null);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(imgData.data, imgData.width, imgData.height);
        if (decoded && decoded.data) {
          void inspectScannedText(decoded.data, true);
        } else {
          setNotice({
            type: 'error',
            text: 'Could not detect a QR code in that image. Try a clearer photo or enter the code manually.',
          });
        }
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  };

  const handleUnlink = async (code: string) => {
    try {
      await unlinkQrCode(code);
      await refreshLinks();
      setNotice({ type: 'success', text: `Unlinked QR code ${code}.` });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Failed to unlink QR code.' });
    }
  };

  const handleCopyUrl = async (code: string) => {
    try {
      await navigator.clipboard.writeText(buildDynamicQrUrl(code));
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 2000);
    } catch {}
  };

  const handleDownloadSheet = async () => {
    setIsGeneratingSheet(true);
    setNotice(null);
    try {
      await downloadDynamicQrSheetPdf({
        prefix: sheetPrefix || 'SRK',
        startNumber: Math.max(1, parseInt(sheetStart, 10) || 1),
        count: Math.min(150, Math.max(1, parseInt(sheetCount, 10) || 15)),
      });
      setNotice({
        type: 'success',
        text: 'Printable Dynamic QR Sticker PDF downloaded! Paste stickers on products, then scan them in Tab 1 to link.',
      });
    } catch (err: any) {
      setNotice({ type: 'error', text: err?.message || 'Failed to generate PDF sheet.' });
    } finally {
      setIsGeneratingSheet(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && product && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="absolute inset-0 bg-slate-900/55 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 16 }}
            className="relative bg-white rounded-none sm:rounded-2xl shadow-2xl w-full max-w-2xl max-h-[94vh] flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                  <QrCode className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-slate-900 text-base sm:text-lg leading-tight truncate">
                    Setup QR Code
                  </h3>
                  <p className="text-xs text-slate-500 font-medium truncate">
                    {productName} • Scan existing sticker or print a new QR
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  onClose();
                }}
                className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-200/70 rounded-full transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 overflow-y-auto custom-scrollbar space-y-5 flex-1">
              {notice && (
                <div
                  className={`p-3 rounded-xl text-xs font-semibold flex items-start gap-2 border ${
                    notice.type === 'success'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-rose-50 text-rose-800 border-rose-200'
                  }`}
                >
                  {notice.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  )}
                  <span className="flex-1">{notice.text}</span>
                </div>
              )}

              {/* Currently Linked QR Codes */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-indigo-600" />
                    Linked QR Codes ({linkedQrs.length})
                  </h4>
                  {loadingLinks && <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />}
                </div>

                {linkedQrs.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No dynamic QR code linked to this product yet. Scan a sticker or create one below.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {linkedQrs.map((item) => {
                      const url = buildDynamicQrUrl(item.code);
                      return (
                        <div
                          key={item.code}
                          className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center gap-3 justify-between"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {qrPreviews[item.code] && (
                              <img
                                src={qrPreviews[item.code]}
                                alt={item.code}
                                className="w-16 h-16 rounded-lg border border-slate-200 bg-white p-0.5 shrink-0"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono font-extrabold text-sm text-slate-900">
                                  {item.code}
                                </span>
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                    item.googleLensReady === false
                                      ? 'bg-indigo-100 text-indigo-800'
                                      : 'bg-emerald-100 text-emerald-800'
                                  }`}
                                >
                                  {item.googleLensReady === false
                                    ? 'Linked • App Scanner'
                                    : 'Google Lens Ready'}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500 font-mono truncate max-w-[260px] mt-0.5">
                                {url}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => downloadSingleDynamicQrPng(item.code, productName)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              PNG
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyUrl(item.code)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg cursor-pointer"
                            >
                              {copiedCode === item.code ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              {copiedCode === item.code ? 'Copied' : 'Copy'}
                            </button>
                            <a
                              href={url}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1.5 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                              title="Test link in new tab"
                            >
                              <ExternalLink className="w-4 h-4" />
                            </a>
                            <button
                              type="button"
                              onClick={() => handleUnlink(item.code)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                              title="Unlink QR code"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Action Tabs */}
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('scan');
                    setNotice(null);
                  }}
                  className={`py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    activeTab === 'scan'
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Scan Sticker</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setActiveTab('create');
                    setNotice(null);
                  }}
                  className={`py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    activeTab === 'create'
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Create QR</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setActiveTab('sheet');
                    setNotice(null);
                  }}
                  className={`py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    activeTab === 'sheet'
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Sheet</span>
                </button>
              </div>

              {/* TAB 1: SCAN STICKER */}
              {activeTab === 'scan' && (
                <div className="space-y-4">
                  <p className="text-xs text-slate-600">
                    Scan any QR sticker already pasted on this product — it will be linked to <strong>{productName}</strong> automatically.
                  </p>

                  <div className="flex flex-wrap gap-2">
                    {!cameraActive ? (
                      <button
                        type="button"
                        onClick={startCamera}
                        className="inline-flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-sm cursor-pointer"
                      >
                        <Camera className="w-4 h-4" />
                        Open Camera &amp; Scan Sticker
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="inline-flex items-center gap-2 px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-sm cursor-pointer"
                      >
                        <CameraOff className="w-4 h-4" />
                        Stop Camera
                      </button>
                    )}

                    <label className="inline-flex items-center gap-2 px-4 py-2.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 rounded-xl text-xs font-bold cursor-pointer">
                      <Upload className="w-4 h-4 text-slate-500" />
                      Upload QR Photo
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleScanImageFile}
                      />
                    </label>
                  </div>

                  {cameraError && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium">
                      {cameraError}
                    </div>
                  )}

                  {cameraActive && (
                    <div className="relative rounded-xl overflow-hidden bg-black border border-slate-300 aspect-video max-h-64 flex items-center justify-center">
                      <video
                        ref={videoRef}
                        playsInline
                        muted
                        className="w-full h-full object-cover"
                      />
                      <canvas ref={canvasRef} className="hidden" />
                      <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                        <div className="w-44 h-44 border-2 border-emerald-400 rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
                      </div>
                      <span className="absolute bottom-2 bg-black/70 text-white text-[11px] font-semibold px-3 py-1 rounded-full">
                        Point camera at QR sticker...
                      </span>
                    </div>
                  )}

                  {/* Scanned result preview (only shown if reassigning from another product or awaiting manual confirm) */}
                  {parsedScan && parsedScan.code && (
                    <div className="p-3.5 rounded-xl border bg-indigo-50/70 border-indigo-200 space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs font-bold text-slate-800">
                          Detected QR Code:{' '}
                          <span className="font-mono text-sm text-indigo-700">{parsedScan.code}</span>
                        </span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-600 text-white">
                          Ready to Link
                        </span>
                      </div>
                      {existingAssignment && existingAssignment.productId !== productId && (
                        <p className="text-[11px] text-indigo-900 font-semibold">
                          Currently linked to <strong>{existingAssignment.productName}</strong> — tap <strong>Link to Product</strong> below to move it to <strong>{productName}</strong>.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Manual code / confirm bar */}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={manualCode}
                      onChange={(e) => {
                        setManualCode(e.target.value);
                        setParsedScan(null);
                      }}
                      placeholder="Or type sticker code (e.g. SRK-001)"
                      className="flex-1 px-3 py-2.5 border border-slate-300 rounded-xl text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      disabled={isLinking || !manualCode.trim()}
                      onClick={() => handleConfirmLink(manualCode, parsedScan || undefined)}
                      className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm disabled:opacity-50 flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      {isLinking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
                      Link to Product
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 2: CREATE QR FOR THIS PRODUCT */}
              {activeTab === 'create' && (
                <div className="space-y-4">
                  <p className="text-xs text-slate-600">
                    Create a dedicated Dynamic QR code for <strong>{productName}</strong> right now. You can scan it off your screen with Google Lens to test immediately, or download the PNG sticker to print.
                  </p>
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                      QR Code Label
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newQrCodeInput}
                        onChange={(e) => setNewQrCodeInput(e.target.value)}
                        placeholder="e.g. SRK-001"
                        className="flex-1 px-3 py-2.5 border border-slate-300 rounded-xl text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <button
                        type="button"
                        disabled={isLinking || !newQrCodeInput.trim()}
                        onClick={() => handleConfirmLink(newQrCodeInput)}
                        className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-sm disabled:opacity-50 flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        {isLinking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                        Create &amp; Link QR
                      </button>
                    </div>
                    {newQrCodeInput.trim() && (
                      <p className="text-[11px] text-slate-500 font-mono">
                        URL: {buildDynamicQrUrl(newQrCodeInput)}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: PRINT BLANK DYNAMIC STICKER SHEET */}
              {activeTab === 'sheet' && (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-900 space-y-1">
                    <p className="font-bold">Print Once, Link to Any Product Anytime!</p>
                    <p>
                      Download a printable A4 PDF sheet of blank numbered stickers (15 stickers per page). Paste them onto any showroom furniture, then open each Product Page &rarr; <strong>Setup QR Code</strong> &rarr; <strong>Scan Sticker</strong> (or scan a blank sticker with Google Lens while logged in!).
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                        Prefix
                      </label>
                      <input
                        type="text"
                        value={sheetPrefix}
                        onChange={(e) => setSheetPrefix(e.target.value)}
                        placeholder="SRK"
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono uppercase"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                        Start No.
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={sheetStart}
                        onChange={(e) => setSheetStart(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                        Total Stickers
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="150"
                        value={sheetCount}
                        onChange={(e) => setSheetCount(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isGeneratingSheet}
                    onClick={handleDownloadSheet}
                    className="w-full py-2.5 px-4 bg-slate-900 hover:bg-black text-white rounded-xl text-xs font-bold shadow-sm disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {isGeneratingSheet ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Printer className="w-4 h-4" />
                    )}
                    {isGeneratingSheet
                      ? 'Generating Printable PDF...'
                      : `Download Printable Sticker Sheet PDF (${sheetPrefix || 'SRK'}-${String(Math.max(1, parseInt(sheetStart, 10) || 1)).padStart(3, '0')} to ${sheetPrefix || 'SRK'}-${String(Math.max(1, parseInt(sheetStart, 10) || 1) + Math.min(150, Math.max(1, parseInt(sheetCount, 10) || 15)) - 1).padStart(3, '0')})`}
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
