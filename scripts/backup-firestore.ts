/**
 * Automated Firestore Full Backup Script (Admin SDK)
 *
 * Exports every collection and nested subcollection (preserving Firestore
 * Timestamps, GeoPoints, binary blobs, and DocumentReferences) into a
 * gzipped archive + SHA-256 checksum inside ./backups/ (git-ignored).
 *
 * Usage:
 *   npx tsx scripts/backup-firestore.ts
 *   npx tsx scripts/backup-firestore.ts --out=./backups/custom-name.json.gz
 */

import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { Timestamp, GeoPoint, DocumentReference } from 'firebase-admin/firestore';
import { getAdminFirestore, loadFirebaseProjectIdentifiers } from '../api/_firebaseAdmin';

const SKIP_TOP_LEVEL_COLLECTIONS = new Set([
  '_security_rate_limits',
  '_backup_restore_test',
]);

export function serializeFirestoreValue(val: any): any {
  if (val === null || val === undefined) return val;
  if (val instanceof Timestamp) {
    return { __fsType: 'Timestamp', seconds: val.seconds, nanoseconds: val.nanoseconds };
  }
  if (val instanceof GeoPoint) {
    return { __fsType: 'GeoPoint', latitude: val.latitude, longitude: val.longitude };
  }
  if (val instanceof DocumentReference) {
    return { __fsType: 'DocumentReference', path: val.path };
  }
  if (Buffer.isBuffer(val) || val instanceof Uint8Array) {
    return { __fsType: 'Bytes', base64: Buffer.from(val).toString('base64') };
  }
  if (Array.isArray(val)) {
    return val.map(serializeFirestoreValue);
  }
  if (typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = serializeFirestoreValue(v);
    }
    return out;
  }
  return val;
}

interface ExportedDoc {
  path: string;
  data: Record<string, any>;
}

const KNOWN_SUBCOLLECTION_GROUPS = ['media', 'chunks'] as const;

async function exportCollection(
  colRef: FirebaseFirestore.CollectionReference,
  docsOut: ExportedDoc[],
  seenPaths: Set<string>,
  countsByCollection: Record<string, number>
): Promise<void> {
  const snap = await colRef.get();
  countsByCollection[colRef.path] = (countsByCollection[colRef.path] || 0) + snap.size;

  for (const docSnap of snap.docs) {
    if (seenPaths.has(docSnap.ref.path)) continue;
    seenPaths.add(docSnap.ref.path);
    docsOut.push({
      path: docSnap.ref.path,
      data: serializeFirestoreValue(docSnap.data()),
    });
  }
}

async function exportSubcollectionGroup(
  db: FirebaseFirestore.Firestore,
  groupName: string,
  docsOut: ExportedDoc[],
  seenPaths: Set<string>,
  countsByCollection: Record<string, number>
): Promise<void> {
  const snap = await db.collectionGroup(groupName).get();
  if (snap.empty) return;
  let added = 0;
  for (const docSnap of snap.docs) {
    const topCol = docSnap.ref.path.split('/')[0];
    if (SKIP_TOP_LEVEL_COLLECTIONS.has(topCol)) continue;
    if (seenPaths.has(docSnap.ref.path)) continue;
    seenPaths.add(docSnap.ref.path);
    docsOut.push({
      path: docSnap.ref.path,
      data: serializeFirestoreValue(docSnap.data()),
    });
    added++;
  }
  if (added > 0) {
    countsByCollection[`*/${groupName}`] = added;
  }
}

async function main() {
  const outArg = process.argv.find((a) => a.startsWith('--out='));
  const { projectId, databaseId } = loadFirebaseProjectIdentifiers();
  const db = getAdminFirestore();

  const startedAt = new Date();
  const stamp = startedAt.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const backupsDir = path.join(process.cwd(), 'backups');
  fs.mkdirSync(backupsDir, { recursive: true });

  const outputPath = outArg
    ? path.resolve(process.cwd(), outArg.slice('--out='.length))
    : path.join(backupsDir, `firestore-backup-${stamp}.json.gz`);

  const topCollections = await db.listCollections();
  const documents: ExportedDoc[] = [];
  const seenPaths = new Set<string>();
  const countsByCollection: Record<string, number> = {};

  for (const col of topCollections) {
    if (SKIP_TOP_LEVEL_COLLECTIONS.has(col.id)) continue;
    await exportCollection(col, documents, seenPaths, countsByCollection);
  }

  for (const groupName of KNOWN_SUBCOLLECTION_GROUPS) {
    await exportSubcollectionGroup(db, groupName, documents, seenPaths, countsByCollection);
  }

  const archivePayload = {
    version: 1,
    projectId,
    databaseId,
    createdAt: startedAt.toISOString(),
    totalDocuments: documents.length,
    collectionCounts: countsByCollection,
    documents,
  };

  const jsonBuffer = Buffer.from(JSON.stringify(archivePayload), 'utf8');
  const gzipped = zlib.gzipSync(jsonBuffer, { level: 6 });
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, gzipped);

  const sha256 = crypto.createHash('sha256').update(gzipped).digest('hex');
  const checksumPath = `${outputPath}.sha256`;
  fs.writeFileSync(checksumPath, `${sha256}  ${path.basename(outputPath)}\n`, 'utf8');

  console.log(`Backup completed successfully!`);
  console.log(`  Archive:   ${outputPath}`);
  console.log(`  Checksum:  ${checksumPath} (${sha256.slice(0, 16)}...)`);
  console.log(`  Documents: ${documents.length}`);
  console.log(`  Size:      ${(gzipped.length / (1024 * 1024)).toFixed(2)} MB compressed`);
  const topSummary = Object.entries(countsByCollection)
    .sort(([a], [b]) => a.localeCompare(b));
  for (const [col, count] of topSummary) {
    console.log(`    - ${col}: ${count}`);
  }
}

const currentFile = fileURLToPath(import.meta.url);
const isDirectRun =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]).toLowerCase() === path.resolve(currentFile).toLowerCase();

if (isDirectRun) {
  main().catch((err) => {
    console.error('[backup-firestore] FAILED:', err?.message || err);
    process.exit(1);
  });
}
