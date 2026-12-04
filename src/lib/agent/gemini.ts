import {
  GoogleGenAI,
  type Content,
  type FunctionDeclaration,
  type GenerateContentResponse,
  type Part,
} from "@google/genai";

let cachedClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY environment variable is not configured.");
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({ apiKey });
  }
  return cachedClient;
}

export const MODEL_FLASH = "gemini-2.5-flash";
export const MODEL_PRO = "gemini-2.5-pro";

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
}

export async function generateWithSmartRouter(
  req: SmartRouterRequest
): Promise<SmartRouterResponse> {
  const ai = getGeminiClient();
  const primaryModel = req.hasMedia || req.isComplex ? MODEL_PRO : MODEL_FLASH;

  const config = {
    systemInstruction: req.systemInstruction,
    temperature: 0.25,
    tools:
      req.functionDeclarations.length > 0
        ? [{ functionDeclarations: req.functionDeclarations }]
        : undefined,
  };

  try {
    const response = await ai.models.generateContent({
      model: primaryModel,
      contents: req.contents,
      config,
    });
    return {
      response,
      modelUsed: primaryModel,
      usedFallback: false,
    };
  } catch (err) {
    if (primaryModel !== MODEL_FLASH) {
      console.warn(
        `[DentaMatch SmartRouter] Primary model ${primaryModel} failed, falling back to ${MODEL_FLASH}:`,
        err instanceof Error ? err.message : String(err)
      );
      const response = await ai.models.generateContent({
        model: MODEL_FLASH,
        contents: req.contents,
        config,
      });
      return {
        response,
        modelUsed: MODEL_FLASH,
        usedFallback: true,
      };
    }
    throw err;
  }
}

export function base64ToInlineDataPart(dataUrlOrBase64: string): Part | null {
  const trimmed = (dataUrlOrBase64 || "").trim();
  if (!trimmed) return null;

  const match = trimmed.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (match) {
    return {
      inlineData: {
        mimeType: match[1],
        data: match[2],
      },
    };
  }

  // Raw base64 fallback assuming JPEG
  return {
    inlineData: {
      mimeType: "image/jpeg",
      data: trimmed,
    },
  };
}
