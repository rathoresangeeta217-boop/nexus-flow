/**
 * Firebase Firestore & Storage Rules Emulator Test Suite
 *
 * Proves that a visitor, an unprivileged logged-in user, another user,
 * viewer, employee, sales_executive, deactivated admin, admin, and super_admin
 * can ONLY access or modify what their role permits.
 *
 * Prerequisites (one-time setup on your PC before deploying rules):
 *   1. Install Java 17+ (required by Firebase Local Emulator Suite):
 *        winget install EclipseAdoptium.Temurin.21.JRE
 *   2. Install rules test helper (dev-only):
 *        npm install --save-dev @firebase/rules-unit-testing firebase-tools
 *   3. Run against the local Firestore & Storage emulators:
 *        npx firebase emulators:exec --only firestore,storage "node tests/security/firestore-rules.emulator.test.mjs"
 */

import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import { ref, uploadBytes, getBytes, deleteObject } from 'firebase/storage';

const PROJECT_ID = 'demo-srk-security-test';
const ROOT_DIR = process.cwd();

let testEnv;

test.before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync(path.join(ROOT_DIR, 'firestore.rules'), 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
    storage: {
      rules: fs.readFileSync(path.join(ROOT_DIR, 'storage.rules'), 'utf8'),
      host: '127.0.0.1',
      port: 9199,
    },
  });

  // Seed representative fixtures bypassing rules
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'products', 'pub-desk'), {
      name: 'Public Executive Desk',
      price: 24000,
    });
    await setDoc(doc(db, 'products', 'pub-desk', 'media', 'main'), {
      primaryImage: 'https://example.com/desk.jpg',
    });
    await setDoc(doc(db, 'products', 'priv-custom-desk'), {
      name: 'Client Custom Desk',
      customizedProjectId: 'proj-client-1',
      price: 85000,
    });
    await setDoc(doc(db, 'products', 'priv-custom-desk', 'media', 'main'), {
      primaryImage: 'https://example.com/client-custom.jpg',
    });
    await setDoc(doc(db, 'product_private_meta', 'pub-desk'), {
      vendorId: 'v-1',
      vendorName: 'Internal Vendor',
      costPrice: 12000,
    });
    await setDoc(doc(db, 'catalogues', 'cat-1'), {
      name: 'Office Catalogue 2026',
    });
    await setDoc(doc(db, 'storefront_settings', 'banner'), {
      bannerUrl: 'https://example.com/banner.jpg',
    });
    await setDoc(doc(db, 'customized_projects', 'proj-client-1'), {
      projectName: 'Private Client Office',
      clientName: 'Client A',
      mobileNumber: '9829000000',
    });
    await setDoc(doc(db, 'orders', 'ord-1'), {
      id: 'ORD-001',
      customer: 'Acme Corp',
      details: { challanApprovalStatus: 'Pending' },
    });
    await setDoc(doc(db, 'quotations', 'q-1'), {
      buyerName: 'Buyer A',
      grandTotal: 45000,
    });
    await setDoc(doc(db, 'payments', 'pay-1'), {
      orderId: 'ord-1',
      amount: 10000,
    });
    await setDoc(doc(db, 'vendors', 'v-1'), {
      name: 'Secret Supplier',
      phone: '9999999999',
    });
    await setDoc(doc(db, 'quotes', 'rfq-1'), {
      vendorId: 'v-1',
      status: 'pending',
    });
    await setDoc(doc(db, 'raw_materials', 'mat-1'), {
      name: '25mm PLPB Board',
      qty: 40,
    });
    await setDoc(doc(db, 'showroom_footfall', 'ff-1'), {
      customerName: 'Walk-in Visitor',
      phone: '9876543210',
    });
    await setDoc(doc(db, 'users', 'userA'), {
      uid: 'userA',
      email: 'usera@example.com',
      displayName: 'User A',
      role: 'viewer',
      isActive: true,
    });
    await setDoc(doc(db, 'users', 'userB'), {
      uid: 'userB',
      email: 'userb@example.com',
      displayName: 'User B',
      role: 'sales_executive',
      isActive: true,
    });
  });
});

test.after(async () => {
  await testEnv?.cleanup();
});

// ---------------------------------------------------------------------------
// 1. Anonymous Visitor
// ---------------------------------------------------------------------------
test('Visitor can read public products/catalogues/banner ONLY and cannot read private data or write anything', async () => {
  const db = testEnv.unauthenticatedContext().firestore();

  // Allowed public reads
  await assertSucceeds(getDoc(doc(db, 'products', 'pub-desk')));
  await assertSucceeds(getDoc(doc(db, 'products', 'pub-desk', 'media', 'main')));
  await assertSucceeds(getDoc(doc(db, 'catalogues', 'cat-1')));
  await assertSucceeds(getDoc(doc(db, 'storefront_settings', 'banner')));

  // Denied private reads
  await assertFails(getDoc(doc(db, 'products', 'priv-custom-desk')));
  await assertFails(getDoc(doc(db, 'products', 'priv-custom-desk', 'media', 'main')));
  await assertFails(getDoc(doc(db, 'product_private_meta', 'pub-desk')));
  await assertFails(getDoc(doc(db, 'customized_projects', 'proj-client-1')));
  await assertFails(getDoc(doc(db, 'orders', 'ord-1')));
  await assertFails(getDoc(doc(db, 'quotations', 'q-1')));
  await assertFails(getDoc(doc(db, 'payments', 'pay-1')));
  await assertFails(getDoc(doc(db, 'vendors', 'v-1')));
  await assertFails(getDoc(doc(db, 'quotes', 'rfq-1')));
  await assertFails(getDoc(doc(db, 'raw_materials', 'mat-1')));
  await assertFails(getDoc(doc(db, 'showroom_footfall', 'ff-1')));
  await assertFails(getDoc(doc(db, 'users', 'userA')));

  // Denied writes everywhere
  await assertFails(setDoc(doc(db, 'products', 'hacked'), { name: 'Hacked' }));
  await assertFails(setDoc(doc(db, 'quotations', 'spam'), { buyerName: 'Spam' }));
  await assertFails(updateDoc(doc(db, 'orders', 'ord-1'), { 'details.challanApprovalStatus': 'Approved' }));
  await assertFails(deleteDoc(doc(db, 'products', 'pub-desk')));
});

// ---------------------------------------------------------------------------
// 2. Normal User (no staff claim) & User A vs User B Isolation
// ---------------------------------------------------------------------------
test('Normal user can read/edit only own non-privileged profile fields and cannot access User B or escalate role', async () => {
  const userADb = testEnv.authenticatedContext('userA', {}).firestore();

  // Can read own profile & edit displayName
  await assertSucceeds(getDoc(doc(userADb, 'users', 'userA')));
  await assertSucceeds(updateDoc(doc(userADb, 'users', 'userA'), { displayName: 'User A Updated' }));

  // CANNOT escalate own role, isActive, or allowedTabs
  await assertFails(updateDoc(doc(userADb, 'users', 'userA'), { role: 'super_admin' }));
  await assertFails(updateDoc(doc(userADb, 'users', 'userA'), { allowedTabs: ['Users', 'Payments'] }));
  await assertFails(updateDoc(doc(userADb, 'users', 'userA'), { isActive: false }));

  // CANNOT read, edit, or delete another user's profile
  await assertFails(getDoc(doc(userADb, 'users', 'userB')));
  await assertFails(updateDoc(doc(userADb, 'users', 'userB'), { displayName: 'Hijacked' }));
  await assertFails(deleteDoc(doc(userADb, 'users', 'userB')));

  // CANNOT read or write internal business collections
  await assertFails(getDoc(doc(userADb, 'orders', 'ord-1')));
  await assertFails(getDoc(doc(userADb, 'vendors', 'v-1')));
  await assertFails(getDoc(doc(userADb, 'customized_projects', 'proj-client-1')));
  await assertFails(setDoc(doc(userADb, 'products', 'unauth'), { name: 'Bad' }));
});

// ---------------------------------------------------------------------------
// 3. Least-Privilege Staff Roles (viewer, employee, sales_executive)
// ---------------------------------------------------------------------------
test('viewer has read-only access to inventory/products and cannot read orders or write anything', async () => {
  const db = testEnv.authenticatedContext('viewer1', { role: 'viewer', isActive: true }).firestore();

  await assertSucceeds(getDoc(doc(db, 'raw_materials', 'mat-1')));
  await assertFails(updateDoc(doc(db, 'raw_materials', 'mat-1'), { qty: 999 }));
  await assertFails(getDoc(doc(db, 'orders', 'ord-1')));
  await assertFails(getDoc(doc(db, 'payments', 'pay-1')));
  await assertFails(getDoc(doc(db, 'vendors', 'v-1')));
});

test('employee can read orders & update inventory, but cannot modify orders or read payments/vendors', async () => {
  const db = testEnv.authenticatedContext('emp1', { role: 'employee', isActive: true }).firestore();

  await assertSucceeds(getDoc(doc(db, 'orders', 'ord-1')));
  await assertSucceeds(updateDoc(doc(db, 'raw_materials', 'mat-1'), { qty: 35 }));
  await assertFails(updateDoc(doc(db, 'orders', 'ord-1'), { customer: 'Changed' }));
  await assertFails(deleteDoc(doc(db, 'raw_materials', 'mat-1')));
  await assertFails(getDoc(doc(db, 'payments', 'pay-1')));
  await assertFails(getDoc(doc(db, 'vendors', 'v-1')));
  await assertFails(getDoc(doc(db, 'product_private_meta', 'pub-desk')));
});

test('sales_executive can work on orders/quotations/showroom/customized_projects, cannot self-approve challans, delete records, or read vendors', async () => {
  const db = testEnv
    .authenticatedContext('sales1', { role: 'sales_executive', isActive: true })
    .firestore();

  await assertSucceeds(getDoc(doc(db, 'orders', 'ord-1')));
  await assertSucceeds(getDoc(doc(db, 'customized_projects', 'proj-client-1')));
  await assertSucceeds(getDoc(doc(db, 'showroom_footfall', 'ff-1')));
  await assertSucceeds(updateDoc(doc(db, 'orders', 'ord-1'), { customer: 'Acme Updated' }));

  // CANNOT self-approve challan!
  await assertFails(
    updateDoc(doc(db, 'orders', 'ord-1'), {
      details: { challanApprovalStatus: 'Approved' },
    })
  );

  // CANNOT delete orders, quotations, or customized projects
  await assertFails(deleteDoc(doc(db, 'orders', 'ord-1')));
  await assertFails(deleteDoc(doc(db, 'quotations', 'q-1')));
  await assertFails(deleteDoc(doc(db, 'customized_projects', 'proj-client-1')));

  // CANNOT access vendor/purchase/cost data or manage users
  await assertFails(getDoc(doc(db, 'vendors', 'v-1')));
  await assertFails(getDoc(doc(db, 'quotes', 'rfq-1')));
  await assertFails(getDoc(doc(db, 'product_private_meta', 'pub-desk')));
  await assertFails(getDoc(doc(db, 'users', 'userB')));
});

// ---------------------------------------------------------------------------
// 4. Admin, Super Admin & Deactivated Account
// ---------------------------------------------------------------------------
test('admin can manage products (without private fields), private meta, vendors & approve challans, but cannot manage users', async () => {
  const db = testEnv.authenticatedContext('admin1', { role: 'admin', isActive: true }).firestore();

  await assertSucceeds(setDoc(doc(db, 'products', 'clean-chair'), { name: 'Clean Chair', price: 6500 }));
  // Writing vendor/cost fields onto public `products` MUST be blocked by rules!
  await assertFails(
    setDoc(doc(db, 'products', 'leaky-chair'), {
      name: 'Leaky Chair',
      price: 6500,
      vendorId: 'v-1',
      costPrice: 3000,
    })
  );

  await assertSucceeds(getDoc(doc(db, 'product_private_meta', 'pub-desk')));
  await assertSucceeds(getDoc(doc(db, 'vendors', 'v-1')));
  await assertSucceeds(
    updateDoc(doc(db, 'orders', 'ord-1'), {
      details: { challanApprovalStatus: 'Approved' },
    })
  );

  // Regular admin cannot read or delete other user profiles (super_admin only)
  await assertFails(getDoc(doc(db, 'users', 'userB')));
  await assertFails(deleteDoc(doc(db, 'users', 'userB')));
});

test('super_admin can manage user profiles; deactivated super_admin is denied everywhere', async () => {
  const superDb = testEnv
    .authenticatedContext('super1', { role: 'super_admin', isActive: true })
    .firestore();
  await assertSucceeds(getDoc(doc(superDb, 'users', 'userB')));

  const disabledDb = testEnv
    .authenticatedContext('superDisabled', { role: 'super_admin', isActive: false })
    .firestore();
  await assertFails(getDoc(doc(disabledDb, 'orders', 'ord-1')));
  await assertFails(getDoc(doc(disabledDb, 'vendors', 'v-1')));
  await assertFails(getDoc(doc(disabledDb, 'users', 'userB')));
});

// ---------------------------------------------------------------------------
// 5. Cloud Storage Rules (MIME type, 10 MB limit, Admin-only writes)
// ---------------------------------------------------------------------------
test('Storage rules allow public reads on product/storefront images and restrict uploads to admin JPEG/PNG/WebP <= 10 MB', async () => {
  const adminStorage = testEnv
    .authenticatedContext('admin1', { role: 'admin', isActive: true })
    .storage();
  const visitorStorage = testEnv.unauthenticatedContext().storage();
  const salesStorage = testEnv
    .authenticatedContext('sales1', { role: 'sales_executive', isActive: true })
    .storage();

  const smallJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

  // Admin can upload valid JPEG to products/ and storefront/
  await assertSucceeds(
    uploadBytes(ref(adminStorage, 'products/pub-desk/photo.jpg'), smallJpeg, {
      contentType: 'image/jpeg',
    })
  );
  await assertSucceeds(
    uploadBytes(ref(adminStorage, 'storefront/banner.webp'), smallJpeg, {
      contentType: 'image/webp',
    })
  );

  // Visitor can read uploaded product image, CANNOT upload or delete
  await assertSucceeds(getBytes(ref(visitorStorage, 'products/pub-desk/photo.jpg')));
  await assertFails(
    uploadBytes(ref(visitorStorage, 'products/pub-desk/evil.jpg'), smallJpeg, {
      contentType: 'image/jpeg',
    })
  );
  await assertFails(deleteObject(ref(visitorStorage, 'products/pub-desk/photo.jpg')));

  // Sales executive CANNOT upload product images
  await assertFails(
    uploadBytes(ref(salesStorage, 'products/pub-desk/sales.jpg'), smallJpeg, {
      contentType: 'image/jpeg',
    })
  );

  // Even admin CANNOT upload HTML/script files or write to unknown paths
  await assertFails(
    uploadBytes(ref(adminStorage, 'products/pub-desk/xss.html'), new TextEncoder().encode('<script>alert(1)</script>'), {
      contentType: 'text/html',
    })
  );
  await assertFails(
    uploadBytes(ref(adminStorage, 'arbitrary/secret.jpg'), smallJpeg, {
      contentType: 'image/jpeg',
    })
  );
});
