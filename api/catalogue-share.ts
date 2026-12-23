import fs from 'node:fs';
import path from 'node:path';

const SAFE_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const DATA_URL_MIME_RE = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,/i;
const LINK_PREVIEW_BOT_RE =
  /whatsapp|facebookexternalhit|facebot|twitterbot|telegrambot|slackbot|linkedinbot|discordbot|pinterest|applebot|googlebot|bingbot|meta-externalagent|preview|unfurl|embedly|crawler|spider|bot/i;

function getFirestoreBaseUrl(): string {
  let projectId = process.env.FIREBASE_PROJECT_ID || 'gen-lang-client-0388415499';
  let databaseId =
    process.env.FIREBASE_DATABASE_ID ||
    'ai-studio-nexusflowenterpr-71986131-a5cc-4eb8-8637-e19c6c912d2c';

  try {
    const cfgPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (typeof parsed?.projectId === 'string' && parsed.projectId.trim()) {
        projectId = parsed.projectId.trim();
      }
      if (typeof parsed?.firestoreDatabaseId === 'string' && parsed.firestoreDatabaseId.trim()) {
        databaseId = parsed.firestoreDatabaseId.trim();
      }
    }
  } catch {}

  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents`;
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeHttpUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

function extractDriveFileId(rawUrl?: string): string | null {
  const normalized = normalizeHttpUrl(rawUrl);
  if (!normalized) return null;
  try {
    const parsed = new URL(normalized);
    const host = parsed.hostname.toLowerCase();
    if (!host.includes('drive.google.com') && !host.includes('docs.google.com')) return null;
    const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
    if (fileMatch) return fileMatch[1];
    const idParam = parsed.searchParams.get('id');
    if (idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam)) return idParam;
    return null;
  } catch {
    return null;
  }
}

function getRequestOrigin(req: any): string {
  const protoHeader = req.headers?.['x-forwarded-proto'];
  const proto =
    (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader)?.split(',')[0]?.trim() ||
    req.protocol ||
    'https';
  const hostHeader = req.headers?.['x-forwarded-host'] || req.headers?.host || 'localhost:3000';
  const host = (Array.isArray(hostHeader) ? hostHeader[0] : hostHeader).split(',')[0].trim();
  return `${proto}://${host}`;
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).send('Method not allowed');
  }

  const rawId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id;
  const origin = getRequestOrigin(req);

  if (typeof rawId !== 'string' || !SAFE_DOC_ID_RE.test(rawId)) {
    return res.redirect(302, `${origin}/catalogues`);
  }

  try {
    const baseUrl = getFirestoreBaseUrl();
    const resp = await fetch(`${baseUrl}/catalogues/${encodeURIComponent(rawId)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (!resp.ok) {
      return res.redirect(302, `${origin}/catalogues`);
    }

    const rawDoc = (await resp.json()) as { fields?: Record<string, any> };
    const fields = rawDoc?.fields || {};

    const title = String(fields?.title?.stringValue || 'Product Catalogue').trim();
    const category = String(fields?.category?.stringValue || 'General').trim();
    const description = String(fields?.description?.stringValue || '').trim();
    const rawDriveUrl = String(fields?.driveUrl?.stringValue || '').trim();
    const coverData = String(fields?.coverImageData?.stringValue || '').trim();

    const normalizedDrive = normalizeHttpUrl(rawDriveUrl);
    const driveFileId = extractDriveFileId(normalizedDrive);
    const driveViewUrl = driveFileId
      ? `https://drive.google.com/file/d/${driveFileId}/view`
      : normalizedDrive;
    const driveDownloadUrl = driveFileId
      ? `https://drive.google.com/uc?export=download&id=${driveFileId}`
      : normalizedDrive;

    const mimeMatch = coverData.match(DATA_URL_MIME_RE);
    const hasCover = Boolean(mimeMatch);
    const imageMime = mimeMatch
      ? mimeMatch[1].toLowerCase() === 'image/jpg'
        ? 'image/jpeg'
        : mimeMatch[1].toLowerCase()
      : 'image/png';

    const coverImageUrl = hasCover
      ? `${origin}/api/catalogue-cover?id=${encodeURIComponent(rawId)}`
      : `${origin}/logo.png`;
    const sharePageUrl = `${origin}/c/${encodeURIComponent(rawId)}`;
    const primaryHref = driveViewUrl || `${origin}/catalogues`;
    const downloadHref = driveDownloadUrl || `${origin}/catalogues`;

    // Human visitors clicking the WhatsApp card go straight to Google Drive (no intermediate page).
    // WhatsApp & other link-preview crawlers receive the Open Graph HTML with the cover image + title.
    const ua = String(req.headers?.['user-agent'] || '');
    const forcePreview = req.query?.preview === '1';
    const isPreviewBot = LINK_PREVIEW_BOT_RE.test(ua);
    if (!isPreviewBot && !forcePreview && req.method === 'GET') {
      res.setHeader('Cache-Control', 'no-store');
      return res.redirect(302, primaryHref);
    }

    const ogTitle = title;
    const ogDescription = description
      ? `${category} · ${description}`
      : `${category} · SRK Modular Furniture Co. — Tap to view or download the catalogue.`;

    const html = `<!doctype html>
<html lang="en" prefix="og: https://ogp.me/ns#">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)} | SRK Modular Furniture Co.</title>
  <meta name="description" content="${escapeHtml(ogDescription)}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="SRK Modular Furniture Co." />
  <meta property="og:title" content="${escapeHtml(ogTitle)}" />
  <meta property="og:description" content="${escapeHtml(ogDescription)}" />
  <meta property="og:image" content="${escapeHtml(coverImageUrl)}" />
  <meta property="og:image:secure_url" content="${escapeHtml(coverImageUrl)}" />
  <meta property="og:image:type" content="${escapeHtml(imageMime)}" />
  <meta property="og:image:width" content="640" />
  <meta property="og:image:height" content="853" />
  <meta property="og:image:alt" content="${escapeHtml(title)}" />
  <meta property="og:url" content="${escapeHtml(sharePageUrl)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(ogTitle)}" />
  <meta name="twitter:description" content="${escapeHtml(ogDescription)}" />
  <meta name="twitter:image" content="${escapeHtml(coverImageUrl)}" />
  <link rel="icon" type="image/png" href="${escapeHtml(origin)}/logo.png" />
  <script>window.location.replace(${JSON.stringify(primaryHref)});</script>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f8fafc;
      color: #0f172a;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .card {
      width: 100%;
      max-width: 400px;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 18px;
      overflow: hidden;
      box-shadow: 0 20px 40px -20px rgba(15, 23, 42, 0.25);
    }
    .cover {
      display: block;
      width: 100%;
      aspect-ratio: 3 / 4;
      background: #f1f5f9;
      overflow: hidden;
      border-bottom: 1px solid #f1f5f9;
    }
    .cover img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: top;
      display: block;
    }
    .body { padding: 20px; }
    .meta {
      font-size: 12px;
      color: #64748b;
      margin-bottom: 6px;
      font-weight: 500;
    }
    .meta span { color: #4f46e5; }
    h1 {
      font-size: 19px;
      line-height: 1.3;
      font-weight: 700;
      color: #0f172a;
      margin-bottom: 8px;
    }
    .desc {
      font-size: 13px;
      line-height: 1.5;
      color: #475569;
      margin-bottom: 16px;
    }
    .actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      margin-top: 14px;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 11px 14px;
      border-radius: 10px;
      font-size: 13px;
      font-weight: 600;
      text-decoration: none;
      transition: background 0.15s ease;
    }
    .btn-primary {
      background: #0f172a;
      color: #ffffff;
    }
    .btn-primary:hover { background: #1e293b; }
    .btn-secondary {
      background: #ffffff;
      color: #0f172a;
      border: 1px solid #cbd5e1;
    }
    .btn-secondary:hover { background: #f8fafc; }
    .footer-link {
      display: block;
      text-align: center;
      margin-top: 14px;
      font-size: 12px;
      color: #64748b;
      text-decoration: none;
    }
    .footer-link:hover { color: #0f172a; text-decoration: underline; }
  </style>
</head>
<body>
  <main class="card">
    <a class="cover" href="${escapeHtml(primaryHref)}" target="_blank" rel="noopener noreferrer">
      <img src="${escapeHtml(coverImageUrl)}" alt="${escapeHtml(title)}" />
    </a>
    <div class="body">
      <div class="meta">${escapeHtml(category)} &middot; <span>SRK Modular Furniture Co.</span></div>
      <h1>${escapeHtml(title)}</h1>
      ${description ? `<p class="desc">${escapeHtml(description)}</p>` : ''}
      <div class="actions">
        <a class="btn btn-primary" href="${escapeHtml(primaryHref)}" target="_blank" rel="noopener noreferrer">View Catalogue</a>
        <a class="btn btn-secondary" href="${escapeHtml(downloadHref)}" target="_blank" rel="noopener noreferrer">Download</a>
      </div>
      <a class="footer-link" href="${escapeHtml(origin)}/catalogues">Browse All SRK Catalogues &rarr;</a>
    </div>
  </main>
</body>
</html>`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Vary', 'User-Agent');
    return req.method === 'HEAD' ? res.status(200).end() : res.status(200).send(html);
  } catch (error) {
    console.error('[api/catalogue-share] Error:', error);
    return res.redirect(302, `${origin}/catalogues`);
  }
}
