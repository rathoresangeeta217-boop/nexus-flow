import fs from 'node:fs';
import path from 'node:path';
import 'dotenv/config';
import { getAdminAuth } from '../api/_firebaseAdmin';
import { isValidAppRole, type AppRole } from '../api/_auth';

/**
 * Sets Firebase Auth Custom Claims (`role`, `isActive`) ONLY for emails explicitly
 * listed in `scripts/approved-roles.local.json`.
 *
 * SECURITY RULE: This script NEVER reads or copies roles from Firestore.
 *
 * Usage:
 *   npx tsx scripts/set-admin-claims.ts --list
 *   npx tsx scripts/set-admin-claims.ts --dry-run
 *   npx tsx scripts/set-admin-claims.ts --apply
 *   npx tsx scripts/set-admin-claims.ts --apply --revoke-unlisted
 */

interface ApprovedRoleEntry {
  email: string;
  role: AppRole;
  isActive?: boolean;
}

const DEFAULT_CONFIG_PATH = path.resolve(process.cwd(), 'scripts/approved-roles.local.json');

function parseArgs() {
  const args = process.argv.slice(2);
  const configArgIdx = args.indexOf('--config');
  const configPath =
    configArgIdx >= 0 && args[configArgIdx + 1]
      ? path.resolve(process.cwd(), args[configArgIdx + 1])
      : DEFAULT_CONFIG_PATH;

  return {
    listOnly: args.includes('--list'),
    dryRun: args.includes('--dry-run'),
    apply: args.includes('--apply'),
    revokeUnlisted: args.includes('--revoke-unlisted'),
    configPath,
  };
}

function loadApprovedRoles(configPath: string): Map<string, ApprovedRoleEntry> {
  if (!fs.existsSync(configPath)) {
    throw new Error(
      `Approved roles file not found at ${configPath}.\n` +
        `Copy scripts/approved-roles.example.json to scripts/approved-roles.local.json and fill ONLY the emails & roles you approve.`
    );
  }

  const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const entries = Array.isArray(parsed?.approvedUsers) ? parsed.approvedUsers : null;
  if (!entries) {
    throw new Error('approved-roles file must have an "approvedUsers" array.');
  }

  const byEmail = new Map<string, ApprovedRoleEntry>();
  for (const raw of entries) {
    const email = typeof raw?.email === 'string' ? raw.email.trim().toLowerCase() : '';
    const role = raw?.role;
    const isActive = raw?.isActive !== false;
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error(`Invalid email entry in approved roles file: ${JSON.stringify(raw)}`);
    }
    if (!isValidAppRole(role)) {
      throw new Error(`Invalid role "${role}" for ${email}. Allowed: super_admin, admin, sales_executive, employee, viewer.`);
    }
    byEmail.set(email, { email, role, isActive });
  }
  return byEmail;
}

async function listAllAuthUsers() {
  const adminAuth = getAdminAuth();
  const users: any[] = [];
  let pageToken: string | undefined;
  do {
    const res = await adminAuth.listUsers(1000, pageToken);
    users.push(...res.users);
    pageToken = res.pageToken;
  } while (pageToken);
  return users;
}

async function main() {
  const opts = parseArgs();
  if (!opts.listOnly && !opts.dryRun && !opts.apply) {
    console.log('Usage:');
    console.log('  npx tsx scripts/set-admin-claims.ts --list');
    console.log('  npx tsx scripts/set-admin-claims.ts --dry-run');
    console.log('  npx tsx scripts/set-admin-claims.ts --apply');
    console.log('  npx tsx scripts/set-admin-claims.ts --apply --revoke-unlisted');
    process.exit(1);
  }

  const adminAuth = getAdminAuth();
  const allUsers = await listAllAuthUsers();

  if (opts.listOnly) {
    console.log(`\nTotal Firebase Auth accounts: ${allUsers.length}\n`);
    console.table(
      allUsers.map((u) => ({
        email: u.email || '(no email)',
        uid: u.uid,
        disabled: Boolean(u.disabled),
        claimRole: u.customClaims?.role || '(none)',
        claimActive: u.customClaims?.isActive ?? '(unset)',
        lastSignIn: u.metadata?.lastSignInTime || 'never',
      }))
    );
    return;
  }

  const approvedByEmail = loadApprovedRoles(opts.configPath);
  const authByEmail = new Map<string, any>();
  for (const u of allUsers) {
    if (u.email) {
      authByEmail.set(u.email.trim().toLowerCase(), u);
    }
  }

  console.log(`\nMode: ${opts.apply ? 'APPLY' : 'DRY-RUN'} | Approved emails: ${approvedByEmail.size}\n`);

  for (const [email, entry] of approvedByEmail.entries()) {
    const userRecord = authByEmail.get(email);
    if (!userRecord) {
      console.warn(`[SKIP - NOT IN FIREBASE AUTH] ${email} (create in Firebase Console first)`);
      continue;
    }
    const nextClaims = { role: entry.role, isActive: entry.isActive !== false };
    console.log(
      `${opts.apply ? '[SET]' : '[WOULD SET]'} ${email} (${userRecord.uid}) -> role=${nextClaims.role}, isActive=${nextClaims.isActive}`
    );
    if (opts.apply) {
      await adminAuth.setCustomUserClaims(userRecord.uid, nextClaims);
      if (entry.isActive === false) {
        await adminAuth.updateUser(userRecord.uid, { disabled: true });
        await adminAuth.revokeRefreshTokens(userRecord.uid);
      }
    }
  }

  const unlistedUsers = allUsers.filter(
    (u) => !u.email || !approvedByEmail.has(u.email.trim().toLowerCase())
  );
  if (unlistedUsers.length > 0) {
    console.log(`\nUnlisted Firebase Auth accounts (${unlistedUsers.length}):`);
    for (const u of unlistedUsers) {
      const hasClaim = Boolean(u.customClaims?.role);
      if (opts.revokeUnlisted && hasClaim) {
        console.log(
          `${opts.apply ? '[REVOKE]' : '[WOULD REVOKE]'} ${u.email || u.uid} (clearing claim role=${u.customClaims?.role})`
        );
        if (opts.apply) {
          await adminAuth.setCustomUserClaims(u.uid, {});
          await adminAuth.revokeRefreshTokens(u.uid);
        }
      } else {
        console.log(`  - ${u.email || u.uid} (current claim: ${u.customClaims?.role || 'none'})`);
      }
    }
  }

  if (opts.apply) {
    console.log('\nDone! Affected users must sign out and sign back in (or wait for token refresh) to pick up new claims.');
  }
}

main().catch((err) => {
  console.error('Error:', err?.message || err);
  process.exit(1);
});
