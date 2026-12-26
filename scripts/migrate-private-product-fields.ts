import 'dotenv/config';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminFirestore } from '../api/_firebaseAdmin';

/**
 * Migrates private vendor, cost, and staff-attribution fields out of publicly readable
 * `products/{id}` documents into the admin-only `product_private_meta/{id}` collection.
 *
 * Usage:
 *   npx tsx scripts/migrate-private-product-fields.ts --dry-run
 *   npx tsx scripts/migrate-private-product-fields.ts --apply
 */

const PRIVATE_KEYS = [
  'vendorId',
  'vendorName',
  'costPrice',
  'buyingPrice',
  'purchasePrice',
  'createdBy',
  'updatedBy',
] as const;

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const dryRun = args.includes('--dry-run') || !apply;

  const db = getAdminFirestore();
  const snap = await db.collection('products').get();

  console.log(`\nMode: ${dryRun ? 'DRY-RUN' : 'APPLY'} | Scanning ${snap.size} products...\n`);

  let affectedCount = 0;
  let batch = db.batch();
  let opsInBatch = 0;

  const flushBatch = async () => {
    if (!dryRun && opsInBatch > 0) {
      await batch.commit();
      batch = db.batch();
      opsInBatch = 0;
    }
  };

  for (const docSnap of snap.docs) {
    const data = docSnap.data() || {};
    const details = data.details && typeof data.details === 'object' ? data.details : null;

    const extracted: Record<string, any> = {};
    const publicDeletes: Record<string, any> = {};
    let hasDetailsChanges = false;
    const cleanDetails = details ? { ...details } : null;

    for (const key of PRIVATE_KEYS) {
      if (data[key] !== undefined) {
        if (data[key] !== '') extracted[key] = data[key];
        publicDeletes[key] = FieldValue.delete();
      }
      if (cleanDetails && cleanDetails[key] !== undefined) {
        if (extracted[key] === undefined && cleanDetails[key] !== '') {
          extracted[key] = cleanDetails[key];
        }
        delete cleanDetails[key];
        hasDetailsChanges = true;
      }
    }

    if (Object.keys(publicDeletes).length === 0 && !hasDetailsChanges) {
      continue;
    }

    affectedCount++;
    if (affectedCount <= 10) {
      console.log(
        `${dryRun ? '[WOULD MIGRATE]' : '[MIGRATING]'} products/${docSnap.id} (${data.name || 'Untitled'}) -> keys: ${Object.keys(extracted).join(', ') || '(empty cleanup)'}`
      );
    }

    if (!dryRun) {
      if (Object.keys(extracted).length > 0) {
        const metaRef = db.collection('product_private_meta').doc(docSnap.id);
        batch.set(
          metaRef,
          {
            ...extracted,
            productId: docSnap.id,
            migratedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
        opsInBatch++;
      }

      const prodUpdate: Record<string, any> = { ...publicDeletes };
      if (hasDetailsChanges && cleanDetails) {
        prodUpdate.details = cleanDetails;
      }
      batch.update(docSnap.ref, prodUpdate);
      opsInBatch++;

      if (opsInBatch >= 400) {
        await flushBatch();
      }
    }
  }

  await flushBatch();

  console.log(
    `\nSummary: ${affectedCount} of ${snap.size} products ${dryRun ? 'would be' : 'were'} cleaned and migrated to product_private_meta.\n`
  );
}

main().catch((err) => {
  console.error('Migration error:', err?.message || err);
  process.exit(1);
});
