import { FieldValue } from 'firebase-admin/firestore';
import { getAdminAuth, getAdminFirestore } from './_firebaseAdmin.js';
import {
  isValidAppRole,
  SUPER_ADMIN_ROLES,
  verifyRequestAuth,
  type AppRole,
} from './_auth.js';

const VALID_PORTAL_TABS = new Set([
  'Orders',
  'Purchase',
  'Inventory',
  'Products',
  'Quotations',
  'Showroom',
  'Production',
  'Dispatched',
  'Installation',
  'Payments',
  'Expenses',
  'Analytics',
  'Users',
]);

function sanitizeAllowedTabs(raw: unknown): string[] | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw.filter((t): t is string => typeof t === 'string' && VALID_PORTAL_TABS.has(t));
  return Array.from(new Set(cleaned));
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'private, no-store');

  const authResult = await verifyRequestAuth(req, { allowedRoles: SUPER_ADMIN_ROLES });
  if (!authResult.ok) {
    return res.status(authResult.status).json({ error: authResult.error });
  }
  const actor = authResult.user;

  try {
    const adminAuth = getAdminAuth();
    const adminDb = getAdminFirestore();

    if (req.method === 'GET') {
      const [authList, profileSnap] = await Promise.all([
        adminAuth.listUsers(500),
        adminDb.collection('users').get(),
      ]);

      const profileByUid = new Map<string, Record<string, any>>();
      profileSnap.forEach((docSnap) => {
        profileByUid.set(docSnap.id, docSnap.data() || {});
      });

      const users = authList.users.map((u) => {
        const claims = u.customClaims || {};
        const docData = profileByUid.get(u.uid) || {};
        const claimRole = isValidAppRole(claims.role) ? (claims.role as AppRole) : 'viewer';
        const isActive = !u.disabled && claims.isActive !== false && isValidAppRole(claims.role);
        return {
          uid: u.uid,
          email: u.email || docData.email || '',
          displayName: u.displayName || docData.displayName || (u.email ? u.email.split('@')[0] : ''),
          role: claimRole,
          hasApprovedClaim: isValidAppRole(claims.role),
          isActive,
          disabled: Boolean(u.disabled),
          ...(Array.isArray(docData.allowedTabs) ? { allowedTabs: docData.allowedTabs } : {}),
          lastSignInTime: u.metadata?.lastSignInTime || null,
          creationTime: u.metadata?.creationTime || null,
        };
      });

      users.sort((a, b) => (a.displayName || a.email).localeCompare(b.displayName || b.email));
      return res.status(200).json({ users });
    }

    if (req.method === 'POST') {
      const { name, email, password, role, allowedTabs } = req.body || {};
      const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      const cleanPassword = typeof password === 'string' ? password.trim() : '';
      const cleanName = typeof name === 'string' ? name.trim().slice(0, 120) : '';

      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({ error: 'A valid email address is required.' });
      }
      if (cleanPassword.length < 8 || cleanPassword.length > 128) {
        return res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
      }
      if (!isValidAppRole(role)) {
        return res.status(400).json({ error: 'A valid role is required.' });
      }

      const displayName = cleanName || cleanEmail.split('@')[0];
      const created = await adminAuth.createUser({
        email: cleanEmail,
        password: cleanPassword,
        displayName,
        disabled: false,
      });

      await adminAuth.setCustomUserClaims(created.uid, {
        role,
        isActive: true,
      });

      const cleanTabs = sanitizeAllowedTabs(allowedTabs);
      await adminDb.collection('users').doc(created.uid).set(
        {
          uid: created.uid,
          email: cleanEmail,
          displayName,
          role,
          isActive: true,
          ...(Array.isArray(cleanTabs) ? { allowedTabs: cleanTabs } : {}),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: actor.uid,
        },
        { merge: true }
      );

      return res.status(201).json({
        success: true,
        user: {
          uid: created.uid,
          email: cleanEmail,
          displayName,
          role,
          isActive: true,
          ...(Array.isArray(cleanTabs) ? { allowedTabs: cleanTabs } : {}),
        },
      });
    }

    if (req.method === 'PATCH') {
      const { uid, role, isActive, allowedTabs, displayName } = req.body || {};
      const targetUid = typeof uid === 'string' ? uid.trim() : '';
      if (!targetUid || !/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
        return res.status(400).json({ error: 'Valid target uid is required.' });
      }

      if (targetUid === actor.uid) {
        if (isActive === false) {
          return res.status(400).json({ error: 'You cannot deactivate your own account.' });
        }
        if (role !== undefined && role !== 'super_admin') {
          return res.status(400).json({ error: 'You cannot demote your own super_admin role.' });
        }
      }

      const targetAuthUser = await adminAuth.getUser(targetUid);
      const existingClaims = targetAuthUser.customClaims || {};
      const nextRole: AppRole = isValidAppRole(role)
        ? role
        : isValidAppRole(existingClaims.role)
          ? (existingClaims.role as AppRole)
          : 'viewer';
      const nextActive =
        typeof isActive === 'boolean'
          ? isActive
          : !targetAuthUser.disabled && existingClaims.isActive !== false;

      if (role !== undefined && !isValidAppRole(role)) {
        return res.status(400).json({ error: 'Invalid role value.' });
      }

      const cleanName =
        typeof displayName === 'string' && displayName.trim()
          ? displayName.trim().slice(0, 120)
          : undefined;

      await adminAuth.setCustomUserClaims(targetUid, {
        ...existingClaims,
        role: nextRole,
        isActive: nextActive,
      });

      if (typeof isActive === 'boolean' || cleanName) {
        await adminAuth.updateUser(targetUid, {
          ...(typeof isActive === 'boolean' ? { disabled: !nextActive } : {}),
          ...(cleanName ? { displayName: cleanName } : {}),
        });
      }

      if (isActive === false || (role !== undefined && role !== existingClaims.role)) {
        await adminAuth.revokeRefreshTokens(targetUid);
      }

      const cleanTabs = sanitizeAllowedTabs(allowedTabs);
      const firestoreUpdates: Record<string, any> = {
        uid: targetUid,
        email: targetAuthUser.email || '',
        role: nextRole,
        isActive: nextActive,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: actor.uid,
      };
      if (cleanName) firestoreUpdates.displayName = cleanName;
      if (cleanTabs === null) {
        firestoreUpdates.allowedTabs = FieldValue.delete();
      } else if (Array.isArray(cleanTabs)) {
        firestoreUpdates.allowedTabs =
          targetUid === actor.uid && !cleanTabs.includes('Users')
            ? [...cleanTabs, 'Users']
            : cleanTabs;
      }

      await adminDb.collection('users').doc(targetUid).set(firestoreUpdates, { merge: true });

      return res.status(200).json({
        success: true,
        user: {
          uid: targetUid,
          role: nextRole,
          isActive: nextActive,
          ...(Array.isArray(firestoreUpdates.allowedTabs)
            ? { allowedTabs: firestoreUpdates.allowedTabs }
            : {}),
        },
      });
    }

    if (req.method === 'DELETE') {
      const targetUid =
        typeof req.body?.uid === 'string'
          ? req.body.uid.trim()
          : typeof req.query?.uid === 'string'
            ? req.query.uid.trim()
            : '';

      if (!targetUid || !/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
        return res.status(400).json({ error: 'Valid target uid is required.' });
      }
      if (targetUid === actor.uid) {
        return res.status(400).json({ error: 'You cannot delete your own account.' });
      }

      await adminAuth.deleteUser(targetUid);
      await adminDb.collection('users').doc(targetUid).delete();
      return res.status(200).json({ success: true, deletedUid: targetUid });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err: any) {
    console.error('[api/admin/users] Error:', err?.message || err);
    const code = err?.code || '';
    if (code === 'auth/email-already-exists') {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    if (code === 'auth/user-not-found') {
      return res.status(404).json({ error: 'User not found.' });
    }
    return res.status(500).json({ error: 'User management operation failed.' });
  }
}
