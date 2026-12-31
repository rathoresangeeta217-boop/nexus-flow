import React, { useState, useEffect, useMemo } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();
import { motion, AnimatePresence } from 'motion/react';
import { ArrowLeft, X, Save, Package, CheckSquare, Image as ImageIcon, Plus, Trash2, Edit2, FileText, Check, Truck, User, MapPin, Phone, Wrench, Send, ClipboardList, ShieldAlert, AlertTriangle, Download, Loader2, CheckCircle2, Clock, RotateCcw, Calendar, History } from 'lucide-react';
import { Order, OrderProduct, saveOrder, resetOrderToPendingDispatch, getProductScheduledQty, DeliveryChallanRecord } from '../lib/orders';
import { Product, subscribeToProducts } from '../lib/products';
import { getProductFile } from '../lib/fileStorage';
import { Badge } from './Badge';
import { getOrderFiles, saveOrderFiles } from '../lib/fileStorage';
import { generateDispatchPDF, generatePaymentReminderPDF, generateSatisfactionFormPDF } from '../lib/pdfHelper';
import { getPaymentForOrder, PaymentRecord, calculatePhaseGstAdjustment } from '../lib/payments';
import { getInstallers, subscribeToInstallers, Installer } from '../lib/installers';
import { useAuth } from '../contexts/AuthContext';

interface DispatchViewProps {
  order: Order;
  onBack: () => void;
  isInstallationView?: boolean;
  onStageChanged?: (stage: 'pending' | 'scheduled' | 'history', message?: string) => void;
}

export function DispatchView({ order, onBack, isInstallationView = false, onStageChanged }: DispatchViewProps) {
  const { profile } = useAuth();
  const isSuperAdmin = profile?.role === 'super_admin';
  const canResetOrder = !profile || profile.role !== 'sales_executive';
  const [showResetDispatchConfirm, setShowResetDispatchConfirm] = useState(false);
  const [isResettingDispatch, setIsResettingDispatch] = useState(false);

  // Local challan history state so newly generated / reset / edited challan dates show immediately
  const [challanHistory, setChallanHistory] = useState<DeliveryChallanRecord[]>(
    order.details?.deliveryChallans || []
  );
  const [archivedChallans, setArchivedChallans] = useState<DeliveryChallanRecord[]>(
    order.details?.archivedChallans || []
  );
  const [firstChallanDateOverride, setFirstChallanDateOverride] = useState<string>(
    order.details?.firstChallanDate || ''
  );
  const [challanDownloadedForBatch, setChallanDownloadedForBatch] = useState<boolean>(
    Boolean(order.details?.challanDownloadedForCurrentBatch)
  );
  const [isEditingFirstChallanDate, setIsEditingFirstChallanDate] = useState(false);
  const [firstChallanDateDraft, setFirstChallanDateDraft] = useState('');
  const [isSavingFirstChallanDate, setIsSavingFirstChallanDate] = useState(false);

  useEffect(() => {
    setChallanHistory(order.details?.deliveryChallans || []);
    setArchivedChallans(order.details?.archivedChallans || []);
    setFirstChallanDateOverride(order.details?.firstChallanDate || '');
    setChallanDownloadedForBatch(Boolean(order.details?.challanDownloadedForCurrentBatch));
  }, [
    order.id,
    order.docId,
    order.details?.deliveryChallans,
    order.details?.archivedChallans,
    order.details?.firstChallanDate,
    order.details?.challanDownloadedForCurrentBatch,
  ]);

  // 3-Stage Dispatch workflow state (Pending -> Scheduled -> History)
  const isScheduledStage = ['Scheduled Dispatched', 'Shipped', 'Out for Delivery'].includes(order.status);
  const isHistoryStage = [
    'Dispatched',
    'Installation Pending',
    'Installation In Progress',
    'Installation Complete',
    'Installation Scheduled',
    'Delivered',
    'Completed',
  ].includes(order.status);
  const isPendingStage = !isScheduledStage && !isHistoryStage;
  const hasChallanForCurrentBatch =
    order.details?.challanDownloadedForCurrentBatch !== undefined
      ? challanDownloadedForBatch
      : challanDownloadedForBatch || challanHistory.length > 0;

  const parseTimestampValue = (val: any): Date | null => {
    if (!val) return null;
    if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
    if (typeof val === 'object') {
      if (typeof val.toDate === 'function') {
        const d = val.toDate();
        return isNaN(d.getTime()) ? null : d;
      }
      if (typeof val.seconds === 'number') {
        const d = new Date(val.seconds * 1000);
        return isNaN(d.getTime()) ? null : d;
      }
      if (typeof val._seconds === 'number') {
        const d = new Date(val._seconds * 1000);
        return isNaN(d.getTime()) ? null : d;
      }
    }
    const parsed = new Date(val);
    return isNaN(parsed.getTime()) ? null : parsed;
  };

  const formatChallanDateTime = (val: any): string => {
    const d = parseTimestampValue(val);
    if (!d) return '';
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  };

  const formatDateInputValue = (val: any): string => {
    const d = parseTimestampValue(val);
    if (!d) return '';
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  // Compute canonical First Challan Date (persisted firstChallanDate -> earliest challan -> legacy dispatch date)
  const firstChallanInfo = useMemo(() => {
    const combined = [...archivedChallans, ...challanHistory]
      .filter((c) => Boolean(c.createdAt))
      .sort((a, b) => {
        const da = parseTimestampValue(a.createdAt)?.getTime() ?? Infinity;
        const db = parseTimestampValue(b.createdAt)?.getTime() ?? Infinity;
        return da - db;
      });

    if (firstChallanDateOverride) {
      const d = parseTimestampValue(firstChallanDateOverride);
      if (d) {
        return {
          date: d,
          iso: d.toISOString(),
          source: combined.length > 0 ? 'Challan #1' : 'Recorded First Challan',
          isLegacyFallback: false,
        };
      }
    }

    if (combined.length > 0) {
      const d = parseTimestampValue(combined[0].createdAt);
      if (d) {
        return {
          date: d,
          iso: d.toISOString(),
          source: combined[0].challanNumber || 'Challan #1',
          isLegacyFallback: false,
        };
      }
    }

    const isAlreadyDispatchedStatus = [
      'Dispatched',
      'Scheduled Dispatched',
      'Out for Delivery',
      'Delivered',
      'Completed',
      'Installation Pending',
      'Installation Completed',
    ].includes(order.status);

    if (isAlreadyDispatchedStatus) {
      const legacyRaw =
        order.details?.challanApprovedAt ||
        order.details?.deliveryDate ||
        order.updatedAt;
      const d = parseTimestampValue(legacyRaw);
      if (d) {
        return {
          date: d,
          iso: d.toISOString(),
          source: 'Recorded Dispatch Date',
          isLegacyFallback: true,
        };
      }
    }

    return null;
  }, [firstChallanDateOverride, archivedChallans, challanHistory, order.status, order.details?.challanApprovedAt, order.details?.deliveryDate, order.updatedAt]);

  const handleSaveFirstChallanDate = async () => {
    if (!firstChallanDateDraft) return;
    setIsSavingFirstChallanDate(true);
    try {
      const parsed = new Date(`${firstChallanDateDraft}T12:00:00`);
      const iso = isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
      await saveOrder({
        ...order,
        details: {
          ...order.details,
          firstChallanDate: iso,
          deliveryChallans: challanHistory,
          archivedChallans: archivedChallans.length > 0 ? archivedChallans : undefined,
        },
      });
      setFirstChallanDateOverride(iso);
      setIsEditingFirstChallanDate(false);
      setAlertMessage('First Challan Date updated successfully.');
    } catch (err: any) {
      console.error('Failed to save First Challan Date:', err);
      setAlertMessage('Failed to save First Challan Date: ' + (err?.message || 'Unknown error'));
    } finally {
      setIsSavingFirstChallanDate(false);
    }
  };

  // Helpers to track scheduled and remaining quantities per product based on actual Delivery Challans
  const getProductChallanQty = (p: OrderProduct): number => {
    if (challanHistory && challanHistory.length > 0) {
      let sum = 0;
      for (const ch of challanHistory) {
        const match = ch.items?.find(i => i.productId === p.id || (i.name && i.name.toLowerCase() === p.name.toLowerCase()));
        if (match) sum += (Number(match.quantity) || 0);
      }
      return sum;
    }
    return 0;
  };

  const isProductFullyScheduled = (p: OrderProduct): boolean => {
    const challanQty = getProductChallanQty(p);
    return p.quantity > 0 && challanQty >= p.quantity;
  };

  const getRemainingQty = (p: OrderProduct): number => {
    const challanQty = getProductChallanQty(p);
    return Math.max(0, (p.quantity || 1) - challanQty);
  };


  const [products, setProducts] = useState<OrderProduct[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [quotationFile, setQuotationFile] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showQuotation, setShowQuotation] = useState(false);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [numPages, setNumPages] = useState<number>();
  const [showFarePrompt, setShowFarePrompt] = useState(false);
  const [includeFareInChallan, setIncludeFareInChallan] = useState(true);
  const [isGeneratingChallan, setIsGeneratingChallan] = useState(false);
  const [lastDownloadedChallan, setLastDownloadedChallan] = useState<{ url: string; fileName: string } | null>(null);
  const [showPendingReasonPrompt, setShowPendingReasonPrompt] = useState(false);
  const [pendingReason, setPendingReason] = useState("");
  const [alertMessage, setAlertMessage] = useState<string | null>(null);
  const [showEmployeePrompt, setShowEmployeePrompt] = useState(false);
  const [paymentRecord, setPaymentRecord] = useState<PaymentRecord | null>(null);
  const [installers, setInstallers] = useState<Installer[]>([]);

  useEffect(() => {
    const unsubscribe = subscribeToInstallers(setInstallers);
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const fetchPayment = async () => {
      if (order.id || order.docId) {
        try {
          const p = await getPaymentForOrder(order.id || order.docId || '');
          setPaymentRecord(p);
        } catch (error) {
          console.error('Error fetching payment record', error);
        }
      }
    };
    fetchPayment();
  }, [order.id, order.docId]);
  
  const [showDispatchForm, setShowDispatchForm] = useState(false);
  const [dispatchAddress, setDispatchAddress] = useState(order.details?.address || order.dispatchAddress || '');
  const [vehicleNumber, setVehicleNumber] = useState(order.details?.vehicleNumber || order.vehicleNumber || '');
  const [driverName, setDriverName] = useState(order.details?.driverName || order.driverName || '');
  const [driverMobile, setDriverMobile] = useState(order.details?.driverMobile || order.driverMobile || '');
  const [bankDetails, setBankDetails] = useState(order.details?.bankDetails || '');
  const [logisticCharges, setLogisticCharges] = useState(order.details?.logisticCharges || order.logisticCharges || '');
  const [firstDispatchAmount, setFirstDispatchAmount] = useState(order.details?.firstDispatchAmount || '');
  const [secondDispatchAmount, setSecondDispatchAmount] = useState(order.details?.secondDispatchAmount || '');
  const [installerName, setInstallerName] = useState(order.details?.installerName || "");
  const [installationHelpers, setInstallationHelpers] = useState(order.details?.installationHelpers || "");
  const [installationDate, setInstallationDate] = useState(order.details?.installationDate || "");
  const [placeOfSupply, setPlaceOfSupply] = useState(order.details?.placeOfSupply || '');
  const [reasonForTransport, setReasonForTransport] = useState(order.details?.reasonForTransport || order.reasonForTransport || 'Delivery');
  const [scheduledReason, setScheduledReason] = useState(order.details?.scheduledReason || '');

  useEffect(() => {
    setDispatchAddress(order.details?.address || order.dispatchAddress || '');
    setVehicleNumber(order.details?.vehicleNumber || order.vehicleNumber || '');
    setDriverName(order.details?.driverName || order.driverName || '');
    setDriverMobile(order.details?.driverMobile || order.driverMobile || '');
    setLogisticCharges(order.details?.logisticCharges || order.logisticCharges || '');
    setReasonForTransport(order.details?.reasonForTransport || order.reasonForTransport || 'Delivery');
    setScheduledReason(order.details?.scheduledReason || '');
    setPlaceOfSupply(order.details?.placeOfSupply || '');
    setFirstDispatchAmount(order.details?.firstDispatchAmount || '');
    setSecondDispatchAmount(order.details?.secondDispatchAmount || '');
  }, [order.id, order.docId, order.details?.driverName, order.details?.vehicleNumber, order.details?.driverMobile, order.details?.scheduledReason]);

  function onDocumentLoadSuccess({ numPages }: { numPages: number }): void {
    setNumPages(numPages);
  }
  
  // Temporary edit state
  const [editName, setEditName] = useState('');
  const [editSize, setEditSize] = useState('');
  const [editQty, setEditQty] = useState(1);
  const [editRate, setEditRate] = useState('');
  const [editImage, setEditImage] = useState<string | null>(null);
  const [dispatchPromptProduct, setDispatchPromptProduct] = useState<OrderProduct | null>(null);
  const [dispatchQty, setDispatchQty] = useState(1);
  const [inventory, setInventory] = useState<Product[]>([]);
  const [matchedImages, setMatchedImages] = useState<Record<string, string>>({});
  const [showOCUpload, setShowOCUpload] = useState(false);
  const [ocDocument, setOcDocument] = useState<File | null>(null);
  const [showQcUpload, setShowQcUpload] = useState(false);
  const [qcDocument, setQcDocument] = useState<File | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeToProducts((prods) => {
      setInventory(prods);
    });
    return () => unsubscribe();
  }, []);



  useEffect(() => {
    const loadImages = async () => {
      if (inventory.length === 0 || products.length === 0) return;
      const newImages = { ...matchedImages };
      let changed = false;
      
      for (const p of products) {
        if (!p.image && !newImages[p.id]) {
          // Try to match
          const match = inventory.find(inv => inv.name.toLowerCase() === p.name.toLowerCase() || (inv.name.toLowerCase().includes(p.name.toLowerCase()) && p.name.length > 3));
          if (match) {
            if (match.details?.productImageData) {
              newImages[p.id] = match.details.productImageData;
              changed = true;
            } else if (match.docId) {
              const fileData = await getProductFile(match.docId);
              if (fileData) {
                newImages[p.id] = fileData;
                changed = true;
              }
            }
          }
        }
      }
      
      if (changed) {
        setMatchedImages(newImages);
      }
    };
    
    loadImages();
  }, [inventory, products]);

  useEffect(() => {
    if (quotationFile && quotationFile.startsWith('data:application/pdf')) {
      fetch(quotationFile)
        .then(res => res.blob())
        .then(blob => setPdfBlobUrl(URL.createObjectURL(blob)))
        .catch(e => console.error(e));
    }
    return () => {
      if (pdfBlobUrl) URL.revokeObjectURL(pdfBlobUrl);
    };
  }, [quotationFile]);

  useEffect(() => {
    if (order) {
      const orderChallans = order.details?.deliveryChallans || [];
      const calcOrderChallanQty = (p: OrderProduct): number => {
        if (!orderChallans.length) return 0;
        let sum = 0;
        for (const ch of orderChallans) {
          const match = ch.items?.find(i => i.productId === p.id || (i.name && i.name.toLowerCase() === p.name.toLowerCase()));
          if (match) sum += (Number(match.quantity) || 0);
        }
        return sum;
      };

      if (order.details?.products && order.details.products.length > 0) {
        const initialProducts = order.details.products.map(p => {
          const sched = calcOrderChallanQty(p);
          const isFull = p.quantity > 0 && sched >= p.quantity;
          const rem = Math.max(0, (p.quantity || 1) - sched);
          const isSelected = isFull ? false : (p.isDispatched !== undefined ? Boolean(p.isDispatched) : true);
          const rawDispQty = Number(p.dispatchedQuantity) || 0;
          const clampedDispQty = rem > 0
            ? (rawDispQty > 0 ? Math.min(rem, rawDispQty) : rem)
            : (rawDispQty > 0 ? rawDispQty : (p.quantity || 1));
          return {
            ...p,
            scheduledQuantity: sched,
            isDispatched: isSelected,
            dispatchedQuantity: isSelected ? clampedDispQty : 0
          };
        });
        setProducts(initialProducts);
      } else {
        const itemCount = order.items || 1;
        const mockProducts: OrderProduct[] = Array.from({ length: itemCount }).map((_, i) => ({
          id: `prod-${i}-${Date.now()}`,
          name: '',
          quantity: 1,
          size: '',
          isDispatched: true,
          dispatchedQuantity: 1,
          scheduledQuantity: 0
        }));
        setProducts(mockProducts);
      }

      getOrderFiles(order.id).then(files => {
        if (files?.quotationFileData) {
          setQuotationFile(files.quotationFileData);
        }
      });
    }
  }, [order]);

  const toggleDispatch = (product: OrderProduct) => {
    if (isProductFullyScheduled(product)) {
      setAlertMessage(`"${product.name}" is already 100% covered in an earlier Delivery Challan.`);
      return;
    }
    const remaining = getRemainingQty(product);
    const defaultQty = remaining > 0 ? remaining : (product.quantity || 1);

    if (product.isDispatched) {
      const updated = products.map(p => p.id === product.id ? { ...p, isDispatched: false, dispatchedQuantity: 0 } : p);
      setProducts(updated);
      if (order.id || order.docId) {
        saveOrder({
          ...order,
          details: { ...order.details, products: updated }
        }).catch(err => console.error('Error auto-saving uncheck:', err));
      }
    } else {
      const updated = products.map(p => p.id === product.id ? { ...p, isDispatched: true, dispatchedQuantity: defaultQty } : p);
      setProducts(updated);
      if (order.id || order.docId) {
        saveOrder({
          ...order,
          details: { ...order.details, products: updated }
        }).catch(err => console.error('Error auto-saving check:', err));
      }
    }
  };

  const toggleSelectAll = () => {
    const unscheduled = products.filter(p => !isProductFullyScheduled(p));
    const targetPool = unscheduled.length > 0 ? unscheduled : products;
    const allSelected = targetPool.length > 0 && targetPool.every(p => p.isDispatched);

    const updated = products.map(p => {
      if (isProductFullyScheduled(p)) {
        return { ...p, isDispatched: false, dispatchedQuantity: 0 };
      }
      const rem = getRemainingQty(p);
      const defaultQty = rem > 0 ? rem : (p.quantity || 1);
      return {
        ...p,
        isDispatched: !allSelected,
        dispatchedQuantity: !allSelected ? defaultQty : 0
      };
    });
    setProducts(updated);
    if (order.id || order.docId) {
      saveOrder({
        ...order,
        details: { ...order.details, products: updated }
      }).catch(err => console.error('Error auto-saving select all:', err));
    }
  };

  const toggleRequiresInstallation = async (product: OrderProduct, e: React.MouseEvent) => {
    e.stopPropagation();
    const updatedProducts = products.map(p => 
      p.id === product.id ? { ...p, requiresInstallation: !p.requiresInstallation } : p
    );
    setProducts(updatedProducts);
    
    // Auto-save the product edit to persist this state
    if (order.id || order.docId) {
      try {
        const updatedOrder = {
          ...order,
          details: {
            ...order.details,
            products: updatedProducts
          }
        };
        await saveOrder(updatedOrder);
      } catch (e) {
        console.error('Failed to auto-save installation flag:', e);
      }
    }
  };

  const confirmDispatchQty = (qty: number) => {
    if (!dispatchPromptProduct) return;
    const maxAllowed = Math.max(1, getRemainingQty(dispatchPromptProduct) || dispatchPromptProduct.quantity || 1);
    const validQty = Math.min(maxAllowed, Math.max(1, qty));
    const updated = products.map(p => 
      p.id === dispatchPromptProduct.id ? { ...p, isDispatched: true, dispatchedQuantity: validQty } : p
    );
    setProducts(updated);
    if (order.id || order.docId) {
      saveOrder({
        ...order,
        details: { ...order.details, products: updated }
      }).catch(err => console.error('Error auto-saving qty:', err));
    }
    setDispatchPromptProduct(null);
  };

  // Inline Full vs Partial quantity setter (saves directly without needing a modal)
  const setInlineDispatchQty = (product: OrderProduct, rawQty: number) => {
    const rem = getRemainingQty(product);
    const maxAllowed = rem > 0 ? rem : Math.max(1, product.quantity || 1);
    const clamped = Math.min(maxAllowed, Math.max(1, Math.floor(rawQty) || 1));
    const updated = products.map(p =>
      p.id === product.id ? { ...p, isDispatched: true, dispatchedQuantity: clamped } : p
    );
    setProducts(updated);
    if (order.id || order.docId) {
      saveOrder({
        ...order,
        details: { ...order.details, products: updated }
      }).catch(err => console.error('Error auto-saving inline qty:', err));
    }
  };

  // Re-open remaining items of a partial History order into Scheduled stage without losing past challans
  const handleScheduleRemainingItems = async () => {
    const remainingPool = products.filter(p => getRemainingQty(p) > 0);
    if (remainingPool.length === 0) return;
    const updatedProducts = products.map(p => {
      const rem = getRemainingQty(p);
      if (rem > 0) {
        return { ...p, isDispatched: true, dispatchedQuantity: rem };
      }
      return { ...p, isDispatched: false, dispatchedQuantity: 0 };
    });
    setIsSaving(true);
    try {
      await saveOrder({
        ...order,
        status: 'Scheduled Dispatched',
        details: {
          ...order.details,
          products: updatedProducts,
          deliveryChallans: challanHistory,
          archivedChallans: archivedChallans.length > 0 ? archivedChallans : undefined,
          firstChallanDate: firstChallanDateOverride || order.details?.firstChallanDate,
          challanDownloadedForCurrentBatch: false,
          challanApprovalStatus: undefined,
          challanPendingReason: undefined,
          scheduledAt: new Date().toISOString(),
        }
      });
      setProducts(updatedProducts);
      setChallanDownloadedForBatch(false);
      if (onStageChanged) {
        onStageChanged('scheduled', `Remaining items for #${order.id} moved to Scheduled for next Challan.`);
      } else {
        setAlertMessage('Remaining items moved to Scheduled tab for the next Delivery Challan.');
      }
    } catch (err) {
      console.error('Failed to schedule remaining items:', err);
      setAlertMessage('Could not move remaining items to Scheduled.');
    } finally {
      setIsSaving(false);
    }
  };

  const startEdit = (product: OrderProduct) => {
    setEditingId(product.id);
    setEditName(product.name);
    setEditSize(product.size || '');
    setEditQty(product.quantity);
    setEditRate(product.rate || '');
    setEditImage(product.image || null);
  };

  const saveEdit = async (id: string) => {
    const updatedProducts = products.map(p => 
      p.id === id ? { ...p, name: editName, size: editSize, quantity: editQty, image: editImage || undefined, rate: editRate } : p
    );
    setProducts(updatedProducts);
    setEditingId(null);
    
    try {
      const updatedOrder = {
        ...order,
        details: {
          ...order.details,
          products: updatedProducts
        }
      };
      await saveOrder(updatedOrder);
    } catch (e) {
      console.error('Failed to auto-save product edit:', e);
    }
  };

  const addProduct = () => {
    const newProduct: OrderProduct = {
      id: `prod-new-${Date.now()}`,
      name: 'New Product',
      quantity: 1,
      size: '',
      isDispatched: false
    };
    setProducts([...products, newProduct]);
    startEdit(newProduct);
  };

  const deleteProduct = (id: string) => {
    setProducts(prev => prev.filter(p => p.id !== id));
  };

  const handleSave = () => {
    // If no items are explicitly checked yet, auto-select remaining unscheduled items so scheduling is never blocked
    const anyDispatched = products.some(p => p.isDispatched);
    if (!anyDispatched && products.length > 0) {
      const unscheduled = products.filter(p => !isProductFullyScheduled(p));
      const pool = unscheduled.length > 0 ? unscheduled : products;
      const autoSelected = products.map(p => {
        const inPool = pool.some(item => item.id === p.id);
        const rem = getRemainingQty(p);
        const defaultQty = rem > 0 ? rem : (p.quantity || 1);
        return {
          ...p,
          isDispatched: inPool,
          dispatchedQuantity: inPool ? defaultQty : 0
        };
      });
      setProducts(autoSelected);
    }
    // Set default address from quotation if empty
    if (!dispatchAddress && order.details?.address) {
      setDispatchAddress(order.details.address);
    }
    setShowDispatchForm(true);
  };

  
    const handleEmployeeReminder = () => {
    setShowEmployeePrompt(true);
  };

  const sendEmployeeReminder = (phone: string) => {
    // Generate and download the PDF first so they can attach it
    generatePaymentReminderPDF({ ...order, details: { ...order.details, products, bankDetails,
          logisticCharges,
          firstDispatchAmount,
          secondDispatchAmount,
          placeOfSupply,
          reasonForTransport
        } }, paymentRecord);

    const dispatchedCount = products.filter(p => p.isDispatched).reduce((sum, p) => sum + p.quantity, 0) || products.reduce((sum, p) => sum + p.quantity, 0);
    const totalValue = order.amount || 'N/A';
const parseVal = (str) => {
      if (!str) return 0;
      const strVal = str.toString();
      const matchOrder = (order.amount || "").toString().match(/\d[\d,]*(\.\d+)?/);
      const orderAmt = matchOrder ? parseFloat(matchOrder[0].replace(/,/g, "")) : 0;
      const baseTotal = paymentRecord && paymentRecord.grandTotal ? (strVal.match(/\d[\d,]*(\.\d+)?/) ? parseFloat(strVal.match(/\d[\d,]*(\.\d+)?/)[0].replace(/,/g, "")) : orderAmt) : orderAmt;
      
      const pctMatch = strVal.match(/(\d[\d,]*(\.\d+)?)\s*%/);
      if (pctMatch && baseTotal > 0) {
        const pct = parseFloat(pctMatch[1].replace(/,/g, ""));
        return (pct / 100) * baseTotal;
      }
      const matchAmt = strVal.match(/\d[\d,]*(\.\d+)?/);
      return matchAmt ? parseFloat(matchAmt[0].replace(/,/g, "")) || 0 : 0;
    };

    const matchOrder = (order.amount || "").toString().match(/\d[\d,]*(\.\d+)?/);
    const orderAmt = matchOrder ? parseFloat(matchOrder[0].replace(/,/g, "")) : 0;
    const grandTotal = paymentRecord ? (parseVal(paymentRecord.grandTotal) || orderAmt) : orderAmt;

    const parsePhaseVal = (str) => {
      if (!str) return 0;
      const strVal = str.toString();
      const pctMatch = strVal.match(/(\d[\d,]*(\.\d+)?)\s*%/);
      if (pctMatch && grandTotal > 0) {
        const pct = parseFloat(pctMatch[1].replace(/,/g, ""));
        return (pct / 100) * grandTotal;
      }
      const matchAmt = strVal.match(/\d[\d,]*(\.\d+)?/);
      return matchAmt ? parseFloat(matchAmt[0].replace(/,/g, "")) || 0 : 0;
    };

    const alreadyReceived = paymentRecord?.phases
      ?.filter(p => p.status === 'Received')
      .reduce((sum, p) => sum + parsePhaseVal(p.amount), 0) || 0;
    const receivedText = alreadyReceived > 0 ? `\nPayment Already Received: ₹${alreadyReceived.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '';

    const text = `*Dispatch Summary - Order ${order.id || order.docId}*

Customer: ${order.customer}
Products Dispatched Today: ${dispatchedCount} units
Total Order Value: ${totalValue}${receivedText}

Please follow up on pending payments. The Payment Reminder PDF has been downloaded to attach.`;
    
    setShowEmployeePrompt(false);
    
    if (phone) {
      setTimeout(() => {
        window.open(`https://web.whatsapp.com/send?phone=${phone.replace('+', '')}&text=${encodeURIComponent(text)}`, '_blank');
      }, 1000);
    } else {
      navigator.clipboard.writeText(text);
      setAlertMessage('Payment reminder text copied to clipboard! PDF downloaded.');
    }
  };

  const handleDriverDetails = () => {
    // Generate Dispatch PDF (no amounts/fares)
    const enhancedOrder = {
      ...order,
      vehicleNumber: vehicleNumber || order.vehicleNumber || order.details?.vehicleNumber,
      driverName: driverName || order.driverName || order.details?.driverName,
      driverMobile: driverMobile || order.driverMobile || order.details?.driverMobile,
      dispatchAddress: dispatchAddress || order.dispatchAddress || order.details?.address,
      logisticCharges: logisticCharges || order.details?.logisticCharges,
      firstDispatchAmount: firstDispatchAmount || order.details?.firstDispatchAmount,
      secondDispatchAmount: secondDispatchAmount || order.details?.secondDispatchAmount,
      placeOfSupply: placeOfSupply || order.details?.placeOfSupply,
      reasonForTransport: reasonForTransport || order.details?.reasonForTransport,
      details: { ...order.details, products }
    };
    generateDispatchPDF(enhancedOrder, false, 'Dispatch Notice');

    const address = order.vehicleNumber ? (order.dispatchAddress || order.details?.address || 'N/A') : (dispatchAddress || order.details?.address || 'N/A');
    const vNum = order.vehicleNumber || vehicleNumber || 'N/A';
    // Removed Fare / Value from driver message as requested
    const text = `*Dispatch Details - Order ${order.id || order.docId}*

Date: ${new Date().toLocaleDateString('en-GB')}
Time: ${new Date().toLocaleTimeString('en-US', {hour: '2-digit', minute:'2-digit'})}

Delivery Address: ${address}
Vehicle: ${vNum}
${logisticCharges ? `Logistic Charges: ${logisticCharges}
` : ''}

Please drive safely. The Dispatch Notice PDF has been downloaded to attach.`;
    
    const driverPhone = order.driverMobile || driverMobile;
    if (driverPhone) {
      setTimeout(() => {
        window.open(`https://web.whatsapp.com/send?phone=${driverPhone.replace(/[^0-9]/g, '')}&text=${encodeURIComponent(text)}`, '_blank');
      }, 1000);
    } else {
      navigator.clipboard.writeText(text);
      setAlertMessage('Driver details text copied to clipboard! PDF downloaded.');
    }
  };

  const getRemainingPayment = () => {
    const parseVal = (str: string | undefined, baseTotal: number = 0) => {
      if (!str) return 0;
      const strVal = str.toString();
      const pctMatch = strVal.match(/(\d[\d,]*(\.\d+)?)\s*%/);
      if (pctMatch && baseTotal > 0) {
        const pct = parseFloat(pctMatch[1].replace(/,/g, ""));
        return (pct / 100) * baseTotal;
      }
      const matchAmt = strVal.match(/\d[\d,]*(\.\d+)?/);
      return matchAmt ? parseFloat(matchAmt[0].replace(/,/g, "")) || 0 : 0;
    };

    const matchOrder = (order.amount || "").toString().match(/\d[\d,]*(\.\d+)?/);
    const orderAmt = matchOrder ? parseFloat(matchOrder[0].replace(/,/g, "")) : 0;

    if (!paymentRecord) return orderAmt;

    const grandTotal = parseVal(paymentRecord.grandTotal) || orderAmt;
    // Grand Total ALREADY includes transportation, installation, and taxes
    const displayTotalAmt = grandTotal;

    let receivedPhasesTotal = 0;
    let totalGstSubtracted = 0;
    if (paymentRecord.phases) {
      paymentRecord.phases.forEach(phase => {
        if (phase.status === 'Received') {
          receivedPhasesTotal += parseVal(phase.amount, grandTotal);
          const adj = calculatePhaseGstAdjustment(phase.amount, phase.sourceType, phase.bankName, 18, grandTotal);
          totalGstSubtracted += adj.gstAmount;
        }
      });
    }
    
    return Math.max(0, displayTotalAmt - receivedPhasesTotal - totalGstSubtracted);
  };

  const activeUnscheduledProducts = products.filter(p => !isProductFullyScheduled(p));
  const isPartialDispatch = activeUnscheduledProducts.length > 0 && activeUnscheduledProducts.some(p => {
    const rem = getRemainingQty(p);
    return !p.isDispatched || (p.dispatchedQuantity !== undefined && p.dispatchedQuantity !== null && p.dispatchedQuantity < rem);
  });
  const dispatchedItemsList = activeUnscheduledProducts.filter(p => p.isDispatched && (p.dispatchedQuantity || getRemainingQty(p)) > 0);
  const heldBackItemsList = activeUnscheduledProducts.filter(p => {
    const rem = getRemainingQty(p);
    return !p.isDispatched || (p.dispatchedQuantity !== undefined && p.dispatchedQuantity !== null && p.dispatchedQuantity < rem);
  });

  const handleChallanClick = () => {
    const unscheduledPool = products.filter(p => !isProductFullyScheduled(p));
    let itemsToDispatch = products.filter(p => p.isDispatched && !isProductFullyScheduled(p));

    // If no unscheduled items are explicitly checked, auto-select all remaining unscheduled items!
    if (itemsToDispatch.length === 0) {
      if (unscheduledPool.length === 0) {
        setAlertMessage('All products in this order are already covered by previous Delivery Challans. You can download any earlier Challan from Delivery Challan History below.');
        return;
      }
      const autoSelected = products.map(p => {
        const isRem = !isProductFullyScheduled(p);
        const rem = getRemainingQty(p);
        const defaultQty = rem > 0 ? rem : (p.quantity || 1);
        return {
          ...p,
          isDispatched: isRem,
          dispatchedQuantity: isRem ? defaultQty : 0
        };
      });
      setProducts(autoSelected);
      itemsToDispatch = autoSelected.filter(p => p.isDispatched && !isProductFullyScheduled(p));
      if (order.id || order.docId) {
        saveOrder({
          ...order,
          details: { ...order.details, products: autoSelected }
        }).catch(err => console.error('Error auto-saving selected items:', err));
      }
    }

    if (itemsToDispatch.length === 0) {
      setAlertMessage('Please select at least one item to generate a Challan.');
      return;
    }

    const remaining = getRemainingPayment();
    const status = order.details?.challanApprovalStatus;
    
    // If already approved by Super Admin, proceed directly
    if (status === 'Approved') {
      setShowFarePrompt(true);
      return;
    }

    // If current user IS Super Admin, they have authority to generate directly
    if (isSuperAdmin) {
      setShowFarePrompt(true);
      return;
    }
    
    // If pending approval by Super Admin
    if (status === 'Pending') {
      setAlertMessage('Challan generation is waiting for Super Admin approval. Please wait for Super Admin review or check back shortly.');
      return;
    }
    
    // If rejected previously by Super Admin
    if (status === 'Rejected') {
      setShowPendingReasonPrompt(true);
      return;
    }

    // If partial items are selected (some unchecked) OR payment is remaining: REQUIRES SUPER ADMIN APPROVAL
    if (isPartialDispatch || remaining > 0.01) {
      setShowPendingReasonPrompt(true);
      return;
    }

    // Full dispatch with payment clear
    setShowFarePrompt(true);
  };

  const generateNoticePDF = async (showFare: boolean) => {
    setIsGeneratingChallan(true);
    try {
      // 1. Gather ONLY selected items that still have remaining un-challaned quantity
      let itemsForThisChallan = products.filter(p => p.isDispatched && !isProductFullyScheduled(p));
      if (itemsForThisChallan.length === 0) {
        itemsForThisChallan = products.filter(p => !isProductFullyScheduled(p));
      }
      if (itemsForThisChallan.length === 0) {
        setAlertMessage('All products in this order are already covered by previous Delivery Challans.');
        setIsGeneratingChallan(false);
        return;
      }

      const pastChallans = challanHistory.length > 0 ? challanHistory : (order.details?.deliveryChallans || []);
      const challanSeq = pastChallans.length + 1;
      const challanNumber = `CHL-${order.id || order.docId}${pastChallans.length > 0 ? `-${challanSeq}` : ''}`;

      const getQtyForItem = (p: OrderProduct): number => {
        const rem = getRemainingQty(p);
        const raw = Number(p.dispatchedQuantity) || 0;
        if (rem > 0) {
          return raw > 0 ? Math.min(rem, raw) : rem;
        }
        return raw > 0 ? raw : (p.quantity || 1);
      };

      const enhancedOrder = {
        ...order,
        challanNumber,
        challanItems: itemsForThisChallan.map(p => {
          const validQty = getQtyForItem(p);
          return {
            id: p.id,
            name: p.name,
            quantity: validQty,
            size: p.size || '',
            scheduledQuantity: p.scheduledQuantity
          };
        }),
        vehicleNumber: vehicleNumber || order.vehicleNumber || order.details?.vehicleNumber,
        driverName: driverName || order.driverName || order.details?.driverName,
        driverMobile: driverMobile || order.driverMobile || order.details?.driverMobile,
        dispatchAddress: dispatchAddress || order.dispatchAddress || order.details?.address,
        logisticCharges: logisticCharges || order.details?.logisticCharges,
        firstDispatchAmount: firstDispatchAmount || order.details?.firstDispatchAmount,
        secondDispatchAmount: secondDispatchAmount || order.details?.secondDispatchAmount,
        placeOfSupply: placeOfSupply || order.details?.placeOfSupply,
        reasonForTransport: reasonForTransport || order.details?.reasonForTransport,
        details: {
          ...order.details,
          vehicleNumber: vehicleNumber || order.vehicleNumber || order.details?.vehicleNumber,
          driverName: driverName || order.driverName || order.details?.driverName,
          driverMobile: driverMobile || order.driverMobile || order.details?.driverMobile,
          dispatchAddress: dispatchAddress || order.dispatchAddress || order.details?.address,
          address: dispatchAddress || order.dispatchAddress || order.details?.address,
          logisticCharges: logisticCharges || order.details?.logisticCharges,
          firstDispatchAmount: firstDispatchAmount || order.details?.firstDispatchAmount,
          secondDispatchAmount: secondDispatchAmount || order.details?.secondDispatchAmount,
          placeOfSupply: placeOfSupply || order.details?.placeOfSupply,
          reasonForTransport: reasonForTransport || order.details?.reasonForTransport,
        }
      };

      // 1. Generate & download PDF with ONLY the active items for this challan
      const result: any = await generateDispatchPDF(enhancedOrder, showFare, 'Challan');
      if (result && result.blobUrl) {
        setLastDownloadedChallan({ url: result.blobUrl, fileName: result.fileName });
      }
      
      // 2. Compute updated products: increment scheduledQuantity by challan qty, and uncheck items now 100% covered so next challan only picks remaining items
      const updatedProducts = products.map(p => {
        const isInChallan = itemsForThisChallan.some(it => it.id === p.id);
        if (!isInChallan) return p;
        const qtyDispatched = getQtyForItem(p);
        const prevSched = getProductChallanQty(p);
        const newSched = Math.min(p.quantity || qtyDispatched, prevSched + qtyDispatched);
        const remainingAfter = Math.max(0, (p.quantity || 1) - newSched);
        return {
          ...p,
          scheduledQuantity: newSched,
          dispatchedQuantity: isHistoryStage ? newSched : (remainingAfter > 0 ? remainingAfter : 0),
          isDispatched: isHistoryStage ? (remainingAfter === 0) : false
        };
      });

      // 3. New Delivery Challan Record
      const nowIso = new Date().toISOString();
      const newChallanRecord: DeliveryChallanRecord = {
        id: challanNumber,
        challanNumber,
        createdAt: nowIso,
        vehicleNumber: enhancedOrder.vehicleNumber,
        driverName: enhancedOrder.driverName,
        driverMobile: enhancedOrder.driverMobile,
        logisticCharges: enhancedOrder.logisticCharges,
        reasonForTransport: enhancedOrder.reasonForTransport,
        items: itemsForThisChallan.map(p => ({
          productId: p.id,
          name: p.name,
          quantity: getQtyForItem(p),
          size: p.size || ''
        }))
      };

      const updatedChallans = [...pastChallans, newChallanRecord];
      const computedFirstChallanDate =
        firstChallanDateOverride ||
        order.details?.firstChallanDate ||
        archivedChallans[0]?.createdAt ||
        pastChallans[0]?.createdAt ||
        nowIso;

      // Keep scheduled orders in 'Scheduled Dispatched' so user can click "Confirm Dispatch" right after downloading Challan
      const nextStatus = isHistoryStage
        ? order.status
        : 'Scheduled Dispatched';

      // 4. Auto-save updated products selection, challan history & driver details to Firestore
      if (order.id || order.docId) {
        try {
          await saveOrder({
            ...order,
            status: nextStatus,
            vehicleNumber: enhancedOrder.vehicleNumber,
            driverName: enhancedOrder.driverName,
            driverMobile: enhancedOrder.driverMobile,
            dispatchAddress: enhancedOrder.dispatchAddress,
            details: {
              ...enhancedOrder.details,
              products: updatedProducts,
              deliveryChallans: updatedChallans,
              archivedChallans: archivedChallans.length > 0 ? archivedChallans : undefined,
              firstChallanDate: computedFirstChallanDate,
              challanDownloadedForCurrentBatch: true,
              challanApprovalStatus: undefined, // reset for future challans
              challanPendingReason: undefined
            }
          });
        } catch (err) {
          console.error('Failed to auto-save products and driver details on challan generation:', err);
        }
      }

      setProducts(updatedProducts);
      setChallanHistory(updatedChallans);
      setFirstChallanDateOverride(computedFirstChallanDate);
      setChallanDownloadedForBatch(true);
      setAlertMessage(
        isScheduledStage
          ? `✅ Delivery Challan #${challanSeq} downloaded! You can now click "Confirm Dispatch" to move this order to History${updatedProducts.some(p => p.requiresInstallation) ? ' & Installation Tab' : ''}.`
          : `✅ Delivery Challan #${challanSeq} generated & downloaded!`
      );
      setShowFarePrompt(false);
      
      // 3. Check for customer phone to open WhatsApp
      const custPhone = order.details?.mobileNumber;
      if (custPhone) {
        setTimeout(() => {
          const text = `Hello ${order.customer || 'Customer'}, please find your Delivery Challan attached. Order ID: ${order.id || order.docId}`;
          window.open(`https://web.whatsapp.com/send?phone=${custPhone.replace(/[^0-9]/g, '')}&text=${encodeURIComponent(text)}`, '_blank');
        }, 1200);
      }
    } catch (err: any) {
      console.error('Error generating Delivery Challan:', err);
      setAlertMessage(`⚠️ Could not download Challan: ${err?.message || 'Please check item details and retry'}`);
    } finally {
      setIsGeneratingChallan(false);
    }
  };

  const handleSaveDriverDetailsOnly = async (closeModal = true) => {
    setIsSaving(true);
    try {
      const updatedOrder = {
        ...order,
        driverName,
        driverMobile,
        vehicleNumber,
        dispatchAddress,
        details: {
          ...order.details,
          driverName,
          driverMobile,
          vehicleNumber,
          dispatchAddress,
          address: dispatchAddress,
          logisticCharges,
          firstDispatchAmount,
          secondDispatchAmount,
          placeOfSupply,
          reasonForTransport,
          bankDetails
        }
      };
      await saveOrder(updatedOrder);
      setAlertMessage('Driver & transport details updated successfully!');
      if (closeModal) {
        setShowDispatchForm(false);
      }
    } catch (error) {
      console.error('Failed to update driver details:', error);
      setAlertMessage('Failed to update driver details.');
    } finally {
      setIsSaving(false);
    }
  };

  const confirmFinalDispatch = async () => {
    if (!order || (!order.docId && !order.id)) return;
    setIsSaving(true);
    try {
      const isAlreadyScheduledOrDispatched =
        order.status === 'Scheduled Dispatched' ||
        order.status === 'Dispatched' ||
        order.status === 'Out for Delivery' ||
        order.status === 'Delivered' ||
        order.status === 'Completed' ||
        order.status?.includes('Installation');

      // Preserve the selected items, their Full/Partial dispatchedQuantity, and requiresInstallation flags
      // so the Scheduled tab opens with the exact chosen batch ready for Challan & Payment Reminder!
      const anySelected = products.some(p => p.isDispatched);
      const preservedProducts = products.map(p => {
        const rem = getRemainingQty(p);
        const fallbackQty = rem > 0 ? rem : (p.quantity || 1);
        if (!anySelected && !isAlreadyScheduledOrDispatched) {
          return {
            ...p,
            isDispatched: rem > 0,
            dispatchedQuantity: rem > 0 ? fallbackQty : (p.dispatchedQuantity || 0),
          };
        }
        if (p.isDispatched) {
          const validQty = (p.dispatchedQuantity !== undefined && p.dispatchedQuantity !== null && Number(p.dispatchedQuantity) > 0)
            ? Number(p.dispatchedQuantity)
            : fallbackQty;
          return {
            ...p,
            isDispatched: true,
            dispatchedQuantity: validQty,
          };
        }
        return p;
      });

      const nowIso = new Date().toISOString();
      const updatedOrder = {
        ...order,
        items: preservedProducts.length,
        driverName,
        driverMobile,
        vehicleNumber,
        dispatchAddress,
        details: {
          ...order.details,
          products: preservedProducts,
          deliveryChallans: challanHistory,
          archivedChallans: archivedChallans.length > 0 ? archivedChallans : undefined,
          firstChallanDate: firstChallanDateOverride || order.details?.firstChallanDate,
          dispatchAddress,
          address: dispatchAddress,
          vehicleNumber,
          driverName,
          driverMobile,
          bankDetails,
          logisticCharges,
          firstDispatchAmount,
          secondDispatchAmount,
          placeOfSupply,
          reasonForTransport,
          scheduledReason,
          installerName,
          installationHelpers,
          installationDate
        }
      };

      if (!isAlreadyScheduledOrDispatched) {
        updatedOrder.status = 'Scheduled Dispatched';
        updatedOrder.details = {
          ...updatedOrder.details,
          scheduledAt: nowIso,
          challanDownloadedForCurrentBatch: false,
        };
      }

      await saveOrder(updatedOrder);
      setProducts(preservedProducts);
      setShowDispatchForm(false);

      if (!isAlreadyScheduledOrDispatched) {
        setChallanDownloadedForBatch(false);
        if (onStageChanged) {
          onStageChanged('scheduled', `Order #${order.id} scheduled! Now download Challan & Payment Reminder in the Scheduled tab.`);
        } else {
          setAlertMessage('Order moved to Scheduled! You can now download Challan and Payment Reminder.');
          onBack();
        }
      } else {
        setAlertMessage('Driver and transport details saved successfully!');
      }
    } catch (error) {
      console.error('Failed to schedule dispatch:', error);
      setAlertMessage('Failed to save dispatch schedule.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDispatchedClick = () => {
    if (!hasChallanForCurrentBatch) {
      setAlertMessage('Please download the Delivery Challan first before clicking Confirm Dispatch.');
      return;
    }
    if ((order.customer || '').toLowerCase().includes('autoexim')) {
      markAsDispatched();
    } else {
      setShowOCUpload(true);
    }
  };

  const markAsDispatched = async () => {
    if (!order || (!order.docId && !order.id)) return;
    setIsSaving(true);
    try {
      const nowIso = new Date().toISOString();

      // Compute confirmed dispatched quantities per product (compatible with AnalyticsTab & InstallationTab)
      const finalizedProducts = products.map(p => {
        const qty = Math.max(1, Number(p.quantity) || 1);
        const challanQty = getProductChallanQty(p);
        const selectedQty = p.isDispatched
          ? Math.max(1, Number(p.dispatchedQuantity) || qty)
          : Math.max(0, Number(p.dispatchedQuantity) || 0);
        const prevSched = Math.max(0, Number(p.scheduledQuantity) || 0);
        const confirmedQty = Math.min(qty, Math.max(challanQty, selectedQty, prevSched));
        return {
          ...p,
          scheduledQuantity: confirmedQty,
          dispatchedQuantity: confirmedQty,
          // Keep isDispatched true ONLY for fully dispatched items so partial analytics stays exact
          isDispatched: confirmedQty >= qty,
        };
      });

      const hasInstallationRequired = finalizedProducts.some(
        p => p.requiresInstallation && (p.dispatchedQuantity || 0) > 0
      ) || finalizedProducts.some(p => p.requiresInstallation);

      const nextStatus = hasInstallationRequired ? 'Installation Pending' : 'Dispatched';
      const resolvedFirstChallanDate =
        firstChallanDateOverride ||
        order.details?.firstChallanDate ||
        challanHistory[0]?.createdAt ||
        archivedChallans[0]?.createdAt ||
        nowIso;

      const updatedOrder = {
        ...order,
        status: nextStatus,
        details: {
          ...order.details,
          products: finalizedProducts,
          deliveryChallans: challanHistory,
          archivedChallans: archivedChallans.length > 0 ? archivedChallans : undefined,
          firstChallanDate: resolvedFirstChallanDate,
          deliveryDate: order.details?.deliveryDate || nowIso,
          dispatchedConfirmedAt: nowIso,
          challanDownloadedForCurrentBatch: false,
        }
      };
      await saveOrder(updatedOrder);
      setProducts(finalizedProducts);
      setFirstChallanDateOverride(resolvedFirstChallanDate);
      setChallanDownloadedForBatch(false);

      const successMsg = hasInstallationRequired
        ? `Order #${order.id} dispatched! Moved to Dispatch History & sent to Installation Tab.`
        : `Order #${order.id} confirmed dispatched! Moved to Dispatch History.`;

      const finishTransition = () => {
        setIsSaving(false);
        setShowOCUpload(false);
        setOcDocument(null);
        if (onStageChanged) {
          onStageChanged('history', successMsg);
        } else {
          setAlertMessage(successMsg);
        }
      };

      if (ocDocument) {
        const reader = new FileReader();
        reader.onloadend = async () => {
          try {
            const base64data = reader.result as string;
            const targetKey = order.id || order.docId || '';
            if (targetKey && base64data) {
              const existingFiles = await getOrderFiles(targetKey);
              await saveOrderFiles(targetKey, {
                ...existingFiles,
                ocFileData: base64data
              });
            }
          } catch (fileErr) {
            console.warn('Could not save OC document locally:', fileErr);
          } finally {
            finishTransition();
          }
        };
        reader.onerror = () => {
          finishTransition();
        };
        reader.readAsDataURL(ocDocument);
        return; // wait for async reader
      }

      finishTransition();
    } catch (error) {
      console.error('Failed to mark as dispatched:', error);
      setAlertMessage('Failed to update status.');
      setIsSaving(false);
      setShowOCUpload(false);
    }
  };

  const markReadyForInstallation = async () => {
    if (!order || (!order.docId && !order.id)) return;
    setIsSaving(true);
    try {
      const updatedOrder = {
        ...order,
        status: 'Installation Pending',
        details: {
          ...order.details,
          products: products
        }
      };
      await saveOrder(updatedOrder);
      
      if (qcDocument) {
        const reader = new FileReader();
        reader.onloadend = async () => {
          const base64data = reader.result as string;
          const existingFiles = await getOrderFiles(order.id || order.docId);
          await saveOrderFiles(order.id || order.docId, {
            ...existingFiles,
            qcFileData: base64data
          });
          setAlertMessage('Order moved to Installation successfully!');
          setIsSaving(false);
          setShowQcUpload(false);
          onBack();
        };
        reader.readAsDataURL(qcDocument);
        return; // wait for async reader
      }

      setAlertMessage('Order moved to Installation successfully!');
      onBack();
    } catch (error) {
      console.error('Failed to move to installation:', error);
      setAlertMessage('Failed to update status.');
    } finally {
      if (!qcDocument) {
        setIsSaving(false);
        setShowQcUpload(false);
      }
    }
  };

  
  return (
    <motion.div 
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      className="space-y-6 pb-8"
    >
      <div className="flex items-center gap-4">
        <button 
          onClick={onBack}
          className="p-2 -ml-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-full transition-colors"
        >
          <ArrowLeft className="w-6 h-6" />
        </button>
        <div>
          <h2 className="text-xl font-bold text-slate-800 tracking-tight flex items-center gap-3">
            {isInstallationView ? 'Installation Tracking' : 'Dispatch Order'}
            <Badge variant="info">{order.id}</Badge>
          </h2>
          <div className="flex items-center gap-3 mt-1">
            <p className="text-sm text-slate-500 font-medium">Customer: {order.customer}</p>
            <button 
              onClick={() => window.dispatchEvent(new CustomEvent('navigate', { detail: { tab: 'Payments', search: order.customer } }))}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 px-2 py-1 rounded transition-colors"
            >
              View Payments
            </button>
            {!isInstallationView && canResetOrder && (
              !['New Order', 'New', 'Pending'].includes(order.status) ||
              products.some(p => (Number(p.scheduledQuantity) || 0) > 0) ||
              (order.details?.deliveryChallans?.length || 0) > 0 ||
              Boolean(order.details?.challanApprovalStatus)
            ) && (
              <button
                type="button"
                onClick={() => setShowResetDispatchConfirm(true)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 rounded border border-rose-200 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset to Pending Dispatch
              </button>
            )}
          </div>
        </div>
      </div>

      {isInstallationView && (
        <div className="space-y-4 max-w-4xl mx-auto">
          {/* 3-Step Installation Progress Bar (Matches Dispatched Workflow) */}
          {(() => {
            const isInstComplete = ['Installation Complete', 'Completed'].includes(order.status);
            const isInstInProgress = order.status === 'Installation In Progress';
            const isInstPending = !isInstComplete && !isInstInProgress;

            return (
              <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 shadow-2xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div
                    className={`flex items-center gap-2.5 p-2.5 rounded-lg border ${
                      isInstPending
                        ? 'bg-amber-50 border-amber-300 text-amber-950'
                        : 'bg-emerald-50/60 border-emerald-200 text-emerald-900'
                    }`}
                  >
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black shrink-0 ${
                        isInstPending ? 'bg-amber-500 text-white' : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {isInstPending ? '1' : <Check className="w-4 h-4" />}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold leading-tight">1. Pending Installation</p>
                      <p className="text-[11px] opacity-80 truncate">Select installation employee</p>
                    </div>
                  </div>

                  <div
                    className={`flex items-center gap-2.5 p-2.5 rounded-lg border ${
                      isInstInProgress
                        ? 'bg-indigo-50 border-indigo-400 text-indigo-950 ring-1 ring-indigo-200'
                        : isInstComplete
                        ? 'bg-emerald-50/60 border-emerald-200 text-emerald-900'
                        : 'bg-slate-50 border-slate-200 text-slate-400'
                    }`}
                  >
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black shrink-0 ${
                        isInstInProgress
                          ? 'bg-indigo-600 text-white'
                          : isInstComplete
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 text-slate-500'
                      }`}
                    >
                      {isInstComplete ? <Check className="w-4 h-4" /> : '2'}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold leading-tight">2. In Progress</p>
                      <p className="text-[11px] opacity-80 truncate">
                        {installerName ? `Assigned: ${installerName}` : 'Installer working on site'}
                      </p>
                    </div>
                  </div>

                  <div
                    className={`flex items-center gap-2.5 p-2.5 rounded-lg border ${
                      isInstComplete
                        ? 'bg-emerald-50 border-emerald-400 text-emerald-950 ring-1 ring-emerald-200'
                        : 'bg-slate-50 border-slate-200 text-slate-400'
                    }`}
                  >
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black shrink-0 ${
                        isInstComplete ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-500'
                      }`}
                    >
                      {isInstComplete ? <Check className="w-4 h-4" /> : '3'}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold leading-tight">3. Installation History</p>
                      <p className="text-[11px] opacity-80 truncate">Confirmed &amp; submitted</p>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          <div className="p-4 rounded-xl bg-purple-50 border-2 border-purple-200 text-purple-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center shrink-0 border border-purple-200">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div>
              <span className="font-bold text-sm block text-purple-900">
                Installation Batch Details & Customer Satisfaction Letter
              </span>
              <span className="text-purple-700 font-medium">
                Showing ONLY dispatched quantities for this installation. The Customer Satisfaction Letter (CSL) will include these exact quantities.
              </span>
            </div>
          </div>
          <button
            onClick={async () => {
              setIsSaving(true);
              try {
                const installersList = await getInstallers();
                const installerDetails = installersList.find(i => i.name === (installerName || order.details?.installerName)) || null;
                const currentOrderWithProducts = {
                  ...order,
                  details: {
                    ...order.details,
                    products: products,
                    installerName: installerName || order.details?.installerName,
                    installationHelpers: installationHelpers || order.details?.installationHelpers,
                    installationDate: installationDate || order.details?.installationDate
                  }
                };
                await generateSatisfactionFormPDF(currentOrderWithProducts, installerDetails);
                setAlertMessage('Customer Satisfaction Letter downloaded successfully!');
              } catch (error) {
                console.error('Error generating satisfaction form:', error);
                setAlertMessage('Failed to generate form.');
              }
              setIsSaving(false);
            }}
            disabled={isSaving}
            className="flex items-center gap-2 px-3.5 py-2 bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs rounded-lg transition-colors shadow-sm shrink-0 self-start sm:self-center"
          >
            <Download className="w-4 h-4" />
            Download Satisfaction Letter
          </button>
        </div>
        </div>
      )}

      <div className="space-y-6 max-w-4xl mx-auto">
        {/* 3-Step Dispatch Workflow Progress Bar */}
        {!isInstallationView && (
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 shadow-2xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div
                className={`flex items-center gap-2.5 p-2.5 rounded-lg border ${
                  isPendingStage
                    ? 'bg-amber-50 border-amber-300 text-amber-950'
                    : 'bg-emerald-50/60 border-emerald-200 text-emerald-900'
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black shrink-0 ${
                    isPendingStage ? 'bg-amber-500 text-white' : 'bg-emerald-600 text-white'
                  }`}
                >
                  {isPendingStage ? '1' : <Check className="w-4 h-4" />}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold leading-tight">1. Pending Selection</p>
                  <p className="text-[11px] opacity-80 truncate">Select items, Full/Partial & Install</p>
                </div>
              </div>

              <div
                className={`flex items-center gap-2.5 p-2.5 rounded-lg border ${
                  isScheduledStage
                    ? 'bg-indigo-50 border-indigo-400 text-indigo-950 ring-1 ring-indigo-200'
                    : isHistoryStage
                    ? 'bg-emerald-50/60 border-emerald-200 text-emerald-900'
                    : 'bg-slate-50 border-slate-200 text-slate-400'
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black shrink-0 ${
                    isScheduledStage
                      ? 'bg-indigo-600 text-white'
                      : isHistoryStage
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 text-slate-500'
                  }`}
                >
                  {isHistoryStage ? <Check className="w-4 h-4" /> : '2'}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold leading-tight">2. Scheduled</p>
                  <p className="text-[11px] opacity-80 truncate">Challan, Reminder & Confirm</p>
                </div>
              </div>

              <div
                className={`flex items-center gap-2.5 p-2.5 rounded-lg border ${
                  isHistoryStage
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-950 ring-1 ring-emerald-200'
                    : 'bg-slate-50 border-slate-200 text-slate-400'
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black shrink-0 ${
                    isHistoryStage ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-500'
                  }`}
                >
                  {isHistoryStage ? <Check className="w-4 h-4" /> : '3'}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold leading-tight">3. Dispatched History</p>
                  <p className="text-[11px] opacity-80 truncate">
                    {products.some(p => p.requiresInstallation)
                      ? 'History + Installation Tab'
                      : 'Saved in Dispatch History'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="flex justify-end">
          {quotationFile && (
            <button 
              onClick={() => setShowQuotation(true)}
              className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-indigo-600 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors border border-indigo-100"
            >
              <FileText className="w-4 h-4" />
              View Quotation
            </button>
          )}
        </div>

        {/* Driver & Transport Details Card (Mentioned in Challan) */}
        {!isInstallationView && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3.5 border-b border-slate-100 gap-2">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0 border border-indigo-100">
                  <Truck className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                    Driver & Transport Details
                    <span className="text-[10px] font-semibold bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-full border border-indigo-100">
                      Mentioned in Challan
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    Driver, vehicle and dispatch information printed on delivery challans
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowDispatchForm(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors border border-indigo-200 self-start sm:self-auto"
              >
                <Edit2 className="w-3.5 h-3.5" />
                Edit Driver Details
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-3.5 text-xs">
              <div>
                <span className="text-slate-400 font-medium block">Driver Name</span>
                <span className="font-semibold text-slate-800 text-sm mt-0.5 block">
                  {driverName || <span className="text-slate-400 italic font-normal">Not entered</span>}
                </span>
              </div>
              <div>
                <span className="text-slate-400 font-medium block">Driver Mobile</span>
                <span className="font-semibold text-slate-800 text-sm mt-0.5 block">
                  {driverMobile || <span className="text-slate-400 italic font-normal">Not entered</span>}
                </span>
              </div>
              <div>
                <span className="text-slate-400 font-medium block">Vehicle Number</span>
                <span className="font-semibold text-slate-800 text-sm mt-0.5 block uppercase">
                  {vehicleNumber || <span className="text-slate-400 italic font-normal">Not entered</span>}
                </span>
              </div>
              <div>
                <span className="text-slate-400 font-medium block">Reason for Transport</span>
                <span className="font-semibold text-slate-800 text-sm mt-0.5 block">
                  {reasonForTransport || 'Delivery'}
                </span>
              </div>

              {(scheduledReason || order.details?.scheduledReason) && (
                <div className="sm:col-span-2 lg:col-span-4 bg-amber-50/90 p-2.5 rounded-lg border border-amber-200 flex items-center justify-between">
                  <span className="text-amber-900 font-bold text-xs flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> Scheduled Reason:
                  </span>
                  <span className="font-black text-xs px-2.5 py-0.5 rounded border bg-amber-100 text-amber-950 border-amber-300">
                    {scheduledReason || order.details?.scheduledReason}
                  </span>
                </div>
              )}

              <div className="sm:col-span-2 lg:col-span-4 bg-indigo-50/70 p-3 rounded-lg border border-indigo-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-white border border-indigo-200 text-indigo-600 flex items-center justify-center shrink-0">
                    <Calendar className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">
                        First Challan Date
                      </span>
                      {firstChallanInfo && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white text-indigo-700 border border-indigo-200">
                          {firstChallanInfo.source}
                        </span>
                      )}
                      {(challanHistory.length + archivedChallans.length) > 0 && (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {challanHistory.length + archivedChallans.length} Challan{(challanHistory.length + archivedChallans.length) === 1 ? '' : 's'} Recorded
                        </span>
                      )}
                    </div>
                    {!isEditingFirstChallanDate ? (
                      <span className="text-sm font-bold text-slate-900 mt-0.5 block">
                        {firstChallanInfo ? (
                          formatChallanDateTime(firstChallanInfo.date)
                        ) : (
                          <span className="text-slate-400 italic font-normal text-xs">Not generated yet</span>
                        )}
                      </span>
                    ) : (
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        <input
                          type="date"
                          value={firstChallanDateDraft}
                          onChange={(e) => setFirstChallanDateDraft(e.target.value)}
                          className="px-2.5 py-1 text-xs font-semibold bg-white border border-indigo-300 rounded-md text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <button
                          type="button"
                          disabled={isSavingFirstChallanDate || !firstChallanDateDraft}
                          onClick={handleSaveFirstChallanDate}
                          className="px-2.5 py-1 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-md disabled:opacity-50 cursor-pointer"
                        >
                          {isSavingFirstChallanDate ? 'Saving...' : 'Save'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsEditingFirstChallanDate(false)}
                          className="px-2 py-1 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                {!isEditingFirstChallanDate && (
                  <button
                    type="button"
                    onClick={() => {
                      setFirstChallanDateDraft(formatDateInputValue(firstChallanInfo?.date || new Date()));
                      setIsEditingFirstChallanDate(true);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 bg-white hover:bg-indigo-50 px-2.5 py-1.5 rounded-lg border border-indigo-200 transition-colors self-start sm:self-auto cursor-pointer shrink-0"
                    title="Set or correct the First Challan Date"
                  >
                    <Edit2 className="w-3 h-3" />
                    {firstChallanInfo ? 'Edit Date' : 'Set Date'}
                  </button>
                )}
              </div>

              <div className="sm:col-span-2 lg:col-span-4 bg-slate-50 p-2.5 rounded-lg border border-slate-100 flex items-start gap-2">
                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <span className="text-[11px] text-slate-400 font-medium">Delivery Address: </span>
                  <span className="text-xs text-slate-700 font-medium">
                    {dispatchAddress || order.details?.address || 'Not entered'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        <div>
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm flex flex-col h-full">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50">
              <h3 className="font-semibold text-slate-800">Order Items</h3>
              <div className="flex items-center gap-3">
                {(() => {
                  const allSelected = products.length > 0 && products.every(p => p.isDispatched);
                  return (
                    <button 
                      onClick={toggleSelectAll}
                      className="text-sm font-medium text-indigo-600 hover:text-indigo-800 transition-colors"
                    >
                      {allSelected ? 'Deselect All' : 'Select All'}
                    </button>
                  );
                })()}

                {!isInstallationView && canResetOrder && (
                  !['New Order', 'New', 'Pending'].includes(order.status) ||
                  products.some(p => (Number(p.scheduledQuantity) || 0) > 0) ||
                  (order.details?.deliveryChallans?.length || 0) > 0 ||
                  Boolean(order.details?.challanApprovalStatus)
                ) && (
                  <button
                    type="button"
                    onClick={() => setShowResetDispatchConfirm(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 rounded-md border border-rose-200 transition-colors cursor-pointer"
                    title="Reset order to Pending Dispatch"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset to Pending Dispatch
                  </button>
                )}

                <button 
                  onClick={addProduct}
                  className="flex items-center text-sm font-medium text-emerald-600 hover:text-emerald-800"
                >
                  <Plus className="w-4 h-4 mr-1" /> Add
                </button>
              </div>
            </div>

            {/* Super Admin Approval & Partial Dispatch Notice Banners */}
            {!isInstallationView && order.details?.challanApprovalStatus === 'Pending' && (
              <div className="m-4 p-4 bg-amber-50 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-amber-900">
                <div className="flex items-start gap-3">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse mt-1 shrink-0"></span>
                  <div>
                    <p className="font-bold text-slate-800">Awaiting Super Admin Approval for Challan</p>
                    <p className="text-xs text-amber-700 mt-0.5">
                      <strong>Reason:</strong> {order.details?.challanPendingReason || 'Pending review'}
                    </p>
                    {isPartialDispatch && (
                      <p className="text-xs text-amber-600 mt-1 font-medium">
                        Partial Dispatch: {dispatchedItemsList.length} item(s) selected for Challan, {heldBackItemsList.length} unchecked.
                      </p>
                    )}
                  </div>
                </div>
                {isSuperAdmin && (
                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    <button
                      onClick={async () => {
                        const updated = {
                          ...order,
                          details: {
                            ...order.details,
                            challanApprovalStatus: 'Rejected',
                            challanApprovedAt: new Date().toISOString()
                          }
                        };
                        await saveOrder(updated);
                        setAlertMessage('Challan request rejected.');
                      }}
                      className="px-3 py-1.5 bg-white border border-rose-200 text-rose-700 text-xs font-bold rounded-lg hover:bg-rose-50 transition-colors"
                    >
                      Reject
                    </button>
                    <button
                      onClick={async () => {
                        const updated = {
                          ...order,
                          details: {
                            ...order.details,
                            challanApprovalStatus: 'Approved',
                            challanApprovedAt: new Date().toISOString()
                          }
                        };
                        await saveOrder(updated);
                        setAlertMessage('Challan approved by Super Admin!');
                      }}
                      className="px-3 py-1.5 bg-emerald-600 text-white text-xs font-bold rounded-lg hover:bg-emerald-700 transition-colors shadow-sm"
                    >
                      Approve as Super Admin
                    </button>
                  </div>
                )}
              </div>
            )}

            {!isInstallationView && order.details?.challanApprovalStatus === 'Approved' && (
              <div className="m-4 p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-between text-xs sm:text-sm text-emerald-800">
                <div className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    <strong>Super Admin Approved:</strong> Challan generation is approved for this order.
                  </span>
                </div>
                {isSuperAdmin && (
                  <button
                    onClick={async () => {
                      const updated = {
                        ...order,
                        details: {
                          ...order.details,
                          challanApprovalStatus: undefined
                        }
                      };
                      await saveOrder(updated);
                      setAlertMessage('Challan approval status reset.');
                    }}
                    className="text-xs text-emerald-700 underline hover:text-emerald-900 ml-2"
                  >
                    Reset
                  </button>
                )}
              </div>
            )}

            {!isInstallationView && !order.details?.challanApprovalStatus && isPartialDispatch && (
              <div className="m-4 p-3 bg-amber-50/80 border border-amber-200 rounded-xl flex items-center gap-2.5 text-xs text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  <strong>Partial Dispatch Active:</strong> {heldBackItemsList.length} item(s) unchecked. Generating this Challan requires <strong>Super Admin Approval</strong>.
                </span>
              </div>
            )}

            <div className="divide-y divide-slate-100 flex-1 overflow-y-auto">
              {(() => {
                const hasDispatchInfo = products.some(p => p.isDispatched || (p.dispatchedQuantity !== undefined && p.dispatchedQuantity > 0));
                const listToRender = isInstallationView
                  ? products.filter(p => {
                      if (!p.requiresInstallation) return false;
                      if (hasDispatchInfo) {
                        return p.isDispatched || (p.dispatchedQuantity !== undefined && p.dispatchedQuantity > 0);
                      }
                      return true;
                    })
                  : products;

                return listToRender.map((product, idx) => {
                  const isFullyScheduled = isProductFullyScheduled(product);
                  const schedQty = Number(product.scheduledQuantity) || 0;
                  const remQty = getRemainingQty(product);
                  const effectiveInstallQty = (product.dispatchedQuantity !== undefined && product.dispatchedQuantity !== null && Number(product.dispatchedQuantity) > 0)
                    ? Number(product.dispatchedQuantity)
                    : (schedQty > 0 ? schedQty : product.quantity);
                  const isPartial = Boolean(product.dispatchedQuantity !== undefined && product.dispatchedQuantity !== null && product.dispatchedQuantity > 0 && product.dispatchedQuantity < product.quantity);

                  return (
                <div 
                  key={`${product.id || "k"}-${idx}`} 
                  className={`flex flex-col sm:flex-row sm:items-center p-4 sm:p-6 transition-all gap-4 group ${
                    isFullyScheduled && !isInstallationView
                      ? 'bg-slate-100/90 border border-slate-200/90 text-slate-400 opacity-60 select-none grayscale-[30%]'
                      : schedQty > 0 && !isInstallationView
                      ? 'bg-amber-50/30 hover:bg-slate-50 border border-amber-200/60'
                      : 'hover:bg-slate-50 border-transparent'
                  }`}
                >
                  {!isInstallationView && (
                    <div 
                      className="flex-shrink-0 pt-1 sm:pt-0 cursor-pointer"
                      onClick={() => { 
                        if (editingId !== product.id) toggleDispatch(product); 
                      }}
                      title={
                        product.isDispatched 
                          ? "Click to uncheck (remove from Challan)" 
                          : "Click to select for Challan"
                      }
                    >
                      <div className={`w-6 h-6 rounded border flex items-center justify-center transition-colors ${product.isDispatched ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm' : 'border-slate-300 bg-white hover:border-indigo-500'}`}>
                        {product.isDispatched && <CheckSquare className="w-4 h-4" />}
                      </div>
                    </div>
                  )}
                  
                  <div className={`flex-shrink-0 w-16 h-16 rounded-lg overflow-hidden flex items-center justify-center border border-slate-200 relative group ${isFullyScheduled && !isInstallationView ? 'bg-slate-200/70 grayscale-[50%]' : 'bg-slate-100'}`}>
                    {editingId === product.id ? (
                      <label className="cursor-pointer w-full h-full relative block">
                        {editImage || matchedImages[product.id] ? (
                          <>
                            <img src={editImage || matchedImages[product.id]} alt="Product" className="w-full h-full object-cover" />
                            <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity">
                              <Plus className="w-6 h-6 text-white" />
                            </div>
                          </>
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center hover:bg-slate-200 transition-colors">
                            <Plus className="w-5 h-5 text-slate-400 mb-1" />
                            <span className="text-[10px] text-slate-500 font-medium">Add Img</span>
                          </div>
                        )}
                        <input 
                          type="file" 
                          accept="image/*" 
                          className="hidden" 
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              const reader = new FileReader();
                              reader.onload = () => setEditImage(reader.result as string);
                              reader.readAsDataURL(file);
                            }
                          }} 
                        />
                      </label>
                    ) : (
                      (product.image || matchedImages[product.id] || (quotationFile && quotationFile.startsWith('data:image'))) ? (
                        <img src={product.image || matchedImages[product.id] || quotationFile || ''} alt={product.name || 'Product'} className="w-full h-full object-cover" />
                      ) : (quotationFile && quotationFile.startsWith('data:application/pdf')) ? (
                        <div className="flex flex-col items-center justify-center w-full h-full bg-indigo-50 text-indigo-400"> 
                          <FileText className="w-6 h-6" /> 
                          <span className="text-[10px] mt-1 font-medium">PDF</span>
                        </div>
                      ) : (
                        <ImageIcon className="w-6 h-6 text-slate-400" />
                      )
                    )}
                  </div>
                  
                  <div className="flex-1">
                    {editingId === product.id ? (
                      <div className="space-y-2 w-full max-w-sm">
                        <div className="relative">
                          <input 
                            type="text" 
                            value={editName}
                            onChange={e => setEditName(e.target.value)}
                            className="w-full px-2 py-1 text-sm border rounded focus:ring-2 focus:ring-indigo-500 outline-none"
                            placeholder="Search product from inventory..."
                            autoFocus
                            list="inventory-products"
                          />
                          <datalist id="inventory-products">
                            {inventory.map(inv => (
                              <option key={inv.id} value={inv.name} />
                            ))}
                          </datalist>
                        </div>
                        <div className="flex gap-2">
                          <input 
                            type="text" 
                            value={editSize}
                            onChange={e => setEditSize(e.target.value)}
                            className="w-2/3 px-2 py-1 text-sm border rounded focus:ring-2 focus:ring-indigo-500 outline-none"
                            placeholder="Description"
                          />
                          <input 
                            type="number" 
                            min="1"
                            value={editQty}
                            onChange={e => setEditQty(parseInt(e.target.value) || 1)}
                            className="w-1/3 px-2 py-1 text-sm border rounded focus:ring-2 focus:ring-indigo-500 outline-none"
                            placeholder="Qty"
                          />
                          <input 
                            type="text" 
                            value={editRate}
                            onChange={e => setEditRate(e.target.value)}
                            className="w-1/3 px-2 py-1 text-sm border rounded focus:ring-2 focus:ring-indigo-500 outline-none"
                            placeholder="Unit Price"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className={!isInstallationView && !isFullyScheduled ? "cursor-pointer" : ""} onClick={() => { if (!isInstallationView && !isFullyScheduled) startEdit(product); }}>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className={`text-base font-bold ${isFullyScheduled && !isInstallationView ? 'text-slate-500' : 'text-slate-800'}`}>
                            {product.name || <span className="text-slate-400 italic">Click to select product...</span>}
                          </h4>
                          {isFullyScheduled && !isInstallationView && (
                            <span className="text-[10px] font-extrabold uppercase tracking-wider bg-slate-200 text-slate-600 px-2 py-0.5 rounded border border-slate-300 shadow-2xs">
                              ✓ Full Qty Scheduled
                            </span>
                          )}
                          {!isFullyScheduled && schedQty > 0 && !isInstallationView && (
                            <span className="text-[10px] font-extrabold uppercase tracking-wider bg-amber-100 text-amber-900 px-2 py-0.5 rounded border border-amber-300">
                              Partial Remaining
                            </span>
                          )}
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
                          {product.size && (
                            <span className="bg-slate-100 px-2 py-0.5 rounded text-slate-600 font-medium border border-slate-200">
                              Desc: {product.size}
                            </span>
                          )}
                          {isInstallationView ? (
                            <div className="flex items-center gap-2">
                              <span className="bg-purple-100 text-purple-900 border border-purple-300 px-2.5 py-0.5 rounded font-bold text-xs">
                                Installation Qty: {effectiveInstallQty} units
                              </span>
                              {isPartial && (
                                <span className="text-xs font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                                  Partial ({effectiveInstallQty} of {product.quantity} total)
                                </span>
                              )}
                            </div>
                          ) : isFullyScheduled ? (
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                              <span className="bg-slate-200/80 text-slate-600 px-2 py-0.5 rounded border border-slate-300 font-medium">
                                Total Qty: {product.quantity}
                              </span>
                              <span className="bg-slate-200/80 text-slate-700 px-2 py-0.5 rounded border border-slate-300 font-bold">
                                Scheduled: {schedQty}/{product.quantity} (100%)
                              </span>
                              <span className="text-slate-400 italic">Excluded from future challans</span>
                            </div>
                          ) : (
                            <>
                              <span className="font-semibold">Total Qty: {product.quantity}</span>
                              {schedQty > 0 && (
                                <span className="bg-amber-100 text-amber-950 px-2 py-0.5 rounded font-bold text-xs border border-amber-200">
                                  Already Scheduled: {schedQty}
                                </span>
                              )}
                              {remQty !== product.quantity && (
                                <span className="bg-emerald-50 text-emerald-800 px-2 py-0.5 rounded font-bold text-xs border border-emerald-200">
                                  Remaining: {remQty}
                                </span>
                              )}
                              {product.rate && <span className="bg-emerald-50 text-emerald-600 px-2 py-0.5 rounded font-medium border border-emerald-100">Rate: {product.rate}</span>}
                            </>
                          )}
                        </div>

                        {/* Inline Full vs Partial Quantity Selector (visible whenever item is checked in Pending or Scheduled) */}
                        {!isInstallationView && !isFullyScheduled && product.isDispatched && (
                          <div
                            className="mt-2.5 flex flex-wrap items-center gap-2 bg-indigo-50/70 border border-indigo-200/80 rounded-lg px-2.5 py-2"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {(() => {
                              const maxAvail = remQty > 0 ? remQty : Math.max(1, product.quantity || 1);
                              const currQty = Math.min(
                                maxAvail,
                                Math.max(
                                  1,
                                  Number(product.dispatchedQuantity) > 0 ? Number(product.dispatchedQuantity) : maxAvail
                                )
                              );
                              const isFullChoice = currQty >= maxAvail;

                              return (
                                <>
                                  <span className="text-[11px] font-bold text-indigo-900">Dispatch Qty:</span>
                                  <div className="inline-flex rounded-md border border-indigo-200 bg-white p-0.5 text-[11px] font-bold">
                                    <button
                                      type="button"
                                      onClick={() => setInlineDispatchQty(product, maxAvail)}
                                      className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                                        isFullChoice
                                          ? 'bg-indigo-600 text-white shadow-2xs'
                                          : 'text-slate-600 hover:text-indigo-700'
                                      }`}
                                    >
                                      Full ({maxAvail})
                                    </button>
                                    {maxAvail > 1 && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (isFullChoice) {
                                            setInlineDispatchQty(product, Math.max(1, maxAvail - 1));
                                          }
                                        }}
                                        className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                                          !isFullChoice
                                            ? 'bg-purple-600 text-white shadow-2xs'
                                            : 'text-slate-600 hover:text-purple-700'
                                        }`}
                                      >
                                        Partial
                                      </button>
                                    )}
                                  </div>

                                  {maxAvail > 1 && (
                                    <div className="inline-flex items-center gap-1 ml-1">
                                      <button
                                        type="button"
                                        onClick={() => setInlineDispatchQty(product, Math.max(1, currQty - 1))}
                                        disabled={currQty <= 1}
                                        className="w-6 h-6 rounded border border-indigo-200 bg-white hover:bg-indigo-100 text-indigo-800 font-bold text-xs disabled:opacity-40 cursor-pointer flex items-center justify-center"
                                      >
                                        -
                                      </button>
                                      <input
                                        type="number"
                                        min={1}
                                        max={maxAvail}
                                        value={currQty}
                                        onChange={(e) => {
                                          const parsed = parseInt(e.target.value, 10);
                                          if (!isNaN(parsed)) {
                                            setInlineDispatchQty(product, parsed);
                                          }
                                        }}
                                        className="w-14 text-center py-0.5 text-xs font-bold bg-white border border-indigo-300 rounded text-indigo-950 outline-none focus:ring-2 focus:ring-indigo-500"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => setInlineDispatchQty(product, Math.min(maxAvail, currQty + 1))}
                                        disabled={currQty >= maxAvail}
                                        className="w-6 h-6 rounded border border-indigo-200 bg-white hover:bg-indigo-100 text-indigo-800 font-bold text-xs disabled:opacity-40 cursor-pointer flex items-center justify-center"
                                      >
                                        +
                                      </button>
                                      <span className="text-[11px] text-slate-500 font-medium">
                                        / {maxAvail}
                                      </span>
                                    </div>
                                  )}
                                </>
                              );
                            })()}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  
                  <div className="flex flex-wrap items-center gap-2">
                    {!isInstallationView && (
                      <>
                        {/* Always-visible Installation Toggle per item */}
                        <button
                          type="button"
                          onClick={(e) => toggleRequiresInstallation(product, e)}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                            product.requiresInstallation
                              ? 'bg-amber-100 text-amber-900 border-amber-300 shadow-2xs'
                              : 'bg-white text-slate-500 border-slate-200 hover:border-amber-300 hover:text-amber-700 hover:bg-amber-50/50'
                          }`}
                          title={product.requiresInstallation ? 'Installation Required (click to remove)' : 'Click if this item requires Installation'}
                        >
                          <Wrench className="w-3.5 h-3.5" />
                          <span>{product.requiresInstallation ? 'Install: Yes' : 'Install'}</span>
                        </button>

                        {!isFullyScheduled && (
                          <>
                            {editingId === product.id ? (
                              <button onClick={() => saveEdit(product.id)} className="p-2 text-emerald-600 bg-emerald-50 rounded-lg hover:bg-emerald-100 cursor-pointer">
                                <Check className="w-4 h-4" />
                              </button>
                            ) : (
                              <button onClick={() => startEdit(product)} className="p-2 text-slate-400 hover:text-indigo-600 rounded-lg hover:bg-indigo-50 transition-colors cursor-pointer" title="Edit item">
                                <Edit2 className="w-4 h-4" />
                              </button>
                            )}
                            <button onClick={() => deleteProduct(product.id)} className="p-2 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer" title="Delete item">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </>
                    )}
                    <div className="ml-2">
                      {isInstallationView ? (
                        <Badge variant={isPartial ? 'warning' : 'success'}>
                          {isPartial ? `Partial (${effectiveInstallQty}/${product.quantity})` : `Full (${effectiveInstallQty})`}
                        </Badge>
                      ) : isFullyScheduled ? (
                        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-200 text-slate-600 border border-slate-300">
                          Fully Scheduled
                        </span>
                      ) : (
                        <Badge variant={product.isDispatched ? ((product.dispatchedQuantity || remQty) === remQty ? 'success' : 'info') : 'warning'}>
                          {product.isDispatched ? ((product.dispatchedQuantity || remQty) === remQty ? 'Ready' : 'Partial') : 'Pending'}
                        </Badge>
                      )}
                    </div>
                  </div>
                </div>
              );
              });
              })()}
              
              {((isInstallationView ? products.filter(p => p.requiresInstallation) : products).length === 0) && (
                <div className="p-12 text-center text-slate-500">
                  <Package className="w-12 h-12 mx-auto mb-3 text-slate-300" />
                  <p>{isInstallationView ? 'No products flagged for installation.' : 'No products found for this order.'}</p>
                  {!isInstallationView && (
                    <button onClick={addProduct} className="mt-4 text-indigo-600 font-medium hover:underline">
                      Add a product manually
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Generated Delivery Challans History Section (Always visible for Dispatch orders) */}
            {!isInstallationView && (
              <div className="p-5 border-t border-slate-200 bg-slate-50/80">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-2">
                      <History className="w-4 h-4 text-indigo-600" />
                      Delivery Challan History
                    </h4>
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                      {challanHistory.length > 0
                        ? `${challanHistory.length} Active`
                        : firstChallanInfo
                        ? '1 Recorded'
                        : '0 Challans'}
                    </span>
                    {archivedChallans.length > 0 && (
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">
                        {archivedChallans.length} Archived
                      </span>
                    )}
                  </div>

                  {firstChallanInfo ? (
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full self-start sm:self-auto">
                      <Clock className="w-3.5 h-3.5 text-emerald-600" />
                      First Challan: {formatChallanDateTime(firstChallanInfo.date)}
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-500 font-medium">
                      Scheduled items are excluded from future challans
                    </span>
                  )}
                </div>

                {/* Active Challans */}
                {challanHistory.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {challanHistory.map((ch, chIdx) => {
                      const isVeryFirst = archivedChallans.length === 0 && chIdx === 0;
                      return (
                        <div key={ch.id || chIdx} className={`bg-white p-3.5 rounded-xl border shadow-2xs flex flex-col justify-between gap-2.5 ${isVeryFirst ? 'border-emerald-300 ring-1 ring-emerald-100' : 'border-slate-200'}`}>
                          <div>
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-1.5">
                                <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${isVeryFirst ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-indigo-50 text-indigo-700 border border-indigo-100'}`}>
                                  {isVeryFirst ? '#1 • First Challan' : `Challan #${chIdx + 1}`}
                                </span>
                                <span className="font-extrabold text-sm text-indigo-950 font-mono">
                                  {ch.challanNumber || `Challan #${chIdx + 1}`}
                                </span>
                              </div>
                              <span className="text-[11px] text-slate-600 font-semibold flex items-center gap-1">
                                <Calendar className="w-3 h-3 text-slate-400" />
                                {ch.createdAt ? formatChallanDateTime(ch.createdAt) : 'Date N/A'}
                              </span>
                            </div>
                            {(ch.vehicleNumber || ch.driverName || ch.reasonForTransport) && (
                              <p className="text-[11px] text-slate-500 mt-1.5">
                                {ch.vehicleNumber ? <>Vehicle: <strong className="text-slate-700">{ch.vehicleNumber}</strong></> : null}
                                {ch.driverName ? <>{ch.vehicleNumber ? ' • ' : ''}Driver: <strong className="text-slate-700">{ch.driverName}</strong></> : null}
                                {ch.reasonForTransport ? <> • {ch.reasonForTransport}</> : null}
                              </p>
                            )}
                            <div className="mt-2 space-y-1">
                              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Items Dispatched:</p>
                              <div className="flex flex-wrap gap-1.5">
                                {ch.items?.map((it, itIdx) => (
                                  <span key={itIdx} className="inline-flex items-center gap-1 text-[11px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-200">
                                    <span>{it.name}</span>
                                    <span className="font-bold text-indigo-700">({it.quantity} qty)</span>
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>
                          <div className="pt-2 border-t border-slate-100 flex justify-end">
                            <button
                              onClick={async () => {
                                const replayOrder = {
                                  ...order,
                                  challanNumber: ch.challanNumber,
                                  vehicleNumber: ch.vehicleNumber || order.vehicleNumber,
                                  driverName: ch.driverName || order.driverName,
                                  driverMobile: ch.driverMobile || order.driverMobile,
                                  logisticCharges: ch.logisticCharges || order.details?.logisticCharges,
                                  reasonForTransport: ch.reasonForTransport || order.details?.reasonForTransport,
                                  challanItems: ch.items
                                };
                                await generateDispatchPDF(replayOrder, false, 'Challan');
                              }}
                              className="flex items-center gap-1.5 text-xs font-bold text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded-lg border border-indigo-200 transition-colors cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Download {ch.challanNumber || 'Challan'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : firstChallanInfo ? (
                  /* Legacy Dispatched Order Entry (when order was dispatched before challan history tracking) */
                  <div className="bg-white p-4 rounded-xl border border-emerald-200 shadow-2xs flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                          #1 • First Challan
                        </span>
                        <span className="font-extrabold text-sm text-indigo-950 font-mono">
                          CHL-{order.id || order.docId}
                        </span>
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                          {firstChallanInfo.source}
                        </span>
                      </div>
                      <span className="text-xs text-slate-700 font-bold flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-emerald-600" />
                        {formatChallanDateTime(firstChallanInfo.date)}
                      </span>
                    </div>
                    {(vehicleNumber || driverName) && (
                      <p className="text-[11px] text-slate-500">
                        {vehicleNumber ? <>Vehicle: <strong className="text-slate-700 uppercase">{vehicleNumber}</strong></> : null}
                        {driverName ? <>{vehicleNumber ? ' • ' : ''}Driver: <strong className="text-slate-700">{driverName}</strong></> : null}
                        {driverMobile ? <> ({driverMobile})</> : null}
                      </p>
                    )}
                    {products.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {products.map((p, idx) => (
                          <span key={p.id || idx} className="inline-flex items-center gap-1 text-[11px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-200">
                            <span>{p.name}</span>
                            <span className="font-bold text-indigo-700">({p.quantity} qty)</span>
                          </span>
                        ))}
                      </div>
                    )}
                    <p className="text-[11px] text-slate-400 italic">
                      Order status: {order.status}. Any new challan generated from now on will also be logged in this history automatically.
                    </p>
                  </div>
                ) : (
                  <div className="bg-white/80 border border-dashed border-slate-300 rounded-xl p-4 text-center text-xs text-slate-500">
                    No delivery challans generated yet. Generating your first challan will automatically record the <strong>First Challan Date</strong> and full challan history here.
                  </div>
                )}

                {/* Archived Challans (Preserved across Reset to Pending Dispatch) */}
                {archivedChallans.length > 0 && (
                  <div className="mt-4 pt-3.5 border-t border-slate-200">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2.5 flex items-center gap-1.5">
                      <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
                      Previous Challans (Archived Before Reset)
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {archivedChallans.map((ch, chIdx) => {
                        const isOriginalFirst = chIdx === 0;
                        return (
                          <div key={`arch-${ch.id || chIdx}`} className="bg-slate-100/80 p-3 rounded-xl border border-slate-200/90 flex flex-col justify-between gap-2">
                            <div>
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-1.5">
                                  <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${isOriginalFirst ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-slate-200 text-slate-600'}`}>
                                    {isOriginalFirst ? '#1 • First Challan' : `Prior #${chIdx + 1}`}
                                  </span>
                                  <span className="font-bold text-xs text-slate-700 font-mono">
                                    {ch.challanNumber || `Challan #${chIdx + 1}`}
                                  </span>
                                </div>
                                <span className="text-[10px] text-slate-500 font-semibold">
                                  {ch.createdAt ? formatChallanDateTime(ch.createdAt) : ''}
                                </span>
                              </div>
                              {(ch.vehicleNumber || ch.driverName) && (
                                <p className="text-[11px] text-slate-500 mt-1">
                                  {ch.vehicleNumber ? `Vehicle: ${ch.vehicleNumber}` : ''}{ch.driverName ? `${ch.vehicleNumber ? ' • ' : ''}Driver: ${ch.driverName}` : ''}
                                </p>
                              )}
                              <div className="flex flex-wrap gap-1 mt-1.5">
                                {ch.items?.map((it, itIdx) => (
                                  <span key={itIdx} className="inline-flex items-center gap-1 text-[10px] bg-white text-slate-600 px-1.5 py-0.5 rounded border border-slate-200">
                                    <span>{it.name}</span>
                                    <span className="font-bold text-slate-700">({it.quantity})</span>
                                  </span>
                                ))}
                              </div>
                              {ch.resetAt && (
                                <p className="text-[10px] text-slate-400 mt-1">
                                  Reset on: {formatChallanDateTime(ch.resetAt)}
                                </p>
                              )}
                            </div>
                            <div className="pt-1.5 border-t border-slate-200/80 flex justify-end">
                              <button
                                onClick={async () => {
                                  const replayOrder = {
                                    ...order,
                                    challanNumber: ch.challanNumber,
                                    vehicleNumber: ch.vehicleNumber || order.vehicleNumber,
                                    driverName: ch.driverName || order.driverName,
                                    driverMobile: ch.driverMobile || order.driverMobile,
                                    logisticCharges: ch.logisticCharges || order.details?.logisticCharges,
                                    reasonForTransport: ch.reasonForTransport || order.details?.reasonForTransport,
                                    challanItems: ch.items
                                  };
                                  await generateDispatchPDF(replayOrder, false, 'Challan');
                                }}
                                className="flex items-center gap-1 text-[11px] font-semibold text-slate-700 hover:text-indigo-700 bg-white hover:bg-indigo-50 px-2.5 py-1 rounded-md border border-slate-300 transition-colors cursor-pointer"
                              >
                                <Download className="w-3 h-3" />
                                Download PDF
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Installation Details Section (Installation Tab only) */}
            {isInstallationView && (order.status.includes('Installation') || products.some(p => p.requiresInstallation)) && (
              <div className="p-6 border-t border-slate-100 bg-amber-50/40 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-amber-600" />
                    Select Installation Employee
                  </h3>
                  {installerName && (
                    <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200">
                      Selected: {installerName}
                    </span>
                  )}
                </div>

                {/* Clickable Employee Cards */}
                {installers.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {installers.map((installer) => {
                      const isSelected = installerName === installer.name;
                      return (
                        <button
                          key={installer.id || installer.name}
                          type="button"
                          onClick={() => {
                            setInstallerName(installer.name);
                            saveOrder({
                              ...order,
                              details: {
                                ...order.details,
                                installerName: installer.name,
                                installationHelpers,
                                installationDate: installationDate || new Date().toISOString().slice(0, 10),
                              },
                            });
                          }}
                          className={`p-3 rounded-xl border-2 text-left transition-all flex items-center justify-between gap-2.5 cursor-pointer ${
                            isSelected
                              ? 'bg-indigo-50 border-indigo-600 ring-2 ring-indigo-200 shadow-xs'
                              : 'bg-white border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/30'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              className={`w-9 h-9 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                                isSelected ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {installer.name.slice(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-sm text-slate-900 truncate">{installer.name}</p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {installer.mobileNumber || installer.designation || 'Installer'}
                              </p>
                            </div>
                          </div>
                          {isSelected && <CheckCircle2 className="w-5 h-5 text-indigo-600 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Helpers (Optional, comma separated)</label>
                    <input 
                      type="text" 
                      value={installationHelpers}
                      onChange={(e) => setInstallationHelpers(e.target.value)}
                      onBlur={() => {
                        saveOrder({ ...order, details: { ...order.details, installerName, installationHelpers, installationDate } });
                      }}
                      placeholder="e.g. Ramesh, Suresh"
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Installation Date (Optional — defaults to today)</label>
                    <input 
                      type="date" 
                      value={installationDate}
                      onChange={(e) => {
                        setInstallationDate(e.target.value);
                        saveOrder({ ...order, details: { ...order.details, installerName, installationHelpers, installationDate: e.target.value } });
                      }}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none text-sm"
                    />
                  </div>
                </div>
              </div>
            )}
            
            {/* History Stage Banner if Partial items remain or Installation linked */}
            {!isInstallationView && isHistoryStage && (
              <div className="px-6 py-3 border-t border-emerald-200 bg-emerald-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-emerald-900">
                <div className="flex items-center gap-2 font-semibold flex-wrap">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Dispatched &amp; recorded in History</span>
                  {products.some(p => p.requiresInstallation) && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-bold text-[11px]">
                      <Wrench className="w-3 h-3" /> Linked to Installation Tab
                    </span>
                  )}
                </div>
                {products.some(p => getRemainingQty(p) > 0) && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleScheduleRemainingItems}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs transition-colors cursor-pointer self-start sm:self-auto disabled:opacity-50"
                  >
                    <Truck className="w-3.5 h-3.5" />
                    Schedule Remaining Items (Partial Dispatch)
                  </button>
                )}
              </div>
            )}

            <div className="p-6 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              {!isInstallationView && isPendingStage ? (
                <>
                  {(() => {
                    const selectedItems = products.filter(p => p.isDispatched);
                    const selectedUnits = selectedItems.reduce((sum, p) => {
                      const rem = getRemainingQty(p);
                      const maxAvail = rem > 0 ? rem : Math.max(1, p.quantity || 1);
                      const chosen = Number(p.dispatchedQuantity) > 0 ? Number(p.dispatchedQuantity) : maxAvail;
                      return sum + Math.min(maxAvail, chosen);
                    }, 0);
                    const totalRemUnits = products.reduce((sum, p) => sum + (getRemainingQty(p) || p.quantity || 1), 0);
                    const installCount = products.filter(p => p.requiresInstallation).length;
                    const isPartialPick = selectedUnits > 0 && selectedUnits < totalRemUnits;

                    return (
                      <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-800">
                          Selected: {selectedItems.length}/{products.length} items ({selectedUnits} units)
                        </span>
                        {selectedItems.length > 0 && (
                          <span
                            className={`px-2 py-0.5 rounded-full font-bold text-[11px] border ${
                              isPartialPick
                                ? 'bg-purple-50 text-purple-800 border-purple-200'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            }`}
                          >
                            {isPartialPick ? 'Partial Quantity' : 'Full Quantity'}
                          </span>
                        )}
                        {installCount > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-bold text-[11px]">
                            <Wrench className="w-3 h-3" /> {installCount} Install
                          </span>
                        )}
                      </div>
                    );
                  })()}
                  <div className="flex items-center gap-3 ml-auto">
                    <button
                      onClick={onBack}
                      className="px-5 py-2.5 text-sm font-semibold text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleSave}
                      disabled={isSaving}
                      className="flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors shadow-sm cursor-pointer"
                    >
                      <Truck className="w-4 h-4" />
                      {isSaving ? 'Scheduling...' : 'Schedule Order'}
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex flex-wrap justify-end gap-3 w-full">
                  <button 
                    onClick={onBack}
                    className="px-5 py-2.5 text-sm font-semibold text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    Back
                  </button>
                  
                  {!isInstallationView && order.status === 'Dispatched' && (
                    <button 
                      onClick={() => setShowQcUpload(true)}
                      disabled={isSaving}
                      className="flex items-center px-4 py-2 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <Wrench className="w-4 h-4 mr-2" />
                      {isSaving ? 'Processing...' : 'Send to Installation'}
                    </button>
                  )}
                  {isInstallationView && !['Installation In Progress', 'Installation Complete', 'Completed'].includes(order.status) && (
                    <button 
                      onClick={async () => {
                        if (!installerName) {
                          setAlertMessage('Please select an installation employee first.');
                          return;
                        }
                        const effectiveDate = installationDate || new Date().toISOString().slice(0, 10);
                        setIsSaving(true);
                        try {
                          await saveOrder({
                            ...order,
                            status: 'Installation In Progress',
                            details: {
                              ...order.details,
                              installerName,
                              installationHelpers,
                              installationDate: effectiveDate,
                            },
                          });
                          if (onStageChanged) {
                            onStageChanged(
                              'scheduled',
                              `Order #${order.id} assigned to ${installerName} and moved to In Progress!`
                            );
                          } else {
                            setAlertMessage(`Order assigned to ${installerName} and moved to In Progress!`);
                            onBack();
                          }
                        } catch (err) {
                          setAlertMessage('Failed to assign installation employee.');
                        }
                        setIsSaving(false);
                      }}
                      disabled={isSaving || !installerName}
                      className={`flex items-center px-5 py-2.5 text-sm font-bold rounded-lg transition-colors cursor-pointer ${
                        installerName
                          ? 'text-white bg-indigo-600 hover:bg-indigo-700 shadow-sm'
                          : 'text-slate-500 bg-slate-200 cursor-not-allowed'
                      }`}
                    >
                      <Check className="w-4 h-4 mr-2" />
                      {isSaving
                        ? 'Assigning...'
                        : installerName
                        ? `Move to ${installerName} (In Progress)`
                        : 'Select Employee First'}
                    </button>
                  )}
                  {isInstallationView && order.status === 'Installation In Progress' && (
                    <button 
                      onClick={() => {
                        const text = `Installation Details for Order ${order.id || order.docId}\nCustomer: ${order.customer}\nInstaller: ${order.details?.installerName || 'Not assigned'}\nHelpers: ${order.details?.installationHelpers || 'None'}\nDate: ${order.details?.installationDate || 'Not scheduled'}`;
                        window.open(`https://web.whatsapp.com/send?text=${encodeURIComponent(text)}`, '_blank');
                      }}
                      className="flex items-center px-4 py-2 text-sm font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors cursor-pointer"
                    >
                      <Send className="w-4 h-4 mr-2" />
                      Send to Installer
                    </button>
                  )}
                  {isInstallationView && (
                    <button 
                      onClick={async () => {
                        setIsSaving(true);
                        try {
                          const installersList = await getInstallers();
                          const installerDetails = installersList.find(i => i.name === (installerName || order.details?.installerName)) || null;
                          const currentOrderWithProducts = {
                            ...order,
                            details: {
                              ...order.details,
                              products: products,
                              installerName: installerName || order.details?.installerName,
                              installationHelpers: installationHelpers || order.details?.installationHelpers,
                              installationDate: installationDate || order.details?.installationDate
                            }
                          };
                          await generateSatisfactionFormPDF(currentOrderWithProducts, installerDetails);
                          setAlertMessage('Customer Satisfaction Form downloaded!');
                        } catch (error) {
                          console.error('Error generating satisfaction form:', error);
                          setAlertMessage('Failed to generate form.');
                        }
                        setIsSaving(false);
                      }}
                      disabled={isSaving}
                      className="flex items-center px-4 py-2 text-sm font-semibold text-purple-700 bg-purple-50 border border-purple-200 rounded-lg hover:bg-purple-100 transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      <ClipboardList className="w-4 h-4 mr-2" />
                      Customer Satisfaction Form
                    </button>
                  )}
                  {isInstallationView && order.status === 'Installation In Progress' && (
                    <button 
                      onClick={async () => {
                        setIsSaving(true);
                        try {
                          await saveOrder({
                            ...order,
                            status: 'Installation Complete',
                            details: {
                              ...order.details,
                              installerName: installerName || order.details?.installerName,
                              installationHelpers: installationHelpers || order.details?.installationHelpers,
                              installationDate: installationDate || order.details?.installationDate || new Date().toISOString().slice(0, 10),
                            },
                          });
                          if (onStageChanged) {
                            onStageChanged(
                              'history',
                              `Order #${order.id} installation confirmed & submitted to History!`
                            );
                          } else {
                            setAlertMessage('Order installation confirmed & submitted to History!');
                            onBack();
                          }
                        } catch (err) {
                          setAlertMessage('Failed to confirm installation.');
                        }
                        setIsSaving(false);
                      }}
                      disabled={isSaving}
                      className="flex items-center px-5 py-2.5 text-sm font-extrabold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50 transition-colors shadow-md ring-2 ring-emerald-300 cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4 mr-2" />
                      {isSaving ? 'Confirming...' : 'Confirm Installation Done'}
                    </button>
                  )}

                  {!isInstallationView && (
                    <button 
                      onClick={handleEmployeeReminder}
                      className="flex items-center px-4 py-2 text-sm font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 transition-colors cursor-pointer"
                    >
                      Payment Reminder (Employee)
                    </button>
                  )}
                  {!isInstallationView && (
                    <button 
                      onClick={() => {
                      generatePaymentReminderPDF({ ...order, details: { ...order.details, products, bankDetails, logisticCharges, firstDispatchAmount, secondDispatchAmount, placeOfSupply, reasonForTransport } }, paymentRecord);
                      const custPhone = order.details?.mobileNumber;
                      if (custPhone) {
                        setTimeout(() => {
                          
                      const parseVal = (str: any) => {
      if (!str) return 0;
      const strVal = str.toString();
      const matchOrder = (order.amount || "").toString().match(/\d[\d,]*(\.\d+)?/);
      const orderAmt = matchOrder ? parseFloat(matchOrder[0].replace(/,/g, "")) : 0;
      const baseTotal = paymentRecord && paymentRecord.grandTotal ? (strVal.match(/\d[\d,]*(\.\d+)?/) ? parseFloat(strVal.match(/\d[\d,]*(\.\d+)?/)[0].replace(/,/g, "")) : orderAmt) : orderAmt;
      
      const pctMatch = strVal.match(/(\d[\d,]*(\.\d+)?)\s*%/);
      if (pctMatch && baseTotal > 0) {
        const pct = parseFloat(pctMatch[1].replace(/,/g, ""));
        return (pct / 100) * baseTotal;
      }
      const matchAmt = strVal.match(/\d[\d,]*(\.\d+)?/);
      return matchAmt ? parseFloat(matchAmt[0].replace(/,/g, "")) || 0 : 0;
    };

    const matchOrder = (order.amount || "").toString().match(/\d[\d,]*(\.\d+)?/);
    const orderAmt = matchOrder ? parseFloat(matchOrder[0].replace(/,/g, "")) : 0;
    const grandTotal = paymentRecord ? (parseVal(paymentRecord.grandTotal) || orderAmt) : orderAmt;

    const parsePhaseVal = (str: any) => {
      if (!str) return 0;
      const strVal = str.toString();
      const pctMatch = strVal.match(/(\d[\d,]*(\.\d+)?)\s*%/);
      if (pctMatch && grandTotal > 0) {
        const pct = parseFloat(pctMatch[1].replace(/,/g, ""));
        return (pct / 100) * grandTotal;
      }
      const matchAmt = strVal.match(/\d[\d,]*(\.\d+)?/);
      return matchAmt ? parseFloat(matchAmt[0].replace(/,/g, "")) || 0 : 0;
    };

    const alreadyReceived = paymentRecord?.phases
      ?.filter(p => p.status === 'Received')
      .reduce((sum, p) => sum + parsePhaseVal(p.amount), 0) || 0;
                      const receivedText = alreadyReceived > 0 ? ` (Payment Already Received: ₹${alreadyReceived.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})` : '';
                      const text = `Hello ${order.customer}, please find your Payment Reminder attached. Order ID: ${order.id || order.docId}${receivedText}`;

                          window.open(`https://web.whatsapp.com/send?phone=${custPhone.replace(/[^0-9]/g, '')}&text=${encodeURIComponent(text)}`, '_blank');
                        }, 1000);
                      }
                    }}
                    className="flex items-center px-4 py-2 text-sm font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors cursor-pointer"
                  >
                    <FileText className="w-4 h-4 mr-2" />
                    Payment Reminder (PDF)
                  </button>
                  )}
                  {!isInstallationView && isScheduledStage && (!hasChallanForCurrentBatch || activeUnscheduledProducts.length > 0) && (
                    <button 
                      onClick={handleChallanClick}
                      className={`flex items-center px-4 py-2 text-sm font-bold rounded-lg transition-colors cursor-pointer ${
                        order.details?.challanApprovalStatus === 'Approved'
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'
                          : order.details?.challanApprovalStatus === 'Pending'
                          ? 'bg-amber-600 hover:bg-amber-700 text-white'
                          : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm'
                      }`}
                    >
                      <Download className="w-4 h-4 mr-2" />
                      {order.details?.challanApprovalStatus === 'Approved'
                        ? 'Download Challan (Approved)'
                        : order.details?.challanApprovalStatus === 'Pending'
                        ? (isSuperAdmin ? 'Review Challan' : 'Challan (Pending Approval)')
                        : hasChallanForCurrentBatch
                        ? `Create Next Challan (${activeUnscheduledProducts.length} remaining)`
                        : 'Download Challan'}
                    </button>
                  )}

                  {/* Also allow direct Create Next Challan from History when partial items remain */}
                  {!isInstallationView && isHistoryStage && activeUnscheduledProducts.length > 0 && (
                    <button
                      onClick={handleChallanClick}
                      className="flex items-center px-4 py-2 text-sm font-bold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition-colors cursor-pointer"
                    >
                      <Download className="w-4 h-4 mr-2" />
                      Create Next Challan ({activeUnscheduledProducts.length} remaining)
                    </button>
                  )}

                  {/* Confirm Dispatch Button — Unlocks right after Challan is downloaded in Scheduled stage */}
                  {!isInstallationView && isScheduledStage && (
                    <button
                      onClick={handleConfirmDispatchedClick}
                      disabled={isSaving || !hasChallanForCurrentBatch}
                      title={
                        hasChallanForCurrentBatch
                          ? 'Confirm Dispatch and move to History (and Installation if required)'
                          : 'Please download the Challan first to enable Confirm Dispatch'
                      }
                      className={`flex items-center px-5 py-2.5 text-sm font-extrabold rounded-lg transition-all ${
                        hasChallanForCurrentBatch
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-md ring-2 ring-emerald-300 cursor-pointer'
                          : 'bg-slate-200 text-slate-500 border border-slate-300 cursor-not-allowed'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4 mr-2" />
                      {isSaving
                        ? 'Confirming...'
                        : hasChallanForCurrentBatch
                        ? 'Confirm Dispatch'
                        : 'Confirm Dispatch (Download Challan first)'}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {showQuotation && quotationFile && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
            <motion.div 
              initial={{ opacity: 0 }} 
              animate={{ opacity: 1 }} 
              exit={{ opacity: 0 }} 
              onClick={() => setShowQuotation(false)}
              className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }} 
              animate={{ opacity: 1, scale: 1, y: 0 }} 
              exit={{ opacity: 0, scale: 0.95, y: 20 }} 
              className="relative bg-white rounded-2xl shadow-xl w-full max-w-4xl h-[85vh] overflow-hidden flex flex-col"
            >
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-600">
                    <FileText className="w-5 h-5" />
                  </div>
                  <h3 className="font-bold text-slate-800 text-lg">Quotation Document</h3>
                </div>
                <button 
                  onClick={() => setShowQuotation(false)}
                  className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition-colors z-50 relative"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              
              <div className="flex-1 overflow-auto bg-slate-100 p-4">
                {quotationFile.startsWith('data:image') ? (
                  <img src={quotationFile} alt="Quotation" className="max-w-full h-auto mx-auto rounded-lg shadow-sm border border-slate-200" />
                ) : quotationFile.startsWith('data:application/pdf') ? (
                  
                  
                  <div className="flex flex-col h-full w-full">
                    
                    {pdfBlobUrl && (
                      <div className="flex justify-end mb-3 shrink-0">
                        <a 
                          href={pdfBlobUrl} 
                          download={`Quotation-${order?.id || 'Document'}.pdf`}
                          className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors border border-indigo-200"
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                          Download PDF
                        </a>
                      </div>
                    )}
                    <div className="flex-1 bg-white rounded-lg shadow-sm border border-slate-200 overflow-y-auto relative flex justify-center p-4">
                      {pdfBlobUrl ? (
                        <Document file={pdfBlobUrl} onLoadSuccess={onDocumentLoadSuccess} loading={<div className="text-slate-500 py-10">Rendering PDF...</div>}>
                          {Array.from(new Array(numPages), (el, index) => (
                            <div key={`page_${index + 1}`} className="mb-4 shadow-md border border-slate-200 bg-white">
                              <Page pageNumber={index + 1} renderTextLayer={false} renderAnnotationLayer={false} width={800} />
                            </div>
                          ))}
                        </Document>
                      ) : (
                        <div className="flex justify-center items-center h-full text-slate-500">Loading PDF...</div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center h-full text-slate-500">
                    <FileText className="w-12 h-12 mb-2 text-slate-300" />
                    <p>Document format not supported for preview</p>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {dispatchPromptProduct && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-xl shadow-xl w-full max-w-sm overflow-hidden"
            >
              {(() => {
                const sched = Number(dispatchPromptProduct.scheduledQuantity) || 0;
                const remainingAllowed = Math.max(1, dispatchPromptProduct.quantity - sched);

                return (
                  <div className="p-5">
                    <h3 className="text-lg font-bold text-slate-800 mb-2">Dispatch Quantity</h3>
                    <p className="text-sm text-slate-500 mb-1">
                      How many units of <span className="font-semibold text-slate-700">{dispatchPromptProduct.name || 'this product'}</span> are you dispatching in this Challan?
                    </p>
                    <p className="text-xs text-slate-400 mb-4">
                      Total Ordered: {dispatchPromptProduct.quantity} {sched > 0 ? `• Already Scheduled: ${sched} units` : ''} • Remaining: <strong className="text-emerald-700">{remainingAllowed} units</strong>
                    </p>
                    
                    <div className="space-y-3">
                      <button
                        onClick={() => confirmDispatchQty(remainingAllowed)}
                        className="w-full flex items-center justify-between px-4 py-3 border-2 border-slate-200 rounded-lg hover:border-indigo-500 hover:bg-indigo-50 transition-colors"
                      >
                        <span className="font-semibold text-slate-700">All Remaining Quantity</span>
                        <span className="bg-slate-100 text-slate-700 px-2 py-1 rounded text-sm font-bold">{remainingAllowed} units</span>
                      </button>

                      {remainingAllowed > 1 && (
                        <button
                          onClick={() => confirmDispatchQty(Math.floor(remainingAllowed / 2))}
                          className="w-full flex items-center justify-between px-4 py-3 border-2 border-amber-200 bg-amber-50/60 rounded-lg hover:border-amber-500 hover:bg-amber-100/70 transition-colors"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-amber-900">Half Remaining (50%)</span>
                            <span className="text-[10px] font-bold bg-amber-200/90 text-amber-950 px-1.5 py-0.5 rounded">Partial Dispatch</span>
                          </div>
                          <span className="bg-white text-amber-900 border border-amber-300 px-2 py-1 rounded text-sm font-bold shadow-2xs">
                            {Math.floor(remainingAllowed / 2)} units
                          </span>
                        </button>
                      )}
                      
                      <div className="pt-2">
                        <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
                          Custom Quantity (Max {remainingAllowed})
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="number"
                            min="1"
                            max={remainingAllowed}
                            value={dispatchQty}
                            onChange={(e) => setDispatchQty(Math.min(remainingAllowed, Math.max(1, parseInt(e.target.value) || 1)))}
                            className="flex-1 px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
                          />
                          <button
                            onClick={() => confirmDispatchQty(dispatchQty)}
                            className="px-4 py-2 bg-indigo-600 text-white font-medium rounded-lg hover:bg-indigo-700 transition-colors"
                          >
                            Confirm
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}
              <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex justify-end">
                <button
                  onClick={() => setDispatchPromptProduct(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-800 transition-colors"
                >
                  Cancel
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>


      <AnimatePresence>
        {showDispatchForm && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden"
            >
              <div className="flex items-center justify-between p-5 border-b border-slate-100 bg-slate-50">
                <div>
                  <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                    <Truck className="w-5 h-5 text-indigo-600" />
                    Dispatch & Driver Details
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Update driver, vehicle, and transport details (printed on Challan)
                  </p>
                </div>
                <button 
                  onClick={() => setShowDispatchForm(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-200 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              
              <div className="p-5 space-y-4 text-left">
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1 flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-slate-400" />
                    Delivery Address
                  </label>
                  <textarea
                    value={dispatchAddress}
                    onChange={(e) => setDispatchAddress(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none resize-none h-24 text-sm"
                    placeholder="Enter delivery address..."
                  ></textarea>
                </div>
                
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1 flex items-center gap-2">
                    <Truck className="w-4 h-4 text-slate-400" />
                    Vehicle Number
                  </label>
                  <input
                    type="text"
                    value={vehicleNumber}
                    onChange={(e) => setVehicleNumber(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none uppercase text-sm"
                    placeholder="e.g. MH 04 AB 1234"
                  />
                </div>
                
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1 flex items-center gap-2">
                    <User className="w-4 h-4 text-slate-400" />
                    Driver Name
                  </label>
                  <input
                    type="text"
                    value={driverName}
                    onChange={(e) => setDriverName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                    placeholder="Enter driver's name..."
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1 flex items-center gap-2">
                    <Phone className="w-4 h-4 text-slate-400" />
                    Driver Mobile
                  </label>
                  <input
                    type="tel"
                    value={driverMobile}
                    onChange={(e) => setDriverMobile(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                    placeholder="Enter mobile number..."
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1 flex items-center gap-2">
                    <svg className="w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    Logistic Charges
                  </label>
                  <input
                    type="text"
                    value={logisticCharges}
                    onChange={(e) => setLogisticCharges(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                    placeholder="e.g. Rs. 1,500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1 flex items-center gap-2">First Dispatch Amount (if any)</label>
                  <input type="text" value={firstDispatchAmount} onChange={(e) => setFirstDispatchAmount(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none text-sm" placeholder="e.g. 5000" />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1 flex items-center gap-2">Second Dispatch Amount (if any)</label>
                  <input type="text" value={secondDispatchAmount} onChange={(e) => setSecondDispatchAmount(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none text-sm" placeholder="e.g. 3000" />
                </div>                
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1 flex items-center gap-2">
                    <FileText className="w-4 h-4 text-slate-400" />
                    Reason for Transport
                  </label>
                  <select
                    value={reasonForTransport}
                    onChange={(e) => setReasonForTransport(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                  >
                    <option value="Delivery">Delivery</option>
                    <option value="Sale">Sale</option>
                    <option value="Sale on Approval">Sale on Approval</option>
                    <option value="Job Work">Job Work</option>
                    <option value="Return">Return</option>
                    <option value="Others">Others</option>
                  </select>
                </div>
              </div>
              
              <div className="px-5 py-4 border-t border-slate-100 bg-slate-50 flex justify-end gap-3">
                <button
                  onClick={() => setShowDispatchForm(false)}
                  className="px-4 py-2 text-sm font-semibold text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
                  disabled={isSaving}
                >
                  Cancel
                </button>
                <button
                  onClick={confirmFinalDispatch}
                  disabled={isSaving}
                  className="px-5 py-2 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors disabled:opacity-50 flex items-center gap-2"
                >
                  {isSaving ? (
                    'Saving...'
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      {order.status === 'Scheduled Dispatched' || order.status === 'Dispatched' || order.status === 'Out for Delivery' || order.status === 'Delivered' || order.status === 'Completed'
                        ? 'Save Driver Details'
                        : 'Schedule & Save Dispatch'}
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    
      <AnimatePresence>
        {alertMessage && (
          <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-xl shadow-xl w-full max-w-sm overflow-hidden"
            >
              <div className="p-6 text-center">
                <div className="w-12 h-12 rounded-full bg-amber-100 flex items-center justify-center text-amber-600 mx-auto mb-4">
                  <FileText className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-bold text-slate-800 mb-2">Notice</h3>
                <p className="text-sm text-slate-600 mb-4">{alertMessage}</p>
                {lastDownloadedChallan && (
                  <div className="mb-5 p-3.5 bg-indigo-50/80 border border-indigo-200 rounded-xl text-left">
                    <p className="text-xs font-bold text-indigo-900 mb-1 flex items-center gap-1.5">
                      <Download className="w-3.5 h-3.5 text-indigo-600" />
                      Delivery Challan File
                    </p>
                    <p className="text-[11px] text-slate-600 mb-2.5">
                      If the download didn't trigger automatically in your browser:
                    </p>
                    <a
                      href={lastDownloadedChallan.url}
                      download={lastDownloadedChallan.fileName}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center w-full px-3 py-2 bg-indigo-600 text-white rounded-lg text-xs font-bold hover:bg-indigo-700 transition-colors gap-1.5 shadow-sm"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download {lastDownloadedChallan.fileName}
                    </a>
                  </div>
                )}
                <button 
                  onClick={() => setAlertMessage(null)}
                  className="w-full py-2.5 bg-slate-800 text-white font-medium rounded-lg hover:bg-slate-900 transition-colors"
                >
                  Okay
                </button>
              </div>
            </motion.div>
          </div>
        )}
        {showPendingReasonPrompt && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-xl shadow-xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center text-amber-600">
                    <ShieldAlert className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-800 text-base sm:text-lg">
                      Super Admin Approval Required
                    </h3>
                    <p className="text-xs text-slate-500">
                      {isPartialDispatch && getRemainingPayment() > 0.01 
                        ? 'Partial Item Dispatch & Pending Payment'
                        : isPartialDispatch 
                        ? 'Partial Item Dispatch (Unchecked Items)' 
                        : 'Pending Payment Balance'}
                    </p>
                  </div>
                </div>
                <button 
                  onClick={() => setShowPendingReasonPrompt(false)}
                  className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 overflow-y-auto space-y-4">
                <p className="text-sm text-slate-600">
                  {order.details?.challanApprovalStatus === 'Rejected' 
                    ? "Your previous Challan request was rejected by the Super Admin. Please provide a revised reason to resubmit for approval."
                    : isPartialDispatch 
                    ? "In this order, one or more items are unchecked (or partial quantities selected). Creating a Challan with partial items requires Super Admin approval."
                    : "The remaining payment for this order is not zero. You must provide a reason for creating a Challan, which will be sent to the Super Admin."}
                </p>

                {/* Partial Dispatch Item Breakdown */}
                {isPartialDispatch && (
                  <div className="space-y-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                    <div>
                      <span className="text-xs font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5 mb-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                        Selected for Challan ({dispatchedItemsList.length})
                      </span>
                      <div className="space-y-1">
                        {dispatchedItemsList.map((p, idx) => (
                          <div key={idx} className="flex justify-between items-center text-xs bg-white px-2.5 py-1.5 rounded border border-emerald-100 text-slate-700">
                            <span className="font-medium truncate max-w-[240px]">{p.name}</span>
                            <span className="font-bold text-emerald-700">{p.dispatchedQuantity || p.quantity} qty</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {heldBackItemsList.length > 0 && (
                      <div>
                        <span className="text-xs font-bold uppercase tracking-wider text-rose-800 flex items-center gap-1.5 mb-1.5">
                          <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                          Held Back / Unchecked ({heldBackItemsList.length})
                        </span>
                        <div className="space-y-1">
                          {heldBackItemsList.map((p, idx) => (
                            <div key={idx} className="flex justify-between items-center text-xs bg-white px-2.5 py-1.5 rounded border border-rose-100 text-slate-700">
                              <span className="font-medium truncate max-w-[240px] text-rose-950">{p.name}</span>
                              <span className="font-bold text-rose-700">
                                {!p.isDispatched ? p.quantity : (p.quantity - (p.dispatchedQuantity || 0))} qty
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {getRemainingPayment() > 0.01 && (
                  <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 flex items-center justify-between text-xs text-amber-900">
                    <span className="font-medium">Remaining Order Payment:</span>
                    <span className="font-bold text-sm">₹{getRemainingPayment().toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                )}

                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-1.5">
                    Reason for Super Admin <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    value={pendingReason}
                    onChange={(e) => setPendingReason(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm"
                    rows={3}
                    placeholder="Provide detailed reason for unchecking item(s) / partial dispatch..."
                  />
                </div>
              </div>

              <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex justify-end gap-3">
                <button
                  onClick={() => setShowPendingReasonPrompt(false)}
                  className="px-5 py-2 text-sm font-semibold text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={async () => {
                    if (!pendingReason.trim()) {
                      setAlertMessage('Please enter a reason for the Super Admin.');
                      return;
                    }
                    setIsSaving(true);
                    try {
                      const dispatchedFormatted = dispatchedItemsList.map(p => ({
                        name: p.name,
                        quantity: (p.dispatchedQuantity !== undefined && p.dispatchedQuantity !== null && p.dispatchedQuantity > 0) ? p.dispatchedQuantity : p.quantity,
                        size: p.size || ''
                      }));
                      const heldBackFormatted = heldBackItemsList.map(p => ({
                        name: p.name,
                        quantity: !p.isDispatched ? p.quantity : (p.quantity - (p.dispatchedQuantity || 0)),
                        size: p.size || ''
                      }));
                      const remaining = getRemainingPayment();
                      const isPartial = heldBackFormatted.length > 0;

                      const updatedOrder = {
                        ...order,
                        details: {
                          ...order.details,
                          challanApprovalStatus: 'Pending',
                          challanPendingReason: pendingReason,
                          challanApprovalType: isPartial && remaining > 0.01 ? 'partial_and_payment' : (isPartial ? 'partial_dispatch' : 'pending_payment'),
                          challanPartialSummary: {
                            dispatchedItems: dispatchedFormatted,
                            heldBackItems: heldBackFormatted
                          },
                          products: products // persist item checkboxes
                        }
                      };
                      await saveOrder(updatedOrder);
                      
                      const approvalLink = window.location.origin + '?approveChallan=' + (order.id || order.docId);
                      let text = `*Challan Super Admin Approval Request*\n\n`;
                      text += `Order ID: ${order.id || order.docId}\n`;
                      text += `Customer: ${order.customer}\n`;
                      if (isPartial) {
                        text += `\n*PARTIAL DISPATCH (Items Unchecked):*\n`;
                        text += `• To Dispatch (${dispatchedFormatted.length}):\n` + dispatchedFormatted.map(i => `   - ${i.name} (${i.quantity} units)`).join('\n') + `\n`;
                        text += `• Held Back (${heldBackFormatted.length}):\n` + heldBackFormatted.map(i => `   - ${i.name} (${i.quantity} units)`).join('\n') + `\n`;
                      }
                      if (remaining > 0.01) {
                        text += `\n*Remaining Payment:* Rs. ${remaining.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
                      }
                      text += `\n*Reason for Request:*\n${pendingReason}\n\n*Click here to Review & Approve/Reject:*\n${approvalLink}`;
                      
                      const adminPhone = "919314871718";
                      window.open(`https://web.whatsapp.com/send?phone=${adminPhone}&text=${encodeURIComponent(text)}`, '_blank');
                      
                      setShowPendingReasonPrompt(false);
                      setPendingReason("");
                      setAlertMessage("Challan approval request sent to Super Admin via WhatsApp and system notifications. You will be able to generate the Challan once approved.");
                    } catch (e) {
                      setAlertMessage("Failed to send approval request.");
                    } finally {
                      setIsSaving(false);
                    }
                  }}
                  className="px-5 py-2 text-sm font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 transition-colors shadow-sm"
                >
                  Send for Super Admin Approval
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showFarePrompt && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-xl shadow-xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/70">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                    <Truck className="w-5 h-5" />
                  </div>
                  <div className="text-left">
                    <h3 className="font-bold text-slate-800 text-base sm:text-lg">
                      Generate Delivery Challan
                    </h3>
                    <p className="text-xs text-slate-500">
                      Review or edit driver details mentioned in this Challan
                    </p>
                  </div>
                </div>
                <button 
                  onClick={() => setShowFarePrompt(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 overflow-y-auto space-y-4 text-left">
                {/* Driver Details for Challan */}
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                      <Truck className="w-4 h-4 text-indigo-600" />
                      Driver & Vehicle Details (Printed on Challan)
                    </span>
                    <span className="text-[11px] text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100 font-medium">
                      Editable
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-slate-400" />
                        Driver Name
                      </label>
                      <input
                        type="text"
                        value={driverName}
                        onChange={(e) => setDriverName(e.target.value)}
                        placeholder="e.g. Ramesh Kumar"
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-slate-400" />
                        Driver Mobile
                      </label>
                      <input
                        type="tel"
                        value={driverMobile}
                        onChange={(e) => setDriverMobile(e.target.value)}
                        placeholder="e.g. 9876543210"
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                        <Truck className="w-3.5 h-3.5 text-slate-400" />
                        Vehicle Number
                      </label>
                      <input
                        type="text"
                        value={vehicleNumber}
                        onChange={(e) => setVehicleNumber(e.target.value)}
                        placeholder="e.g. RJ 14 AB 1234"
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none uppercase text-sm font-medium"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-slate-400" />
                        Reason for Transport
                      </label>
                      <select
                        value={reasonForTransport}
                        onChange={(e) => setReasonForTransport(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                      >
                        <option value="Delivery">Delivery</option>
                        <option value="Sale">Sale</option>
                        <option value="Sale on Approval">Sale on Approval</option>
                        <option value="Job Work">Job Work</option>
                        <option value="Return">Return</option>
                        <option value="Others">Others</option>
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        Delivery / Consignee Address
                      </label>
                      <textarea
                        value={dispatchAddress}
                        onChange={(e) => setDispatchAddress(e.target.value)}
                        placeholder="Enter delivery address..."
                        rows={2}
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none text-sm resize-none"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1.5">
                        Logistic Charges (optional)
                      </label>
                      <input
                        type="text"
                        value={logisticCharges}
                        onChange={(e) => setLogisticCharges(e.target.value)}
                        placeholder="e.g. Rs. 1,500"
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none text-sm"
                      />
                    </div>
                  </div>
                </div>

                {/* Fare Inclusion Option */}
                <div>
                  <h4 className="text-sm font-semibold text-slate-800 mb-1">Challan Fare & Value Option</h4>
                  <p className="text-xs text-slate-500 mb-3">
                    Choose whether item rates and total fare should be visible or hidden on the printed Challan:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div 
                      onClick={() => setIncludeFareInChallan(true)} 
                      className={`cursor-pointer flex flex-col items-start p-3.5 rounded-xl border-2 transition-all text-left ${
                        includeFareInChallan 
                          ? 'bg-indigo-50/90 border-indigo-600 shadow-sm ring-2 ring-indigo-500/20' 
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="text-xs font-bold text-slate-800 flex items-center gap-2">
                          {includeFareInChallan ? (
                            <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />
                          ) : (
                            <div className="w-4 h-4 rounded-full border border-slate-300 shrink-0" />
                          )}
                          Include Pricing & Fare
                        </span>
                        <span className="text-[10px] bg-indigo-100 text-indigo-700 font-semibold px-2 py-0.5 rounded">
                          Standard
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-500 mt-1.5 pl-6 leading-relaxed">
                        Includes item pricing, transport charges & total order fare on Challan
                      </span>
                    </div>

                    <div 
                      onClick={() => setIncludeFareInChallan(false)} 
                      className={`cursor-pointer flex flex-col items-start p-3.5 rounded-xl border-2 transition-all text-left ${
                        !includeFareInChallan 
                          ? 'bg-indigo-50/90 border-indigo-600 shadow-sm ring-2 ring-indigo-500/20' 
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="text-xs font-bold text-slate-800 flex items-center gap-2">
                          {!includeFareInChallan ? (
                            <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />
                          ) : (
                            <div className="w-4 h-4 rounded-full border border-slate-300 shrink-0" />
                          )}
                          Hide Pricing (Quantities Only)
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-500 mt-1.5 pl-6 leading-relaxed">
                        Only products and quantities printed, prices & fare hidden
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50 flex flex-col sm:flex-row items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={isSaving || isGeneratingChallan}
                  onClick={async () => {
                    await handleSaveDriverDetailsOnly(false);
                  }}
                  className="text-xs font-semibold text-slate-600 hover:text-indigo-600 underline flex items-center gap-1.5 self-start sm:self-auto"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Driver Details Only
                </button>
                <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
                  <button 
                    type="button"
                    onClick={() => setShowFarePrompt(false)} 
                    disabled={isGeneratingChallan}
                    className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-800 transition-colors"
                  >
                    Cancel
                  </button>
                  <button 
                    type="button"
                    disabled={isGeneratingChallan}
                    onClick={() => generateNoticePDF(includeFareInChallan)} 
                    className="flex-1 sm:flex-initial px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white font-bold text-sm rounded-xl shadow hover:shadow-md transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {isGeneratingChallan ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Generating PDF...
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4" />
                        Download Delivery Challan (PDF)
                      </>
                    )}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    
      <AnimatePresence>
        {showEmployeePrompt && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-xl shadow-xl w-full max-w-sm overflow-hidden"
            >
              <div className="p-5">
                <h3 className="text-lg font-bold text-slate-800 mb-2">Send Payment Reminder To:</h3>
                <p className="text-sm text-slate-500 mb-4">Select the employee to send the WhatsApp reminder.</p>
                <div className="flex flex-col gap-3">
                  <button onClick={() => sendEmployeeReminder('919509256462')} className="w-full py-2.5 bg-[#25D366] text-white font-medium rounded-lg hover:bg-[#128C7E] transition-colors">Abhilasha</button>
                  <button onClick={() => sendEmployeeReminder('916376165128')} className="w-full py-2.5 bg-[#25D366] text-white font-medium rounded-lg hover:bg-[#128C7E] transition-colors">Kushboo</button>
                  <button onClick={() => sendEmployeeReminder('919509282388')} className="w-full py-2.5 bg-[#25D366] text-white font-medium rounded-lg hover:bg-[#128C7E] transition-colors">Anshuman</button>
                  <button onClick={() => sendEmployeeReminder('')} className="w-full py-2.5 bg-white border border-slate-300 text-slate-700 font-medium rounded-lg hover:bg-slate-50">Just Copy to Clipboard</button>
                </div>
              </div>
              <div className="px-5 py-3 border-t border-slate-100 bg-slate-50 flex justify-end">
                <button onClick={() => setShowEmployeePrompt(false)} className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-800 transition-colors">Cancel</button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {showOCUpload && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 sm:p-6 bg-slate-900/50 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md bg-white rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-indigo-100 text-indigo-600 rounded-lg">
                    <CheckSquare className="w-5 h-5" />
                  </div>
                  <h2 className="text-xl font-bold text-slate-800">Confirm Dispatch</h2>
                </div>
                <button 
                  onClick={() => setShowOCUpload(false)}
                  className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-200 rounded-full transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 text-xs text-emerald-950 space-y-1.5">
                  <p className="font-bold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    Order #{order.id} will move to:
                  </p>
                  <ul className="list-disc pl-6 space-y-0.5 font-medium">
                    <li><strong>Dispatch History</strong> section</li>
                    {products.some(p => p.requiresInstallation) && (
                      <li className="text-amber-900 font-bold">
                        <strong>Installation Tab</strong> (Pending Installation — {products.filter(p => p.requiresInstallation).length} item(s) marked for installation)
                      </li>
                    )}
                  </ul>
                </div>

                <p className="text-xs text-slate-600">Upload signed OC / Challan copy below (optional), or click <strong>Confirm Dispatch</strong> directly.</p>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">OC / Signed Challan Document (Optional)</label>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    onChange={(e) => setOcDocument(e.target.files?.[0] || null)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="p-5 border-t border-slate-100 bg-slate-50 flex justify-end gap-3">
                <button
                  onClick={() => setShowOCUpload(false)}
                  className="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={markAsDispatched}
                  disabled={isSaving}
                  className="px-5 py-2 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors disabled:opacity-50 flex items-center gap-2 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {isSaving ? 'Confirming...' : 'Confirm Dispatch'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {showQcUpload && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 sm:p-6 bg-slate-900/50 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md bg-white rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="p-6 border-b border-slate-100 flex items-center justify-between bg-slate-50">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-indigo-100 text-indigo-600 rounded-lg">
                    <CheckSquare className="w-5 h-5" />
                  </div>
                  <h2 className="text-xl font-bold text-slate-800">Ready for Installation</h2>
                </div>
                <button 
                  onClick={() => setShowQcUpload(false)}
                  className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-200 rounded-full transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-6 space-y-4">
                <p className="text-sm text-slate-600">Please upload the QC (Quality Control) document (Optional) before sending to Installation.</p>
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-2">QC Document</label>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    onChange={(e) => setQcDocument(e.target.files?.[0] || null)}
                    className="w-full px-4 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
              <div className="p-6 border-t border-slate-100 bg-slate-50 flex justify-end gap-3">
                <button
                  onClick={() => setShowQcUpload(false)}
                  className="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-200 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={markReadyForInstallation}
                  disabled={isSaving}
                  className="px-4 py-2 text-sm font-semibold text-white bg-green-600 hover:bg-green-700 rounded-lg transition-colors disabled:opacity-50 flex items-center gap-2"
                >
                  {isSaving ? 'Saving...' : 'Confirm Installation'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {showResetDispatchConfirm && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
                  <RotateCcw className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Reset Order to Pending Dispatch?</h3>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    This will move <strong>#{order.id}</strong> ({order.customer}) back to <strong>Pending Dispatch</strong> and clear its scheduled/dispatched quantities, delivery challans, and approval flags.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={isResettingDispatch}
                  onClick={() => setShowResetDispatchConfirm(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isResettingDispatch}
                  onClick={async () => {
                    setIsResettingDispatch(true);
                    try {
                      await resetOrderToPendingDispatch(order);
                      const nowIso = new Date().toISOString();
                      if (challanHistory.length > 0) {
                        const newlyArchived = challanHistory.map(ch => ({ ...ch, resetAt: ch.resetAt || nowIso }));
                        const combinedArchived = [...archivedChallans, ...newlyArchived];
                        setArchivedChallans(combinedArchived);
                        if (!firstChallanDateOverride && combinedArchived[0]?.createdAt) {
                          setFirstChallanDateOverride(combinedArchived[0].createdAt);
                        }
                        setChallanHistory([]);
                      }
                      setProducts(prev => prev.map(p => ({
                        ...p,
                        scheduledQuantity: 0,
                        dispatchedQuantity: 0,
                        isDispatched: false
                      })));
                      setScheduledReason('');
                      setChallanDownloadedForBatch(false);
                      setShowResetDispatchConfirm(false);
                      setAlertMessage('Order reset to Pending Dispatch successfully. Past challan history & First Challan Date are preserved.');
                    } catch (err: any) {
                      console.error('Reset failed:', err);
                      setShowResetDispatchConfirm(false);
                      setAlertMessage('Failed to reset order: ' + (err?.message || 'Unknown error'));
                    } finally {
                      setIsResettingDispatch(false);
                    }
                  }}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60 flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{isResettingDispatch ? 'Resetting...' : 'Yes, Reset to Pending'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
