import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  FileText,
  Download,
  Search,
  Building2,
  CheckCircle2,
  Plus,
  Trash2,
  Package,
  Image as ImageIcon,
  FolderKanban,
  Edit3,
  Loader2,
  Sparkles,
} from 'lucide-react';
import React, { useState, useEffect, useMemo } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { addSignatureToPDF, COMPANY_ADDRESS_LINE_1, COMPANY_ADDRESS_LINE_2 } from '../lib/pdfHelper';
import {
  Vendor,
  VendorProduct,
  VendorSpecField,
  addProductToVendor,
  removeProductFromVendor,
} from '../lib/vendors';
import { Project } from '../lib/projects';

export interface POLineItem {
  id: string;
  productId: string;
  title: string;
  specification: string;
  specFields?: VendorSpecField[];
  metric: string;
  unitPrice: number;
  quantity: number;
  imageData?: string;
}

interface CreatePOModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: any[];
  vendors?: Vendor[];
  projects?: Project[];
  selectedProjectId?: string;
  onSelectProject?: (projectId: string) => void;
  onOpenNewProject?: () => void;
  onOpenEditProject?: (project: Project) => void;
  onCreatePO?: (poData: any) => Promise<void> | void;
}

const parseNumericPrice = (val: any): number => {
  if (typeof val === 'number' && !isNaN(val)) return val;
  if (!val) return 0;
  const match = String(val).match(/\d[\d,.]*/);
  return match ? parseFloat(match[0].replace(/,/g, '')) : 0;
};

const compressImageFile = (file: File, maxDim = 400, quality = 0.55): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
};

const formatSpecFields = (fields: VendorSpecField[]): string => {
  return fields
    .map(f => ({ label: f.label.trim(), value: f.value.trim() }))
    .filter(f => f.label && f.value)
    .map(f => `${f.label}: ${f.value}`)
    .join(' | ');
};

export function CreatePOModal({
  isOpen,
  onClose,
  products,
  vendors = [],
  projects = [],
  selectedProjectId = '',
  onSelectProject,
  onOpenNewProject,
  onOpenEditProject,
  onCreatePO,
}: CreatePOModalProps) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSavingProduct, setIsSavingProduct] = useState(false);

  // Local project fallback if parent doesn't control selectedProjectId
  const [localProjectId, setLocalProjectId] = useState(selectedProjectId);
  useEffect(() => {
    setLocalProjectId(selectedProjectId);
  }, [selectedProjectId]);

  const activeProjectId = onSelectProject ? selectedProjectId : localProjectId;
  const activeProject = useMemo(
    () => projects.find(p => p.id === activeProjectId || p.docId === activeProjectId) || null,
    [projects, activeProjectId]
  );

  // Step 1: Vendor selection
  const [vendorSearch, setVendorSearch] = useState('');
  const [selectedVendorId, setSelectedVendorId] = useState('');

  const selectedVendor = useMemo(
    () => vendors.find(v => (v.docId || v.id) === selectedVendorId || v.id === selectedVendorId) || null,
    [vendors, selectedVendorId]
  );

  const filteredVendors = useMemo(() => {
    const q = vendorSearch.trim().toLowerCase();
    const sorted = [...vendors].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    if (!q) return sorted;
    return sorted.filter(v =>
      (v.name || '').toLowerCase().includes(q) ||
      (v.category || '').toLowerCase().includes(q) ||
      (v.phone || '').toLowerCase().includes(q) ||
      (v.gst || '').toLowerCase().includes(q) ||
      (v.email || '').toLowerCase().includes(q)
    );
  }, [vendors, vendorSearch]);

  // Existing products for selected vendor (saved on vendor.products + any matching legacy catalog products)
  const vendorExistingProducts = useMemo(() => {
    if (!selectedVendor) return [] as (VendorProduct & { source: 'vendor' | 'catalog'; rawDocId?: string })[];

    const savedOnVendor: (VendorProduct & { source: 'vendor' | 'catalog'; rawDocId?: string })[] = (
      selectedVendor.products || []
    ).map(p => ({
      ...p,
      source: 'vendor' as const,
    }));

    const seenTitles = new Set(savedOnVendor.map(p => p.title.trim().toLowerCase()));
    const vIds = new Set([selectedVendor.id, selectedVendor.docId].filter(Boolean));
    const vNameLower = (selectedVendor.name || '').trim().toLowerCase();

    const legacyMatches: (VendorProduct & { source: 'vendor' | 'catalog'; rawDocId?: string })[] = [];
    for (const p of products) {
      const matchesVendor =
        (p.vendorId && vIds.has(p.vendorId)) ||
        (p.vendorName && p.vendorName.trim().toLowerCase() === vNameLower);
      if (!matchesVendor) continue;
      const title = (p.name || p.details?.productName || '').trim();
      if (!title || seenTitles.has(title.toLowerCase())) continue;
      seenTitles.add(title.toLowerCase());
      legacyMatches.push({
        id: p.id || p.docId || `cat_${legacyMatches.length}`,
        title,
        specification: p.specification || p.details?.details || '',
        price: parseNumericPrice(p.details?.perUnitPrice || p.price),
        metric: p.details?.measuringMetric || 'Pcs',
        imageData: p.details?.productImageData,
        source: 'catalog',
        rawDocId: p.docId || p.id,
      });
    }

    return [...savedOnVendor, ...legacyMatches];
  }, [selectedVendor, products]);

  // Step 2: Product Mode ('existing' | 'new')
  const [productTab, setProductTab] = useState<'existing' | 'new'>('existing');
  const [existingSearch, setExistingSearch] = useState('');
  const [pickedExistingId, setPickedExistingId] = useState<string>('');
  const [pickedExistingQty, setPickedExistingQty] = useState<string>('1');
  const [pickedExistingPrice, setPickedExistingPrice] = useState<string>('');
  const [confirmRemoveVendorProdId, setConfirmRemoveVendorProdId] = useState<string | null>(null);

  // Add New Product Form State
  const [newTitle, setNewTitle] = useState('');
  const [specFields, setSpecFields] = useState<VendorSpecField[]>([
    { label: 'Material', value: '' },
  ]);
  const [newPrice, setNewPrice] = useState('');
  const [newMetric, setNewMetric] = useState('Pcs');
  const [newQty, setNewQty] = useState('1');
  const [newImageData, setNewImageData] = useState<string | undefined>(undefined);
  const [newImageName, setNewImageName] = useState<string>('');
  const [formNotice, setFormNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  // Step 3: Current PO Items & PO Metadata
  const [poItems, setPoItems] = useState<POLineItem[]>([]);
  const [gstPercent, setGstPercent] = useState<number>(18);
  const [eta, setEta] = useState('');
  const [advancePayment, setAdvancePayment] = useState('');

  // Reset modal cleanly when closed
  useEffect(() => {
    if (!isOpen) {
      setVendorSearch('');
      setSelectedVendorId('');
      setProductTab('existing');
      setExistingSearch('');
      setPickedExistingId('');
      setPickedExistingQty('1');
      setPickedExistingPrice('');
      setNewTitle('');
      setSpecFields([{ label: 'Material', value: '' }]);
      setNewPrice('');
      setNewMetric('Pcs');
      setNewQty('1');
      setNewImageData(undefined);
      setNewImageName('');
      setFormNotice(null);
      setPoItems([]);
      setGstPercent(18);
      setEta('');
      setAdvancePayment('');
      setConfirmRemoveVendorProdId(null);
    }
  }, [isOpen]);

  const handleSelectVendor = (vendor: Vendor) => {
    const vId = vendor.docId || vendor.id;
    setSelectedVendorId(vId);
    setPoItems([]);
    setPickedExistingId('');
    setExistingSearch('');
    setFormNotice(null);

    // Check if this vendor already has saved or legacy products
    const hasSaved = Array.isArray(vendor.products) && vendor.products.length > 0;
    const vNameLower = (vendor.name || '').trim().toLowerCase();
    const hasLegacy = products.some(
      p =>
        p.vendorId === vendor.id ||
        p.vendorId === vendor.docId ||
        (p.vendorName && p.vendorName.trim().toLowerCase() === vNameLower)
    );
    setProductTab(hasSaved || hasLegacy ? 'existing' : 'new');
  };

  const filteredExistingProducts = useMemo(() => {
    const q = existingSearch.trim().toLowerCase();
    if (!q) return vendorExistingProducts;
    return vendorExistingProducts.filter(
      p =>
        p.title.toLowerCase().includes(q) ||
        (p.specification || '').toLowerCase().includes(q)
    );
  }, [vendorExistingProducts, existingSearch]);

  const handlePickExistingProduct = (prod: VendorProduct) => {
    setPickedExistingId(prod.id);
    setPickedExistingQty('1');
    setPickedExistingPrice(prod.price ? String(prod.price) : '');
    setFormNotice(null);
  };

  const handleAddExistingToPO = async () => {
    const prod = vendorExistingProducts.find(p => p.id === pickedExistingId);
    if (!prod) return;

    const qty = Math.max(1, parseInt(pickedExistingQty, 10) || 1);
    const unitPrice = parseNumericPrice(pickedExistingPrice !== '' ? pickedExistingPrice : prod.price);

    let imgData = prod.imageData;
    if (!imgData && prod.source === 'catalog' && prod.rawDocId) {
      try {
        const { getProductFile } = await import('../lib/fileStorage');
        imgData = (await getProductFile(prod.rawDocId)) || undefined;
      } catch {}
    }

    setPoItems(prev => [
      ...prev,
      {
        id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        productId: prod.id,
        title: prod.title,
        specification: prod.specification,
        specFields: prod.specFields,
        metric: prod.metric || 'Pcs',
        unitPrice,
        quantity: qty,
        imageData: imgData,
      },
    ]);
    setPickedExistingId('');
    setPickedExistingQty('1');
    setPickedExistingPrice('');
    setFormNotice({ type: 'success', text: `Added "${prod.title}" to PO.` });
  };

  const handleUpdateSpecField = (idx: number, key: 'label' | 'value', val: string) => {
    setSpecFields(prev => prev.map((row, i) => (i === idx ? { ...row, [key]: val } : row)));
  };

  const handleAddSpecFieldRow = () => {
    setSpecFields(prev => [...prev, { label: '', value: '' }]);
  };

  const handleRemoveSpecFieldRow = (idx: number) => {
    setSpecFields(prev => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 400, 0.55);
      setNewImageData(compressed);
      setNewImageName(file.name);
    } catch (err) {
      console.error('Image upload failed:', err);
      setFormNotice({ type: 'error', text: 'Could not read the selected image. Try a JPG or PNG.' });
    }
    e.target.value = '';
  };

  const validateAndSaveNewProduct = async (): Promise<POLineItem | null> => {
    setFormNotice(null);
    if (!selectedVendor) {
      setFormNotice({ type: 'error', text: 'Please select a vendor first.' });
      return null;
    }
    if (!newTitle.trim()) {
      setFormNotice({ type: 'error', text: 'Product Title is required.' });
      return null;
    }
    const validSpecs = specFields
      .map(f => ({ label: f.label.trim(), value: f.value.trim() }))
      .filter(f => f.label && f.value);
    if (validSpecs.length === 0) {
      setFormNotice({
        type: 'error',
        text: 'Specification is required (fill at least one Field and Value, e.g. Material -> PLBB).',
      });
      return null;
    }
    const numericPrice = parseNumericPrice(newPrice);
    if (numericPrice <= 0) {
      setFormNotice({ type: 'error', text: 'Please enter a valid Unit Price.' });
      return null;
    }
    const qty = Math.max(1, parseInt(newQty, 10) || 1);
    const formattedSpec = formatSpecFields(validSpecs);
    const metricClean = newMetric.trim() || 'Pcs';

    setIsSavingProduct(true);
    try {
      const vendorDocId = selectedVendor.docId || selectedVendor.id;
      const savedProduct = await addProductToVendor(vendorDocId, {
        title: newTitle.trim(),
        specification: formattedSpec,
        specFields: validSpecs,
        price: numericPrice,
        metric: metricClean,
        imageData: newImageData,
      });

      const lineItem: POLineItem = {
        id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        productId: savedProduct.id,
        title: savedProduct.title,
        specification: savedProduct.specification,
        specFields: savedProduct.specFields,
        metric: savedProduct.metric || 'Pcs',
        unitPrice: savedProduct.price,
        quantity: qty,
        imageData: savedProduct.imageData,
      };

      setPoItems(prev => [...prev, lineItem]);
      setNewTitle('');
      setSpecFields([{ label: 'Material', value: '' }]);
      setNewPrice('');
      setNewMetric('Pcs');
      setNewQty('1');
      setNewImageData(undefined);
      setNewImageName('');
      setFormNotice({
        type: 'success',
        text: `"${savedProduct.title}" saved to ${selectedVendor.name} & added to PO! It will auto-appear under Existing next time.`,
      });
      return lineItem;
    } catch (err: any) {
      console.error('Failed to save product to vendor:', err);
      setFormNotice({
        type: 'error',
        text: `Failed to save product to vendor: ${err?.message || 'Unknown error'}`,
      });
      return null;
    } finally {
      setIsSavingProduct(false);
    }
  };

  const handleDeleteVendorProduct = async (productId: string) => {
    if (!selectedVendor) return;
    try {
      await removeProductFromVendor(selectedVendor.docId || selectedVendor.id, productId);
      if (pickedExistingId === productId) setPickedExistingId('');
      setConfirmRemoveVendorProdId(null);
    } catch (err) {
      console.error('Failed to remove vendor product:', err);
    }
  };

  const subtotal = useMemo(
    () => poItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0),
    [poItems]
  );
  const gstAmount = useMemo(() => (subtotal * gstPercent) / 100, [subtotal, gstPercent]);
  const grandTotal = useMemo(() => subtotal + gstAmount, [subtotal, gstAmount]);

  const generateMultiItemPOPDF = async (
    poNumber: string,
    vendor: Vendor,
    items: POLineItem[],
    project: Project | null
  ) => {
    const doc = new jsPDF();
    const setBrownText = () => doc.setTextColor(139, 69, 19);
    const setBlackText = () => doc.setTextColor(0, 0, 0);
    const setGrayText = () => doc.setTextColor(80, 80, 80);

    // Header
    doc.setFillColor(248, 250, 252);
    doc.rect(0, 0, 210, 41, 'F');

    doc.setFont('helvetica', 'bold');
    setBrownText();
    doc.setFontSize(20);
    doc.text('Srk Modular furniture co.', 105, 16, { align: 'center' });

    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'normal');
    setGrayText();
    doc.text(COMPANY_ADDRESS_LINE_1, 105, 22, { align: 'center' });
    doc.text(COMPANY_ADDRESS_LINE_2, 105, 26.5, { align: 'center' });
    doc.text('Mobile: +91-7878590209 | Email: Sales@srkmodular.com | Website: https://srkmodular.com/', 105, 31.5, {
      align: 'center',
    });
    doc.text('GSTIN: 08AAIPM7265R1ZR', 105, 36.5, { align: 'center' });

    doc.setDrawColor(139, 69, 19);
    doc.setLineWidth(0.7);
    doc.line(14, 42, 196, 42);

    doc.setFontSize(15);
    doc.setFont('helvetica', 'bold');
    setBlackText();
    doc.text('PURCHASE ORDER', 105, 51, { align: 'center' });

    // Left: Vendor details
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'normal');
    doc.text('To,', 14, 62);
    doc.setFont('helvetica', 'bold');
    doc.text(vendor.name || 'Vendor', 14, 67.5);

    doc.setFont('helvetica', 'normal');
    let leftY = 73;
    if (vendor.gst) {
      doc.text(`GSTIN: ${vendor.gst}`, 14, leftY);
      leftY += 5;
    }
    if (vendor.phone) {
      doc.text(`Mobile: ${vendor.phone}`, 14, leftY);
      leftY += 5;
    }
    if (vendor.email) {
      doc.text(`Email: ${vendor.email}`, 14, leftY);
      leftY += 5;
    }
    if (vendor.address) {
      const addrLines = doc.splitTextToSize(`Address: ${vendor.address}`, 88);
      doc.text(addrLines, 14, leftY);
      leftY += addrLines.length * 4.5 + 2;
    }

    // Right: PO details
    let rightY = 62;
    doc.setFont('helvetica', 'bold');
    doc.text(`PO No: ${poNumber}`, 196, rightY, { align: 'right' });
    rightY += 5.5;
    doc.setFont('helvetica', 'normal');
    doc.text(
      `Date: ${new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}`,
      196,
      rightY,
      { align: 'right' }
    );
    rightY += 5.5;
    if (project?.name) {
      doc.setFont('helvetica', 'bold');
      doc.text(`Project: ${project.name}`, 196, rightY, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      rightY += 5.5;
    }
    if (eta) {
      doc.text(
        `ETA: ${new Date(eta).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}`,
        196,
        rightY,
        { align: 'right' }
      );
      rightY += 5.5;
    }
    if (advancePayment.trim()) {
      doc.text(`Advance: ${advancePayment.trim()}`, 196, rightY, { align: 'right' });
      rightY += 5.5;
    }

    const greetingY = Math.max(leftY, rightY, 94) + 4;
    doc.text("Dear Sir/Ma'am,", 14, greetingY);
    doc.text('Please find our authorized purchase order details below:', 14, greetingY + 5.5);

    const hasAnyImage = items.some(it => !!it.imageData);
    let calcSubtotal = 0;

    const tableBody = items.map((item, idx) => {
      const lineTotal = item.unitPrice * item.quantity;
      calcSubtotal += lineTotal;
      const specLines =
        item.specFields && item.specFields.length > 0
          ? item.specFields.map(f => `${f.label}: ${f.value}`).join('\n')
          : item.specification || '';
      const descText = specLines ? `${item.title}\n${specLines}` : item.title;

      if (hasAnyImage) {
        return [
          String(idx + 1),
          '',
          descText,
          item.metric || 'Pcs',
          `Rs. ${item.unitPrice.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          String(item.quantity),
          `Rs. ${lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        ];
      }
      return [
        String(idx + 1),
        descText,
        item.metric || 'Pcs',
        `Rs. ${item.unitPrice.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        String(item.quantity),
        `Rs. ${lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      ];
    });

    autoTable(doc, {
      startY: greetingY + 11,
      head: hasAnyImage
        ? [['Sl.', 'Image', 'Product & Specification', 'Unit', 'Rate (INR)', 'Qty', 'Amount (INR)']]
        : [['Sl.', 'Product & Specification', 'Unit', 'Rate (INR)', 'Qty', 'Amount (INR)']],
      body: tableBody,
      headStyles: {
        fillColor: [139, 69, 19],
        textColor: 255,
        fontStyle: 'bold',
      },
      styles: { fontSize: 9, cellPadding: 3.5, valign: 'middle' },
      bodyStyles: { minCellHeight: hasAnyImage ? 22 : 12 },
      columnStyles: hasAnyImage
        ? {
            0: { cellWidth: 10, halign: 'center' },
            1: { cellWidth: 22, halign: 'center' },
            2: { cellWidth: 66 },
            3: { cellWidth: 16, halign: 'center' },
            4: { cellWidth: 24, halign: 'right' },
            5: { cellWidth: 14, halign: 'center' },
            6: { cellWidth: 30, halign: 'right' },
          }
        : {
            0: { cellWidth: 12, halign: 'center' },
            1: { cellWidth: 84 },
            2: { cellWidth: 18, halign: 'center' },
            3: { cellWidth: 24, halign: 'right' },
            4: { cellWidth: 14, halign: 'center' },
            5: { cellWidth: 30, halign: 'right' },
          },
      didDrawCell: data => {
        if (hasAnyImage && data.section === 'body' && data.column.index === 1) {
          const imgData = items[data.row.index]?.imageData;
          if (imgData && imgData.startsWith('data:image')) {
            const imgSize = 18;
            const x = data.cell.x + (data.cell.width - imgSize) / 2;
            const y = data.cell.y + (data.cell.height - imgSize) / 2;
            try {
              let format = 'JPEG';
              if (imgData.includes('image/png')) format = 'PNG';
              else if (imgData.includes('image/webp')) format = 'WEBP';
              doc.addImage(imgData, format, x, y, imgSize, imgSize);
            } catch (err) {
              console.error('Error adding image to PO PDF:', err);
            }
          }
        }
      },
    });

    const finalY = (doc as any).lastAutoTable.finalY + 8;
    const calcGst = (calcSubtotal * gstPercent) / 100;
    const calcGrand = calcSubtotal + calcGst;

    let totalsY = finalY;
    if (totalsY > 235) {
      doc.addPage();
      totalsY = 20;
    }

    doc.setFillColor(245, 245, 245);
    doc.rect(126, totalsY, 70, 32, 'F');
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'normal');
    setBlackText();
    doc.text('Subtotal:', 131, totalsY + 9);
    doc.text(
      `Rs. ${calcSubtotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      192,
      totalsY + 9,
      { align: 'right' }
    );

    doc.text(`GST (${gstPercent}%):`, 131, totalsY + 17.5);
    doc.text(
      `Rs. ${calcGst.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      192,
      totalsY + 17.5,
      { align: 'right' }
    );

    doc.setFont('helvetica', 'bold');
    doc.text('Grand Total:', 131, totalsY + 26.5);
    doc.text(
      `Rs. ${calcGrand.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      192,
      totalsY + 26.5,
      { align: 'right' }
    );

    const footerY = Math.min(272, totalsY + 54);
    await addSignatureToPDF(doc, 145, footerY - 24);

    doc.setDrawColor(139, 69, 19);
    doc.setLineWidth(0.5);
    doc.line(14, footerY, 196, footerY);

    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'normal');
    setGrayText();
    doc.text('Thank you for your business!', 105, footerY + 6, { align: 'center' });
    doc.text('For any queries, please contact us at +91-7878590209', 105, footerY + 11, { align: 'center' });

    doc.save(`PO-${poNumber}.pdf`);
  };

  const handleFinalizePO = async () => {
    setFormNotice(null);
    if (!selectedVendor) {
      setFormNotice({ type: 'error', text: 'Please select a vendor to authorize this PO.' });
      return;
    }

    let finalItems = [...poItems];

    // If user filled the Add New form directly and clicked Create PO without pressing "Save & Add" first
    if (finalItems.length === 0 && productTab === 'new' && newTitle.trim()) {
      const savedItem = await validateAndSaveNewProduct();
      if (!savedItem) return;
      finalItems = [savedItem];
    }

    if (finalItems.length === 0) {
      setFormNotice({
        type: 'error',
        text: 'Please add at least one product to this PO (from Existing Products or Add New Product).',
      });
      return;
    }

    setIsProcessing(true);
    try {
      const poNumber = `PO-${Math.floor(10000 + Math.random() * 90000)}`;
      await generateMultiItemPOPDF(poNumber, selectedVendor, finalItems, activeProject);

      if (onCreatePO) {
        await onCreatePO({
          poNumber,
          projectId: activeProject?.id || activeProjectId || '',
          projectName: activeProject?.name || '',
          vendorId: selectedVendor.docId || selectedVendor.id,
          vendorName: selectedVendor.name,
          eta,
          advancePayment,
          gstPercent,
          items: finalItems.map(it => ({
            productId: it.productId,
            productName: it.title,
            specification: it.specification,
            measuringMetric: it.metric,
            price: `₹${it.unitPrice.toLocaleString('en-IN')}`,
            unitPrice: it.unitPrice,
            quantity: String(it.quantity),
            productImageData: it.imageData,
          })),
        });
      }
      onClose();
    } catch (error: any) {
      console.error('Error creating PO:', error);
      setFormNotice({ type: 'error', text: `Failed to create PO: ${error?.message || 'Unknown error'}` });
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-0 md:p-4 sm:p-6">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 16 }}
            className="relative bg-white rounded-none md:rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[94vh]"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-600 flex items-center justify-center text-white shadow-sm">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-lg leading-tight">Create Purchase Order</h3>
                  <p className="text-xs font-medium text-slate-500">
                    Project &rarr; Select Vendor &rarr; Pick Existing or Add New Product &rarr; Download PO PDF
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-200/70 rounded-full transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 sm:p-6 overflow-y-auto custom-scrollbar space-y-5 flex-1">
              {/* STEP 1: PROJECT */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center">
                      1
                    </span>
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                      <FolderKanban className="w-3.5 h-3.5 text-indigo-600" />
                      Project
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {onOpenEditProject && activeProject && !activeProject.isOrderProject && (
                      <button
                        type="button"
                        onClick={() => onOpenEditProject(activeProject)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit Project
                      </button>
                    )}
                  </div>
                </div>
                <select
                  value={activeProjectId}
                  onChange={e => {
                    if (onSelectProject) onSelectProject(e.target.value);
                    else setLocalProjectId(e.target.value);
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="">-- Select an Order / Project --</option>
                  {projects.some(p => p.isOrderProject) && (
                    <optgroup label="Active Orders (Pending / Not Dispatched)">
                      {projects
                        .filter(p => p.isOrderProject)
                        .map((p, idx) => (
                          <option key={`${p.docId || p.id}-${idx}`} value={p.id}>
                            {p.orderNo ? `${p.orderNo} — ` : ''}
                            {p.name}
                          </option>
                        ))}
                    </optgroup>
                  )}
                  {projects.some(p => !p.isOrderProject) && (
                    <optgroup label="Custom Projects">
                      {projects
                        .filter(p => !p.isOrderProject)
                        .map((p, idx) => (
                          <option key={`${p.docId || p.id}-${idx}`} value={p.id}>
                            {p.name}
                            {p.customerName ? ` (${p.customerName})` : ''}
                            {p.orderNo ? ` - ${p.orderNo}` : ''}
                          </option>
                        ))}
                    </optgroup>
                  )}
                </select>
              </div>

              {/* STEP 2: SELECT VENDOR */}
              <div className="p-4 rounded-xl border border-slate-200 bg-white">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center">
                      2
                    </span>
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-indigo-600" />
                      Select Vendor (Authorizes PO)
                    </span>
                  </div>
                  {selectedVendor && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedVendorId('');
                        setPoItems([]);
                        setPickedExistingId('');
                        setFormNotice(null);
                      }}
                      className="text-xs font-bold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                    >
                      Change Vendor
                    </button>
                  )}
                </div>

                {selectedVendor ? (
                  <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900 text-sm">{selectedVendor.name}</span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                          <CheckCircle2 className="w-3 h-3" />
                          Order Authorized
                        </span>
                        {selectedVendor.category && (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white text-indigo-700 border border-indigo-200">
                            {selectedVendor.category}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-slate-600 mt-1">
                        {selectedVendor.phone && <span>Phone: {selectedVendor.phone}</span>}
                        {selectedVendor.gst && <span className="font-mono">GST: {selectedVendor.gst}</span>}
                        {selectedVendor.email && <span>{selectedVendor.email}</span>}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-xs font-bold text-emerald-800 bg-emerald-100 px-2.5 py-1 rounded-lg">
                        {vendorExistingProducts.length} Saved Product{vendorExistingProducts.length === 1 ? '' : 's'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={vendorSearch}
                        onChange={e => setVendorSearch(e.target.value)}
                        placeholder={`Search from ${vendors.length} vendors by name, category, phone, or GST...`}
                        className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100 custom-scrollbar">
                      {filteredVendors.length === 0 ? (
                        <div className="p-4 text-center text-xs text-slate-500">
                          No matching vendors found.
                        </div>
                      ) : (
                        filteredVendors.map((v, idx) => {
                          const savedCount = (v.products || []).length;
                          return (
                            <button
                              key={`${v.docId || v.id}-${idx}`}
                              type="button"
                              onClick={() => handleSelectVendor(v)}
                              className="w-full text-left px-3.5 py-2.5 hover:bg-indigo-50/70 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-sm font-bold text-slate-800 truncate">{v.name}</span>
                                  {v.category && (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">
                                      {v.category}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 mt-0.5">
                                  {v.phone && <span>{v.phone}</span>}
                                  {v.gst && <span className="font-mono">{v.gst}</span>}
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                {savedCount > 0 && (
                                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                                    {savedCount} item{savedCount === 1 ? '' : 's'}
                                  </span>
                                )}
                                <span className="text-xs font-bold text-indigo-600">Select &rarr;</span>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* STEP 3: PRODUCT SELECTION (EXISTING vs ADD NEW) */}
              {selectedVendor && (
                <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center">
                        3
                      </span>
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                        <Package className="w-3.5 h-3.5 text-indigo-600" />
                        Select or Add Product
                      </span>
                    </div>

                    {/* Two Option Toggle: Existing vs Add New */}
                    <div className="inline-flex rounded-lg bg-slate-100 p-1 border border-slate-200">
                      <button
                        type="button"
                        onClick={() => {
                          setProductTab('existing');
                          setFormNotice(null);
                        }}
                        className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all cursor-pointer ${
                          productTab === 'existing'
                            ? 'bg-white text-indigo-700 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Existing ({vendorExistingProducts.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setProductTab('new');
                          setFormNotice(null);
                        }}
                        className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                          productTab === 'new'
                            ? 'bg-indigo-600 text-white shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add New
                      </button>
                    </div>
                  </div>

                  {/* Feedback Notice */}
                  {formNotice && (
                    <div
                      className={`px-3.5 py-2.5 rounded-lg text-xs font-semibold flex items-center justify-between gap-2 ${
                        formNotice.type === 'error'
                          ? 'bg-rose-50 text-rose-700 border border-rose-200'
                          : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      }`}
                    >
                      <span>{formNotice.text}</span>
                      <button
                        type="button"
                        onClick={() => setFormNotice(null)}
                        className="opacity-70 hover:opacity-100"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {/* TAB A: EXISTING PRODUCTS FOR THIS VENDOR */}
                  {productTab === 'existing' && (
                    <div className="space-y-3">
                      {vendorExistingProducts.length === 0 ? (
                        <div className="text-center py-7 px-4 border border-dashed border-slate-300 rounded-xl bg-slate-50/70">
                          <Package className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                          <p className="text-sm font-bold text-slate-700">
                            No saved products for {selectedVendor.name} yet
                          </p>
                          <p className="text-xs text-slate-500 mt-1 mb-3">
                            Add a new product once — it will automatically save to this vendor and show up here next time.
                          </p>
                          <button
                            type="button"
                            onClick={() => setProductTab('new')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Add New Product
                          </button>
                        </div>
                      ) : (
                        <>
                          {vendorExistingProducts.length > 3 && (
                            <div className="relative">
                              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                              <input
                                type="text"
                                value={existingSearch}
                                onChange={e => setExistingSearch(e.target.value)}
                                placeholder="Search this vendor's products..."
                                className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              />
                            </div>
                          )}

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-56 overflow-y-auto custom-scrollbar pr-0.5">
                            {filteredExistingProducts.map(prod => {
                              const isPicked = pickedExistingId === prod.id;
                              return (
                                <div
                                  key={prod.id}
                                  onClick={() => handlePickExistingProduct(prod)}
                                  className={`p-3 rounded-xl border transition-all cursor-pointer flex gap-3 ${
                                    isPicked
                                      ? 'border-indigo-500 bg-indigo-50/60 ring-2 ring-indigo-200'
                                      : 'border-slate-200 hover:border-indigo-300 hover:bg-slate-50/70'
                                  }`}
                                >
                                  {prod.imageData ? (
                                    <img
                                      src={prod.imageData}
                                      alt={prod.title}
                                      className="w-12 h-12 rounded-lg object-cover border border-slate-200 shrink-0 bg-white"
                                    />
                                  ) : (
                                    <div className="w-12 h-12 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                                      <Package className="w-5 h-5 text-slate-400" />
                                    </div>
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-start justify-between gap-1">
                                      <p className="text-sm font-bold text-slate-800 truncate">{prod.title}</p>
                                      {prod.source === 'vendor' && (
                                        confirmRemoveVendorProdId === prod.id ? (
                                          <div
                                            className="flex items-center gap-1 shrink-0"
                                            onClick={e => e.stopPropagation()}
                                          >
                                            <button
                                              type="button"
                                              onClick={() => handleDeleteVendorProduct(prod.id)}
                                              className="px-1.5 py-0.5 text-[10px] font-bold bg-rose-600 text-white rounded"
                                            >
                                              Del
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setConfirmRemoveVendorProdId(null)}
                                              className="px-1.5 py-0.5 text-[10px] font-bold bg-slate-200 text-slate-700 rounded"
                                            >
                                              No
                                            </button>
                                          </div>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={e => {
                                              e.stopPropagation();
                                              setConfirmRemoveVendorProdId(prod.id);
                                            }}
                                            title="Remove from vendor list"
                                            className="p-0.5 text-slate-300 hover:text-rose-500 transition-colors shrink-0"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        )
                                      )}
                                    </div>
                                    <p className="text-[11px] text-slate-600 line-clamp-2 mt-0.5">
                                      {prod.specification || 'No specification'}
                                    </p>
                                    <div className="flex items-center justify-between mt-1.5">
                                      <span className="text-xs font-extrabold text-emerald-700">
                                        ₹{prod.price.toLocaleString('en-IN')}
                                        <span className="font-medium text-slate-500"> / {prod.metric || 'Pcs'}</span>
                                      </span>
                                      <span className="text-[10px] font-bold text-indigo-600">
                                        {isPicked ? 'Selected' : 'Click to pick'}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {/* Quantity & Add bar for selected existing product */}
                          {pickedExistingId && (
                            <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 flex flex-wrap items-end gap-3">
                              <div className="flex-1 min-w-[140px]">
                                <label className="block text-[11px] font-bold text-indigo-900 uppercase mb-1">
                                  Unit Price (₹)
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={pickedExistingPrice}
                                  onChange={e => setPickedExistingPrice(e.target.value)}
                                  className="w-full px-3 py-1.5 border border-indigo-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                              </div>
                              <div className="w-28">
                                <label className="block text-[11px] font-bold text-indigo-900 uppercase mb-1">
                                  Quantity
                                </label>
                                <input
                                  type="number"
                                  min="1"
                                  value={pickedExistingQty}
                                  onChange={e => setPickedExistingQty(e.target.value)}
                                  className="w-full px-3 py-1.5 border border-indigo-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={handleAddExistingToPO}
                                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
                              >
                                <Plus className="w-4 h-4" />
                                Add to PO
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {/* TAB B: ADD NEW PRODUCT (AUTO-SAVES TO VENDOR) */}
                  {productTab === 'new' && (
                    <div className="space-y-4 bg-slate-50/70 p-4 rounded-xl border border-slate-200">
                      <div className="flex items-center gap-2 text-xs text-indigo-700 bg-indigo-50 border border-indigo-100 rounded-lg px-3 py-2 font-medium">
                        <Sparkles className="w-4 h-4 shrink-0 text-indigo-600" />
                        <span>
                          Auto-saves to <strong>{selectedVendor.name}</strong> — next time you pick this vendor, this product will appear automatically under <strong>Existing</strong>.
                        </span>
                      </div>

                      {/* Title */}
                      <div>
                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                          Product Title <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          value={newTitle}
                          onChange={e => setNewTitle(e.target.value)}
                          placeholder="e.g. 18mm Pre-Laminated Board / Executive Chair Base"
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>

                      {/* Dynamic Specification Fields (e.g. Material -> PLBB) */}
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                            Specification Fields <span className="text-rose-500">*</span>
                          </label>
                          <button
                            type="button"
                            onClick={handleAddSpecFieldRow}
                            className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Add Spec Field
                          </button>
                        </div>
                        <div className="space-y-2">
                          {specFields.map((row, idx) => (
                            <div key={idx} className="flex items-center gap-2">
                              <input
                                type="text"
                                value={row.label}
                                onChange={e => handleUpdateSpecField(idx, 'label', e.target.value)}
                                placeholder="Field (e.g. Material, Size)"
                                className="w-2/5 px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              />
                              <span className="text-slate-400 font-bold">:</span>
                              <input
                                type="text"
                                value={row.value}
                                onChange={e => handleUpdateSpecField(idx, 'value', e.target.value)}
                                placeholder="Value (e.g. PLBB, 8x4 ft, 18mm)"
                                className="flex-1 px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              />
                              {specFields.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveSpecFieldRow(idx)}
                                  className="p-2 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                                  title="Remove field"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                        {formatSpecFields(specFields) && (
                          <p className="text-[11px] text-slate-500 mt-1.5">
                            Saved as: <span className="font-semibold text-slate-700">{formatSpecFields(specFields)}</span>
                          </p>
                        )}
                      </div>

                      {/* Price, Metric, Qty */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                            Unit Price (₹) <span className="text-rose-500">*</span>
                          </label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={newPrice}
                            onChange={e => setNewPrice(e.target.value)}
                            placeholder="e.g. 1450"
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                            Unit / Metric
                          </label>
                          <input
                            type="text"
                            list="po-metric-options"
                            value={newMetric}
                            onChange={e => setNewMetric(e.target.value)}
                            placeholder="Pcs / Sheet / Sq.ft"
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <datalist id="po-metric-options">
                            <option value="Pcs" />
                            <option value="Sheet" />
                            <option value="Sq.ft" />
                            <option value="Set" />
                            <option value="Box" />
                            <option value="Kg" />
                            <option value="Meter" />
                            <option value="Roll" />
                          </datalist>
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                            Quantity
                          </label>
                          <input
                            type="number"
                            min="1"
                            value={newQty}
                            onChange={e => setNewQty(e.target.value)}
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                      </div>

                      {/* Optional Image */}
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <div className="flex items-center gap-3">
                          {newImageData ? (
                            <div className="relative">
                              <img
                                src={newImageData}
                                alt="Preview"
                                className="w-12 h-12 rounded-lg object-cover border border-slate-300 bg-white"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  setNewImageData(undefined);
                                  setNewImageName('');
                                }}
                                className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-600 text-white flex items-center justify-center shadow"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ) : null}
                          <label className="inline-flex items-center gap-2 px-3 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer transition-colors">
                            <ImageIcon className="w-4 h-4 text-slate-500" />
                            <span>{newImageData ? newImageName || 'Change Image' : 'Upload Image (Optional)'}</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={handleImageUpload}
                            />
                          </label>
                        </div>

                        <button
                          type="button"
                          onClick={validateAndSaveNewProduct}
                          disabled={isSavingProduct}
                          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-sm transition-colors disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                        >
                          {isSavingProduct ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Plus className="w-4 h-4" />
                          )}
                          {isSavingProduct ? 'Saving...' : 'Save to Vendor & Add to PO'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 4: CURRENT PO ITEMS + TOTALS */}
              {selectedVendor && (
                <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center">
                        4
                      </span>
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                        PO Items ({poItems.length})
                      </span>
                    </div>
                  </div>

                  {poItems.length === 0 ? (
                    <div className="text-center py-4 text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                      No items added to this PO yet. Select an existing product or add a new product above.
                    </div>
                  ) : (
                    <div className="border border-slate-200 rounded-lg overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="bg-slate-50 text-[10px] font-bold text-slate-500 uppercase">
                          <tr>
                            <th className="px-3 py-2 border-b border-slate-200">Item &amp; Specification</th>
                            <th className="px-3 py-2 border-b border-slate-200 text-right">Rate</th>
                            <th className="px-3 py-2 border-b border-slate-200 text-center w-20">Qty</th>
                            <th className="px-3 py-2 border-b border-slate-200 text-right">Amount</th>
                            <th className="px-2 py-2 border-b border-slate-200 w-9"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {poItems.map(item => (
                            <tr key={item.id} className="hover:bg-slate-50/70">
                              <td className="px-3 py-2.5">
                                <div className="flex items-center gap-2.5">
                                  {item.imageData ? (
                                    <img
                                      src={item.imageData}
                                      alt={item.title}
                                      className="w-9 h-9 rounded object-cover border border-slate-200 shrink-0"
                                    />
                                  ) : null}
                                  <div>
                                    <p className="font-bold text-slate-800">{item.title}</p>
                                    {item.specification && (
                                      <p className="text-[11px] text-slate-500">{item.specification}</p>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="px-3 py-2.5 text-right whitespace-nowrap font-semibold text-slate-700">
                                ₹{item.unitPrice.toLocaleString('en-IN')} / {item.metric}
                              </td>
                              <td className="px-3 py-2.5 text-center">
                                <input
                                  type="number"
                                  min="1"
                                  value={item.quantity}
                                  onChange={e => {
                                    const nextQty = Math.max(1, parseInt(e.target.value, 10) || 1);
                                    setPoItems(prev =>
                                      prev.map(it => (it.id === item.id ? { ...it, quantity: nextQty } : it))
                                    );
                                  }}
                                  className="w-16 px-2 py-1 border border-slate-300 rounded text-center font-bold text-slate-800"
                                />
                              </td>
                              <td className="px-3 py-2.5 text-right whitespace-nowrap font-bold text-slate-900">
                                ₹{(item.unitPrice * item.quantity).toLocaleString('en-IN')}
                              </td>
                              <td className="px-2 py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => setPoItems(prev => prev.filter(it => it.id !== item.id))}
                                  className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors cursor-pointer"
                                  title="Remove item"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* PO Extra Details & Totals */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                        GST Rate
                      </label>
                      <select
                        value={gstPercent}
                        onChange={e => setGstPercent(Number(e.target.value))}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      >
                        <option value={18}>18% GST</option>
                        <option value={12}>12% GST</option>
                        <option value={5}>5% GST</option>
                        <option value={0}>0% (No GST)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                        ETA (Optional)
                      </label>
                      <input
                        type="date"
                        value={eta}
                        onChange={e => setEta(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                        Advance Payment (Optional)
                      </label>
                      <input
                        type="text"
                        value={advancePayment}
                        onChange={e => setAdvancePayment(e.target.value)}
                        placeholder="e.g. 50% or ₹10,000"
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  {poItems.length > 0 && (
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-4 text-sm">
                      <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-600">
                        <span>
                          Subtotal: <strong className="text-slate-800">₹{subtotal.toLocaleString('en-IN')}</strong>
                        </span>
                        <span>
                          GST ({gstPercent}%):{' '}
                          <strong className="text-slate-800">
                            ₹{gstAmount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                          </strong>
                        </span>
                      </div>
                      <div className="text-base font-extrabold text-indigo-700">
                        Grand Total: ₹{grandTotal.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-500 font-medium">
                {selectedVendor
                  ? `${selectedVendor.name} • ${poItems.length} item${poItems.length === 1 ? '' : 's'} ready`
                  : 'Select a vendor to begin'}
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 bg-white border border-slate-300 text-slate-700 rounded-lg text-sm font-semibold hover:bg-slate-100 transition-colors cursor-pointer"
                  disabled={isProcessing}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleFinalizePO}
                  disabled={isProcessing || !selectedVendor}
                  className="px-5 py-2 bg-indigo-600 text-white rounded-lg text-sm font-bold hover:bg-indigo-700 transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 cursor-pointer"
                >
                  {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  {isProcessing ? 'Generating PO...' : 'Create PO & Download PDF'}
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
