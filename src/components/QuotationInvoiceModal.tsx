import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  FileSpreadsheet,
  ReceiptText,
  Download,
  Loader2,
  ChevronDown,
  ChevronUp,
  Building2,
  Truck,
  Landmark,
  CheckCircle2
} from 'lucide-react';
import {
  SavedQuotation,
  GstTaxType,
  generateDefaultPiNo,
  generateDefaultTaxInvoiceNo,
  updateQuotation
} from '../lib/quotations';
import {
  INDIAN_GST_STATES,
  SELLER_COMPANY,
  detectTaxTypeFromGstin,
  inferFurnitureHsn,
  resolveIndianStateFromGstin,
  generateProformaInvoicePDF,
  generateTallyTaxInvoicePDF,
  QuotationInvoicePayload
} from '../lib/quotationInvoicePdf';

export type InvoiceDocumentMode = 'pi' | 'tax_invoice';

interface QuotationInvoiceModalProps {
  quotation: SavedQuotation | null;
  initialMode: InvoiceDocumentMode;
  onClose: () => void;
  signerName?: string;
  signerEmail?: string;
}

const COPY_LABELS = [
  'ORIGINAL FOR RECIPIENT',
  'DUPLICATE FOR TRANSPORTER',
  'TRIPLICATE FOR SUPPLIER'
];

export function QuotationInvoiceModal({
  quotation,
  initialMode,
  onClose,
  signerName,
  signerEmail
}: QuotationInvoiceModalProps) {
  const [mode, setMode] = useState<InvoiceDocumentMode>(initialMode);
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showDispatchSection, setShowDispatchSection] = useState(false);
  const [showHsnBankSection, setShowHsnBankSection] = useState(false);

  // Core document fields
  const [piNo, setPiNo] = useState('');
  const [piDate, setPiDate] = useState('');
  const [taxInvoiceNo, setTaxInvoiceNo] = useState('');
  const [taxInvoiceDate, setTaxInvoiceDate] = useState('');
  const [invoiceCopyLabel, setInvoiceCopyLabel] = useState(COPY_LABELS[0]);

  // Buyer & GST fields
  const [buyerGstin, setBuyerGstin] = useState('');
  const [buyerAddress, setBuyerAddress] = useState('');
  const [buyerStateCode, setBuyerStateCode] = useState('08');
  const [placeOfSupply, setPlaceOfSupply] = useState('Rajasthan (08)');
  const [taxType, setTaxType] = useState<GstTaxType>('cgst_sgst');
  const [roundOffEnabled, setRoundOffEnabled] = useState(true);
  const [paymentTerms, setPaymentTerms] = useState('');

  // Consignee
  const [consigneeSameAsBuyer, setConsigneeSameAsBuyer] = useState(true);
  const [consigneeName, setConsigneeName] = useState('');
  const [consigneeCompany, setConsigneeCompany] = useState('');
  const [consigneeAddress, setConsigneeAddress] = useState('');
  const [consigneeGstin, setConsigneeGstin] = useState('');

  // Tally Dispatch & Order fields
  const [buyerOrderNo, setBuyerOrderNo] = useState('');
  const [buyerOrderDate, setBuyerOrderDate] = useState('');
  const [deliveryNote, setDeliveryNote] = useState('');
  const [deliveryNoteDate, setDeliveryNoteDate] = useState('');
  const [dispatchDocNo, setDispatchDocNo] = useState('');
  const [dispatchedThrough, setDispatchedThrough] = useState('');
  const [destination, setDestination] = useState('');
  const [otherReferences, setOtherReferences] = useState('');
  const [termsOfDelivery, setTermsOfDelivery] = useState('');

  // Per-item HSN overrides & Bank details
  const [itemHsnMap, setItemHsnMap] = useState<Record<string, string>>({});
  const [bankAccountName, setBankAccountName] = useState<string>(SELLER_COMPANY.bank.accountName);
  const [bankName, setBankName] = useState<string>(SELLER_COMPANY.bank.bankName);
  const [bankAccountNo, setBankAccountNo] = useState<string>(SELLER_COMPANY.bank.accountNo);
  const [bankIfsc, setBankIfsc] = useState<string>(SELLER_COMPANY.bank.ifscCode);
  const [bankBranch, setBankBranch] = useState<string>(SELLER_COMPANY.bank.branch);

  useEffect(() => {
    if (!quotation) return;
    setMode(initialMode);
    setErrorMsg(null);
    setShowDispatchSection(initialMode === 'tax_invoice');
    setShowHsnBankSection(false);

    const todayIso = new Date().toISOString().split('T')[0];
    const meta = quotation.invoiceMeta || {};

    setPiNo(quotation.piNo || generateDefaultPiNo(quotation.quotationNo));
    setPiDate(quotation.piDate || todayIso);
    setTaxInvoiceNo(
      quotation.taxInvoiceNo || generateDefaultTaxInvoiceNo(quotation.quotationNo, todayIso)
    );
    setTaxInvoiceDate(quotation.taxInvoiceDate || todayIso);
    setInvoiceCopyLabel(meta.invoiceCopyLabel || COPY_LABELS[0]);

    const gst = (quotation.gstNumber || '').trim().toUpperCase();
    setBuyerGstin(gst);
    setBuyerAddress(quotation.address || '');

    const resolvedState = meta.buyerStateCode
      ? INDIAN_GST_STATES.find((s) => s.code === meta.buyerStateCode) ||
        resolveIndianStateFromGstin(gst)
      : resolveIndianStateFromGstin(gst);

    setBuyerStateCode(resolvedState.code);
    setPlaceOfSupply(meta.placeOfSupply || `${resolvedState.name} (${resolvedState.code})`);
    setTaxType(meta.taxType || detectTaxTypeFromGstin(gst, resolvedState.code));
    setRoundOffEnabled(meta.roundOffEnabled !== false);
    setPaymentTerms(
      meta.paymentMode || quotation.paymentTerms || '50% Advance, 50% Before Dispatch'
    );

    setConsigneeSameAsBuyer(meta.consigneeSameAsBuyer !== false);
    setConsigneeName(meta.consigneeName || '');
    setConsigneeCompany(meta.consigneeCompany || '');
    setConsigneeAddress(meta.consigneeAddress || '');
    setConsigneeGstin(meta.consigneeGstin || '');

    setBuyerOrderNo(meta.buyerOrderNo || '');
    setBuyerOrderDate(meta.buyerOrderDate || '');
    setDeliveryNote(meta.deliveryNote || '');
    setDeliveryNoteDate(meta.deliveryNoteDate || '');
    setDispatchDocNo(meta.dispatchDocNo || '');
    setDispatchedThrough(meta.dispatchedThrough || '');
    setDestination(meta.destination || '');
    setOtherReferences(meta.otherReferences || quotation.piNo || '');
    setTermsOfDelivery(meta.termsOfDelivery || '10-15 business days from confirmation');

    const nextHsnMap: Record<string, string> = {};
    (quotation.items || []).forEach((it, idx) => {
      const key = it.id || String(idx);
      nextHsnMap[key] =
        meta.itemHsnMap?.[key] ||
        it.hsnCode ||
        inferFurnitureHsn(it.category, it.productName);
    });
    setItemHsnMap(nextHsnMap);

    setBankAccountName(meta.bankAccountName || SELLER_COMPANY.bank.accountName);
    setBankName(meta.bankName || SELLER_COMPANY.bank.bankName);
    setBankAccountNo(meta.bankAccountNo || SELLER_COMPANY.bank.accountNo);
    setBankIfsc(meta.bankIfsc || SELLER_COMPANY.bank.ifscCode);
    setBankBranch(meta.bankBranch || SELLER_COMPANY.bank.branch);
  }, [quotation, initialMode]);

  const handleBuyerGstinChange = (rawVal: string) => {
    const clean = rawVal.toUpperCase();
    setBuyerGstin(clean);
    if (clean.length >= 2) {
      const prefix = clean.slice(0, 2);
      const matched = INDIAN_GST_STATES.find((s) => s.code === prefix);
      if (matched) {
        setBuyerStateCode(matched.code);
        setPlaceOfSupply(`${matched.name} (${matched.code})`);
        setTaxType(matched.code === SELLER_COMPANY.stateCode ? 'cgst_sgst' : 'igst');
      }
    }
  };

  const handleStateChange = (code: string) => {
    setBuyerStateCode(code);
    const matched = INDIAN_GST_STATES.find((s) => s.code === code);
    if (matched) {
      setPlaceOfSupply(`${matched.name} (${matched.code})`);
    }
    setTaxType(code === SELLER_COMPANY.stateCode ? 'cgst_sgst' : 'igst');
  };

  const gstRate = typeof quotation?.gstRate === 'number' ? quotation.gstRate : 18;

  const liveTotals = useMemo(() => {
    if (!quotation) {
      return { taxable: 0, cgst: 0, sgst: 0, igst: 0, roundOff: 0, grandTotal: 0 };
    }
    const taxable = Number(
      (quotation.items || [])
        .reduce((sum, it) => {
          const amt =
            typeof it.amount === 'number'
              ? it.amount
              : it.unitPrice * it.quantity * (1 - (it.discountPct || 0) / 100);
          return sum + amt;
        }, 0)
        .toFixed(2)
    );
    const isIgst = taxType === 'igst';
    const cgst = isIgst ? 0 : Number(((taxable * (gstRate / 2)) / 100).toFixed(2));
    const sgst = isIgst ? 0 : Number(((taxable * (gstRate / 2)) / 100).toFixed(2));
    const igst = isIgst ? Number(((taxable * gstRate) / 100).toFixed(2)) : 0;
    const exact = Number((taxable + cgst + sgst + igst).toFixed(2));
    const rounded = roundOffEnabled ? Math.round(exact) : exact;
    const roundOff = Number((rounded - exact).toFixed(2));
    return {
      taxable,
      cgst,
      sgst,
      igst,
      roundOff,
      grandTotal: Number((exact + roundOff).toFixed(2))
    };
  }, [quotation, taxType, gstRate, roundOffEnabled]);

  if (!quotation) return null;

  const selectedState =
    INDIAN_GST_STATES.find((s) => s.code === buyerStateCode) || {
      code: SELLER_COMPANY.stateCode,
      name: SELLER_COMPANY.stateName
    };

  const handleGenerateAndDownload = async (e: React.FormEvent) => {
    e.preventDefault();
    const docNo = (mode === 'pi' ? piNo : taxInvoiceNo).trim();
    const docDate = (mode === 'pi' ? piDate : taxInvoiceDate).trim();

    if (!docNo) {
      setErrorMsg(
        mode === 'pi' ? 'Please enter a Proforma Invoice number.' : 'Please enter a Tax Invoice number.'
      );
      return;
    }

    setIsGenerating(true);
    setErrorMsg(null);

    try {
      const consigneeState = consigneeSameAsBuyer
        ? selectedState
        : resolveIndianStateFromGstin(consigneeGstin);

      const lineItems = (quotation.items || []).map((it, idx) => {
        const key = it.id || String(idx);
        const hsn = (itemHsnMap[key] || it.hsnCode || inferFurnitureHsn(it.category, it.productName)).trim() || '9403';
        const taxableAmt =
          typeof it.amount === 'number'
            ? it.amount
            : it.unitPrice * it.quantity * (1 - (it.discountPct || 0) / 100);
        return {
          productName: it.productName,
          category: it.category,
          specs: it.defaultSpecs || '',
          hsnCode: hsn,
          quantity: it.quantity || 1,
          unit: 'Nos',
          unitPrice: it.unitPrice || 0,
          discountPct: it.discountPct || 0,
          taxableAmount: Number(taxableAmt.toFixed(2))
        };
      });

      const payload: QuotationInvoicePayload = {
        documentNo: docNo,
        documentDate: docDate || new Date().toISOString().split('T')[0],
        quotationNo: quotation.quotationNo,
        quotationDate: quotation.quotationDate,
        validTillDate: quotation.validTillDate,
        buyerName: quotation.buyerName,
        buyerCompany: quotation.companyName || '',
        buyerAddress: buyerAddress.trim(),
        buyerPhone: quotation.mobileNumber,
        buyerEmail: quotation.email || '',
        buyerGstin: buyerGstin.trim().toUpperCase(),
        buyerStateName: selectedState.name,
        buyerStateCode: selectedState.code,
        consigneeSameAsBuyer,
        consigneeName: consigneeName.trim(),
        consigneeCompany: consigneeCompany.trim(),
        consigneeAddress: consigneeAddress.trim(),
        consigneeGstin: consigneeGstin.trim().toUpperCase(),
        consigneeStateName: consigneeState.name,
        consigneeStateCode: consigneeState.code,
        placeOfSupply: placeOfSupply.trim() || `${selectedState.name} (${selectedState.code})`,
        taxType,
        gstRate,
        roundOffEnabled,
        paymentTerms: paymentTerms.trim(),
        notes: quotation.notes,
        buyerOrderNo: buyerOrderNo.trim(),
        buyerOrderDate: buyerOrderDate.trim(),
        deliveryNote: deliveryNote.trim(),
        deliveryNoteDate: deliveryNoteDate.trim(),
        dispatchDocNo: dispatchDocNo.trim(),
        dispatchedThrough: dispatchedThrough.trim(),
        destination: destination.trim(),
        otherReferences: otherReferences.trim() || (mode === 'tax_invoice' && quotation.piNo ? `PI: ${quotation.piNo}` : ''),
        termsOfDelivery: termsOfDelivery.trim(),
        invoiceCopyLabel,
        signedByName: quotation.signedByName || signerName,
        signedByEmail: quotation.signedByEmail || signerEmail,
        bankDetails: {
          accountName: bankAccountName.trim(),
          bankName: bankName.trim(),
          accountNo: bankAccountNo.trim(),
          ifscCode: bankIfsc.trim().toUpperCase(),
          branch: bankBranch.trim()
        },
        items: lineItems
      };

      // Generate & trigger PDF download
      if (mode === 'pi') {
        await generateProformaInvoicePDF(payload);
      } else {
        await generateTallyTaxInvoicePDF(payload);
      }

      // Persist metadata & invoice numbers back to Firestore quotation
      const updatedItems = (quotation.items || []).map((it, idx) => {
        const key = it.id || String(idx);
        return {
          ...it,
          hsnCode: itemHsnMap[key] || it.hsnCode || inferFurnitureHsn(it.category, it.productName)
        };
      });

      const nowIso = new Date().toISOString();
      const updates: Partial<SavedQuotation> = {
        gstNumber: buyerGstin.trim().toUpperCase(),
        address: buyerAddress.trim(),
        items: updatedItems,
        invoiceMeta: {
          taxType,
          placeOfSupply: placeOfSupply.trim(),
          buyerStateCode: selectedState.code,
          buyerStateName: selectedState.name,
          consigneeSameAsBuyer,
          consigneeName: consigneeName.trim(),
          consigneeCompany: consigneeCompany.trim(),
          consigneeAddress: consigneeAddress.trim(),
          consigneeGstin: consigneeGstin.trim().toUpperCase(),
          consigneeStateCode: consigneeState.code,
          consigneeStateName: consigneeState.name,
          buyerOrderNo: buyerOrderNo.trim(),
          buyerOrderDate: buyerOrderDate.trim(),
          deliveryNote: deliveryNote.trim(),
          deliveryNoteDate: deliveryNoteDate.trim(),
          dispatchDocNo: dispatchDocNo.trim(),
          dispatchedThrough: dispatchedThrough.trim(),
          destination: destination.trim(),
          otherReferences: otherReferences.trim(),
          termsOfDelivery: termsOfDelivery.trim(),
          paymentMode: paymentTerms.trim(),
          invoiceCopyLabel,
          roundOffEnabled,
          itemHsnMap,
          bankAccountName: bankAccountName.trim(),
          bankName: bankName.trim(),
          bankAccountNo: bankAccountNo.trim(),
          bankIfsc: bankIfsc.trim().toUpperCase(),
          bankBranch: bankBranch.trim()
        }
      };

      if (mode === 'pi') {
        updates.piNo = docNo;
        updates.piDate = docDate;
        updates.piGeneratedAt = nowIso;
      } else {
        updates.taxInvoiceNo = docNo;
        updates.taxInvoiceDate = docDate;
        updates.taxInvoiceGeneratedAt = nowIso;
      }

      await updateQuotation(quotation.docId || quotation.id, updates);
      onClose();
    } catch (err) {
      console.error('Failed to generate invoice PDF:', err);
      setErrorMsg('Could not generate the PDF. Please check the fields and try again.');
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[95] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden my-auto">
        {/* Top Modal Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/80">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                {quotation.quotationNo}
              </span>
              <span className="text-xs text-slate-500 truncate">
                {quotation.companyName || quotation.buyerName}
              </span>
            </div>
            <h3 className="text-lg font-bold text-slate-900 mt-1">
              {mode === 'pi'
                ? 'Generate Proforma Invoice (PI)'
                : 'Generate GST Tax Invoice (Tally Format)'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-lg transition-colors cursor-pointer shrink-0"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="px-5 pt-3 pb-2 bg-white border-b border-slate-100">
          <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setMode('pi')}
              className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                mode === 'pi'
                  ? 'bg-white text-amber-800 shadow-xs ring-1 ring-amber-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileSpreadsheet className="w-4 h-4 shrink-0" />
              <span>Proforma Invoice (PI)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('tax_invoice');
                setShowDispatchSection(true);
              }}
              className={`flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                mode === 'tax_invoice'
                  ? 'bg-white text-emerald-800 shadow-xs ring-1 ring-emerald-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ReceiptText className="w-4 h-4 shrink-0" />
              <span>Tax Invoice (Tally Format)</span>
            </button>
          </div>
        </div>

        {/* Scrollable Form Body */}
        <form id="quotation-invoice-form" onSubmit={handleGenerateAndDownload} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {errorMsg && (
            <div className="px-3.5 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700">
              {errorMsg}
            </div>
          )}

          {/* Section 1: Document Number, Date & Tax Type */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {mode === 'pi' ? 'Proforma Invoice No.' : 'Tax Invoice No.'}
              </label>
              <input
                type="text"
                required
                value={mode === 'pi' ? piNo : taxInvoiceNo}
                onChange={(e) =>
                  mode === 'pi' ? setPiNo(e.target.value) : setTaxInvoiceNo(e.target.value)
                }
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {mode === 'pi' ? 'PI Date' : 'Invoice Dated'}
              </label>
              <input
                type="date"
                required
                value={mode === 'pi' ? piDate : taxInvoiceDate}
                onChange={(e) =>
                  mode === 'pi' ? setPiDate(e.target.value) : setTaxInvoiceDate(e.target.value)
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {mode === 'tax_invoice' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tally Copy Label
                </label>
                <select
                  value={invoiceCopyLabel}
                  onChange={(e) => setInvoiceCopyLabel(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {COPY_LABELS.map((lbl) => (
                    <option key={lbl} value={lbl}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Buyer PO / Order Ref
                </label>
                <input
                  type="text"
                  placeholder="Optional PO number"
                  value={buyerOrderNo}
                  onChange={(e) => setBuyerOrderNo(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            )}
          </div>

          {/* Section 2: Buyer GSTIN, State, Tax Type & Payment Terms */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 uppercase tracking-wider">
                <Building2 className="w-3.5 h-3.5 text-indigo-600" />
                <span>Buyer GST & Tax Scheme</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTaxType('cgst_sgst')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition-colors cursor-pointer ${
                    taxType === 'cgst_sgst'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-slate-600 border-slate-300 hover:border-slate-400'
                  }`}
                >
                  CGST {gstRate / 2}% + SGST {gstRate / 2}%
                </button>
                <button
                  type="button"
                  onClick={() => setTaxType('igst')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition-colors cursor-pointer ${
                    taxType === 'igst'
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white text-slate-600 border-slate-300 hover:border-slate-400'
                  }`}
                >
                  IGST {gstRate}%
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Buyer GSTIN / UIN
                </label>
                <input
                  type="text"
                  maxLength={15}
                  placeholder="e.g. 08AAIPM7265R1ZR"
                  value={buyerGstin}
                  onChange={(e) => handleBuyerGstinChange(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm font-mono uppercase bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Buyer State (Code)
                </label>
                <select
                  value={buyerStateCode}
                  onChange={(e) => handleStateChange(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {INDIAN_GST_STATES.map((st) => (
                    <option key={st.code} value={st.code}>
                      {st.code} - {st.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Place of Supply
                </label>
                <input
                  type="text"
                  value={placeOfSupply}
                  onChange={(e) => setPlaceOfSupply(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Buyer Billing Address
                </label>
                <input
                  type="text"
                  placeholder="Street, City, State, PIN"
                  value={buyerAddress}
                  onChange={(e) => setBuyerAddress(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Mode / Terms of Payment
                </label>
                <input
                  type="text"
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={roundOffEnabled}
                  onChange={(e) => setRoundOffEnabled(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Auto Round-Off Grand Total to nearest Rupee</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consigneeSameAsBuyer}
                  onChange={(e) => setConsigneeSameAsBuyer(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Consignee (Ship To) same as Buyer</span>
              </label>
            </div>

            {!consigneeSameAsBuyer && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-200">
                <input
                  type="text"
                  placeholder="Consignee Company / Name"
                  value={consigneeCompany}
                  onChange={(e) => setConsigneeCompany(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  placeholder="Consignee Contact Person"
                  value={consigneeName}
                  onChange={(e) => setConsigneeName(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  placeholder="Consignee Shipping Address"
                  value={consigneeAddress}
                  onChange={(e) => setConsigneeAddress(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  maxLength={15}
                  placeholder="Consignee GSTIN (optional)"
                  value={consigneeGstin}
                  onChange={(e) => setConsigneeGstin(e.target.value.toUpperCase())}
                  className="px-3 py-1.5 text-xs font-mono uppercase bg-white border border-slate-300 rounded-lg"
                />
              </div>
            )}
          </div>

          {/* Section 3: Collapsible Tally Dispatch & Order Details */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowDispatchSection((v) => !v)}
              className="w-full px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100/80 flex items-center justify-between text-xs font-bold text-slate-700 cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5 text-slate-500" />
                <span>Order, Dispatch & Tally Metadata (Optional)</span>
              </span>
              {showDispatchSection ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>
            {showDispatchSection && (
              <div className="p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-white border-t border-slate-200">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Buyer&apos;s Order No.
                  </label>
                  <input
                    type="text"
                    placeholder="PO / Order No."
                    value={buyerOrderNo}
                    onChange={(e) => setBuyerOrderNo(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Order Dated
                  </label>
                  <input
                    type="date"
                    value={buyerOrderDate}
                    onChange={(e) => setBuyerOrderDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Other References
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. PI No / E-Way Ref"
                    value={otherReferences}
                    onChange={(e) => setOtherReferences(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Delivery Note
                  </label>
                  <input
                    type="text"
                    placeholder="Challan / Note No."
                    value={deliveryNote}
                    onChange={(e) => setDeliveryNote(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Delivery Note Date
                  </label>
                  <input
                    type="date"
                    value={deliveryNoteDate}
                    onChange={(e) => setDeliveryNoteDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Dispatch Doc No. (LR / GR)
                  </label>
                  <input
                    type="text"
                    placeholder="LR / GR / E-Way No."
                    value={dispatchDocNo}
                    onChange={(e) => setDispatchDocNo(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Dispatched Through
                  </label>
                  <input
                    type="text"
                    placeholder="Transport / Vehicle No."
                    value={dispatchedThrough}
                    onChange={(e) => setDispatchedThrough(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Destination
                  </label>
                  <input
                    type="text"
                    placeholder="City / Site Location"
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Terms of Delivery
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Ex-Factory Jaipur"
                    value={termsOfDelivery}
                    onChange={(e) => setTermsOfDelivery(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Section 4: Collapsible HSN/SAC Codes & Bank Details */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowHsnBankSection((v) => !v)}
              className="w-full px-3.5 py-2.5 bg-slate-50 hover:bg-slate-100/80 flex items-center justify-between text-xs font-bold text-slate-700 cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <Landmark className="w-3.5 h-3.5 text-slate-500" />
                <span>
                  HSN/SAC Codes ({(quotation.items || []).length} items) &amp; Bank Details
                </span>
              </span>
              {showHsnBankSection ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>

            {showHsnBankSection && (
              <div className="p-3.5 space-y-3 bg-white border-t border-slate-200">
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-600 uppercase">
                    Item HSN / SAC Codes (Default: 9403 Furniture, 9401 Chairs)
                  </div>
                  {(quotation.items || []).map((it, idx) => {
                    const key = it.id || String(idx);
                    return (
                      <div
                        key={key}
                        className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 last:border-b-0"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-slate-800 truncate">
                            {idx + 1}. {it.productName}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {it.category} · Qty {it.quantity}
                          </div>
                        </div>
                        <input
                          type="text"
                          value={itemHsnMap[key] || ''}
                          onChange={(e) =>
                            setItemHsnMap((prev) => ({ ...prev, [key]: e.target.value }))
                          }
                          placeholder="9403"
                          className="w-24 px-2 py-1 text-xs font-mono text-center border border-slate-300 rounded-md"
                        />
                      </div>
                    );
                  })}
                </div>

                <div className="pt-2 border-t border-slate-200 space-y-2">
                  <div className="text-[11px] font-bold text-slate-600 uppercase">
                    Company Bank Details
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="Account Holder Name"
                      value={bankAccountName}
                      onChange={(e) => setBankAccountName(e.target.value)}
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      placeholder="Bank Name"
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      placeholder="Account Number"
                      value={bankAccountNo}
                      onChange={(e) => setBankAccountNo(e.target.value)}
                      className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="IFSC Code"
                        value={bankIfsc}
                        onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                        className="px-2.5 py-1.5 text-xs font-mono uppercase border border-slate-300 rounded-lg"
                      />
                      <input
                        type="text"
                        placeholder="Branch"
                        value={bankBranch}
                        onChange={(e) => setBankBranch(e.target.value)}
                        className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </form>

        {/* Live Totals Footer & CTA */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <div>
              <span className="text-slate-500">Taxable: </span>
              <span className="font-mono font-semibold text-slate-800">
                ₹{liveTotals.taxable.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>
            {taxType === 'igst' ? (
              <div>
                <span className="text-slate-500">IGST ({gstRate}%): </span>
                <span className="font-mono font-semibold text-slate-800">
                  ₹{liveTotals.igst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>
            ) : (
              <div>
                <span className="text-slate-500">
                  CGST+SGST ({gstRate / 2}%+{gstRate / 2}%):{' '}
                </span>
                <span className="font-mono font-semibold text-slate-800">
                  ₹
                  {(liveTotals.cgst + liveTotals.sgst).toLocaleString('en-IN', {
                    minimumFractionDigits: 2
                  })}
                </span>
              </div>
            )}
            <div className="flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span className="font-bold text-slate-900 font-mono text-sm">
                ₹{liveTotals.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="quotation-invoice-form"
              disabled={isGenerating}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white rounded-lg shadow-sm transition-colors cursor-pointer disabled:opacity-60 ${
                mode === 'pi'
                  ? 'bg-amber-700 hover:bg-amber-800'
                  : 'bg-emerald-700 hover:bg-emerald-800'
              }`}
            >
              {isGenerating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>
                {mode === 'pi'
                  ? 'Generate & Download PI PDF'
                  : 'Generate & Download Tally Tax Invoice'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
