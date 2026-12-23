import { fetchCatalogueByIdFromFirestoreRest, isValidFirestoreDocId } from './_firestoreRest';

const DATA_URL_IMAGE_RE = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i;

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const rawId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id;
  if (!isValidFirestoreDocId(rawId)) {
    return res.redirect(302, '/logo.png');
  }

  try {
    const item = await fetchCatalogueByIdFromFirestoreRest(rawId);
    const coverData = typeof item?.coverImageData === 'string' ? item.coverImageData.trim() : '';
    const match = coverData.match(DATA_URL_IMAGE_RE);

    if (!match) {
      res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=1800');
      return res.redirect(302, '/logo.png');
    }

    const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    const base64Body = match[2].replace(/\s+/g, '');
    const buffer = Buffer.from(base64Body, 'base64');

    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
    res.setHeader('CDN-Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');

    if (req.method === 'HEAD') {
      return res.status(200).end();
    }
    return res.status(200).send(buffer);
  } catch (error) {
    console.error('[api/catalogue-cover] Error:', error);
    return res.redirect(302, '/logo.png');
  }
}
