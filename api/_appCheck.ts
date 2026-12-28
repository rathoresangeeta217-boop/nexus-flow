/**
 * Server-side Firebase App Check verification helper.
 *
 * Modes via APP_CHECK_ENFORCEMENT env var:
 *   - "off"     : skip App Check verification
 *   - "monitor" : verify token if present, log missing/invalid tokens, DO NOT block traffic (default)
 *   - "enforce" : reject requests with missing or invalid X-Firebase-AppCheck header (HTTP 401)
 *
 * Switch to APP_CHECK_ENFORCEMENT=enforce in Vercel ONLY after registering reCAPTCHA v3
 * in Firebase Console -> App Check and setting VITE_FIREBASE_APPCHECK_RECAPTCHA_SITE_KEY.
 */

import { getAdminAppCheck, isAdminSdkConfigured } from './_firebaseAdmin.js';

export type AppCheckMode = 'off' | 'monitor' | 'enforce';

export interface AppCheckResult {
  ok: boolean;
  mode: AppCheckMode;
  status: 'skipped' | 'verified' | 'missing' | 'invalid';
  appId?: string;
  httpStatus?: number;
  error?: string;
}

export function getAppCheckEnforcementMode(): AppCheckMode {
  const raw = (process.env.APP_CHECK_ENFORCEMENT || '').trim().toLowerCase();
  if (raw === 'enforce') return 'enforce';
  if (raw === 'off') return 'off';
  if (raw === 'monitor') return 'monitor';
  return isAdminSdkConfigured() ? 'monitor' : 'off';
}

export async function verifyAppCheckHeader(
  req: any,
  res?: any,
  routeLabel = 'api'
): Promise<AppCheckResult> {
  const mode = getAppCheckEnforcementMode();
  if (mode === 'off') {
    res?.setHeader?.('X-App-Check-Status', 'off');
    return { ok: true, mode, status: 'skipped' };
  }

  const rawHeader = req?.headers?.['x-firebase-appcheck'];
  const token =
    typeof rawHeader === 'string'
      ? rawHeader.trim()
      : Array.isArray(rawHeader) && typeof rawHeader[0] === 'string'
        ? rawHeader[0].trim()
        : '';

  if (!token) {
    res?.setHeader?.('X-App-Check-Status', 'missing');
    if (mode === 'enforce') {
      return {
        ok: false,
        mode,
        status: 'missing',
        httpStatus: 401,
        error: 'App Check token is required.',
      };
    }
    return { ok: true, mode, status: 'missing' };
  }

  try {
    const verified = await getAdminAppCheck().verifyToken(token);
    res?.setHeader?.('X-App-Check-Status', 'verified');
    return {
      ok: true,
      mode,
      status: 'verified',
      appId: verified.appId,
    };
  } catch (err: any) {
    res?.setHeader?.('X-App-Check-Status', 'invalid');
    console.warn(`[app-check:${routeLabel}] Invalid token:`, err?.message || err);
    if (mode === 'enforce') {
      return {
        ok: false,
        mode,
        status: 'invalid',
        httpStatus: 401,
        error: 'App Check verification failed.',
      };
    }
    return { ok: true, mode, status: 'invalid' };
  }
}
