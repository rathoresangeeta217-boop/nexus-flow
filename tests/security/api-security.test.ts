/**
 * Phase 1 & Phase 2 Automated Security Verification Suite
 *
 * Run locally with:
 *   node .\node_modules\tsx\dist\cli.mjs tests/security/api-security.test.ts
 * Or via npm:
 *   npm run test:security
 *
 * Optional: set BASE_URL=http://localhost:3000 (default) to also run live endpoint checks.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  sanitizePublicProduct,
  filterPublicCatalogProducts,
} from '../../api/_firestoreRest';
import {
  createVendorQuoteToken,
  verifyVendorQuoteToken,
} from '../../api/vendor-quote';
import { allowedRolesForCachedCollection } from '../../api/cached-collection/[name]';
import publicQuoteRequestHandler from '../../api/public/quote-request';
import { SECURITY_HEADERS } from '../../api/_securityHeaders';
import { checkSharedRateLimit } from '../../api/_rateLimit';
import { verifyAppCheckHeader } from '../../api/_appCheck';
import { serializeFirestoreValue } from '../../scripts/backup-firestore';
import { deserializeFirestoreValue } from '../../scripts/restore-firestore';
import { Timestamp, GeoPoint } from 'firebase-admin/firestore';

const ROOT_DIR = process.cwd();
const BASE_URL = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: any = null;
  return {
    setHeader(k: string, v: string) {
      headers[k.toLowerCase()] = v;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: any) {
      body = payload;
      return this;
    },
    getStatus: () => statusCode,
    getBody: () => body,
    getHeaders: () => headers,
  };
}

// ---------------------------------------------------------------------------
// 1. Public Catalog Sanitization & PII Exclusion
// ---------------------------------------------------------------------------
test('sanitizePublicProduct strips vendor, cost, and staff attribution fields at top-level and inside details', () => {
  const raw = {
    id: 'prod-1',
    name: 'Executive Desk',
    price: 25000,
    vendorId: 'v-secret-1',
    vendorName: 'Secret Factory Pvt Ltd',
    costPrice: 12000,
    buyingPrice: 11500,
    purchasePrice: 11800,
    createdBy: 'anshuman@srkmodular.com',
    updatedBy: 'nidhi@srkmodular.com',
    details: {
      material: 'PLPB 25mm',
      vendorId: 'v-secret-1',
      vendorName: 'Secret Factory Pvt Ltd',
      costPrice: 12000,
      buyingPrice: 11500,
      purchasePrice: 11800,
      createdBy: 'anshuman@srkmodular.com',
      updatedBy: 'nidhi@srkmodular.com',
    },
  };

  const sanitized = sanitizePublicProduct(raw);
  assert.equal(sanitized.name, 'Executive Desk');
  assert.equal(sanitized.price, 25000);
  assert.equal(sanitized.details.material, 'PLPB 25mm');

  for (const forbidden of [
    'vendorId',
    'vendorName',
    'costPrice',
    'buyingPrice',
    'purchasePrice',
    'createdBy',
    'updatedBy',
  ]) {
    assert.equal(forbidden in sanitized, false, `top-level ${forbidden} must be stripped`);
    assert.equal(forbidden in sanitized.details, false, `details.${forbidden} must be stripped`);
  }
});

test('filterPublicCatalogProducts excludes customizedProjectId-linked client products', () => {
  const input = [
    { id: 'pub-1', name: 'Public Chair', price: 4500, vendorName: 'Hidden Vendor' },
    { id: 'priv-1', name: 'Client Custom Desk', customizedProjectId: 'proj-client-1', price: 50000 },
    { id: 'pub-2', name: 'Public Table', customizedProjectId: '', price: 18000 },
  ];
  const filtered = filterPublicCatalogProducts(input);
  assert.equal(filtered.length, 2);
  assert.deepEqual(
    filtered.map((p) => p.id),
    ['pub-1', 'pub-2']
  );
  assert.equal('vendorName' in filtered[0], false);
});

// ---------------------------------------------------------------------------
// 2. Signed Expiring Vendor RFQ Token Verification
// ---------------------------------------------------------------------------
test('createVendorQuoteToken + verifyVendorQuoteToken enforces quoteId binding, HMAC integrity, and expiry', () => {
  const secret = 'test-signing-secret-with-at-least-32-chars-12345';
  const wrongSecret = 'different-signing-secret-at-least-32-chars-99999';

  const { token } = createVendorQuoteToken('quote_abc123', secret, 14);
  assert.equal(verifyVendorQuoteToken('quote_abc123', token, secret), true);

  // Token bound to quote_abc123 MUST fail for another quoteId
  assert.equal(verifyVendorQuoteToken('quote_other999', token, secret), false);

  // Tampered signature MUST fail
  const tampered = token.slice(0, -2) + (token.endsWith('aa') ? 'bb' : 'aa');
  assert.equal(verifyVendorQuoteToken('quote_abc123', tampered, secret), false);

  // Wrong server secret MUST fail
  assert.equal(verifyVendorQuoteToken('quote_abc123', token, wrongSecret), false);

  // Expired token MUST fail
  const { token: expired } = createVendorQuoteToken('quote_abc123', secret, -1);
  assert.equal(verifyVendorQuoteToken('quote_abc123', expired, secret), false);

  // Missing or malformed token MUST fail
  assert.equal(verifyVendorQuoteToken('quote_abc123', '', secret), false);
  assert.equal(verifyVendorQuoteToken('quote_abc123', 'not-a-valid-token', secret), false);
});

// ---------------------------------------------------------------------------
// 3. Cached Collection Least-Privilege RBAC Matrix
// ---------------------------------------------------------------------------
test('allowedRolesForCachedCollection restricts vendor/purchase collections strictly to admins', () => {
  for (const adminOnly of ['vendors', 'vendor_payments', 'purchases', 'projects'] as const) {
    const roles = allowedRolesForCachedCollection(adminOnly);
    assert.deepEqual([...roles].sort(), ['admin', 'super_admin']);
  }

  for (const salesCollections of ['payments', 'quotations'] as const) {
    const roles = allowedRolesForCachedCollection(salesCollections);
    assert.equal(roles.includes('viewer'), false, `${salesCollections} must not allow viewer`);
    assert.equal(roles.includes('employee'), false, `${salesCollections} must not allow employee`);
    assert.equal(roles.includes('sales_executive'), true, `${salesCollections} should allow sales_executive`);
  }
});

// ---------------------------------------------------------------------------
// 4. Public Quote Request Validation, Honeypot, and Rate Limiting
// ---------------------------------------------------------------------------
test('publicQuoteRequestHandler blocks honeypot bots, invalid inputs, and enforces per-IP rate limiting', async () => {
  const testIp = `203.0.113.${Math.floor(Math.random() * 200) + 10}`;

  // Honeypot filled -> 400
  {
    const res = createMockRes();
    await publicQuoteRequestHandler(
      {
        method: 'POST',
        headers: { 'x-forwarded-for': testIp },
        body: {
          website: 'https://spam-bot.example',
          buyerName: 'Bot',
          mobileNumber: '9876543210',
          items: [{ productName: 'Chair', quantity: 1 }],
        },
      },
      res
    );
    assert.equal(res.getStatus(), 400);
  }

  // Invalid mobile number -> 400
  {
    const res = createMockRes();
    await publicQuoteRequestHandler(
      {
        method: 'POST',
        headers: { 'x-forwarded-for': testIp },
        body: {
          buyerName: 'Valid Buyer',
          mobileNumber: 'abc',
          items: [{ productName: 'Chair', quantity: 1 }],
        },
      },
      res
    );
    assert.equal(res.getStatus(), 400);
  }

  // Empty items -> 400
  {
    const res = createMockRes();
    await publicQuoteRequestHandler(
      {
        method: 'POST',
        headers: { 'x-forwarded-for': testIp },
        body: {
          buyerName: 'Valid Buyer',
          mobileNumber: '9876543210',
          items: [],
        },
      },
      res
    );
    assert.equal(res.getStatus(), 400);
  }

  // Exceeding 8 requests from the same IP triggers 429 Too Many Requests
  let got429 = false;
  for (let i = 0; i < 8; i++) {
    const res = createMockRes();
    await publicQuoteRequestHandler(
      {
        method: 'POST',
        headers: { 'x-forwarded-for': testIp },
        body: { buyerName: 'X' },
      },
      res
    );
    if (res.getStatus() === 429) {
      got429 = true;
      break;
    }
  }
  assert.equal(got429, true, 'Per-IP rate limiter must return HTTP 429 after burst');
});

// ---------------------------------------------------------------------------
// 5. Static Policy Checks on firestore.rules & storage.rules
// ---------------------------------------------------------------------------
test('firestore.rules is deny-by-default and enforces least privilege without open writes or PII leaks', () => {
  const rulesPath = path.join(ROOT_DIR, 'firestore.rules');
  const rules = fs.readFileSync(rulesPath, 'utf8');

  // Must have explicit catch-all deny
  assert.match(rules, /match\s+\/\{document=\*\*\}\s*\{\s*allow\s+read,\s*write:\s*if\s+false;\s*\}/);

  // Must NEVER allow blanket open writes
  assert.equal(/allow\s+(read,\s*)?write:\s*if\s+true\s*;/.test(rules), false);

  // Must rely on Firebase Auth custom claims (request.auth.token.role), NEVER Firestore users doc lookup
  assert.match(rules, /request\.auth\.token\.role/);
  assert.equal(/get\(\/databases\/\$\(database\)\/documents\/users\//.test(rules), false);

  // Private collections must NOT allow public read
  assert.match(rules, /match\s+\/product_private_meta\/\{productId\}\s*\{\s*allow\s+read,\s*write:\s*if\s+isAdmin\(\);\s*\}/);
  assert.match(rules, /match\s+\/customized_projects\/\{projectId\}\s*\{[\s\S]*?isAdmin\(\)\s*\|\|\s*isSales\(\)/);

  // Users cannot self-escalate role/isActive/allowedTabs
  assert.match(rules, /hasOnly\(\['displayName',\s*'phoneNumber',\s*'department',\s*'updatedAt'\]\)/);

  // Public products block private vendor/cost fields and customizedProjectId items
  assert.match(rules, /hasNoPrivateProductFields/);
  assert.match(rules, /isPublicProductDoc/);
});

test('storage.rules is deny-by-default and enforces admin-only image uploads <= 10 MB', () => {
  const rulesPath = path.join(ROOT_DIR, 'storage.rules');
  const rules = fs.readFileSync(rulesPath, 'utf8');

  assert.match(rules, /match\s+\/\{allPaths=\*\*\}\s*\{\s*allow\s+read,\s*write:\s*if\s+false;\s*\}/);
  assert.equal(/allow\s+(read,\s*)?write:\s*if\s+true\s*;/.test(rules), false);
  assert.match(rules, /10\s*\*\s*1024\s*\*\s*1024/);
  assert.match(rules, /image\/\(jpeg\|png\|webp\)/);
  assert.match(rules, /request\.auth\.token\.role/);
});

// ---------------------------------------------------------------------------
// 6. Live Localhost Smoke Tests (runs automatically when local server is up)
// ---------------------------------------------------------------------------
test('live local server blocks anonymous access on protected routes and strips private fields from /api/catalog', async (t) => {
  let serverReachable = false;
  try {
    const ping = await fetch(`${BASE_URL}/api/banner`);
    serverReachable = ping.status > 0;
  } catch {
    serverReachable = false;
  }

  if (!serverReachable) {
    t.skip(`Local server not reachable at ${BASE_URL}; start with "npm run dev" to run live HTTP checks.`);
    return;
  }

  // Protected routes must reject unauthenticated callers with 401
  const protectedRoutes: Array<[string, string]> = [
    ['GET', '/api/orders/challan-approval?orderId=ORD-TEST'],
    ['POST', '/api/orders/challan-approval'],
    ['GET', '/api/admin/users'],
    ['GET', '/api/cached-collection/payments'],
    ['GET', '/api/cached-collection/vendors'],
    ['GET', '/api/cached-collection/quotations'],
    ['GET', '/api/showroom/stock'],
    ['POST', '/api/parse-order'],
    ['POST', '/api/catalog/invalidate'],
  ];

  for (const [method, route] of protectedRoutes) {
    const resp = await fetch(`${BASE_URL}${route}`, {
      method,
      headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
      body: method === 'POST' ? JSON.stringify({}) : undefined,
    });
    assert.equal(resp.status, 401, `${method} ${route} must return 401 for anonymous caller (got ${resp.status})`);
  }

  // Vendor quote endpoint must reject missing/invalid token (403 if secret set, 503 if unconfigured — NEVER 200)
  {
    const resp = await fetch(`${BASE_URL}/api/vendor-quote?quoteId=abc123&token=invalid.token`);
    assert.ok(
      resp.status === 403 || resp.status === 503,
      `GET /api/vendor-quote with bad token must return 403 or 503 (got ${resp.status})`
    );
  }

  // Public quote request rejects invalid submission with 400
  {
    const resp = await fetch(`${BASE_URL}/api/public/quote-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ buyerName: 'A', mobileNumber: 'invalid', items: [] }),
    });
    assert.equal(resp.status, 400, `Invalid /api/public/quote-request must return 400 (got ${resp.status})`);
  }

  // Public /api/catalog returns 200 and contains ZERO private vendor/cost fields or customizedProjectId docs
  {
    const resp = await fetch(`${BASE_URL}/api/catalog`);
    assert.equal(resp.status, 200, `/api/catalog must stay publicly readable (got ${resp.status})`);
    // Verify Phase 3 security headers & CSP-Report-Only are sent on live responses
    assert.equal(resp.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(resp.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(resp.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.ok(
      resp.headers.get('content-security-policy-report-only')?.includes('report-uri /api/csp-report'),
      'Content-Security-Policy-Report-Only header must be present with report-uri /api/csp-report'
    );
    const json: any = await resp.json();
    assert.ok(Array.isArray(json.products), '/api/catalog must return a products array');
    for (const prod of json.products) {
      assert.ok(!prod.customizedProjectId, `Public catalog leaked customizedProjectId on ${prod.id}`);
      for (const forbidden of ['vendorId', 'vendorName', 'costPrice', 'buyingPrice', 'purchasePrice']) {
        assert.equal(forbidden in prod, false, `Public catalog leaked top-level ${forbidden} on ${prod.id}`);
        if (prod.details && typeof prod.details === 'object') {
          assert.equal(forbidden in prod.details, false, `Public catalog leaked details.${forbidden} on ${prod.id}`);
        }
      }
    }
  }

  // Phase 3 CSP report collector accepts report payloads and returns 204
  {
    const resp = await fetch(`${BASE_URL}/api/csp-report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/csp-report' },
      body: JSON.stringify({
        'csp-report': {
          'document-uri': 'https://srkwork.vercel.app/',
          'violated-directive': 'script-src',
          'blocked-uri': 'https://evil.example/script.js',
        },
      }),
    });
    assert.equal(resp.status, 204, `POST /api/csp-report must return 204 (got ${resp.status})`);
  }
});

// ---------------------------------------------------------------------------
// 7. Phase 3: Security Headers (vercel.json), App Check Modes, Shared Rate Limiter & Backup Serialization
// ---------------------------------------------------------------------------
test('vercel.json includes all required security headers and CSP in Report-Only mode first', () => {
  const vercelCfg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'vercel.json'), 'utf8'));
  const headerEntries: Array<{ key: string; value: string }> = vercelCfg?.headers?.[0]?.headers || [];
  const headerMap = new Map(headerEntries.map((h) => [h.key, h.value]));

  for (const [key, expectedVal] of Object.entries(SECURITY_HEADERS)) {
    assert.equal(headerMap.get(key), expectedVal, `vercel.json missing or mismatched header: ${key}`);
  }
  assert.equal(
    headerMap.has('Content-Security-Policy'),
    false,
    'CSP must start in Report-Only mode before enforcing'
  );
});

test('App Check server verifier supports monitor (log-only) and enforce (401 block) modes', async () => {
  const prevMode = process.env.APP_CHECK_ENFORCEMENT;
  try {
    // Monitor mode allows missing token while tagging header
    process.env.APP_CHECK_ENFORCEMENT = 'monitor';
    const resMonitor = createMockRes();
    const rMonitor = await verifyAppCheckHeader({ headers: {} }, resMonitor, 'test');
    assert.equal(rMonitor.ok, true);
    assert.equal(rMonitor.status, 'missing');
    assert.equal(resMonitor.getHeaders()['x-app-check-status'], 'missing');

    // Enforce mode rejects missing token with 401
    process.env.APP_CHECK_ENFORCEMENT = 'enforce';
    const resEnforce = createMockRes();
    const rEnforce = await verifyAppCheckHeader({ headers: {} }, resEnforce, 'test');
    assert.equal(rEnforce.ok, false);
    assert.equal(rEnforce.httpStatus, 401);
    assert.equal(resEnforce.getHeaders()['x-app-check-status'], 'missing');
  } finally {
    if (prevMode === undefined) delete process.env.APP_CHECK_ENFORCEMENT;
    else process.env.APP_CHECK_ENFORCEMENT = prevMode;
  }
});

test('checkSharedRateLimit enforces window cap and returns remaining + retryAfterSec', async () => {
  const id = `unit-test-${Date.now()}-${Math.random()}`;
  const r1 = await checkSharedRateLimit({
    namespace: 'unit_test_rl',
    identifier: id,
    maxRequests: 2,
    windowMs: 60_000,
    preferMemory: true,
  });
  const r2 = await checkSharedRateLimit({
    namespace: 'unit_test_rl',
    identifier: id,
    maxRequests: 2,
    windowMs: 60_000,
    preferMemory: true,
  });
  const r3 = await checkSharedRateLimit({
    namespace: 'unit_test_rl',
    identifier: id,
    maxRequests: 2,
    windowMs: 60_000,
    preferMemory: true,
  });
  assert.equal(r1.allowed, true);
  assert.equal(r1.remaining, 1);
  assert.equal(r2.allowed, true);
  assert.equal(r2.remaining, 0);
  assert.equal(r3.allowed, false);
  assert.ok(r3.retryAfterSec >= 1);
});

test('Backup/restore serializer preserves Firestore Timestamp, GeoPoint, Bytes, and nested data losslessly', () => {
  const original = {
    name: 'Test Order',
    createdAt: new Timestamp(1766700000, 123456000),
    location: new GeoPoint(26.9124, 75.7873),
    rawBytes: Buffer.from('SRK-BACKUP-OK', 'utf8'),
    nested: { items: [{ qty: 2, price: 5375 }] },
  };
  const serialized = serializeFirestoreValue(original);
  const restored = deserializeFirestoreValue(serialized);

  assert.equal(restored.name, 'Test Order');
  assert.ok(restored.createdAt instanceof Timestamp);
  assert.equal(restored.createdAt.seconds, 1766700000);
  assert.equal(restored.createdAt.nanoseconds, 123456000);
  assert.ok(restored.location instanceof GeoPoint);
  assert.equal(restored.location.latitude, 26.9124);
  assert.equal(Buffer.from(restored.rawBytes).toString('utf8'), 'SRK-BACKUP-OK');
  assert.deepEqual(restored.nested, original.nested);
});
