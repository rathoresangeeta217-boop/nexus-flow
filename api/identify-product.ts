import { callGeminiWithRetry } from './_gemini.js';
import { AI_ROLES, verifyRequestAuth } from './_auth.js';
import { applyRateLimitHeaders, checkSharedRateLimit } from './_rateLimit.js';
import { verifyAppCheckHeader } from './_appCheck.js';

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const authResult = await verifyRequestAuth(req, { allowedRoles: AI_ROLES });
  if (!authResult.ok) {
    return res.status(authResult.status).json({ error: authResult.error });
  }
  const appCheck = await verifyAppCheckHeader(req, res, 'identify-product');
  if (!appCheck.ok) {
    return res.status(appCheck.httpStatus || 401).json({ error: appCheck.error });
  }
  const rl = await checkSharedRateLimit({
    namespace: 'ai_endpoints',
    identifier: authResult.user.uid,
    maxRequests: 30,
    windowMs: 15 * 60 * 1000,
  });
  applyRateLimitHeaders(res, rl, 30);
  if (!rl.allowed) {
    return res.status(429).json({ error: 'AI rate limit reached. Please wait a few minutes.' });
  }
  
  try {
    const { imageData } = req.body;
    if (!imageData) {
      return res.status(400).json({ error: "Missing image data" });
    }

    const match = imageData.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) {
      return res.status(400).json({ error: "Invalid data URL format" });
    }

    const mimeType = match[1];
    const base64Data = match[2];

    const prompt = `Identify the main product or furniture item in this image. 
     Return ONLY a short, concise name (2-4 words maximum) that can be used as a search query. 
     For example: "Office Chair", "Wooden Desk", "Conference Table", "Drawer Handle".`;

    const response = await callGeminiWithRetry({
      model: 'gemini-3.6-flash',
      input: [
        { type: 'text', text: prompt },
        {
            type: mimeType.startsWith('image/') ? 'image' : 'document',
            mime_type: mimeType,
            data: base64Data
        }
      ]
    });

    const text = response.output_text ? response.output_text.trim() : "";
    res.json({ searchQuery: text });

  } catch (error: any) {
    console.error("Error identifying product:", error);
    try {
      const errObj = JSON.parse(error.message);
      if (errObj.isRateLimit) {
         return res.status(429).json({ error: errObj.message, retryAfter: errObj.retryAfter });
      }
      if (errObj.error && errObj.error.message) {
         return res.status(500).json({ error: errObj.error.message });
      }
    } catch (e) {}
    res.status(500).json({ error: error.message });
  }
}
