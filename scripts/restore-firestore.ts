/**
 * Firestore Backup Verification & Restore Script (Admin SDK)
 *
 * Modes:
 *   1. Dry-run checksum & archive validation (zero DB writes):
 *        npx tsx scripts/restore-firestore.ts --dry-run <archive.json.gz>
 *
 *   2. Live safe canary restore test (restores 1 real backup doc into temporary
 *      `_backup_restore_test/verify_<ts>`, reads it back to verify exact data &
 *      Firestore types match, then deletes the temporary doc — NEVER touches live data):
 *        npx tsx scripts/restore-firestore.ts --test-restore <archive.json.gz>
 *
 *   3. Full or selective disaster-recovery restore (explicit confirmation required):
 *        npx tsx scripts/restore-firestore.ts --apply --confirm=RESTORE <archive.json.gz>
 *        npx tsx scripts/restore-firestore.ts --apply --confirm=RESTORE --collections=products,orders <archive.json.gz>
 */

import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { Timestamp, GeoPoint, type Firestore } from 'firebase-admin/firestore';
import { getAdminFirestore } from '../api/_firebaseAdmin';
import { serializeFirestoreValue } from './backup-firestore';

export function deserializeFirestoreValue(val: any, db?: Firestore): any {
  if (val === null || val === undefined) return val;
  if (Array.isArray(val)) {
    return val.map((item) => deserializeFirestoreValue(item, db));
  }
  if (typeof val === 'object') {
    if (val.__fsType === 'Timestamp') {
      return new Timestamp(Number(val.seconds), Number(val.nanoseconds));
    }
    if (val.__fsType === 'GeoPoint') {
      return new GeoPoint(Number(val.latitude), Number(val.longitude));
    }
    if (val.__fsType === 'Bytes' && typeof val.base64 === 'string') {
      return Buffer.from(val.base64, 'base64');
    }
    if (val.__fsType === 'DocumentReference' && typeof val.path === 'string') {
      return db ? db.doc(val.path) : val.path;
    }
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = deserializeFirestoreValue(v, db);
    }
    return out;
  }
  return val;
}

function findLatestBackupFile(): string | null {
  const dir = path.join(process.cwd(), 'backups');
  if (!fs.existsSync(dir)) return null;
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json.gz'))
    .sort()
    .reverse();
  return files.length > 0 ? path.join(dir, files[0]) : null;
}

function loadAndVerifyArchive(archivePath: string): {
  archive: any;
  sha256: string;
  checksumVerified: boolean;
} {
  if (!fs.existsSync(archivePath)) {
    throw new Error(`Backup archive not found: ${archivePath}`);
  }
  const gzipped = fs.readFileSync(archivePath);
  const sha256 = crypto.createHash('sha256').update(gzipped).digest('hex');

  const checksumPath = `${archivePath}.sha256`;
  let checksumVerified = false;
  if (fs.existsSync(checksumPath)) {
    const expectedLine = fs.readFileSync(checksumPath, 'utf8').trim();
    const expectedHash = expectedLine.split(/\s+/)[0];
    if (expectedHash !== sha256) {
      throw new Error(
        `SHA-256 mismatch! Archive may be corrupted. Expected ${expectedHash}, got ${sha256}.`
      );
    }
    checksumVerified = true;
  }

  const rawJson = zlib.gunzipSync(gzipped).toString('utf8');
  const archive = JSON.parse(rawJson);
  if (!archive || !Array.isArray(archive.documents)) {
    throw new Error('Invalid backup archive format: missing documents array.');
  }
  return { archive, sha256, checksumVerified };
}

async function main() {
  const args = process.argv.slice(2);
  const isDryRun = args.includes('--dry-run');
  const isTestRestore = args.includes('--test-restore');
  const isApply = args.includes('--apply');
  const hasConfirm = args.includes('--confirm=RESTORE');
  const colArg = args.find((a) => a.startsWith('--collections='));
  const targetCollections = colArg
    ? new Set(
        colArg
          .slice('--collections='.length)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      )
    : null;

  const positionalPath = args.find((a) => !a.startsWith('--'));
  const archivePath = positionalPath
    ? path.resolve(process.cwd(), positionalPath)
    : findLatestBackupFile();

  if (!archivePath) {
    throw new Error('No backup file specified and no .json.gz files found in ./backups/');
  }

  if (!isDryRun && !isTestRestore && !isApply) {
    console.error('Specify one mode: --dry-run, --test-restore, or --apply --confirm=RESTORE');
    process.exit(1);
  }

  const { archive, sha256, checksumVerified } = loadAndVerifyArchive(archivePath);
  console.log(`Archive loaded: ${archivePath}`);
  console.log(`  Created:   ${archive.createdAt}`);
  console.log(`  Project:   ${archive.projectId} (DB: ${archive.databaseId})`);
  console.log(`  Documents: ${archive.documents.length}`);
  console.log(`  SHA-256:   ${sha256.slice(0, 16)}... (${checksumVerified ? 'MATCHES .sha256' : 'no .sha256 file'})`);

  if (isDryRun) {
    console.log('Dry-run validation PASSED (no writes made to Firestore).');
    return;
  }

  const db = getAdminFirestore();

  if (isTestRestore) {
    // Pick a compact real document from the backup (prefer storefront_settings or users or first small doc)
    const candidate =
      archive.documents.find((d: any) => String(d.path || '').startsWith('users/')) ||
      archive.documents.find((d: any) => JSON.stringify(d.data).length < 50_000) ||
      archive.documents[0];

    if (!candidate) {
      throw new Error('Backup archive contains 0 documents to test restore.');
    }

    const testDocId = `verify_${Date.now()}`;
    const testRef = db.collection('_backup_restore_test').doc(testDocId);
    const deserialized = deserializeFirestoreValue(candidate.data, db);

    try {
      await testRef.set(deserialized);
      const readBackSnap = await testRef.get();
      if (!readBackSnap.exists) {
        throw new Error('Canary restored document could not be read back from Firestore!');
      }
      const roundTripped = serializeFirestoreValue(readBackSnap.data());
      const originalCanonical = JSON.stringify(candidate.data);
      const restoredCanonical = JSON.stringify(roundTripped);
      if (originalCanonical !== restoredCanonical) {
        throw new Error('Round-trip restore mismatch between backup data and restored Firestore data!');
      }
      console.log(`Canary restore test PASSED!`);
      console.log(`  Sampled source doc: ${candidate.path}`);
      console.log(`  Restored & verified bit-for-bit at _backup_restore_test/${testDocId}`);
    } finally {
      await testRef.delete().catch(() => {});
      console.log(`  Cleaned up temporary test doc _backup_restore_test/${testDocId}.`);
    }
    return;
  }

  if (isApply) {
    if (!hasConfirm) {
      throw new Error('Refusing live restore without explicit --confirm=RESTORE flag.');
    }

    const docsToRestore = archive.documents.filter((d: any) => {
      if (!targetCollections) return true;
      const topCol = String(d.path || '').split('/')[0];
      return targetCollections.has(topCol);
    });

    console.log(`Restoring ${docsToRestore.length} documents to Firestore...`);
    const BATCH_SIZE = 200;
    let restored = 0;

    for (let i = 0; i < docsToRestore.length; i += BATCH_SIZE) {
      const slice = docsToRestore.slice(i, i + BATCH_SIZE);
      const batch = db.batch();
      for (const entry of slice) {
        const ref = db.doc(entry.path);
        const data = deserializeFirestoreValue(entry.data, db);
        batch.set(ref, data, { merge: false });
      }
      await batch.commit();
      restored += slice.length;
      console.log(`  Restored ${restored}/${docsToRestore.length} documents...`);
    }

    console.log(`Restore complete (${restored} documents written).`);
  }
}

const currentFile = fileURLToPath(import.meta.url);
const isDirectRun =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]).toLowerCase() === path.resolve(currentFile).toLowerCase();

if (isDirectRun) {
  main().catch((err) => {
    console.error('[restore-firestore] FAILED:', err?.message || err);
    process.exit(1);
  });
}
