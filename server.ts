import express from "express";
import path from "path";
import { GoogleGenAI } from "@google/genai";
import "dotenv/config";
import { createShowroomApiRouter } from "./src/server/showroomApi";
import {
  fetchCatalogFromFirestoreRest,
  fetchProductMediaFromFirestoreRest,
  fetchBannerFromFirestoreRest,
  filterPublicCatalogProducts,
  invalidateCatalogWarmCache,
  isValidFirestoreDocId,
  isAllowedCachedCollection,
  fetchCollectionFromFirestoreRest,
  invalidateCollectionWarmCache,
} from "./api/_firestoreRest";
import {
  ADMIN_ROLES,
  AI_ROLES,
  STAFF_ROLES,
  requireRole,
  verifyOptionalRequestAuth,
  verifyRequestAuth,
} from "./api/_auth";
import { allowedRolesForCachedCollection } from "./api/cached-collection/[name]";
import adminUsersHandler from "./api/_adminUsers";
import catalogueCoverHandler from "./api/catalogue-cover";
import catalogueShareHandler from "./api/catalogue-share";
import publicQuoteRequestHandler from "./api/_quoteRequest";
import challanApprovalHandler from "./api/_challanApproval";
import vendorQuoteHandler from "./api/_vendorQuote";
import cspReportHandler from "./api/_cspReport";
import { applySecurityHeaders } from "./api/_securityHeaders";

// Lazy initialization of Gemini client (always reads latest env key if updated)
let aiClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;
function getAI(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY_ || process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in the environment variables.");
  }
  if (!aiClient || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        timeout: 90_000,
        headers: { 'User-Agent': 'aistudio-build' }
      }
    });
  }
  return aiClient;
}



function parseJsonOutput(text: string) {
  try {
    let cleaned = text.trim();
    if (cleaned.startsWith('```json')) {
      cleaned = cleaned.replace(/^```json\s*/i, '');
      cleaned = cleaned.replace(/\s*```$/, '');
    } else if (cleaned.startsWith('```')) {
      cleaned = cleaned.replace(/^```\s*/, '');
      cleaned = cleaned.replace(/\s*```$/, '');
    }
    // Remove trailing commas before closing braces/brackets
    cleaned = cleaned.replace(/,\s*([\}\]])/g, '$1');
    return JSON.parse(cleaned);
  } catch (e) {
    const match = text.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        const cleanedMatch = match[0].replace(/,\s*([\}\]])/g, '$1');
        return JSON.parse(cleanedMatch);
      } catch (e2) {
        return JSON.parse(match[0]);
      }
    }
    throw e;
  }
}


const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const PRIMARY_MODEL = 'gemini-helium';
const FALLBACK_MODELS = ['gemini-helium', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'];

async function callGeminiWithRetry(params: { model?: string; input: any[]; config?: any }, maxRounds = 2) {
  const initialModel = params.model || PRIMARY_MODEL;
  const modelsToTry = [initialModel, ...FALLBACK_MODELS.filter(m => m !== initialModel)];

  let lastError: any = null;

  for (let round = 1; round <= maxRounds; round++) {
    for (let mIdx = 0; mIdx < modelsToTry.length; mIdx++) {
      const currentModel = modelsToTry[mIdx];
      try {
        const timeoutPromise = new Promise((_, reject) => {
          setTimeout(() => reject(new Error("Gemini API request timed out after 90 seconds. Please try again.")), 90000);
        });

        const interactionInput: any[] = params.input.map((item) => {
          if (item.type === 'text') {
            return { type: 'text', text: item.text };
          }
          return {
            type: item.type === 'image' ? 'image' : 'document',
            mime_type: item.mime_type,
            data: item.data
          };
        });

        const ai = getAI();
        const requestBody: any = {
          model: currentModel,
          input: interactionInput,
          store: false
        };

        if (params.config?.responseMimeType === 'application/json') {
          requestBody.response_format = {
            type: 'text',
            mime_type: 'application/json'
          };
        }

        if (currentModel === 'gemini-helium' || currentModel === 'gemini-4-hydrogen') {
          requestBody.generation_config = { thinking_level: 'low' };
        }

        const interaction: any = await Promise.race([
          ai.interactions.create(requestBody),
          timeoutPromise
        ]);

        const outText = interaction?.output_text ?? '';
        if (!outText) {
          throw new Error(`Empty response from ${currentModel}`);
        }
        return { output_text: outText };
      } catch (error: any) {
        lastError = error;
        const status = Number(error?.status || 0);
        const errMsg = ((error as any).message || "") + ((error as any).body || "");
        console.warn(`[Gemini] Model ${currentModel} failed (round ${round}/${maxRounds}): ${errMsg.slice(0, 240)}`);

        if (
          status === 402 ||
          errMsg.includes('402') ||
          errMsg.toLowerCase().includes('prepayment credits') ||
          errMsg.toLowerCase().includes('credits are depleted')
        ) {
          throw new Error(JSON.stringify({
            statusCode: 402,
            isBillingDepleted: true,
            message: "Gemini API prepayment credits are depleted. Please add billing credits in AI Studio or update your API key in Settings > Secrets."
          }));
        }

        if (status === 403 || errMsg.includes('PERMISSION_DENIED') || errMsg.includes('API_KEY_INVALID')) {
          throw new Error(JSON.stringify({
            statusCode: 403,
            message: "Gemini API key is invalid or unauthorized. Please check your key in Settings > Secrets."
          }));
        }

        // Wait briefly before switching model or starting next retry round
        await sleep(mIdx < modelsToTry.length - 1 ? 600 : 1500 * round);
      }
    }
  }

  const finalErrMsg = ((lastError as any)?.message || "") + ((lastError as any)?.body || "");
  if (
    finalErrMsg.includes('PerDay') ||
    finalErrMsg.includes('RESOURCE_EXHAUSTED') ||
    finalErrMsg.includes('429') ||
    finalErrMsg.includes('Quota exceeded')
  ) {
    throw new Error(JSON.stringify({
      statusCode: 429,
      isRateLimit: true,
      message: "AI extraction quota limit reached. Please retry in a moment or check your billing-enabled API key in Settings > Secrets.",
      retryAfter: 0
    }));
  }

  if (finalErrMsg.includes('503') || finalErrMsg.includes('UNAVAILABLE') || finalErrMsg.includes('high demand')) {
    throw new Error("AI quotation reader is temporarily busy. Please tap Retry Analysis in a few seconds, or fill in the order details manually.");
  }

  throw lastError || new Error("Failed to process request with AI.");
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use((req, res, next) => {
    applySecurityHeaders(res);
    console.log("INCOMING REQUEST:", req.method, req.url);
    next();
  });


  // Safe payload limit (supports up to 15 MB PDF uploads & CSP report JSON types while preventing memory DoS)
  app.use(
    express.json({
      limit: '20mb',
      type: ['application/json', 'application/csp-report', 'application/reports+json'],
    })
  );
  app.use(express.urlencoded({ limit: '20mb', extended: true }));

  const requireAiStaff = requireRole(AI_ROLES);
  const requireAdminStaff = requireRole(ADMIN_ROLES);

  // API routes FIRST
  app.use("/api/showroom", createShowroomApiRouter());

  // Super-admin user & custom-claims management
  app.all("/api/admin/users", async (req, res) => {
    await adminUsersHandler(req, res);
  });

  // Phase 2 secured workflow routes (validated public quote request, admin-only challan approval, signed vendor RFQ)
  app.post("/api/public/quote-request", async (req, res) => {
    await publicQuoteRequestHandler(req, res);
  });
  app.all("/api/orders/challan-approval", async (req, res) => {
    await challanApprovalHandler(req, res);
  });
  app.all("/api/vendor-quote", async (req, res) => {
    await vendorQuoteHandler(req, res);
  });
  app.post("/api/csp-report", async (req, res) => {
    await cspReportHandler(req, res);
  });

  app.post("/api/parse-order", requireAiStaff, async (req, res) => {
    try {
      const { fileData, extractedText } = req.body || {};
      const cleanExtractedText = typeof extractedText === 'string' ? extractedText.trim() : '';
      if (!fileData && !cleanExtractedText) {
        return res.status(400).json({ error: "Missing file data" });
      }

      const prompt = `
        Analyze this quotation / purchase order / invoice and extract the following order details in JSON format.
        Return ONLY valid JSON.
        Expected JSON structure:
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
        Extract the FINAL GRAND TOTAL or TOTAL AMOUNT of the invoice/quotation into the "totalAmount" field as a string (include currency symbols like ₹ or Rs. if present). CRITICAL BUSINESS RULE: The Grand Total written on the quotation is ALREADY the final net total and ALREADY includes all products, GST/taxes, transportation, and installation charges. IF THE GRAND TOTAL IS NOT EXPLICITLY WRITTEN, calculate it by adding all product line amounts + GST + any transportation/installation. Look for any mention of advance payment requirements, transportation/freight/loading charges (e.g. "Included" or specific amount), or installation charges, and extract their string values. Extract any bank details mentioned (Bank Name, Account Number, IFSC Code) into "bankDetails".
        CRITICAL INSTRUCTION FOR PRODUCTS: 
        1. Extract the EXACT product title verbatim from the text of the quotation for the "name" field. Do NOT alter, summarize, or translate the text.
        2. Extract any detailed description verbatim into the "description" field.
        3. Extract the EXACT specifications or size verbatim into the "specification" field.
        4. Extract the unit rate/price for each product into the "rate" field, and the total line amount into the "amount" field.
        DO NOT invent generic names like "Product 1" or "Wooden Table". READ THE TEXT FROM THE DOCUMENT.
      `;

      const inputBlocks: any[] = [{ type: 'text', text: prompt }];

      // Use clean extracted PDF text when substantial to cut token usage by ~95% and avoid TPM quota spikes
      if (cleanExtractedText.length >= 100) {
        inputBlocks.push({
          type: 'text',
          text: `\n\nDOCUMENT TEXT EXTRACTED FROM UPLOADED PDF:\n${cleanExtractedText.slice(0, 45000)}`
        });
      } else if (fileData) {
        let mimeType = 'image/jpeg';
        let base64Data = fileData;

        const match = fileData.match(/^data:([^;]+);base64,(.+)$/);
        if (match) {
          mimeType = match[1];
          base64Data = match[2];
        } else if (fileData.includes(';base64,')) {
          const parts = fileData.split(';base64,');
          mimeType = parts[0].replace('data:', '') || 'image/jpeg';
          base64Data = parts[1];
        }

        if (mimeType.toLowerCase().includes('pdf') || mimeType === 'application/octet-stream') {
          mimeType = 'application/pdf';
        }

        inputBlocks.push({
          type: mimeType.startsWith('image/') ? 'image' : 'document',
          mime_type: mimeType,
          data: base64Data
        });
      }

      const response = await callGeminiWithRetry({
        model: PRIMARY_MODEL,
        config: {
          responseMimeType: "application/json"
        },
        input: inputBlocks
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
  });

  app.post("/api/parse-raw-material-invoice", requireAiStaff, async (req, res) => {
    try {
      const { fileData } = req.body;
      if (!fileData) {
        return res.status(400).json({ error: "Missing file data" });
      }

      let mimeType = 'image/jpeg';
      let base64Data = fileData;

      const match = fileData.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        mimeType = match[1];
        base64Data = match[2];
      } else if (fileData.includes(';base64,')) {
        const parts = fileData.split(';base64,');
        mimeType = parts[0].replace('data:', '') || 'image/jpeg';
        base64Data = parts[1];
      }

      if (mimeType.toLowerCase().includes('pdf') || mimeType === 'application/octet-stream') {
        mimeType = 'application/pdf';
      }

      const prompt = `
        You are an expert document OCR and invoice processing AI for a modular furniture manufacturing plant.
        Analyze this raw material purchase invoice, bill, tax invoice, purchase order, or delivery challan document (image or PDF).
        Extract all raw material inventory line items, vendor details, and reference metadata.

        Return ONLY a JSON object with EXACTLY this structure:
        {
          "vendorName": "Vendor or Supplier Company Name if present",
          "invoiceNumber": "Invoice / Bill / Reference number",
          "invoiceDate": "Date of invoice/bill (YYYY-MM-DD or formatted string)",
          "totalAmount": "Grand total invoice amount as string",
          "items": [
            {
              "name": "Full descriptive item name, e.g. 18mm Action TESA HDHMR Board (8x4)",
              "category": "One of: 'Plywood & Boards', 'Hardware & Fasteners', 'Edge Banding', 'Laminates & Veneers', 'Channels & Hinges', 'Metals & Tubes', 'Adhesives & Chemicals', 'Glass & Acrylic', 'General Consumables'",
              "sku": "Item code or part number if mentioned",
              "specs": "Detailed specifications string",
              "quantity": 10,
              "unit": "One of: 'Sheet', 'Nos', 'Kg', 'Box', 'Roll', 'Meter', 'Pack', 'Set', 'Liter', 'Pair'",
              "unitCost": 1250,
              "boardClassification": "Plain, Pre-Laminated, Plywood, or PLPB",
              "boardType": "PLPB, MDF, HDHMR, Commercial Plywood, Marine / BWP Plywood, BWR Plywood, Flexible Plywood",
              "boardCompany": "Brand or Company name, e.g. Action TESA, CenturyPly, Greenlam, Merino, Archidply, Trojan, etc.",
              "boardThickness": "Thickness in mm, e.g. 18 mm, 12 mm, 19 mm, 4 mm, 9 mm, 16 mm, 25 mm",
              "boardSize": "Size in ft, e.g. 8 x 4, 8 x 6, 9 x 6, 6 x 3, 6 x 4",
              "colorCode": "Color code, shade, or laminate finish if mentioned, e.g. SF 101, Frosty White"
            }
          ]
        }

        CRITICAL INSTRUCTIONS:
        1. Extract EVERY SINGLE individual line item row present in the document's table. If there are 4, 6, 8, or 10 items listed on the invoice, return ALL 4, 6, 8, or 10 items as separate objects in the "items" array. DO NOT skip, condense, summarize, or truncate any line items.
        2. Extract "unitCost" (rate / unit price in ₹) for every item accurately.
        3. Extract "invoiceDate" as the actual bill date printed on the document (e.g. YYYY-MM-DD or DD-MM-YYYY).
        4. For boards, plywood, laminates, and timber, extract boardClassification, boardType, boardCompany, boardThickness, boardSize, and colorCode accurately.
        5. Quantities MUST be returned as positive numbers.
        6. Make sure the output object contains key "items" as an array of items.
      `;

      const response = await callGeminiWithRetry({
        model: PRIMARY_MODEL,
        config: {
          responseMimeType: "application/json"
        },
        input: [
          { type: 'text', text: prompt },
          {
            type: mimeType.startsWith('image/') ? 'image' : 'document',
            mime_type: mimeType,
            data: base64Data
          }
        ]
      });

      const text = response.output_text;
      if (!text) {
        throw new Error("No output returned from Gemini AI vision parser.");
      }

      console.log("Raw Material Invoice Scan Output:", text);
      const parsed = parseJsonOutput(text);
      res.json(parsed);
    } catch (error: any) {
      console.error("Error parsing raw material invoice:", error);
      res.status(500).json({ error: error.message || "Failed to scan invoice." });
    }
  });

  app.post("/api/parse-product-page", requireAiStaff, async (req, res) => {
    try {
      const { fileData } = req.body;
      if (!fileData) {
        return res.status(400).json({ error: "Missing file data" });
      }

      let mimeType = 'image/jpeg';
      let base64Data = fileData;

      const match = fileData.match(/^data:([^;]+);base64,(.+)$/);
      if (match) {
        mimeType = match[1];
        base64Data = match[2];
      } else if (fileData.includes(';base64,')) {
        const parts = fileData.split(';base64,');
        mimeType = parts[0].replace('data:', '') || 'image/jpeg';
        base64Data = parts[1];
      }

      if (mimeType.toLowerCase().includes('pdf') || mimeType === 'application/octet-stream') {
        mimeType = 'application/pdf';
      }

      const prompt = `
        You are an expert AI product catalog and spec sheet scanner for a modular furniture enterprise.
        Analyze this product catalog page / flyer / spec sheet / advertisement document or image.
        Extract the product details, product code/SKU, product name, dimensions/size, starting price, category, specifications, and options.

        Return ONLY a JSON object with EXACTLY this structure:
        {
          "productCode": "Product Code or Model Number or SKU if present, e.g. EXE-801 or ST-102",
          "productName": "Product Title / Name, e.g. Executive Desk or Conference Table",
          "mainCategory": "One of: 'Office Studio', 'Workstation', 'Homes', 'Educational & Institutional', 'Factories & Warehouses'",
          "subCategory": "Sub category name if present, e.g. 'Executive Table', 'Conference Table', 'Reception Table', 'Seating Series', 'Workstation'",
          "price": "Base price or starting rate as a numeric string (e.g. '18500') or '0'",
          "size": "Dimensions or size string if mentioned, e.g. '1800 x 900 x 750 mm'",
          "specification": "Key specifications or dimensions text",
          "description": "Full verbatim product description text from page",
          "variants": [
            {
              "variantType": "color | size | side_storage | electric",
              "name": "Option name, e.g. 'Classic Walnut' or '2100 x 1000 mm' or 'Left Side Storage' or 'Pop-up Socket'",
              "size": "Size string if size variant",
              "color": "Color name if color variant",
              "colorCode": "Hex swatch code if color variant",
              "sideStorage": "Storage title if side storage variant",
              "electricOption": "Electric title if electric variant",
              "price": "Price string for this option if mentioned"
            }
          ]
        }

        INSTRUCTIONS:
        1. Extract the product code/SKU and title accurately.
        2. Extract dimensions/sizes (e.g. W x D x H in mm or inches).
        3. Extract prices or rates verbatim.
        4. If color, size, storage, or electric options are listed on the page, include them in the "variants" array with appropriate variantType.
      `;

      const response = await callGeminiWithRetry({
        model: PRIMARY_MODEL,
        config: {
          responseMimeType: "application/json"
        },
        input: [
          { type: 'text', text: prompt },
          {
            type: mimeType.startsWith('image/') ? 'image' : 'document',
            mime_type: mimeType,
            data: base64Data
          }
        ]
      });

      const text = response.output_text;
      if (!text) {
        throw new Error("No output returned from Gemini AI product scanner.");
      }

      console.log("Product Page Parse Output:", text);
      const parsed = parseJsonOutput(text);
      res.json(parsed);
    } catch (error: any) {
      console.error("Error parsing product page:", error);
      res.status(500).json({ error: error.message || "Failed to scan product sheet." });
    }
  });

  app.post("/api/identify-product", requireAiStaff, async (req, res) => {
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
        model: 'gemini-3.5-flash-lite',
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
  });

  
  
  // Phase 0 security hardening: Legacy unauthenticated account-creation and hardcoded-password
  // seed endpoints are permanently disabled. Admin user management will be re-enabled via
  // Firebase Admin SDK custom-claims auth in Phase 1.
  app.all("/api/create-user", (_req, res) => {
    return res.status(410).json({
      error: "This legacy endpoint has been disabled for security. Use Firebase Console until Phase 1 Admin SDK auth is enabled."
    });
  });

  app.all("/api/seed-users", (_req, res) => {
    return res.status(410).json({
      error: "This legacy endpoint has been permanently removed for security."
    });
  });


  app.post("/api/generate-description", requireAiStaff, async (req, res) => {
    try {
      const { productName } = req.body;
      if (!productName) {
        return res.status(400).json({ error: "Product name is required" });
      }
      
      const prompt = `Generate a short, compelling, and professional one-paragraph product description (maximum 3 sentences) for a product named "${productName}". Focus on its potential features and benefits. Do not use any markdown formatting.`;

      const response = await callGeminiWithRetry({
        model: PRIMARY_MODEL,
        input: [{ type: 'text', text: prompt }]
      });

      res.json({ description: response.output_text });
    } catch (error) {
      console.error("Error generating description:", error);
      const errorMessage = error.message || "Failed to generate description";
      if (errorMessage.includes("503") || errorMessage.includes("high demand")) {
        res.status(503).json({ error: "The AI model is currently busy. Please try again in a few seconds." });
      } else {
        res.status(500).json({ error: errorMessage });
      }
    }
  });

  app.post("/api/visual-match", requireAiStaff, async (req, res) => {
    try {
      const { imageData, catalog } = req.body || {};
      if (!imageData || typeof imageData !== 'string') {
        return res.status(400).json({ error: "Missing image data" });
      }
      const safeCatalog = Array.isArray(catalog) ? catalog.slice(0, 150) : [];

      const match = imageData.match(/^data:([^;]+);base64,(.+)$/);
      if (!match) {
        return res.status(400).json({ error: "Invalid data URL format" });
      }

      const mimeType = match[1];
      const base64Data = match[2];

      const parts = [];
      parts.push({ type: 'text', text: "You are an AI visual search assistant. I am providing a REFERENCE IMAGE of a product below. Your goal is to find ALL items in the catalog that visually match or are similar to this reference image.\n\nREFERENCE IMAGE:" });
      parts.push({
        type: mimeType.startsWith('image/') ? 'image' : 'document',
        mime_type: mimeType,
        data: base64Data
      });
      
      parts.push({ type: 'text', text: "\n\nHere is the catalog of available items. Some items have text descriptions, and some have their own reference images attached:\n" });
      
      const catalogCleaned = [];
      for (const item of safeCatalog) {
        let itemDesc = `Item ID: ${item.id}\n`;
        if (item.name) itemDesc += `Name: ${item.name}\n`;
        if (item.specification) itemDesc += `Specification: ${item.specification}\n`;
        if (item.items) itemDesc += `Items: ${JSON.stringify(item.items)}\n`;
        
        parts.push({ type: 'text', text: itemDesc });
        
        if (item.image) {
          const imgMatch = item.image.match(/^data:([^;]+);base64,(.+)$/);
          if (imgMatch) {
            parts.push({ type: 'text', text: "Image for this item:" });
            parts.push({
              type: 'image',
              mime_type: imgMatch[1],
              data: imgMatch[2]
            });
          }
        }
        parts.push({ type: 'text', text: "\n---\n" });
      }

      parts.push({ type: 'text', text: `\nTask:
1. Look at the REFERENCE IMAGE.
2. Look at all the items in the catalog (both their text and their images, if provided).
3. Identify ALL items in the catalog that are visually the SAME or HIGHLY SIMILAR to the reference image. If the reference image is the exact same photo as a catalog item's photo, it is a guaranteed match. Even if they are just similar types of items (e.g. both are office chairs), include them.
4. Return ONLY a JSON object with a single array property "matchingIds" containing the string IDs of the matched items. If no items match, return {"matchingIds": []}. Do not return any other text.` });

      const response = await callGeminiWithRetry({
        model: 'gemini-3.5-flash-lite',
        input: parts
      });

      const text = response.output_text ? response.output_text.trim() : "";
      try {
        const parsed = parseJsonOutput(text);
        res.json({ matchingIds: parsed.matchingIds || [] });
      } catch (e) {
        res.json({ matchingIds: [] });
      }
    } catch (error: any) {
      console.error("Error matching product:", error);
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
  });

  // Public CDN-cached catalog endpoints (mirrors Vercel serverless functions in /api)
  app.get("/api/catalog", async (req, res) => {
    try {
      const rawForce = Array.isArray(req.query?.force) ? req.query.force[0] : req.query?.force;
      const requestedForce = rawForce === "1" || rawForce === "true";
      const staffUser = await verifyOptionalRequestAuth(req, STAFF_ROLES);
      const isAdmin = Boolean(staffUser && ADMIN_ROLES.includes(staffUser.role));
      const force = Boolean(requestedForce && (isAdmin || staffUser));
      const result = await fetchCatalogFromFirestoreRest(force);
      if (result.quotaExceeded && result.products.length === 0) {
        res.setHeader("Cache-Control", "no-store");
        return res.status(429).json({
          error: "Catalog temporarily busy due to Firestore daily quota limit.",
          quotaExceeded: true,
          products: [],
        });
      }
      const responseProducts = staffUser
        ? result.products
        : filterPublicCatalogProducts(result.products);
      res.setHeader(
        "Cache-Control",
        force || staffUser ? "private, no-store" : "public, max-age=60, s-maxage=300, stale-while-revalidate=86400"
      );
      return res.status(200).json({
        products: responseProducts,
        stale: result.stale,
        cachedAt: new Date().toISOString(),
      });
    } catch (error: any) {
      console.error("[server /api/catalog] Error:", error);
      res.setHeader("Cache-Control", "no-store");
      return res.status(502).json({ error: "Could not load catalog right now.", products: [] });
    }
  });

  app.post("/api/catalog/invalidate", requireAdminStaff, (req, res) => {
    const productId = typeof req.body?.productId === "string" ? req.body.productId : undefined;
    invalidateCatalogWarmCache(productId);
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ ok: true });
  });

  app.get("/api/product-media", async (req, res) => {
    const rawId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id;
    if (!isValidFirestoreDocId(rawId)) {
      return res.status(400).json({ error: "Invalid product id" });
    }
    const rawForce = Array.isArray(req.query?.force) ? req.query.force[0] : req.query?.force;
    const rawVersion = Array.isArray(req.query?.v) ? req.query.v[0] : req.query?.v;
    const requestedForce = rawForce === "1" || rawForce === "true";
    const adminUser = requestedForce ? await verifyOptionalRequestAuth(req, ADMIN_ROLES) : null;
    const force = Boolean(requestedForce && adminUser);
    const hasVersion = typeof rawVersion === "string" && rawVersion.trim().length > 0;
    try {
      const result = await fetchProductMediaFromFirestoreRest(rawId, force);
      if (result.quotaExceeded && !result.media.primaryImage && result.media.images.length === 0) {
        res.setHeader("Cache-Control", "no-store");
        return res.status(429).json({
          error: "Product media temporarily unavailable due to daily quota limit.",
          quotaExceeded: true,
          media: result.media,
        });
      }
      const hasMedia =
        Boolean(result.media.primaryImage) ||
        result.media.images.length > 0 ||
        Object.keys(result.media.variantImages || {}).length > 0;
      if (force || !hasMedia) {
        res.setHeader("Cache-Control", "no-store");
      } else {
        res.setHeader(
          "Cache-Control",
          hasVersion
            ? "public, max-age=600, s-maxage=7200, stale-while-revalidate=86400"
            : "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400"
        );
      }
      return res.status(200).json({ media: result.media, stale: result.stale });
    } catch (error: any) {
      console.error("[server /api/product-media] Error:", error);
      res.setHeader("Cache-Control", "no-store");
      return res.status(502).json({
        error: "Could not load product media right now.",
        media: { images: [], spin360Images: [], variantImages: {} },
      });
    }
  });

  app.get("/api/banner", async (_req, res) => {
    try {
      const result = await fetchBannerFromFirestoreRest();
      if (result.quotaExceeded && !result.bannerUrl) {
        res.setHeader("Cache-Control", "no-store");
        return res.status(429).json({
          error: "Banner temporarily unavailable due to daily quota limit.",
          quotaExceeded: true,
          bannerUrl: null,
        });
      }
      res.setHeader(
        "Cache-Control",
        "public, max-age=120, s-maxage=1800, stale-while-revalidate=86400"
      );
      return res.status(200).json({ bannerUrl: result.bannerUrl, stale: result.stale });
    } catch (error: any) {
      console.error("[server /api/banner] Error:", error);
      res.setHeader("Cache-Control", "no-store");
      return res.status(502).json({ error: "Could not load storefront banner.", bannerUrl: null });
    }
  });

  app.get("/api/catalogue-cover", async (req, res) => {
    await catalogueCoverHandler(req, res);
  });

  app.get("/api/catalogue-share", async (req, res) => {
    await catalogueShareHandler(req, res);
  });

  app.get("/c/img/:id/:file", async (req, res) => {
    req.query = { ...req.query, id: req.params.id };
    await catalogueCoverHandler(req, res);
  });

  app.get("/c/:id", async (req, res) => {
    req.query = { ...req.query, id: req.params.id };
    await catalogueShareHandler(req, res);
  });

  // Authenticated shared server-side cache for heavy business collections (enforces custom-claim RBAC + Admin SDK reads)
  app.get("/api/cached-collection/:name", async (req, res) => {
    const { name } = req.params;
    res.setHeader("Cache-Control", "private, no-store");
    if (!isAllowedCachedCollection(name)) {
      return res.status(400).json({ error: "Unsupported collection." });
    }
    const authResult = await verifyRequestAuth(req, {
      allowedRoles: allowedRolesForCachedCollection(name),
    });
    if (!authResult.ok) {
      return res.status(authResult.status).json({ error: authResult.error });
    }
    const rawForce = Array.isArray(req.query?.force) ? req.query.force[0] : req.query?.force;
    const force = rawForce === "1" || rawForce === "true";
    try {
      const result = await fetchCollectionFromFirestoreRest(name, force);
      if (result.quotaExceeded && result.docs.length === 0) {
        return res.status(429).json({
          error: "Firestore daily free read limit reached.",
          quotaExceeded: true,
          docs: [],
        });
      }
      return res.status(200).json({
        docs: result.docs,
        stale: result.stale,
        quotaExceeded: result.quotaExceeded,
        cachedAt: new Date().toISOString(),
      });
    } catch (error: any) {
      console.error(`[server /api/cached-collection/${name}] Error:`, error?.message || error);
      return res.status(502).json({ error: "Could not load collection right now.", docs: [] });
    }
  });

  app.post("/api/cached-collection/:name/invalidate", async (req, res) => {
    const { name } = req.params;
    res.setHeader("Cache-Control", "private, no-store");
    if (!isAllowedCachedCollection(name)) {
      return res.status(400).json({ error: "Unsupported collection." });
    }
    const authResult = await verifyRequestAuth(req, {
      allowedRoles: allowedRolesForCachedCollection(name),
    });
    if (!authResult.ok) {
      return res.status(authResult.status).json({ error: authResult.error });
    }
    invalidateCollectionWarmCache(name);
    return res.status(200).json({ ok: true });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }


  app.use((err: any, _req: any, res: any, _next: any) => {
    console.error("EXPRESS GLOBAL ERROR:", err);
    res.status(err?.status || 500).json({ error: "Internal server error." });
  });

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
