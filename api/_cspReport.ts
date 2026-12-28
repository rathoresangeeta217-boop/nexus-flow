/**
 * CSP Report-Only collector endpoint.
 * Receives browser CSP violation reports while Content-Security-Policy-Report-Only
 * is active, logs a sanitized summary, and returns 204 No Content.
 */

import { applyRateLimitHeaders, checkSharedRateLimit, getClientIp } from './_rateLimit.js';

function safeField(val: unknown, maxLen = 240): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const rl = await checkSharedRateLimit({
    namespace: 'csp_report',
    identifier: getClientIp(req),
    maxRequests: 60,
    windowMs: 15 * 60 * 1000,
  });
  applyRateLimitHeaders(res, rl, 60);
  if (!rl.allowed) {
    return res.status(429).end();
  }

  try {
    const rawBody = req.body;
    let payload: any = rawBody;
    if (typeof rawBody === 'string') {
      try {
        payload = JSON.parse(rawBody);
      } catch {
        payload = null;
      }
    }

    const report = payload?.['csp-report'] || (Array.isArray(payload) ? payload[0]?.body : payload);
    if (report && typeof report === 'object') {
      const summary = {
        directive: safeField(report['effective-directive'] || report['violated-directive'] || report.effectiveDirective),
        blockedUri: safeField(report['blocked-uri'] || report.blockedURL),
        documentUri: safeField(report['document-uri'] || report.documentURL),
        disposition: safeField(report.disposition, 32),
      };
      console.warn('[CSP-REPORT-ONLY]', JSON.stringify(summary));
    }
  } catch {
    // Ignore malformed browser reports
  }

  return res.status(204).end();
}
