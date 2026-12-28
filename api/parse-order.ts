import { callGeminiWithRetry, parseJsonOutput } from './_gemini.js';
import { AI_ROLES, verifyRequestAuth } from './_auth.js';
import { applyRateLimitHeaders, checkSharedRateLimit } from './_rateLimit.js';
import { verifyAppCheckHeader } from './_appCheck.js';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '10mb',
    },
  },
};

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const authResult = await verifyRequestAuth(req, { allowedRoles: AI_ROLES });
  if (!authResult.ok) {
    return res.status(authResult.status).json({ error: authResult.error });
  }
  const appCheck = await verifyAppCheckHeader(req, res, 'parse-order');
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
    const { fileData, extractedText } = req.body || {};
    const cleanExtractedText = typeof extractedText === 'string' ? extractedText.trim() : '';
    if (!fileData && !cleanExtractedText) {
      return res.status(400).json({ error: "Missing fileData" });
    }

    const prompt = `
      You are an expert procurement assistant. Your job is to extract data from the provided purchase order, quotation, or invoice.
      Extract the data into this EXACT JSON structure, and nothing else:
      {
        "customerName": "...",
        "companyName": "...",
        "mobileNumber": "...",
        "email": "...",
        "address": "...",
        "gst": "...",
        "totalItems": 0,
        "products": [
          { "name": "...", "description": "...", "specification": "...", "quantity": 0, "rate": "...", "amount": "..." }
        ],
        "totalAmount": "...",
        "advancePayment": "...",
        "transportationCharges": "...",
        "installationCharges": "...",
        "bankDetails": "..."
      }
      Extract the FINAL GRAND TOTAL or TOTAL AMOUNT of the invoice/quotation into the "totalAmount" field as a string (include currency symbols like ₹ or Rs. if present). IF THE GRAND TOTAL IS NOT EXPLICITLY WRITTEN, you MUST calculate it by multiplying the quantity by the rate/price for each item and adding them up, including any GST/taxes. Look for any mention of advance payment requirements, transportation/freight/loading charges, or installation charges, and extract their string values.
      CRITICAL INSTRUCTION FOR PRODUCTS: 
      1. Extract the EXACT product title verbatim from the text of the quotation for the "name" field. Do NOT alter, summarize, or translate the text.
      2. Extract any detailed description verbatim into the "description" field.
      3. Extract the EXACT specifications or size verbatim into the "specification" field.
      4. Extract the unit rate/price for each product into the "rate" field, and the total line amount into the "amount" field.
      DO NOT invent generic names like "Product 1" or "Wooden Table". READ THE TEXT FROM THE DOCUMENT.
    `;

    const inputBlocks: any[] = [{ type: 'text', text: prompt }];

    if (cleanExtractedText.length >= 100) {
      inputBlocks.push({
        type: 'text',
        text: `\n\nDOCUMENT TEXT EXTRACTED FROM UPLOADED PDF:\n${cleanExtractedText.slice(0, 45000)}`
      });
    } else if (fileData) {
      const match = fileData.match(/^data:([^;]+);base64,(.+)$/);
      if (!match) {
        return res.status(400).json({ error: "Invalid data URL format" });
      }
      const mimeType = match[1];
      const base64Data = match[2];
      inputBlocks.push({
        type: mimeType.startsWith('image/') ? 'image' : 'document',
        mime_type: mimeType,
        data: base64Data
      });
    }

    const response = await callGeminiWithRetry({
      model: 'gemini-helium',
      config: { responseMimeType: 'application/json' },
      input: inputBlocks,
    });

    const text = response.output_text;
    if (!text) {
      throw new Error("No output from Gemini");
    }

    const parsed = parseJsonOutput(text);
    res.json(parsed);
  } catch (error: any) {
    console.error("Error parsing order:", error);
    try {
      const errObj = JSON.parse(error.message);
      if (errObj.statusCode === 402 || errObj.isBillingDepleted) {
        return res.status(402).json({ error: errObj.message, isBillingDepleted: true });
      }
      if (errObj.statusCode === 403) {
        return res.status(403).json({ error: errObj.message });
      }
      if (errObj.isRateLimit || errObj.statusCode === 429) {
        return res.status(429).json({ error: errObj.message, retryAfter: errObj.retryAfter || 0 });
      }
      if (errObj.error && errObj.error.message) {
        return res.status(500).json({ error: errObj.error.message });
      }
    } catch (e) {
      // ignore
    }
    res.status(500).json({ error: error.message });
  }
}
