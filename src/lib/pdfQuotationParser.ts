export interface LocalParsedQuotationProduct {
  name: string;
  description: string;
  specification: string;
  quantity: number;
  rate: string;
  amount: string;
}

export interface LocalParsedQuotation {
  customerName: string;
  companyName: string;
  mobileNumber: string;
  email: string;
  address: string;
  gst: string;
  totalItems: number;
  products: LocalParsedQuotationProduct[];
  totalAmount: string;
  advancePayment: string;
  transportationCharges: string;
  installationCharges: string;
  bankDetails: string;
}

const SRK_OWN_PHONES = new Set(['6376165128', '7878590209']);
const SRK_OWN_GSTIN = '08AAIPM7265R1ZR';

function cleanLine(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

function parseIndianNumber(val: string): number {
  const cleaned = val.replace(/[₹,\s]/g, '').replace(/^Rs\.?/i, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function formatInr(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '₹0.00';
  return `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Deterministically parses real text extracted directly from a digital quotation/invoice PDF
 * (such as SRK Modular quotations or standard Indian GST quotations).
 */
export function parseQuotationTextLocally(rawText: string): LocalParsedQuotation {
  const text = (rawText || '').trim();
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => Boolean(l) && l !== '--- PAGE BREAK ---');

  let customerName = '';
  let companyName = '';
  let mobileNumber = '';
  let email = '';
  let address = '';
  let gst = '';
  let totalAmount = '';
  let advancePayment = '';
  let transportationCharges = '';
  let installationCharges = '';
  let bankDetails = '';

  const addressLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const compact = cleanLine(line);

    // Buyer / Customer Name
    if (!customerName) {
      const m = compact.match(/(?:^|\s)(?:Buyer|Customer|Client|Kind\s*Attn\.?|Attn\.?|To|Name)\s*[:\-]\s*([^|]+?)(?:\s{2,}|Quotation|Date|Valid|GST|$)/i);
      if (m && m[1]) {
        const cand = m[1].trim();
        if (cand && !/srk\s+modular/i.test(cand) && !/^n\/?a$/i.test(cand)) {
          customerName = cand;
        }
      }
    }

    // Company / Firm Name
    if (!companyName) {
      const m = compact.match(/(?:^|\s)(?:Company|Firm|Organization|M\/s\.?)\s*[:\-]?\s*([^|]+?)(?:\s{2,}|Quotation|Date|Valid|GST|$)/i);
      if (m && m[1]) {
        const cand = m[1].trim();
        if (cand && !/srk\s+modular/i.test(cand) && !/^n\/?a$/i.test(cand) && cand.length > 2) {
          companyName = cand;
        }
      }
    }

    // Customer Mobile (skip SRK's own phone numbers)
    if (!mobileNumber) {
      const phoneMatches = compact.match(/(?:\+91[\s-]?)?[6-9]\d{9}\b/g);
      if (phoneMatches) {
        for (const pm of phoneMatches) {
          const norm = normalizePhone(pm);
          if (norm.length === 10 && !SRK_OWN_PHONES.has(norm)) {
            mobileNumber = norm;
            break;
          }
        }
      }
    }

    // Customer Email (skip SRK's own email)
    if (!email) {
      const emailMatches = compact.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g);
      if (emailMatches) {
        for (const em of emailMatches) {
          if (!/srkmodular\.com$/i.test(em)) {
            email = em;
            break;
          }
        }
      }
    }

    // Customer GSTIN (skip SRK's own GSTIN)
    if (!gst) {
      const gstMatches = compact.match(/\b[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g);
      if (gstMatches) {
        for (const g of gstMatches) {
          if (g.toUpperCase() !== SRK_OWN_GSTIN) {
            gst = g.toUpperCase();
            break;
          }
        }
      }
    }

    // Customer Address
    if (!address) {
      const m = compact.match(/(?:^|\s)(?:Address|Billing\s*Address|Site\s*Address|Delivery\s*Address)\s*[:\-]\s*(.+)$/i);
      if (m && m[1] && !/Balti\s*Factory|Prem\s*Nagar|Khasra\s*No/i.test(m[1])) {
        const addrPart = m[1].split(/(?:Quotation\s*No|Valid\s*Till|Date\s*:)/i)[0].trim();
        if (addrPart && !/^n\/?a$/i.test(addrPart)) {
          addressLines.push(addrPart);
        }
      }
    }

    // Grand Total / Net Payable
    if (/(?:Grand\s*Total|Net\s*(?:Payable|Total|Amount)|Final\s*Total|Total\s*Payable)/i.test(compact)) {
      const amtMatch = compact.match(/(?:₹|Rs\.?\s*)?([\d,]+(?:\.\d{1,2})?)\s*$/);
      if (amtMatch && amtMatch[1]) {
        const val = parseIndianNumber(amtMatch[1]);
        if (val > 0) {
          totalAmount = formatInr(val);
        }
      }
    }

    // Advance payment
    if (!advancePayment && /advance/i.test(compact)) {
      const advMatch = compact.match(/(\d{1,3}\s*%\s*advance[^.,;]*|advance[^:.\n]{0,60})/i);
      if (advMatch) advancePayment = cleanLine(advMatch[0]);
    }

    // Transportation / Freight
    if (!transportationCharges && /(?:transport|freight|cartage|delivery\s*charges)/i.test(compact)) {
      const trMatch = compact.match(/(?:transport(?:ation)?|freight|delivery)\s*(?:charges?)?\s*[:\-]?\s*([^\n|]{2,45})/i);
      if (trMatch && trMatch[1]) {
        transportationCharges = cleanLine(trMatch[1]);
      }
    }

    // Installation
    if (!installationCharges && /installation/i.test(compact)) {
      const instMatch = compact.match(/installation\s*(?:charges?)?\s*[:\-]?\s*([^\n|]{2,45})/i);
      if (instMatch && instMatch[1]) {
        installationCharges = cleanLine(instMatch[1]);
      }
    }
  }

  if (addressLines.length > 0) {
    address = addressLines.join(', ');
  }

  // Bank Details extraction
  const bankSnippets: string[] = [];
  for (const line of lines) {
    const compact = cleanLine(line);
    if (/(?:Bank\s*Name|A\/c\s*No|Account\s*No|IFSC|Branch\s*:)/i.test(compact)) {
      bankSnippets.push(compact);
    }
  }
  if (bankSnippets.length > 0) {
    bankDetails = Array.from(new Set(bankSnippets)).slice(0, 4).join(' | ');
  }

  // Product line item extraction
  const products: LocalParsedQuotationProduct[] = [];
  const rowPattern = /^(\d{1,2})\s{1,}(.+?)\s{2,}(\d{1,4})\s{1,}(?:Nos\.?|Pcs\.?|Set|Sets|Unit|Units)?\s*(?:₹|Rs\.?\s*)?([\d,]+(?:\.\d{1,2})?)\s{1,}(?:₹|Rs\.?\s*)?([\d,]+(?:\.\d{1,2})?)$/i;
  const altRowPattern = /^(\d{1,2})\s+([A-Za-z][^\d]{3,}?)\s+(?:\d{4,8}\s+)?(\d{1,4})\s+(?:₹|Rs\.?)?([\d,]+(?:\.\d{1,2})?)\s+(?:\d+(?:\.\d+)?%\s+)?(?:₹|Rs\.?)?([\d,]+(?:\.\d{1,2})?)$/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^(?:Grand\s*Total|Sub\s*Total|Taxable|CGST|SGST|IGST|GST|Total\b|Terms|Bank)/i.test(line)) {
      continue;
    }

    const m = line.match(rowPattern) || line.match(altRowPattern);
    if (m) {
      const qty = Math.max(1, parseInt(m[3], 10) || 1);
      const rateNum = parseIndianNumber(m[4]);
      const amtNum = parseIndianNumber(m[5]);
      const rawName = cleanLine(m[2]).replace(/\b\d{6,8}\b$/, '').trim();
      if (!rawName || rawName.length < 2 || amtNum <= 0) continue;

      // Look ahead 1-2 lines for spec/description continuation lines
      const specParts: string[] = [];
      for (let k = i + 1; k <= Math.min(lines.length - 1, i + 3); k++) {
        const nextLine = lines[k];
        if (
          /^\d{1,2}\s{1,}/.test(nextLine) ||
          /^(?:Sub\s*Total|Taxable|CGST|SGST|IGST|GST|Grand\s*Total|Total\b|Terms|Bank|Amount\s*in\s*Words|Note)/i.test(nextLine)
        ) {
          break;
        }
        if (nextLine.length > 2 && nextLine.length < 180) {
          specParts.push(cleanLine(nextLine));
        }
      }

      products.push({
        name: rawName,
        description: specParts[0] || '',
        specification: specParts.join(' | '),
        quantity: qty,
        rate: rateNum > 0 ? formatInr(rateNum) : '',
        amount: formatInr(amtNum)
      });
    }
  }

  const totalItems = products.reduce((sum, p) => sum + (Number(p.quantity) || 1), 0);

  if (!totalAmount && products.length > 0) {
    const sum = products.reduce((acc, p) => acc + parseIndianNumber(p.amount), 0);
    if (sum > 0) totalAmount = formatInr(sum);
  }

  return {
    customerName,
    companyName,
    mobileNumber,
    email,
    address,
    gst,
    totalItems,
    products,
    totalAmount: totalAmount || '₹0.00',
    advancePayment,
    transportationCharges,
    installationCharges,
    bankDetails
  };
}
