import { GoogleGenAI } from "@google/genai";

export function getAiClient() {
  const apiKeyToUse = process.env.GEMINI_API_KEY_ || process.env.GEMINI_API_KEY;
  if (!apiKeyToUse) {
    throw new Error("GEMINI_API_KEY environment variable is missing on the server. Please check your environment settings.");
  }
  return new GoogleGenAI({
    apiKey: apiKeyToUse,
    httpOptions: {
      timeout: 90_000,
      headers: { 'User-Agent': 'aistudio-build' }
    }
  });
}

export function parseJsonOutput(text: string) {
  try {
    let cleaned = text.trim();
    if (cleaned.startsWith('```json')) {
      cleaned = cleaned.replace(/^```json\s*/i, '');
      cleaned = cleaned.replace(/\s*```$/, '');
    } else if (cleaned.startsWith('```')) {
      cleaned = cleaned.replace(/^```\s*/, '');
      cleaned = cleaned.replace(/\s*```$/, '');
    }
    cleaned = cleaned.replace(/,\s*([\}\]])/g, '$1');
    return JSON.parse(cleaned);
  } catch (e) {
    const match = text.match(/\{[\s\S]*\}/);
    if (match) {
      return JSON.parse(match[0].replace(/,\s*([\}\]])/g, '$1'));
    }
    throw e;
  }
}

export const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const FALLBACK_MODELS = ['gemini-helium', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'];

export async function callGeminiWithRetry(params: any, maxRounds = 2) {
  const initialModel = params.model && params.model !== 'gemini-3.6-flash' ? params.model : 'gemini-helium';
  const modelsToTry = [initialModel, ...FALLBACK_MODELS.filter(m => m !== initialModel)];
  let lastError: any = null;

  for (let round = 1; round <= maxRounds; round++) {
    for (let i = 0; i < modelsToTry.length; i++) {
      const currentModel = modelsToTry[i];
      try {
        const timeoutPromise = new Promise((_, reject) => {
          setTimeout(() => reject(new Error("Gemini API request timed out after 90 seconds. Please try again.")), 90000);
        });

        const interactionInput = (params.input || []).map((input: any) => {
          if (input.type === 'text') {
            return { type: 'text', text: input.text };
          }
          return {
            type: input.type === 'image' ? 'image' : 'document',
            mime_type: input.mime_type,
            data: input.data
          };
        });

        const ai = getAiClient();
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

        await sleep(i < modelsToTry.length - 1 ? 600 : 1500 * round);
      }
    }
  }

  const finalErrMsg = ((lastError as any)?.message || "") + ((lastError as any)?.body || "");
  if (
    finalErrMsg.includes('PerDay') ||
    finalErrMsg.includes('RESOURCE_EXHAUSTED') ||
    finalErrMsg.includes('429') ||
    finalErrMsg.includes('Quota')
  ) {
    throw new Error(JSON.stringify({
      statusCode: 429,
      isRateLimit: true,
      message: "AI extraction quota limit reached. Please retry in a moment or check your billing-enabled API key in Settings > Secrets.",
      retryAfter: 0
    }));
  }

  throw lastError || new Error("Failed to process request with AI.");
}
