/**
 * Cross-instance rate limiter for Vercel serverless functions & Express.
 *
 * Backend selection order (zero single-instance bypass on Vercel):
 *   1. Upstash Redis REST API (if UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN are set)
 *   2. Firestore Admin SDK atomic transaction in `_security_rate_limits` (shared across all Vercel lambdas!)
 *   3. In-memory fallback (ONLY when neither Upstash nor Firebase Admin SDK is configured, e.g. offline tests)
 */

import crypto from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminFirestore, isAdminSdkConfigured } from './_firebaseAdmin.js';

export interface RateLimitOptions {
  namespace: string;
  identifier: string;
  maxRequests: number;
  windowMs: number;
  /** Force in-memory backend (used in isolated unit tests). */
  preferMemory?: boolean;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
  backend: 'upstash' | 'firestore' | 'memory';
}

const memoryBuckets = new Map<string, number[]>();

export function getClientIp(req: any): string {
  const xff = req?.headers?.['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  const realIp = req?.headers?.['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  return String(req?.socket?.remoteAddress || req?.ip || 'unknown');
}

function hashBucketKey(namespace: string, identifier: string): string {
  return crypto
    .createHash('sha256')
    .update(`${namespace}:${identifier}`)
    .digest('hex')
    .slice(0, 40);
}

function checkMemoryRateLimit(opts: RateLimitOptions): RateLimitResult {
  const key = `${opts.namespace}:${opts.identifier}`;
  const now = Date.now();
  const cutoff = now - opts.windowMs;
  const existing = (memoryBuckets.get(key) || []).filter((ts) => ts > cutoff);

  if (existing.length >= opts.maxRequests) {
    const oldest = existing[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + opts.windowMs - now) / 1000));
    memoryBuckets.set(key, existing);
    return { allowed: false, remaining: 0, retryAfterSec, backend: 'memory' };
  }

  existing.push(now);
  if (memoryBuckets.size > 5000) {
    const oldestKey = memoryBuckets.keys().next().value;
    if (oldestKey) memoryBuckets.delete(oldestKey);
  }
  memoryBuckets.set(key, existing);
  return {
    allowed: true,
    remaining: Math.max(0, opts.maxRequests - existing.length),
    retryAfterSec: 0,
    backend: 'memory',
  };
}

async function checkUpstashRateLimit(opts: RateLimitOptions): Promise<RateLimitResult | null> {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) return null;

  const key = `srk:rl:${hashBucketKey(opts.namespace, opts.identifier)}`;
  try {
    const resp = await fetch(`${url.replace(/\/$/, '')}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', key],
        ['PTTL', key],
      ]),
    });
    if (!resp.ok) return null;
    const data: any = await resp.json();
    const count = Number(data?.[0]?.result ?? 0);
    let pttl = Number(data?.[1]?.result ?? -1);

    if (count === 1 || pttl < 0) {
      await fetch(`${url.replace(/\/$/, '')}/pexpire/${encodeURIComponent(key)}/${opts.windowMs}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      pttl = opts.windowMs;
    }

    const allowed = count <= opts.maxRequests;
    const retryAfterSec = allowed ? 0 : Math.max(1, Math.ceil(pttl / 1000));
    return {
      allowed,
      remaining: Math.max(0, opts.maxRequests - count),
      retryAfterSec,
      backend: 'upstash',
    };
  } catch (err: any) {
    console.warn('[rateLimit] Upstash Redis error, falling back:', err?.message || err);
    return null;
  }
}

async function checkFirestoreRateLimit(opts: RateLimitOptions): Promise<RateLimitResult | null> {
  if (!isAdminSdkConfigured()) return null;

  const docId = `${opts.namespace}_${hashBucketKey(opts.namespace, opts.identifier)}`;
  const db = getAdminFirestore();
  const docRef = db.collection('_security_rate_limits').doc(docId);

  try {
    const result = await db.runTransaction(async (tx) => {
      const now = Date.now();
      const snap = await tx.get(docRef);
      const data = snap.exists ? snap.data() || {} : {};
      const windowStart = Number(data.windowStartMs || 0);
      const prevCount = Number(data.count || 0);

      // Window expired or new bucket
      if (!snap.exists || now - windowStart >= opts.windowMs) {
        tx.set(docRef, {
          namespace: opts.namespace,
          windowStartMs: now,
          count: 1,
          expiresAt: Timestamp.fromMillis(now + opts.windowMs + 60_000),
          updatedAt: Timestamp.fromMillis(now),
        });
        return {
          allowed: true,
          remaining: Math.max(0, opts.maxRequests - 1),
          retryAfterSec: 0,
        };
      }

      if (prevCount >= opts.maxRequests) {
        const retryAfterSec = Math.max(1, Math.ceil((windowStart + opts.windowMs - now) / 1000));
        return {
          allowed: false,
          remaining: 0,
          retryAfterSec,
        };
      }

      const nextCount = prevCount + 1;
      tx.update(docRef, {
        count: nextCount,
        updatedAt: Timestamp.fromMillis(now),
      });
      return {
        allowed: true,
        remaining: Math.max(0, opts.maxRequests - nextCount),
        retryAfterSec: 0,
      };
    });

    return { ...result, backend: 'firestore' };
  } catch (err: any) {
    console.warn('[rateLimit] Firestore transaction fallback:', err?.message || err);
    return null;
  }
}

export async function checkSharedRateLimit(opts: RateLimitOptions): Promise<RateLimitResult> {
  if (opts.preferMemory) {
    return checkMemoryRateLimit(opts);
  }

  const upstash = await checkUpstashRateLimit(opts);
  if (upstash) return upstash;

  const firestore = await checkFirestoreRateLimit(opts);
  if (firestore) return firestore;

  return checkMemoryRateLimit(opts);
}

export function applyRateLimitHeaders(
  res: any,
  result: RateLimitResult,
  maxRequests: number
): void {
  res.setHeader('X-RateLimit-Limit', String(maxRequests));
  res.setHeader('X-RateLimit-Remaining', String(result.remaining));
  res.setHeader('X-RateLimit-Backend', result.backend);
  if (!result.allowed && result.retryAfterSec > 0) {
    res.setHeader('Retry-After', String(result.retryAfterSec));
  }
}
