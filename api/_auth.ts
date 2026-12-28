import type { DecodedIdToken } from 'firebase-admin/auth';
import { AdminSdkNotConfiguredError, getAdminAuth } from './_firebaseAdmin.js';

export const VALID_ROLES = [
  'super_admin',
  'admin',
  'sales_executive',
  'employee',
  'viewer',
] as const;

export type AppRole = (typeof VALID_ROLES)[number];

export const SUPER_ADMIN_ROLES: readonly AppRole[] = ['super_admin'];
export const ADMIN_ROLES: readonly AppRole[] = ['super_admin', 'admin'];
export const SHOWROOM_ROLES: readonly AppRole[] = ['super_admin', 'admin', 'sales_executive'];
export const AI_ROLES: readonly AppRole[] = ['super_admin', 'admin', 'sales_executive', 'employee'];
export const STAFF_ROLES: readonly AppRole[] = [
  'super_admin',
  'admin',
  'sales_executive',
  'employee',
  'viewer',
];

export interface VerifiedStaffUser {
  uid: string;
  email: string;
  role: AppRole;
  isActive: boolean;
  decoded: DecodedIdToken;
}

export type AuthCheckResult =
  | { ok: true; user: VerifiedStaffUser; status?: number; error?: string }
  | { ok: false; user?: VerifiedStaffUser; status: number; error: string };

export function isValidAppRole(value: unknown): value is AppRole {
  return typeof value === 'string' && (VALID_ROLES as readonly string[]).includes(value);
}

export function extractBearerToken(req: any): string | null {
  const authHeader = req?.headers?.authorization || req?.headers?.Authorization;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

/**
 * Verifies the Firebase ID token via Admin SDK (checking token revocation)
 * and enforces server-signed Firebase Auth custom claims (`role`, `isActive`).
 * NEVER trusts roles stored in Firestore documents.
 */
export async function verifyRequestAuth(
  req: any,
  options: { allowedRoles?: readonly AppRole[]; checkRevoked?: boolean } = {}
): Promise<AuthCheckResult> {
  const token = extractBearerToken(req);
  if (!token) {
    return { ok: false, status: 401, error: 'Authentication required.' };
  }

  let decoded: DecodedIdToken;
  try {
    const adminAuth = getAdminAuth();
    decoded = await adminAuth.verifyIdToken(token, options.checkRevoked ?? true);
  } catch (err: any) {
    if (err instanceof AdminSdkNotConfiguredError || err?.name === 'AdminSdkNotConfiguredError') {
      return {
        ok: false,
        status: 503,
        error: 'Server authentication is not configured yet. Contact an administrator.',
      };
    }
    return { ok: false, status: 401, error: 'Invalid or expired authentication token.' };
  }

  const claimRole = decoded.role;
  const claimActive = decoded.isActive;

  if (!isValidAppRole(claimRole)) {
    return {
      ok: false,
      status: 403,
      error: 'Account does not have an approved staff role claim.',
    };
  }

  if (claimActive === false) {
    return {
      ok: false,
      status: 403,
      error: 'Account is deactivated.',
    };
  }

  if (options.allowedRoles && !options.allowedRoles.includes(claimRole)) {
    return {
      ok: false,
      status: 403,
      error: 'Insufficient permissions for this action.',
    };
  }

  return {
    ok: true,
    user: {
      uid: decoded.uid,
      email: typeof decoded.email === 'string' ? decoded.email : '',
      role: claimRole,
      isActive: true,
      decoded,
    },
  };
}

/**
 * Optional auth helper: returns VerifiedStaffUser if a valid Bearer token with
 * an allowed custom claim is present; otherwise returns null without erroring.
 */
export async function verifyOptionalRequestAuth(
  req: any,
  allowedRoles: readonly AppRole[] = STAFF_ROLES
): Promise<VerifiedStaffUser | null> {
  if (!extractBearerToken(req)) return null;
  const result = await verifyRequestAuth(req, { allowedRoles, checkRevoked: false });
  return result.ok ? result.user : null;
}

/**
 * Express middleware enforcing Firebase Auth ID token + custom claims RBAC.
 */
export function requireRole(allowedRoles: readonly AppRole[]) {
  return async (req: any, res: any, next: any) => {
    const result = await verifyRequestAuth(req, { allowedRoles });
    if (!result.ok) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(result.status).json({ error: result.error });
    }
    req.staffUser = result.user;
    return next();
  };
}
