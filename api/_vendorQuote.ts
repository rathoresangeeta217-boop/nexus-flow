import crypto from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminFirestore } from './_firebaseAdmin.js';
import { ADMIN_ROLES, verifyRequestAuth } from './_auth.js';
import { isValidFirestoreDocId } from './_firestoreRest.js';
import { applyRateLimitHeaders, checkSharedRateLimit, getClientIp } from './_rateLimit.js';
import { verifyAppCheckHeader } from './_appCheck.js';

const DEFAULT_TOKEN_TTL_DAYS = 14;
const ALLOWED_IMAGE_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+$/i;
const MAX_VENDOR_IMAGE_CHARS = 650_000; // ~480 KB base64 JPEG/PNG/WebP

function getSigningSecret(): string | null {
  const secret = process.env.VENDOR_QUOTE_SIGNING_SECRET?.trim();
  if (secret && secret.length >= 24) {
    return secret;
  }
  return null;
}

export function createVendorQuoteToken(quoteId: string, secret: string, ttlDays = DEFAULT_TOKEN_TTL_DAYS): {
  token: string;
  expiresAt: number;
} {
  const expiresAt = Date.now() + ttlDays * 24 * 60 * 60 * 1000;
  const payload = `${quoteId}.${expiresAt}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return { token: `${expiresAt}.${sig}`, expiresAt };
}

export function verifyVendorQuoteToken(quoteId: string, token: string, secret: string): boolean {
  if (!isValidFirestoreDocId(quoteId) || typeof token !== 'string') return false;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return false;
  const [expStr, providedSig] = parts;
  const expMs = Number(expStr);
  if (!Number.isFinite(expMs) || expMs < Date.now()) return false;

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`${quoteId}.${expStr}`)
    .digest('base64url');

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'private, no-store');

  const secret = getSigningSecret();
  if (!secret) {
    return res.status(503).json({
      error:
        'Vendor quote link signing is not configured on the server. Set VENDOR_QUOTE_SIGNING_SECRET (at least 24 random characters).',
    });
  }

  const action = Array.isArray(req.query?.action) ? req.query.action[0] : req.query?.action;

  // 1. Authenticated admin generates a signed, expiring link for an existing vendor quote request
  if (req.method === 'POST' && action === 'sign') {
    const authResult = await verifyRequestAuth(req, { allowedRoles: ADMIN_ROLES });
    if (!authResult.ok) {
      return res.status(authResult.status).json({ error: authResult.error });
    }
    const quoteId = cleanStr(req.body?.quoteId, 128);
    if (!isValidFirestoreDocId(quoteId)) {
      return res.status(400).json({ error: 'Valid quoteId is required.' });
    }
    try {
      const snap = await getAdminFirestore().collection('quotes').doc(quoteId).get();
      if (!snap.exists) {
        return res.status(404).json({ error: 'Quote request not found.' });
      }
      const { token, expiresAt } = createVendorQuoteToken(quoteId, secret);
      return res.status(200).json({ quoteId, token, expiresAt });
    } catch (err: any) {
      console.error('[api/vendor-quote sign] Error:', err?.message || err);
      return res.status(500).json({ error: 'Could not generate signed vendor link.' });
    }
  }

  // 2. External vendor views ONLY their specific RFQ using a valid signed token
  if (req.method === 'GET') {
    const rl = await checkSharedRateLimit({
      namespace: 'vendor_quote_public',
      identifier: getClientIp(req),
      maxRequests: 25,
      windowMs: 15 * 60 * 1000,
    });
    applyRateLimitHeaders(res, rl, 25);
    if (!rl.allowed) {
      return res.status(429).json({ error: 'Too many requests. Please try again in a few minutes.' });
    }
    const appCheck = await verifyAppCheckHeader(req, res, 'vendor-quote:get');
    if (!appCheck.ok) {
      return res.status(appCheck.httpStatus || 401).json({ error: appCheck.error });
    }

    const quoteId = cleanStr(
      Array.isArray(req.query?.quoteId) ? req.query.quoteId[0] : req.query?.quoteId,
      128
    );
    const token = cleanStr(
      Array.isArray(req.query?.token) ? req.query.token[0] : req.query?.token,
      256
    );
    if (!verifyVendorQuoteToken(quoteId, token, secret)) {
      return res.status(403).json({ error: 'This vendor quote link is invalid or has expired.' });
    }

    try {
      const snap = await getAdminFirestore().collection('quotes').doc(quoteId).get();
      if (!snap.exists) {
        return res.status(404).json({ error: 'Quote request not found.' });
      }
      const data = snap.data() || {};
      const sanitizeItem = (it: any) => ({
        productName: cleanStr(it?.productName, 200),
        specification: cleanStr(it?.specification, 1000),
        quantity: cleanStr(String(it?.quantity ?? ''), 40),
        specialRemarks: cleanStr(it?.specialRemarks, 600),
        expectedDeliveryDate: cleanStr(it?.expectedDeliveryDate, 40),
        quoteDeadline: cleanStr(it?.quoteDeadline, 40),
        imageUrl: typeof it?.imageUrl === 'string' ? it.imageUrl : '',
        vendorPrice: cleanStr(String(it?.vendorPrice ?? ''), 40),
        vendorRemarks: cleanStr(it?.vendorRemarks, 600),
        vendorImageUrl: typeof it?.vendorImageUrl === 'string' ? it.vendorImageUrl : '',
      });

      const items = Array.isArray(data.items) && data.items.length > 0
        ? data.items.map(sanitizeItem)
        : [sanitizeItem(data)];

      return res.status(200).json({
        quote: {
          id: snap.id,
          vendorName: cleanStr(data.vendorName, 160),
          category: cleanStr(data.category, 120),
          status: data.status === 'submitted' ? 'submitted' : 'pending',
          items,
        },
      });
    } catch (err: any) {
      console.error('[api/vendor-quote GET] Error:', err?.message || err);
      return res.status(500).json({ error: 'Could not load quote request.' });
    }
  }

  // 3. External vendor submits prices/remarks/image with a valid signed token (one-time lock once submitted)
  if (req.method === 'POST') {
    const rl = await checkSharedRateLimit({
      namespace: 'vendor_quote_submit',
      identifier: getClientIp(req),
      maxRequests: 15,
      windowMs: 15 * 60 * 1000,
    });
    applyRateLimitHeaders(res, rl, 15);
    if (!rl.allowed) {
      return res.status(429).json({ error: 'Too many submissions. Please try again in a few minutes.' });
    }
    const appCheck = await verifyAppCheckHeader(req, res, 'vendor-quote:post');
    if (!appCheck.ok) {
      return res.status(appCheck.httpStatus || 401).json({ error: appCheck.error });
    }

    const body = req.body || {};
    const quoteId = cleanStr(body.quoteId, 128);
    const token = cleanStr(body.token, 256);

    if (!verifyVendorQuoteToken(quoteId, token, secret)) {
      return res.status(403).json({ error: 'This vendor quote link is invalid or has expired.' });
    }

    try {
      const docRef = getAdminFirestore().collection('quotes').doc(quoteId);
      const snap = await docRef.get();
      if (!snap.exists) {
        return res.status(404).json({ error: 'Quote request not found.' });
      }
      const existing = snap.data() || {};
      if (existing.status === 'submitted') {
        return res.status(409).json({ error: 'This quote has already been submitted.' });
      }

      const existingItems =
        Array.isArray(existing.items) && existing.items.length > 0 ? existing.items : [existing];
      const submittedResponses = Array.isArray(body.responses) ? body.responses : [];
      if (submittedResponses.length !== existingItems.length) {
        return res.status(400).json({ error: 'Quote response count does not match requested items.' });
      }

      const updatedItems = [];
      for (let i = 0; i < existingItems.length; i++) {
        const resp = submittedResponses[i] || {};
        const vendorPrice = cleanStr(String(resp.vendorPrice ?? ''), 40);
        if (!vendorPrice || !/^[0-9,.\s₹RsINR/-]{1,40}$/i.test(vendorPrice)) {
          return res.status(400).json({ error: `Invalid price for item #${i + 1}.` });
        }
        const vendorRemarks = cleanStr(resp.vendorRemarks, 600);
        let vendorImageUrl = '';
        if (typeof resp.vendorImageUrl === 'string' && resp.vendorImageUrl.trim()) {
          const img = resp.vendorImageUrl.trim();
          if (img.length > MAX_VENDOR_IMAGE_CHARS || !ALLOWED_IMAGE_DATA_URL_RE.test(img)) {
            return res.status(400).json({
              error: `Invalid or oversized image for item #${i + 1} (JPEG/PNG/WebP under 450 KB required).`,
            });
          }
          vendorImageUrl = img;
        }

        updatedItems.push({
          ...existingItems[i],
          vendorPrice,
          vendorRemarks,
          ...(vendorImageUrl ? { vendorImageUrl } : {}),
        });
      }

      const updates: Record<string, any> = {
        status: 'submitted',
        submittedAt: new Date().toISOString(),
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (Array.isArray(existing.items) && existing.items.length > 0) {
        updates.items = updatedItems;
      } else {
        updates.vendorPrice = updatedItems[0].vendorPrice;
        updates.vendorRemarks = updatedItems[0].vendorRemarks;
        if (updatedItems[0].vendorImageUrl) {
          updates.vendorImageUrl = updatedItems[0].vendorImageUrl;
        }
      }

      await docRef.update(updates);
      return res.status(200).json({ success: true });
    } catch (err: any) {
      console.error('[api/vendor-quote POST] Error:', err?.message || err);
      return res.status(500).json({ error: 'Failed to submit vendor quote.' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
