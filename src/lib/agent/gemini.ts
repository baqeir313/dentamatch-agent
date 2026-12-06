import {
  GoogleGenAI,
  type Content,
  type FunctionDeclaration,
  type GenerateContentResponse,
  type Part,
} from "@google/genai";

let cachedKey: string | null = null;
let cachedClient: GoogleGenAI | null = null;

export function getGeminiApiKey(): string {
  const raw = process.env.GEMINI_API_KEY || "";
  return raw.trim().replace(/^["'`]+|["'`]+$/g, "").trim();
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!apiKey || apiKey === "your_gemini_api_key_here") {
    throw new Error("GEMINI_API_KEY environment variable is not configured.");
  }
  if (!cachedClient || cachedKey !== apiKey) {
    cachedKey = apiKey;
    // Explicitly target generativelanguage.googleapis.com on v1beta so gemini-flash-latest,
    // gemini-pro-latest, and Gemini 3.x models all work without Vertex env overrides.
    cachedClient = new GoogleGenAI({
      apiKey,
      vertexai: false,
      apiVersion: "v1beta",
    });
  }
  return cachedClient;
}

export const MODEL_FLASH = "gemini-flash-latest";
export const MODEL_PRO = "gemini-pro-latest";
export const MODEL_FALLBACK_1 = "gemini-3.7-flash";
export const MODEL_FALLBACK_2 = "gemini-3.6-flash";

export interface SmartRouterRequest {
  contents: Content[];
  systemInstruction: string;
  functionDeclarations: FunctionDeclaration[];
  hasMedia?: boolean;
  isComplex?: boolean;
}

export interface SmartRouterResponse {
  response: GenerateContentResponse;
  modelUsed: string;
  usedFallback: boolean;
  primaryErrorMessage?: string;
}

/**
 * Smart Model Router for @google/genai 3.7.0 (generativelanguage.googleapis.com / v1beta):
 * - Standard Iraqi triage -> gemini-flash-latest -> gemini-3.7-flash -> gemini-3.6-flash
 * - Vision / X-ray / Complex -> gemini-pro-latest -> gemini-flash-latest -> gemini-3.7-flash -> gemini-3.6-flash
 * - NEVER combines functionDeclarations (tools) with responseMimeType: "application/json".
 */
export async function generateWithSmartRouter(
  req: SmartRouterRequest
): Promise<SmartRouterResponse> {
  const ai = getGeminiClient();

  const candidateChain =
    req.hasMedia || req.isComplex
      ? [MODEL_PRO, MODEL_FLASH, MODEL_FALLBACK_1, MODEL_FALLBACK_2]
      : [MODEL_FLASH, MODEL_FALLBACK_1, MODEL_FALLBACK_2];

  const uniqueChain = Array.from(new Set(candidateChain));

  const config = {
    systemInstruction: req.systemInstruction,
    temperature: 0.2,
    tools:
      req.functionDeclarations.length > 0
        ? [{ functionDeclarations: req.functionDeclarations }]
        : undefined,
  };

  let lastError: unknown = null;
  let primaryErrorMessage: string | undefined;

  for (let i = 0; i < uniqueChain.length; i++) {
    const model = uniqueChain[i];
    try {
      const response = await ai.models.generateContent({
        model,
        contents: req.contents,
        config,
      });
      return {
        response,
        modelUsed: model,
        usedFallback: i > 0,
        primaryErrorMessage,
      };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (i === 0) primaryErrorMessage = msg;
      console.warn(
        `[DentaMatch SmartRouter] Model ${model} failed (${i + 1}/${uniqueChain.length}):`,
        msg.slice(0, 200)
      );
    }
  }

  throw lastError;
}

export function base64ToInlineDataPart(dataUrlOrBase64: string): Part | null {
  const trimmed = (dataUrlOrBase64 || "").trim();
  if (!trimmed) return null;

  const match = trimmed.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/);
  if (match) {
    const cleanData = match[2].replace(/\s+/g, "");
    if (!cleanData) return null;
    return {
      inlineData: {
        mimeType: match[1],
        data: cleanData,
      },
    };
  }

  const cleanRaw = trimmed.replace(/\s+/g, "");
  if (!cleanRaw) return null;

  return {
    inlineData: {
      mimeType: "image/jpeg",
      data: cleanRaw,
    },
  };
}
