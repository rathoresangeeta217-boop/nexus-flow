import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { GstTaxType } from './quotations';

export const SELLER_COMPANY = {
  name: 'SRK MODULAR FURNITURE CO.',
  addressLine1: 'Khasra No. 503/651, Balti Factory Compound, Near Prem Nagar Puliya',
  addressLine2: 'Agra Road Highway, Jaipur, Rajasthan, PIN 302031',
  fullAddress: 'Khasra No. 503/651, Balti Factory Compound, Near Prem Nagar Puliya, Agra Road Highway, Jaipur, Rajasthan, PIN 302031',
  gstin: '08AAIPM7265R1ZR',
  pan: 'AAIPM7265R',
  stateName: 'Rajasthan',
  stateCode: '08',
  phone: '+91-7878590209',
  piPhone: '+91-6376165128',
  email: 'Sales@srkmodular.com',
  website: 'srkmodular.com',
  jurisdiction: 'JAIPUR',
  bank: {
    accountName: 'SRK Modular Furniture Co.',
    bankName: 'State Bank of India',
    accountNo: '31766643906',
    ifscCode: 'SBIN0060229',
    branch: 'Agra Road, Jaipur'
  }
} as const;

export const INDIAN_GST_STATES: ReadonlyArray<{ code: string; name: string }> = [
  { code: '01', name: 'Jammu & Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra & Nagar Haveli and Daman & Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman & Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' }
];

export function resolveIndianStateFromGstin(gstin?: string): { code: string; name: string } {
  const clean = (gstin || '').trim().toUpperCase();
  if (clean.length >= 2) {
    const prefix = clean.slice(0, 2);
    const match = INDIAN_GST_STATES.find((s) => s.code === prefix);
    if (match) return match;
  }
  return { code: SELLER_COMPANY.stateCode, name: SELLER_COMPANY.stateName };
}

export function detectTaxTypeFromGstin(gstin?: string, stateCode?: string): GstTaxType {
  const cleanGstin = (gstin || '').trim().toUpperCase();
  if (cleanGstin.length >= 2) {
    const prefix = cleanGstin.slice(0, 2);
    if (INDIAN_GST_STATES.some((s) => s.code === prefix)) {
      return prefix === SELLER_COMPANY.stateCode ? 'cgst_sgst' : 'igst';
    }
  }
  if (stateCode && stateCode.trim()) {
    return stateCode.trim() === SELLER_COMPANY.stateCode ? 'cgst_sgst' : 'igst';
  }
  return 'cgst_sgst';
}

export function inferFurnitureHsn(category?: string, productName?: string): string {
  const combined = `${category || ''} ${productName || ''}`.toLowerCase();
  if (
    combined.includes('chair') ||
    combined.includes('seating') ||
    combined.includes('sofa') ||
    combined.includes('stool') ||
    combined.includes('recliner')
  ) {
    return '9401';
  }
  return '9403';
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen'
];

const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety'
];

function twoDigitsToWords(n: number): string {
  if (n === 0) return '';
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o ? `${TENS[t]} ${ONES[o]}` : TENS[t];
}

function threeDigitsToWords(n: number): string {
  if (n === 0) return '';
  const h = Math.floor(n / 100);
  const rem = n % 100;
  const parts: string[] = [];
  if (h > 0) parts.push(`${ONES[h]} Hundred`);
  if (rem > 0) parts.push(twoDigitsToWords(rem));
  return parts.join(' ');
}

export function amountToIndianWords(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const roundedPaise = Math.round(safe * 100);
  const rupees = Math.floor(roundedPaise / 100);
  const paise = roundedPaise % 100;

  if (rupees === 0 && paise === 0) {
    return 'INR Zero Only';
  }

  const parts: string[] = [];
  let remaining = rupees;

  const crores = Math.floor(remaining / 10000000);
  if (crores > 0) {
    parts.push(`${threeDigitsToWords(crores)} Crore`);
    remaining %= 10000000;
  }

  const lakhs = Math.floor(remaining / 100000);
  if (lakhs > 0) {
    parts.push(`${twoDigitsToWords(lakhs)} Lakh`);
    remaining %= 100000;
  }

  const thousands = Math.floor(remaining / 1000);
  if (thousands > 0) {
    parts.push(`${twoDigitsToWords(thousands)} Thousand`);
    remaining %= 1000;
  }

  if (remaining > 0) {
    parts.push(threeDigitsToWords(remaining));
  }

  const rupeeWords = parts.join(' ').trim() || 'Zero';
  if (paise > 0) {
    return `INR ${rupeeWords} and ${twoDigitsToWords(paise)} Paise Only`;
  }
  return `INR ${rupeeWords} Only`;
}

function formatInrNumber(val: number): string {
  const safe = Number.isFinite(val) ? val : 0;
  return safe.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function formatTallyDate(dateStr?: string): string {
  if (!dateStr) {
    return new Date().toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: '2-digit'
    }).replace(/ /g, '-');
  }
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d
    .toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: '2-digit'
    })
    .replace(/ /g, '-');
}

function formatReadableDate(dateStr?: string): string {
  if (!dateStr) {
    return new Date().toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  }
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

async function fetchPublicImageAsDataUrl(path: string): Promise<string | null> {
  try {
    const res = await fetch(path);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function triggerPdfDownload(doc: jsPDF, fileName: string) {
  try {
    const pdfBlob = doc.output('blob');
    const blobUrl = URL.createObjectURL(pdfBlob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = fileName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      if (document.body.contains(link)) {
        document.body.removeChild(link);
      }
      URL.revokeObjectURL(blobUrl);
    }, 2500);
    return { success: true, fileName };
  } catch {
    doc.save(fileName);
    return { success: true, fileName };
  }
}

export interface InvoiceLineItem {
  productName: string;
  category?: string;
  specs?: string;
  hsnCode: string;
  quantity: number;
  unit?: string;
  unitPrice: number;
  discountPct: number;
  taxableAmount: number;
}

export interface QuotationInvoicePayload {
  documentNo: string;
  documentDate: string;
  quotationNo: string;
  quotationDate?: string;
  validTillDate?: string;
  buyerName: string;
  buyerCompany?: string;
  buyerAddress?: string;
  buyerPhone?: string;
  buyerEmail?: string;
  buyerGstin?: string;
  buyerStateName: string;
  buyerStateCode: string;
  consigneeSameAsBuyer?: boolean;
  consigneeName?: string;
  consigneeCompany?: string;
  consigneeAddress?: string;
  consigneeGstin?: string;
  consigneeStateName?: string;
  consigneeStateCode?: string;
  placeOfSupply?: string;
  taxType: GstTaxType;
  gstRate: number;
  roundOffEnabled?: boolean;
  paymentTerms?: string;
  notes?: string;
  buyerOrderNo?: string;
  buyerOrderDate?: string;
  deliveryNote?: string;
  deliveryNoteDate?: string;
  dispatchDocNo?: string;
  dispatchedThrough?: string;
  destination?: string;
  otherReferences?: string;
  termsOfDelivery?: string;
  invoiceCopyLabel?: string;
  signedByName?: string;
  signedByEmail?: string;
  bankDetails?: {
    accountName?: string;
    bankName?: string;
    accountNo?: string;
    ifscCode?: string;
    branch?: string;
  };
  items: InvoiceLineItem[];
}

interface ComputedTaxTotals {
  taxableSubtotal: number;
  totalGrossBeforeDiscount: number;
  totalDiscount: number;
  totalQty: number;
  cgstRate: number;
  sgstRate: number;
  igstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
  exactGrandTotal: number;
  roundOff: number;
  finalGrandTotal: number;
  hsnGroups: Array<{
    hsn: string;
    taxableValue: number;
    cgstRate: number;
    cgstAmount: number;
    sgstRate: number;
    sgstAmount: number;
    igstRate: number;
    igstAmount: number;
    totalTax: number;
  }>;
}

function computeInvoiceTotals(payload: QuotationInvoicePayload): ComputedTaxTotals {
  const gstRate = Number.isFinite(payload.gstRate) ? payload.gstRate : 18;
  const isIgst = payload.taxType === 'igst';
  const cgstRate = isIgst ? 0 : gstRate / 2;
  const sgstRate = isIgst ? 0 : gstRate / 2;
  const igstRate = isIgst ? gstRate : 0;

  let taxableSubtotal = 0;
  let totalGrossBeforeDiscount = 0;
  let totalQty = 0;

  const hsnMap = new Map<string, number>();

  for (const item of payload.items) {
    const qty = Number(item.quantity) || 0;
    const rate = Number(item.unitPrice) || 0;
    const disc = Number(item.discountPct) || 0;
    const gross = rate * qty;
    const taxable =
      Number.isFinite(item.taxableAmount) && item.taxableAmount >= 0
        ? item.taxableAmount
        : gross * (1 - disc / 100);

    totalQty += qty;
    totalGrossBeforeDiscount += gross;
    taxableSubtotal += taxable;

    const hsn = (item.hsnCode || inferFurnitureHsn(item.category, item.productName)).trim() || '9403';
    hsnMap.set(hsn, (hsnMap.get(hsn) || 0) + taxable);
  }

  taxableSubtotal = Number(taxableSubtotal.toFixed(2));
  const totalDiscount = Number(Math.max(0, totalGrossBeforeDiscount - taxableSubtotal).toFixed(2));

  const hsnGroups = Array.from(hsnMap.entries()).map(([hsn, rawTaxable]) => {
    const taxableValue = Number(rawTaxable.toFixed(2));
    const cAmt = isIgst ? 0 : Number(((taxableValue * cgstRate) / 100).toFixed(2));
    const sAmt = isIgst ? 0 : Number(((taxableValue * sgstRate) / 100).toFixed(2));
    const iAmt = isIgst ? Number(((taxableValue * igstRate) / 100).toFixed(2)) : 0;
    return {
      hsn,
      taxableValue,
      cgstRate,
      cgstAmount: cAmt,
      sgstRate,
      sgstAmount: sAmt,
      igstRate,
      igstAmount: iAmt,
      totalTax: Number((cAmt + sAmt + iAmt).toFixed(2))
    };
  });

  const cgstAmount = Number(hsnGroups.reduce((sum, g) => sum + g.cgstAmount, 0).toFixed(2));
  const sgstAmount = Number(hsnGroups.reduce((sum, g) => sum + g.sgstAmount, 0).toFixed(2));
  const igstAmount = Number(hsnGroups.reduce((sum, g) => sum + g.igstAmount, 0).toFixed(2));
  const totalTax = Number((cgstAmount + sgstAmount + igstAmount).toFixed(2));

  const exactGrandTotal = Number((taxableSubtotal + totalTax).toFixed(2));
  const shouldRound = payload.roundOffEnabled !== false;
  const roundedTotal = shouldRound ? Math.round(exactGrandTotal) : exactGrandTotal;
  const roundOff = Number((roundedTotal - exactGrandTotal).toFixed(2));
  const finalGrandTotal = Number((exactGrandTotal + roundOff).toFixed(2));

  return {
    taxableSubtotal,
    totalGrossBeforeDiscount,
    totalDiscount,
    totalQty,
    cgstRate,
    sgstRate,
    igstRate,
    cgstAmount,
    sgstAmount,
    igstAmount,
    totalTax,
    exactGrandTotal,
    roundOff,
    finalGrandTotal,
    hsnGroups
  };
}

/**
 * 1. Professional Commercial Proforma Invoice (PI) PDF — A4 Portrait
 */
export async function generateProformaInvoicePDF(payload: QuotationInvoicePayload) {
  const doc = new jsPDF('p', 'mm', 'a4');
  const totals = computeInvoiceTotals(payload);
  const [logoDataUrl, sigDataUrl] = await Promise.all([
    fetchPublicImageAsDataUrl('/logo.png'),
    fetchPublicImageAsDataUrl('/signature.png')
  ]);

  const brandBrown: [number, number, number] = [139, 69, 19];
  const slateDark: [number, number, number] = [15, 23, 42];
  const slateMuted: [number, number, number] = [71, 85, 105];
  const borderLight: [number, number, number] = [203, 213, 225];
  const tintBg: [number, number, number] = [248, 250, 252];

  const left = 12;
  const right = 198;
  const contentW = right - left; // 186mm

  // Top Header Band
  doc.setFillColor(...brandBrown);
  doc.rect(left, 10, contentW, 2.2, 'F');

  // Seller Identity (Left)
  let logoOffset = 0;
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', left, 15, 18, 18);
      logoOffset = 21;
    } catch {
      logoOffset = 0;
    }
  }

  const sellerX = left + logoOffset;
  const badgeW = 62;
  const badgeX = right - badgeW;
  const sellerMaxW = Math.max(85, badgeX - sellerX - 4);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(...brandBrown);
  doc.text(SELLER_COMPANY.name, sellerX, 19.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(...slateMuted);
  const sellerAddrLines: string[] = doc.splitTextToSize(SELLER_COMPANY.fullAddress, sellerMaxW);
  let sellerY = 23.6;
  sellerAddrLines.forEach((ln) => {
    doc.text(ln, sellerX, sellerY);
    sellerY += 3.4;
  });
  doc.text(
    `Ph: ${SELLER_COMPANY.piPhone}  |  Email: ${SELLER_COMPANY.email}`,
    sellerX,
    sellerY + 0.3
  );
  sellerY += 3.8;
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...slateDark);
  doc.text(
    `GSTIN: ${SELLER_COMPANY.gstin}   |   PAN: ${SELLER_COMPANY.pan}   |   State: ${SELLER_COMPANY.stateName} (${SELLER_COMPANY.stateCode})`,
    sellerX,
    sellerY
  );
  sellerY += 3.5;

  // Right Banner Box: PROFORMA INVOICE
  doc.setFillColor(...brandBrown);
  doc.roundedRect(badgeX, 15, badgeW, 13.5, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(255, 255, 255);
  doc.text('PROFORMA INVOICE', badgeX + badgeW / 2, 21.5, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.text('COMMERCIAL ADVANCE INVOICE', badgeX + badgeW / 2, 26, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(...slateDark);
  doc.text(`PI No: ${payload.documentNo}`, right, 32.5, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...slateMuted);
  doc.text(`Date: ${formatReadableDate(payload.documentDate)}`, right, 36.2, { align: 'right' });

  // Divider
  const dividerY = Math.max(39.5, sellerY);
  doc.setDrawColor(...borderLight);
  doc.setLineWidth(0.35);
  doc.line(left, dividerY, right, dividerY);

  // Two-column Buyer & PI Metadata Cards
  const cardTopY = dividerY + 3;
  const cardGap = 4;
  const cardW = (contentW - cardGap) / 2; // 91mm
  const leftCardX = left;
  const rightCardX = left + cardW + cardGap;

  type CardLine = { text: string; bold?: boolean };
  const pushWrapped = (arr: CardLine[], text: string, bold = false, maxW = cardW - 8) => {
    if (!text.trim()) return;
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(8);
    const wrapped: string[] = doc.splitTextToSize(text, maxW);
    wrapped.forEach((w) => arr.push({ text: w, bold }));
  };

  const billLines: CardLine[] = [];
  if (payload.buyerCompany) pushWrapped(billLines, payload.buyerCompany, true);
  pushWrapped(
    billLines,
    payload.buyerCompany ? `Attn: ${payload.buyerName}` : payload.buyerName,
    !payload.buyerCompany
  );
  if (payload.buyerAddress) pushWrapped(billLines, payload.buyerAddress);
  if (payload.buyerPhone) pushWrapped(billLines, `Phone: ${payload.buyerPhone}`);
  if (payload.buyerEmail) pushWrapped(billLines, `Email: ${payload.buyerEmail}`);
  if (payload.buyerGstin) {
    pushWrapped(billLines, `GSTIN/UIN: ${payload.buyerGstin.toUpperCase()}`, true);
  }
  pushWrapped(
    billLines,
    `State: ${payload.buyerStateName} (Code: ${payload.buyerStateCode})`
  );

  const metaLines: CardLine[] = [];
  pushWrapped(metaLines, `Proforma Invoice No: ${payload.documentNo}`, true);
  pushWrapped(metaLines, `PI Date: ${formatReadableDate(payload.documentDate)}`);
  pushWrapped(
    metaLines,
    `Ref. Quotation: ${payload.quotationNo}${payload.quotationDate ? ` (${formatReadableDate(payload.quotationDate)})` : ''}`
  );
  if (payload.buyerOrderNo) {
    pushWrapped(
      metaLines,
      `Buyer PO / Order No: ${payload.buyerOrderNo}${payload.buyerOrderDate ? ` (${formatReadableDate(payload.buyerOrderDate)})` : ''}`
    );
  }
  pushWrapped(
    metaLines,
    `Place of Supply: ${payload.placeOfSupply || `${payload.buyerStateName} (${payload.buyerStateCode})`}`
  );
  pushWrapped(
    metaLines,
    `Tax Scheme: ${payload.taxType === 'igst' ? `Inter-State IGST (${payload.gstRate}%)` : `Intra-State CGST (${payload.gstRate / 2}%) + SGST (${payload.gstRate / 2}%)`}`
  );
  pushWrapped(
    metaLines,
    `Payment Terms: ${payload.paymentTerms || '50% Advance with PO, 50% Prior to Dispatch'}`
  );
  if (payload.termsOfDelivery) {
    pushWrapped(metaLines, `Delivery: ${payload.termsOfDelivery}`);
  }

  const maxCardLines = Math.max(billLines.length, metaLines.length);
  const cardH = Math.max(36, 11 + maxCardLines * 4.2 + 3);

  // Draw Left Card (Bill To)
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...borderLight);
  doc.setLineWidth(0.3);
  doc.roundedRect(leftCardX, cardTopY, cardW, cardH, 1.5, 1.5, 'FD');
  doc.setFillColor(...tintBg);
  doc.rect(leftCardX + 0.2, cardTopY + 0.2, cardW - 0.4, 6.8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...brandBrown);
  doc.text('BILL TO (BUYER DETAILS)', leftCardX + 4, cardTopY + 4.8);

  let yPos = cardTopY + 11;
  doc.setFontSize(8);
  billLines.forEach((line) => {
    doc.setFont('helvetica', line.bold ? 'bold' : 'normal');
    doc.setTextColor(...(line.bold ? slateDark : slateMuted));
    doc.text(line.text, leftCardX + 4, yPos);
    yPos += 4.2;
  });

  // Draw Right Card (PI Metadata)
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...borderLight);
  doc.roundedRect(rightCardX, cardTopY, cardW, cardH, 1.5, 1.5, 'FD');
  doc.setFillColor(...tintBg);
  doc.rect(rightCardX + 0.2, cardTopY + 0.2, cardW - 0.4, 6.8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...brandBrown);
  doc.text('PROFORMA & ORDER DETAILS', rightCardX + 4, cardTopY + 4.8);

  yPos = cardTopY + 11;
  doc.setFontSize(8);
  metaLines.forEach((line) => {
    doc.setFont('helvetica', line.bold ? 'bold' : 'normal');
    doc.setTextColor(...(line.bold ? slateDark : slateMuted));
    doc.text(line.text, rightCardX + 4, yPos);
    yPos += 4.2;
  });

  // Optional Ship-To Strip if Consignee differs from Buyer
  let tableStartY = cardTopY + cardH + 5;
  if (payload.consigneeSameAsBuyer === false && (payload.consigneeName || payload.consigneeCompany || payload.consigneeAddress)) {
    const shipText = [
      payload.consigneeCompany,
      payload.consigneeName,
      payload.consigneeAddress,
      payload.consigneeGstin ? `GSTIN: ${payload.consigneeGstin}` : ''
    ]
      .filter(Boolean)
      .join('  |  ');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    const shipWrapped: string[] = doc.splitTextToSize(shipText, contentW - 28);
    const shipBoxH = Math.max(8.5, 4 + shipWrapped.length * 3.8);
    doc.setFillColor(...tintBg);
    doc.setDrawColor(...borderLight);
    doc.roundedRect(left, tableStartY, contentW, shipBoxH, 1, 1, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...brandBrown);
    doc.text('SHIP TO:', left + 3.5, tableStartY + 5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...slateDark);
    doc.text(shipWrapped, left + 22, tableStartY + 5);
    tableStartY += shipBoxH + 4;
  }

  // Items Table — exact 186mm width: 10 + 79 + 18 + 14 + 25 + 13 + 27 = 186mm
  const bodyRows = payload.items.map((item, idx) => {
    const specStr = item.specs && item.specs !== '-' ? `\n${item.specs}` : '';
    const desc = `${item.productName}${specStr}`;
    return [
      String(idx + 1),
      desc,
      item.hsnCode || inferFurnitureHsn(item.category, item.productName),
      `${item.quantity} ${item.unit || 'Nos'}`,
      formatInrNumber(item.unitPrice),
      item.discountPct > 0 ? `${item.discountPct}%` : '-',
      formatInrNumber(item.taxableAmount)
    ];
  });

  autoTable(doc, {
    startY: tableStartY,
    margin: { left, right: 12, top: 14, bottom: 20 },
    head: [['Sl.', 'Description of Goods & Specifications', 'HSN/SAC', 'Qty', 'Unit Rate (INR)', 'Disc.', 'Taxable Value']],
    body: bodyRows,
    theme: 'grid',
    headStyles: {
      fillColor: brandBrown,
      textColor: 255,
      fontStyle: 'bold',
      fontSize: 8,
      cellPadding: 2.6,
      halign: 'left'
    },
    styles: {
      fontSize: 8,
      cellPadding: 2.5,
      valign: 'middle',
      lineColor: borderLight,
      lineWidth: 0.25,
      textColor: slateDark
    },
    alternateRowStyles: {
      fillColor: [250, 251, 252]
    },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 79, halign: 'left' },
      2: { cellWidth: 18, halign: 'center' },
      3: { cellWidth: 14, halign: 'center' },
      4: { cellWidth: 25, halign: 'right' },
      5: { cellWidth: 13, halign: 'center' },
      6: { cellWidth: 27, halign: 'right', fontStyle: 'bold' }
    }
  });

  let afterTableY = (doc as any).lastAutoTable.finalY + 5;

  // Prepare bottom block height calculation for clean page break
  const wordsText = amountToIndianWords(totals.finalGrandTotal);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  const wordsLines: string[] = doc.splitTextToSize(wordsText, 96);

  const termsText =
    payload.notes ||
    '1. This Proforma Invoice is issued for advance payment & order confirmation.\n2. Production/dispatch initiates upon receipt of advance payment.\n3. Goods once sold/customized will not be taken back or exchanged.\n4. Subject to Jaipur (Rajasthan) jurisdiction only.';
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  const termsLines: string[] = doc.splitTextToSize(termsText, 100);

  const leftColHeight =
    10 + wordsLines.length * 4 + 34 + 6 + termsLines.length * 3.6;

  const summaryRowsCount =
    1 + // Taxable Value
    (payload.taxType === 'igst' ? 1 : 2) + // IGST or CGST+SGST
    (Math.abs(totals.roundOff) > 0.001 ? 1 : 0);
  const totalsBoxH = 12 + summaryRowsCount * 5.6 + 10;
  const rightColHeight = totalsBoxH + 34;

  const neededBottomH = Math.max(leftColHeight, rightColHeight);
  if (afterTableY + neededBottomH > 276) {
    doc.addPage();
    afterTableY = 16;
  }

  // Left Side (x=12..112, w=100mm): Amount in Words + Bank Details + Terms
  const leftColW = 100;
  let ly = afterTableY;

  // Amount in Words box
  const wordsBoxH = 8 + wordsLines.length * 4;
  doc.setFillColor(253, 244, 236);
  doc.setDrawColor(217, 179, 140);
  doc.setLineWidth(0.3);
  doc.roundedRect(left, ly, leftColW, wordsBoxH, 1.2, 1.2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(...brandBrown);
  doc.text('AMOUNT CHARGEABLE (IN WORDS):', left + 3.5, ly + 4.3);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...slateDark);
  doc.text(wordsLines, left + 3.5, ly + 8.3);
  ly += wordsBoxH + 4;

  // Bank Details Box (Prominent for PI NEFT/RTGS)
  const bank = {
    accountName: payload.bankDetails?.accountName || SELLER_COMPANY.bank.accountName,
    bankName: payload.bankDetails?.bankName || SELLER_COMPANY.bank.bankName,
    accountNo: payload.bankDetails?.accountNo || SELLER_COMPANY.bank.accountNo,
    ifscCode: payload.bankDetails?.ifscCode || SELLER_COMPANY.bank.ifscCode,
    branch: payload.bankDetails?.branch || SELLER_COMPANY.bank.branch
  };

  const bankBoxH = 29;
  doc.setFillColor(...tintBg);
  doc.setDrawColor(...borderLight);
  doc.roundedRect(left, ly, leftColW, bankBoxH, 1.2, 1.2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...brandBrown);
  doc.text('COMPANY BANK DETAILS (NEFT / RTGS / IMPS)', left + 3.5, ly + 5);
  doc.setDrawColor(...borderLight);
  doc.line(left + 3.5, ly + 6.8, left + leftColW - 3.5, ly + 6.8);

  doc.setFontSize(7.8);
  const drawBankRow = (label: string, val: string, rowY: number) => {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...slateMuted);
    doc.text(label, left + 3.5, rowY);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...slateDark);
    doc.text(val, left + 31, rowY);
  };
  drawBankRow('A/c Holder:', bank.accountName, ly + 11);
  drawBankRow('Bank Name:', bank.bankName, ly + 15.2);
  drawBankRow('Account No:', bank.accountNo, ly + 19.4);
  drawBankRow('IFSC / Branch:', `${bank.ifscCode}  (${bank.branch})`, ly + 23.6);
  ly += bankBoxH + 4;

  // Terms & Conditions
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...brandBrown);
  doc.text('TERMS & CONDITIONS:', left, ly + 2);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.3);
  doc.setTextColor(...slateMuted);
  doc.text(termsLines, left, ly + 6.2);

  // Right Side (x=118..198, w=80mm): Financial Summary + Authorised Signatory
  const totalsX = 118;
  const totalsW = 80;

  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...borderLight);
  doc.setLineWidth(0.35);
  doc.roundedRect(totalsX, afterTableY, totalsW, totalsBoxH, 1.5, 1.5, 'FD');

  let ry = afterTableY + 6.5;
  const drawSummaryRow = (label: string, value: string, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(...(bold ? slateDark : slateMuted));
    doc.text(label, totalsX + 4, ry);
    doc.setTextColor(...slateDark);
    doc.text(value, totalsX + totalsW - 4, ry, { align: 'right' });
    ry += 5.6;
  };

  drawSummaryRow('Taxable Value:', `INR ${formatInrNumber(totals.taxableSubtotal)}`, true);
  if (payload.taxType === 'igst') {
    drawSummaryRow(`IGST (${totals.igstRate}%):`, `INR ${formatInrNumber(totals.igstAmount)}`);
  } else {
    drawSummaryRow(`CGST (${totals.cgstRate}%):`, `INR ${formatInrNumber(totals.cgstAmount)}`);
    drawSummaryRow(`SGST (${totals.sgstRate}%):`, `INR ${formatInrNumber(totals.sgstAmount)}`);
  }
  if (Math.abs(totals.roundOff) > 0.001) {
    const sign = totals.roundOff > 0 ? '+' : '-';
    drawSummaryRow('Round Off:', `${sign}INR ${formatInrNumber(Math.abs(totals.roundOff))}`);
  }

  const grandBandY = afterTableY + totalsBoxH - 10;
  doc.setFillColor(253, 244, 236);
  doc.rect(totalsX + 0.3, grandBandY, totalsW - 0.6, 9.7, 'F');
  doc.setDrawColor(...borderLight);
  doc.line(totalsX, grandBandY, totalsX + totalsW, grandBandY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...brandBrown);
  doc.text('Grand Total:', totalsX + 4, grandBandY + 6.4);
  doc.text(`INR ${formatInrNumber(totals.finalGrandTotal)}`, totalsX + totalsW - 4, grandBandY + 6.4, {
    align: 'right'
  });

  // Authorised Signatory
  const sigStartY = afterTableY + totalsBoxH + 5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...slateDark);
  doc.text(`For ${SELLER_COMPANY.name}`, totalsX + totalsW / 2, sigStartY + 3, { align: 'center' });

  if (sigDataUrl) {
    try {
      doc.addImage(sigDataUrl, 'PNG', totalsX + totalsW / 2 - 19, sigStartY + 5, 38, 14);
    } catch {
      // ignore signature image errors
    }
  }

  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(totalsX + 8, sigStartY + 21, totalsX + totalsW - 8, sigStartY + 21);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...slateDark);
  doc.text('Authorised Signatory', totalsX + totalsW / 2, sigStartY + 25, { align: 'center' });
  if (payload.signedByName) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...slateMuted);
    doc.text(`Prepared by: ${payload.signedByName}`, totalsX + totalsW / 2, sigStartY + 28.5, {
      align: 'center'
    });
  }

  // Page borders & Footer
  const totalPages = (doc as any).internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(180, 190, 200);
    doc.setLineWidth(0.3);
    doc.rect(7, 7, 196, 283);

    doc.setDrawColor(...brandBrown);
    doc.setLineWidth(0.35);
    doc.line(left, 281, right, 281);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...slateMuted);
    doc.text(
      `Proforma Invoice (Not a GST Tax Invoice)  |  SRK Modular Furniture Co.  |  ${SELLER_COMPANY.piPhone}`,
      left,
      285.3
    );
    doc.text(`Page ${i} of ${totalPages}`, right, 285.3, { align: 'right' });
  }

  const safeDocNo = payload.documentNo.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeBuyer = (payload.buyerCompany || payload.buyerName || 'Buyer').replace(/[^a-zA-Z0-9]/g, '_').slice(0, 28);
  return triggerPdfDownload(doc, `PI-${safeDocNo}-${safeBuyer}.pdf`);
}

/**
 * 2. Authentic Tally Prime / Tally ERP 9 GST Tax Invoice PDF — A4 Portrait
 */
export async function generateTallyTaxInvoicePDF(payload: QuotationInvoicePayload) {
  const doc = new jsPDF('p', 'mm', 'a4');
  const totals = computeInvoiceTotals(payload);
  const sigDataUrl = await fetchPublicImageAsDataUrl('/signature.png');

  const left = 10;
  const right = 200;
  const width = right - left; // 190mm
  const midX = left + width / 2; // 105mm
  const rightQuarterX = midX + width / 4; // 152.5mm

  const black: [number, number, number] = [15, 23, 42];
  const darkGray: [number, number, number] = [51, 65, 85];
  const borderCol: [number, number, number] = [30, 41, 59];

  const copyLabel = payload.invoiceCopyLabel || 'ORIGINAL FOR RECIPIENT';

  // Top Header Title (outside outer box, exact Tally layout)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(...black);
  doc.text('Tax Invoice', left + width / 2, 12.5, { align: 'center' });

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.6);
  doc.setTextColor(...darkGray);
  doc.text(`(${copyLabel})`, right, 12.5, { align: 'right' });

  const topY = 14.5;

  // Build Left Column Blocks (Seller, Consignee, Buyer)
  const leftInnerW = width / 2 - 4; // 91mm
  const measureBlockLines = (
    heading: string | null,
    primaryName: string,
    extraLines: string[]
  ): { lines: Array<{ text: string; bold?: boolean; size: number }>; height: number } => {
    const out: Array<{ text: string; bold?: boolean; size: number }> = [];
    if (heading) {
      out.push({ text: heading, bold: false, size: 7.2 });
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    const nameWrapped: string[] = doc.splitTextToSize(primaryName || '-', leftInnerW);
    nameWrapped.forEach((l) => out.push({ text: l, bold: true, size: 8.4 }));

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    extraLines.filter(Boolean).forEach((raw) => {
      const wrapped: string[] = doc.splitTextToSize(raw, leftInnerW);
      wrapped.forEach((l) => out.push({ text: l, bold: false, size: 7.5 }));
    });

    const lineStep = 3.55;
    const height = Math.max(18, 2.8 + out.length * lineStep + 1.8);
    return { lines: out, height };
  };

  const sellerBlock = measureBlockLines(null, SELLER_COMPANY.name, [
    SELLER_COMPANY.addressLine1,
    SELLER_COMPANY.addressLine2,
    `GSTIN/UIN : ${SELLER_COMPANY.gstin}`,
    `State Name : ${SELLER_COMPANY.stateName}, Code : ${SELLER_COMPANY.stateCode}`,
    `Contact : ${SELLER_COMPANY.phone}`,
    `E-Mail : ${SELLER_COMPANY.email}`
  ]);

  const useSameConsignee = payload.consigneeSameAsBuyer !== false;
  const consigneePrimary = useSameConsignee
    ? payload.buyerCompany || payload.buyerName
    : payload.consigneeCompany || payload.consigneeName || payload.buyerCompany || payload.buyerName;
  const consigneeSubName = useSameConsignee
    ? payload.buyerCompany ? `Attn: ${payload.buyerName}` : ''
    : payload.consigneeCompany && payload.consigneeName ? `Attn: ${payload.consigneeName}` : '';
  const consigneeAddr = useSameConsignee
    ? payload.buyerAddress || ''
    : payload.consigneeAddress || payload.buyerAddress || '';
  const consigneeGstin = useSameConsignee
    ? payload.buyerGstin || ''
    : payload.consigneeGstin || payload.buyerGstin || '';
  const consigneeStateName = useSameConsignee
    ? payload.buyerStateName
    : payload.consigneeStateName || payload.buyerStateName;
  const consigneeStateCode = useSameConsignee
    ? payload.buyerStateCode
    : payload.consigneeStateCode || payload.buyerStateCode;

  const consigneeBlock = measureBlockLines('Consignee (Ship to)', consigneePrimary, [
    consigneeSubName,
    consigneeAddr,
    consigneeGstin ? `GSTIN/UIN : ${consigneeGstin.toUpperCase()}` : '',
    `State Name : ${consigneeStateName}, Code : ${consigneeStateCode}`
  ]);

  const buyerPrimary = payload.buyerCompany || payload.buyerName;
  const buyerBlock = measureBlockLines('Buyer (Bill to)', buyerPrimary, [
    payload.buyerCompany ? `Attn: ${payload.buyerName}` : '',
    payload.buyerAddress || '',
    payload.buyerPhone ? `Contact : ${payload.buyerPhone}` : '',
    payload.buyerGstin ? `GSTIN/UIN : ${payload.buyerGstin.toUpperCase()}` : '',
    `State Name : ${payload.buyerStateName}, Code : ${payload.buyerStateCode}`
  ]);

  const totalLeftH = sellerBlock.height + consigneeBlock.height + buyerBlock.height;

  // Build Right Column Tally Metadata Rows (6 split rows + Terms of Delivery)
  const metaRows: Array<{
    leftLabel: string;
    leftVal: string;
    rightLabel: string;
    rightVal: string;
  }> = [
    {
      leftLabel: 'Invoice No.',
      leftVal: payload.documentNo,
      rightLabel: 'Dated',
      rightVal: formatTallyDate(payload.documentDate)
    },
    {
      leftLabel: 'Delivery Note',
      leftVal: payload.deliveryNote || '',
      rightLabel: 'Mode/Terms of Payment',
      rightVal: payload.paymentTerms || ''
    },
    {
      leftLabel: 'Reference No. & Date.',
      leftVal: `${payload.quotationNo}${payload.quotationDate ? ` dt. ${formatTallyDate(payload.quotationDate)}` : ''}`,
      rightLabel: 'Other References',
      rightVal: payload.otherReferences || ''
    },
    {
      leftLabel: "Buyer's Order No.",
      leftVal: payload.buyerOrderNo || '',
      rightLabel: 'Dated',
      rightVal: payload.buyerOrderDate ? formatTallyDate(payload.buyerOrderDate) : ''
    },
    {
      leftLabel: 'Dispatch Doc No.',
      leftVal: payload.dispatchDocNo || '',
      rightLabel: 'Delivery Note Date',
      rightVal: payload.deliveryNoteDate ? formatTallyDate(payload.deliveryNoteDate) : ''
    },
    {
      leftLabel: 'Dispatched through',
      leftVal: payload.dispatchedThrough || '',
      rightLabel: 'Destination',
      rightVal: payload.destination || payload.placeOfSupply || ''
    }
  ];

  const metaRowH = 9.5;
  const minRightH = metaRows.length * metaRowH + 16;
  const topSectionH = Math.max(totalLeftH, minRightH);

  // If Right side is slightly taller than Left side, absorb extra height into Buyer block
  const buyerBlockAdjustedH = topSectionH - sellerBlock.height - consigneeBlock.height;

  // Draw Top Split Grid Borders
  doc.setDrawColor(...borderCol);
  doc.setLineWidth(0.28);
  doc.rect(left, topY, width, topSectionH);
  doc.line(midX, topY, midX, topY + topSectionH);

  // Left Horizontal Dividers
  const sellerEndY = topY + sellerBlock.height;
  const consigneeEndY = sellerEndY + consigneeBlock.height;
  doc.line(left, sellerEndY, midX, sellerEndY);
  doc.line(left, consigneeEndY, midX, consigneeEndY);

  // Render Left Column Text
  const drawBlock = (
    block: { lines: Array<{ text: string; bold?: boolean; size: number }> },
    startY: number
  ) => {
    let currY = startY + 3.6;
    for (const ln of block.lines) {
      doc.setFont('helvetica', ln.bold ? 'bold' : 'normal');
      doc.setFontSize(ln.size);
      doc.setTextColor(...(ln.bold ? black : darkGray));
      doc.text(ln.text, left + 2.2, currY);
      currY += 3.55;
    }
  };

  drawBlock(sellerBlock, topY);
  drawBlock(consigneeBlock, sellerEndY);
  drawBlock(buyerBlock, consigneeEndY);
  void buyerBlockAdjustedH;

  // Render Right Column Metadata Grid
  const rightMetaEndY = topY + metaRows.length * metaRowH;
  doc.line(rightQuarterX, topY, rightQuarterX, rightMetaEndY);

  metaRows.forEach((row, idx) => {
    const rY = topY + idx * metaRowH;
    doc.line(midX, rY + metaRowH, right, rY + metaRowH);

    // Left cell
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...darkGray);
    doc.text(row.leftLabel, midX + 1.8, rY + 3.3);
    if (row.leftVal) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(...black);
      const valTrunc = doc.splitTextToSize(row.leftVal, width / 4 - 3.6)[0] || '';
      doc.text(valTrunc, midX + 1.8, rY + 7.4);
    }

    // Right cell
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...darkGray);
    doc.text(row.rightLabel, rightQuarterX + 1.8, rY + 3.3);
    if (row.rightVal) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.6);
      doc.setTextColor(...black);
      const valTrunc = doc.splitTextToSize(row.rightVal, width / 4 - 3.6)[0] || '';
      doc.text(valTrunc, rightQuarterX + 1.8, rY + 7.4);
    }
  });

  // Terms of Delivery cell (spans full right column width below the 6 rows)
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.setTextColor(...darkGray);
  doc.text('Terms of Delivery', midX + 1.8, rightMetaEndY + 3.4);
  if (payload.termsOfDelivery) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...black);
    const todLines: string[] = doc.splitTextToSize(payload.termsOfDelivery, width / 2 - 4);
    doc.text(todLines.slice(0, 4), midX + 1.8, rightMetaEndY + 7.4);
  }

  // Main Particulars Table — Exact Tally Columns, total width = 190mm:
  // 9 + 74 + 17 + 17 + 23 + 10 + 13 + 27 = 190mm
  const itemRows: any[][] = payload.items.map((item, idx) => {
    const specLine = item.specs && item.specs !== '-' ? `\n${item.specs}` : '';
    return [
      String(idx + 1),
      `${item.productName}${specLine}`,
      item.hsnCode || inferFurnitureHsn(item.category, item.productName),
      `${item.quantity} ${item.unit || 'Nos'}`,
      formatInrNumber(item.unitPrice),
      item.unit || 'Nos',
      item.discountPct > 0 ? `${item.discountPct} %` : '',
      formatInrNumber(item.taxableAmount)
    ];
  });

  // Subtotal separator row (subtle Tally style before tax ledgers)
  itemRows.push([
    '',
    { content: 'Taxable Value', styles: { halign: 'right', fontStyle: 'italic', textColor: darkGray } },
    '',
    '',
    '',
    '',
    '',
    { content: formatInrNumber(totals.taxableSubtotal), styles: { halign: 'right', fontStyle: 'bold' } }
  ]);

  // Output GST Ledger Rows (classic Tally right-aligned italic bold in Description column)
  if (payload.taxType === 'igst') {
    itemRows.push([
      '',
      { content: 'Output IGST', styles: { halign: 'right', fontStyle: 'bolditalic' } },
      '',
      '',
      { content: `${totals.igstRate}`, styles: { halign: 'right' } },
      '%',
      '',
      { content: formatInrNumber(totals.igstAmount), styles: { halign: 'right', fontStyle: 'bold' } }
    ]);
  } else {
    itemRows.push([
      '',
      { content: 'Output CGST', styles: { halign: 'right', fontStyle: 'bolditalic' } },
      '',
      '',
      { content: `${totals.cgstRate}`, styles: { halign: 'right' } },
      '%',
      '',
      { content: formatInrNumber(totals.cgstAmount), styles: { halign: 'right', fontStyle: 'bold' } }
    ]);
    itemRows.push([
      '',
      { content: 'Output SGST', styles: { halign: 'right', fontStyle: 'bolditalic' } },
      '',
      '',
      { content: `${totals.sgstRate}`, styles: { halign: 'right' } },
      '%',
      '',
      { content: formatInrNumber(totals.sgstAmount), styles: { halign: 'right', fontStyle: 'bold' } }
    ]);
  }

  if (Math.abs(totals.roundOff) > 0.001) {
    const signPrefix = totals.roundOff < 0 ? '(-)' : '';
    itemRows.push([
      '',
      { content: 'Round Off', styles: { halign: 'right', fontStyle: 'bolditalic' } },
      '',
      '',
      '',
      '',
      '',
      {
        content: `${signPrefix}${formatInrNumber(Math.abs(totals.roundOff))}`,
        styles: { halign: 'right', fontStyle: 'bold' }
      }
    ]);
  }

  // Grand Total Row inside table
  itemRows.push([
    '',
    { content: 'Total', styles: { halign: 'right', fontStyle: 'bold', fontSize: 8.5 } },
    '',
    { content: `${totals.totalQty} Nos`, styles: { halign: 'right', fontStyle: 'bold' } },
    '',
    '',
    '',
    {
      content: `Rs. ${formatInrNumber(totals.finalGrandTotal)}`,
      styles: { halign: 'right', fontStyle: 'bold', fontSize: 8.5 }
    }
  ]);

  autoTable(doc, {
    startY: topY + topSectionH,
    margin: { left, right: 10, top: 12, bottom: 18 },
    head: [['Sl\nNo.', 'Description of Goods', 'HSN/SAC', 'Quantity', 'Rate', 'per', 'Disc. %', 'Amount']],
    body: itemRows,
    theme: 'grid',
    headStyles: {
      fillColor: [248, 250, 252],
      textColor: black,
      fontStyle: 'bold',
      fontSize: 7.4,
      halign: 'center',
      valign: 'middle',
      lineColor: borderCol,
      lineWidth: 0.25,
      cellPadding: 1.8
    },
    styles: {
      fontSize: 7.6,
      cellPadding: { top: 1.8, right: 1.8, bottom: 1.8, left: 1.8 },
      valign: 'top',
      lineColor: borderCol,
      lineWidth: 0.25,
      textColor: black,
      fillColor: [255, 255, 255]
    },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      1: { cellWidth: 74, halign: 'left' },
      2: { cellWidth: 17, halign: 'center' },
      3: { cellWidth: 17, halign: 'right', fontStyle: 'bold' },
      4: { cellWidth: 23, halign: 'right' },
      5: { cellWidth: 10, halign: 'center' },
      6: { cellWidth: 13, halign: 'right' },
      7: { cellWidth: 27, halign: 'right', fontStyle: 'bold' }
    },
    didParseCell: (data) => {
      // Highlight the Total row slightly with crisp border weight
      if (data.section === 'body' && data.row.index === itemRows.length - 1) {
        data.cell.styles.fillColor = [248, 250, 252];
      }
    }
  });

  let currY = (doc as any).lastAutoTable.finalY;

  // Amount Chargeable (in words) Box
  const amountWordsStr = amountToIndianWords(totals.finalGrandTotal);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  const amtWordsLines: string[] = doc.splitTextToSize(amountWordsStr, width - 8);
  const amtWordsH = 6.2 + amtWordsLines.length * 3.8;

  if (currY + amtWordsH + 35 > 282) {
    doc.addPage();
    currY = 12;
  }

  doc.setDrawColor(...borderCol);
  doc.setLineWidth(0.25);
  doc.rect(left, currY, width, amtWordsH);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.1);
  doc.setTextColor(...darkGray);
  doc.text('Amount Chargeable (in words)', left + 2, currY + 3.6);
  doc.setFont('helvetica', 'italic');
  doc.text('E. & O.E', right - 2, currY + 3.6, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.9);
  doc.setTextColor(...black);
  doc.text(amtWordsLines, left + 2, currY + 7.8);
  currY += amtWordsH;

  // Tally HSN/SAC Tax Analysis Summary Table (190mm exact width)
  if (payload.taxType === 'igst') {
    const hsnBody: any[][] = totals.hsnGroups.map((g) => [
      g.hsn,
      formatInrNumber(g.taxableValue),
      `${g.igstRate}%`,
      formatInrNumber(g.igstAmount),
      formatInrNumber(g.totalTax)
    ]);
    hsnBody.push([
      { content: 'Total', styles: { halign: 'right', fontStyle: 'bold' } },
      { content: formatInrNumber(totals.taxableSubtotal), styles: { fontStyle: 'bold' } },
      '',
      { content: formatInrNumber(totals.igstAmount), styles: { fontStyle: 'bold' } },
      { content: formatInrNumber(totals.totalTax), styles: { fontStyle: 'bold' } }
    ]);

    autoTable(doc, {
      startY: currY,
      margin: { left, right: 10, top: 12, bottom: 18 },
      head: [
        [
          { content: 'HSN/SAC', rowSpan: 2, styles: { valign: 'middle', halign: 'center' } },
          { content: 'Taxable\nValue', rowSpan: 2, styles: { valign: 'middle', halign: 'right' } },
          { content: 'Integrated Tax', colSpan: 2, styles: { halign: 'center' } },
          { content: 'Total\nTax Amount', rowSpan: 2, styles: { valign: 'middle', halign: 'right' } }
        ],
        [
          { content: 'Rate', styles: { halign: 'center' } },
          { content: 'Amount', styles: { halign: 'right' } }
        ]
      ],
      body: hsnBody,
      theme: 'grid',
      headStyles: {
        fillColor: [248, 250, 252],
        textColor: black,
        fontStyle: 'bold',
        fontSize: 7.2,
        lineColor: borderCol,
        lineWidth: 0.25,
        cellPadding: 1.5
      },
      styles: {
        fontSize: 7.4,
        cellPadding: 1.5,
        lineColor: borderCol,
        lineWidth: 0.25,
        textColor: black,
        fillColor: [255, 255, 255]
      },
      columnStyles: {
        0: { cellWidth: 34, halign: 'left' },
        1: { cellWidth: 52, halign: 'right' },
        2: { cellWidth: 26, halign: 'center' },
        3: { cellWidth: 38, halign: 'right' },
        4: { cellWidth: 40, halign: 'right' }
      }
    });
  } else {
    const hsnBody: any[][] = totals.hsnGroups.map((g) => [
      g.hsn,
      formatInrNumber(g.taxableValue),
      `${g.cgstRate}%`,
      formatInrNumber(g.cgstAmount),
      `${g.sgstRate}%`,
      formatInrNumber(g.sgstAmount),
      formatInrNumber(g.totalTax)
    ]);
    hsnBody.push([
      { content: 'Total', styles: { halign: 'right', fontStyle: 'bold' } },
      { content: formatInrNumber(totals.taxableSubtotal), styles: { fontStyle: 'bold' } },
      '',
      { content: formatInrNumber(totals.cgstAmount), styles: { fontStyle: 'bold' } },
      '',
      { content: formatInrNumber(totals.sgstAmount), styles: { fontStyle: 'bold' } },
      { content: formatInrNumber(totals.totalTax), styles: { fontStyle: 'bold' } }
    ]);

    autoTable(doc, {
      startY: currY,
      margin: { left, right: 10, top: 12, bottom: 18 },
      head: [
        [
          { content: 'HSN/SAC', rowSpan: 2, styles: { valign: 'middle', halign: 'center' } },
          { content: 'Taxable\nValue', rowSpan: 2, styles: { valign: 'middle', halign: 'right' } },
          { content: 'Central Tax', colSpan: 2, styles: { halign: 'center' } },
          { content: 'State Tax', colSpan: 2, styles: { halign: 'center' } },
          { content: 'Total\nTax Amount', rowSpan: 2, styles: { valign: 'middle', halign: 'right' } }
        ],
        [
          { content: 'Rate', styles: { halign: 'center' } },
          { content: 'Amount', styles: { halign: 'right' } },
          { content: 'Rate', styles: { halign: 'center' } },
          { content: 'Amount', styles: { halign: 'right' } }
        ]
      ],
      body: hsnBody,
      theme: 'grid',
      headStyles: {
        fillColor: [248, 250, 252],
        textColor: black,
        fontStyle: 'bold',
        fontSize: 7.2,
        lineColor: borderCol,
        lineWidth: 0.25,
        cellPadding: 1.5
      },
      styles: {
        fontSize: 7.4,
        cellPadding: 1.5,
        lineColor: borderCol,
        lineWidth: 0.25,
        textColor: black,
        fillColor: [255, 255, 255]
      },
      columnStyles: {
        0: { cellWidth: 26, halign: 'left' },
        1: { cellWidth: 38, halign: 'right' },
        2: { cellWidth: 18, halign: 'center' },
        3: { cellWidth: 28, halign: 'right' },
        4: { cellWidth: 18, halign: 'center' },
        5: { cellWidth: 28, halign: 'right' },
        6: { cellWidth: 34, halign: 'right' }
      }
    });
  }

  currY = (doc as any).lastAutoTable.finalY;

  // Tax Amount (in words) + Bottom Split Declaration/Bank/Signature Box
  const taxWordsStr = amountToIndianWords(totals.totalTax);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  const taxWordsLines: string[] = doc.splitTextToSize(taxWordsStr, width - 44);
  const taxWordsBoxH = Math.max(7.2, 3.6 + taxWordsLines.length * 3.6);
  const footerBoxH = 44;

  if (currY + taxWordsBoxH + footerBoxH + 12 > 286) {
    doc.addPage();
    currY = 12;
  }

  // Tax Amount in Words row
  doc.setDrawColor(...borderCol);
  doc.setLineWidth(0.25);
  doc.rect(left, currY, width, taxWordsBoxH);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.3);
  doc.setTextColor(...darkGray);
  doc.text('Tax Amount (in words)  :', left + 2, currY + 4.6);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...black);
  doc.text(taxWordsLines, left + 35, currY + 4.6);
  currY += taxWordsBoxH;

  // Bottom Split Box (Left: PAN + Declaration; Right: Bank Details + Signatory)
  doc.setDrawColor(...borderCol);
  doc.setLineWidth(0.25);
  doc.rect(left, currY, width, footerBoxH);
  doc.line(midX, currY, midX, currY + footerBoxH);

  // Left Side: Company's PAN + Declaration
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(...darkGray);
  doc.text("Company's PAN  :", left + 2.2, currY + 5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...black);
  doc.text(SELLER_COMPANY.pan, left + 27, currY + 5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(...black);
  doc.text('Declaration', left + 2.2, currY + 13);
  doc.setLineWidth(0.2);
  doc.line(left + 2.2, currY + 13.7, left + 17.5, currY + 13.7);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(...darkGray);
  const declLines: string[] = doc.splitTextToSize(
    'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.',
    width / 2 - 5
  );
  doc.text(declLines, left + 2.2, currY + 17.8);

  if (payload.notes) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.6);
    const notePreview: string[] = doc.splitTextToSize(`Remarks: ${payload.notes.replace(/\n+/g, ' ')}`, width / 2 - 5);
    doc.text(notePreview.slice(0, 3), left + 2.2, currY + 31);
  }

  // Right Side Top Half: Company's Bank Details
  const bankDividerY = currY + 21.5;
  doc.setLineWidth(0.25);
  doc.line(midX, bankDividerY, right, bankDividerY);

  const bank = {
    accountName: payload.bankDetails?.accountName || SELLER_COMPANY.bank.accountName,
    bankName: payload.bankDetails?.bankName || SELLER_COMPANY.bank.bankName,
    accountNo: payload.bankDetails?.accountNo || SELLER_COMPANY.bank.accountNo,
    ifscCode: payload.bankDetails?.ifscCode || SELLER_COMPANY.bank.ifscCode,
    branch: payload.bankDetails?.branch || SELLER_COMPANY.bank.branch
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.3);
  doc.setTextColor(...black);
  doc.text("Company's Bank Details", midX + 2.2, currY + 4.2);

  const drawTallyBankLine = (label: string, val: string, y: number) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.1);
    doc.setTextColor(...darkGray);
    doc.text(label, midX + 2.2, y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...black);
    doc.text(`: ${val}`, midX + 28, y);
  };
  drawTallyBankLine("A/c Holder's Name", bank.accountName, currY + 8.3);
  drawTallyBankLine('Bank Name', bank.bankName, currY + 12.1);
  drawTallyBankLine('A/c No.', bank.accountNo, currY + 15.9);
  drawTallyBankLine('Branch & IFS Code', `${bank.branch} & ${bank.ifscCode}`, currY + 19.7);

  // Right Side Bottom Half: for SRK MODULAR FURNITURE CO. + Signature + Authorised Signatory
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(...black);
  doc.text(`for ${SELLER_COMPANY.name}`, right - 2.5, bankDividerY + 4.3, { align: 'right' });

  if (sigDataUrl) {
    try {
      doc.addImage(sigDataUrl, 'PNG', right - 38, bankDividerY + 5.5, 34, 11.5);
    } catch {
      // ignore signature image errors
    }
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(...black);
  doc.text('Authorised Signatory', right - 2.5, currY + footerBoxH - 2.4, { align: 'right' });

  // Classic Tally Jurisdiction & Computer Generated Footer
  const totalPages = (doc as any).internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.3);
    doc.setTextColor(...black);
    doc.text(
      `SUBJECT TO ${SELLER_COMPANY.jurisdiction} JURISDICTION`,
      left + width / 2,
      286,
      { align: 'center' }
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...darkGray);
    doc.text(
      totalPages > 1
        ? `This is a Computer Generated Invoice   |   Page ${i} of ${totalPages}`
        : 'This is a Computer Generated Invoice',
      left + width / 2,
      290,
      { align: 'center' }
    );
  }

  const safeDocNo = payload.documentNo.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeBuyer = (payload.buyerCompany || payload.buyerName || 'Buyer').replace(/[^a-zA-Z0-9]/g, '_').slice(0, 28);
  return triggerPdfDownload(doc, `TaxInvoice-Tally-${safeDocNo}-${safeBuyer}.pdf`);
}
