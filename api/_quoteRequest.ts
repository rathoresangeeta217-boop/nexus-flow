import { FieldValue } from 'firebase-admin/firestore';
import { getAdminFirestore } from './_firebaseAdmin.js';
import { isValidFirestoreDocId } from './_firestoreRest.js';
import { applyRateLimitHeaders, checkSharedRateLimit, getClientIp } from './_rateLimit.js';
import { verifyAppCheckHeader } from './_appCheck.js';

const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX_REQUESTS = 8;

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function parsePriceNumber(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, val);
  if (typeof val === 'string') {
    const cleaned = val.replace(/[^0-9.]/g, '');
    const parsed = parseFloat(cleaned);
    return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
  }
  return 0;
}

const VALID_CATEGORIES = new Set(['Workstation', 'Workstation chair', 'Almera storage', 'Table']);

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const appCheck = await verifyAppCheckHeader(req, res, 'public/quote-request');
  if (!appCheck.ok) {
    return res.status(appCheck.httpStatus || 401).json({ error: appCheck.error });
  }

  const ip = getClientIp(req);
  const rl = await checkSharedRateLimit({
    namespace: 'public_quote_request',
    identifier: ip,
    maxRequests: RATE_MAX_REQUESTS,
    windowMs: RATE_WINDOW_MS,
  });
  applyRateLimitHeaders(res, rl, RATE_MAX_REQUESTS);
  if (!rl.allowed) {
    return res.status(429).json({
      error: 'Too many quote requests from your connection. Please wait a few minutes and try again.',
    });
  }

  try {
    const body = req.body || {};

    // Optional honeypot field to quietly block simple bots
    if (typeof body.website === 'string' && body.website.trim().length > 0) {
      return res.status(400).json({ error: 'Invalid submission.' });
    }

    const buyerName = cleanStr(body.buyerName, 120);
    const mobileNumber = cleanStr(body.mobileNumber, 30);
    const companyName = cleanStr(body.companyName, 160);
    const email = cleanStr(body.email, 160);
    const gstNumber = cleanStr(body.gstNumber, 32).toUpperCase();
    const address = cleanStr(body.address, 400);
    const notes = cleanStr(body.notes, 1200);

    if (buyerName.length < 2) {
      return res.status(400).json({ error: "Buyer's Name is required (at least 2 characters)." });
    }
    if (!/^[+\d\s\-()]{7,25}$/.test(mobileNumber)) {
      return res.status(400).json({ error: 'Please enter a valid mobile number.' });
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 30) {
      return res.status(400).json({ error: 'Please include between 1 and 30 products.' });
    }

    const db = getAdminFirestore();

    // Validate every item and recompute authoritative prices from Firestore on the server
    const validatedItems: Record<string, any>[] = [];
    let subtotal = 0;

    for (let i = 0; i < rawItems.length; i++) {
      const raw = rawItems[i] || {};
      const qty = Math.floor(Number(raw.quantity));
      if (!Number.isFinite(qty) || qty < 1 || qty > 1000) {
        return res.status(400).json({ error: `Invalid quantity for item #${i + 1}.` });
      }

      const productId = isValidFirestoreDocId(raw.productId) ? raw.productId : undefined;
      const category = VALID_CATEGORIES.has(raw.category) ? raw.category : 'Table';
      const defaultSpecs = cleanStr(raw.defaultSpecs || raw.selectedOptionsSummary, 600) || 'Standard Specification';
      const remarks = cleanStr(raw.remarks, 400);
      const variantId = isValidFirestoreDocId(raw.variantId) ? raw.variantId : undefined;

      let authoritativeName = cleanStr(raw.productName, 180) || 'Requested Product';
      let authoritativeUnitPrice = 0;
      let priceSource: 'catalog_verified' | 'pending_staff_pricing' = 'pending_staff_pricing';

      if (productId && productId !== 'alfa_workstation_default') {
        const prodSnap = await db.collection('products').doc(productId).get();
        if (prodSnap.exists) {
          const prodData = prodSnap.data() || {};
          // Reject referencing private customized-project products from public requests
          if (prodData.customizedProjectId) {
            return res.status(400).json({ error: `Product #${i + 1} is not publicly available.` });
          }
          authoritativeName = cleanStr(prodData.name || prodData.productName, 180) || authoritativeName;

          const basePrice =
            parsePriceNumber(prodData.price) ||
            parsePriceNumber(prodData.salesRate) ||
            parsePriceNumber(prodData.details?.price) ||
            0;

          let resolvedPrice = basePrice;
          if (variantId && Array.isArray(prodData.variants)) {
            const matchedVar = prodData.variants.find((v: any) => v && v.id === variantId);
            if (matchedVar) {
              const varPrice = parsePriceNumber(matchedVar.price);
              if (varPrice > 0) {
                resolvedPrice =
                  matchedVar.priceMode === 'addon' ? basePrice + varPrice : varPrice;
              }
            }
          }

          authoritativeUnitPrice = resolvedPrice;
          priceSource = resolvedPrice > 0 ? 'catalog_verified' : 'pending_staff_pricing';
        }
      }

      // Public quote requests NEVER accept browser-supplied discounts
      const amount = authoritativeUnitPrice * qty;
      subtotal += amount;

      validatedItems.push({
        id: `pub_item_${i + 1}`,
        category,
        productName: authoritativeName,
        ...(productId ? { productId } : {}),
        ...(variantId ? { variantId } : {}),
        defaultSpecs,
        optionalSpecs: {},
        ...(remarks ? { remarks } : {}),
        unitPrice: authoritativeUnitPrice,
        quantity: qty,
        discountPct: 0,
        amount,
        priceSource,
      });
    }

    const gstRate = 18;
    const gstAmount = subtotal * (gstRate / 100);
    const grandTotal = subtotal + gstAmount;

    const today = new Date();
    const validTill = new Date(today);
    validTill.setDate(validTill.getDate() + 15);
    const quotationNo = `QT-WEB-${Math.floor(100000 + Math.random() * 900000)}`;

    const docPayload = {
      quotationNo,
      quotationDate: today.toISOString().slice(0, 10),
      validTillDate: validTill.toISOString().slice(0, 10),
      buyerName,
      mobileNumber,
      companyName,
      email,
      gstNumber,
      address,
      items: validatedItems,
      subtotal,
      discountTotal: 0,
      overallDiscountType: 'amount',
      overallDiscountValue: 0,
      overallDiscountAmount: 0,
      transportationCharges: 0,
      loadingUnloadingCharges: 0,
      installationCharges: 0,
      gstRate,
      gstAmount,
      grandTotal,
      paymentTerms: '50% Advance, 50% Before Dispatch',
      notes:
        notes ||
        '1. Prices are valid until expiry date.\n2. Standard GST applicable as quoted.\n3. Delivery timeframe: 10-15 business days from order confirmation & advance.\n4. Warranty: 1 Year Manufacturing Defect Warranty.\n5. Images are for reference only.',
      status: 'draft',
      source: 'public_storefront',
      isCustomized: false,
      signedByName: 'Storefront Customer Request (Pending Staff Review)',
      signedByEmail: '',
      signedByRole: 'customer_request',
      signedAt: today.toISOString(),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    const ref = await db.collection('quotations').add(docPayload);

    return res.status(201).json({
      success: true,
      id: ref.id,
      quotationNo,
      subtotal,
      gstRate,
      gstAmount,
      grandTotal,
      items: validatedItems,
    });
  } catch (err: any) {
    console.error('[api/public/quote-request] Error:', err?.message || err);
    if (err?.name === 'AdminSdkNotConfiguredError') {
      return res.status(503).json({
        error: 'Quote service is temporarily unavailable. Please contact us directly.',
      });
    }
    return res.status(500).json({ error: 'Could not submit your quote request right now.' });
  }
}
