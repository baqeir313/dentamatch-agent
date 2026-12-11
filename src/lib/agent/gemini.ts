import {
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type FunctionDeclaration,
  type GenerateContentConfig,
  type GenerateContentResponse,
  type Part,
} from "@google/genai";

let cachedKey: string | null = null;
let cachedClient: GoogleGenAI | null = null;

/**
 * In-memory 5-minute circuit breaker for quota-exhausted (429) or overloaded (503) models.
 * Maps model ID -> epoch timestamp (ms) until which the model is skipped with 0ms penalty.
 */
const CIRCUIT_BREAKER_TTL_MS = 5 * 60 * 1000;
const trippedModels = new Map<string, number>();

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
    // Explicitly target generativelanguage.googleapis.com on v1beta so Gemini 3.x models
    // and latest aliases work cleanly without Vertex env overrides.
    cachedClient = new GoogleGenAI({
      apiKey,
      vertexai: false,
      apiVersion: "v1beta",
    });
  }
  return cachedClient;
}

// Fastest verified zero-error models FIRST (measured ~0.79s–1.22s with ThinkingLevel.MINIMAL + tools + vision)
export const MODEL_FLASH = "gemini-3.5-flash-lite";
export const MODEL_FLASH_LITE_LATEST = "gemini-flash-lite-latest";
export const MODEL_FLASH_LITE_31 = "gemini-3.1-flash-lite";
export const MODEL_VISION = "gemini-3.5-flash-lite";
export const MODEL_PRO = "gemini-3.6-flash";
export const MODEL_FALLBACK_1 = "gemini-3.5-flash";
export const MODEL_FALLBACK_2 = "gemini-3.6-flash";
export const MODEL_FALLBACK_3 = "gemini-3-flash-preview";

export interface SmartRouterRequest {
  contents: Content[];
  systemInstruction: string;
  functionDeclarations: FunctionDeclaration[];
  hasMedia?: boolean;
  isComplex?: boolean;
  maxOutputTokens?: number;
}

export interface SmartRouterResponse {
  response: GenerateContentResponse;
  modelUsed: string;
  usedFallback: boolean;
  latencyMs: number;
  skippedByCircuitBreaker: string[];
  primaryErrorMessage?: string;
}

function isQuotaOrOverloadError(err: unknown): boolean {
  const status = (err as { status?: unknown })?.status;
  if (status === 429 || status === 503) return true;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("429") ||
    msg.includes("503") ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("UNAVAILABLE") ||
    msg.toLowerCase().includes("quota")
  );
}

function isModelTripped(model: string, now: number): boolean {
  const expiresAt = trippedModels.get(model);
  if (!expiresAt) return false;
  if (now >= expiresAt) {
    trippedModels.delete(model);
    return false;
  }
  return true;
}

export function getCircuitBreakerSnapshot(): Record<string, number> {
  const now = Date.now();
  const active: Record<string, number> = {};
  for (const [model, expiresAt] of trippedModels.entries()) {
    if (expiresAt > now) {
      active[model] = Math.ceil((expiresAt - now) / 1000);
    } else {
      trippedModels.delete(model);
    }
  }
  return active;
}

function getThinkingConfigForModel(model: string, isComplex?: boolean) {
  // Gemini 3.x models and gemini-flash-lite-latest all support ThinkingLevel.MINIMAL (~0.79s–1.22s).
  // Aliases like gemini-flash-latest / gemini-pro-latest reject MINIMAL with 400 and need LOW.
  if (model.startsWith("gemini-3.") || model.startsWith("gemini-3-") || model === "gemini-flash-lite-latest") {
    return {
      thinkingLevel: isComplex ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL,
    };
  }
  return {
    thinkingLevel: ThinkingLevel.LOW,
  };
}

function isThinkingConfigError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes("Thinking level") || msg.includes("thinking");
}

/**
 * Low-Latency Smart Model Router for @google/genai 3.7.0 (generativelanguage.googleapis.com / v1beta):
 * - Minimizes hidden thinking overhead via per-model ThinkingConfig (MINIMAL on Gemini 3.x, LOW on aliases).
 * - Standard Iraqi triage -> gemini-3.5-flash -> gemini-3.6-flash -> gemini-3.7-flash -> gemini-flash-latest
 * - Vision / X-ray -> gemini-3.6-flash -> gemini-3.5-flash -> gemini-3.7-flash -> gemini-flash-latest
 * - 5-minute in-memory circuit breaker automatically skips 429/503 models with 0ms wasted latency.
 * - NEVER combines functionDeclarations (tools) with responseMimeType: "application/json".
 */
export async function generateWithSmartRouter(
  req: SmartRouterRequest
): Promise<SmartRouterResponse> {
  const ai = getGeminiClient();
  const startedAt = Date.now();

  const rawChain =
    req.hasMedia || req.isComplex
      ? [
          MODEL_VISION,
          MODEL_FLASH_LITE_LATEST,
          MODEL_FLASH_LITE_31,
          MODEL_FALLBACK_2,
          MODEL_FALLBACK_1,
          MODEL_FALLBACK_3,
        ]
      : [
          MODEL_FLASH,
          MODEL_FLASH_LITE_LATEST,
          MODEL_FLASH_LITE_31,
          MODEL_FALLBACK_1,
          MODEL_FALLBACK_2,
          MODEL_FALLBACK_3,
        ];

  const uniqueChain = Array.from(new Set(rawChain));
  const now = Date.now();

  const skippedByCircuitBreaker: string[] = [];
  const activeChain: string[] = [];
  for (const model of uniqueChain) {
    if (isModelTripped(model, now)) {
      skippedByCircuitBreaker.push(model);
    } else {
      activeChain.push(model);
    }
  }

  // Safety net: if every model was tripped, probe ONLY the single model closest to cooldown expiry
  const executionChain =
    activeChain.length > 0
      ? activeChain
      : [
          [...uniqueChain].sort(
            (a, b) => (trippedModels.get(a) ?? 0) - (trippedModels.get(b) ?? 0)
          )[0],
        ];

  const baseConfig: GenerateContentConfig = {
    systemInstruction: req.systemInstruction,
    temperature: 0.2,
    maxOutputTokens: req.maxOutputTokens ?? 900,
    tools:
      req.functionDeclarations.length > 0
        ? [{ functionDeclarations: req.functionDeclarations }]
        : undefined,
  };

  let lastError: unknown = null;
  let primaryErrorMessage: string | undefined;

  for (let i = 0; i < executionChain.length; i++) {
    const model = executionChain[i];
    const config: GenerateContentConfig = {
      ...baseConfig,
      thinkingConfig: getThinkingConfigForModel(model, req.isComplex),
    };

    try {
      const response = await ai.models.generateContent({
        model,
        contents: req.contents,
        config,
      });
      // Healthy response clears any stale breaker entry
      trippedModels.delete(model);
      return {
        response,
        modelUsed: model,
        usedFallback: i > 0 || skippedByCircuitBreaker.length > 0,
        latencyMs: Date.now() - startedAt,
        skippedByCircuitBreaker,
        primaryErrorMessage,
      };
    } catch (err) {
      // If a model rejects thinkingConfig with 400, retry that model once without thinkingConfig
      if (isThinkingConfigError(err)) {
        try {
          const retryResponse = await ai.models.generateContent({
            model,
            contents: req.contents,
            config: baseConfig,
          });
          trippedModels.delete(model);
          return {
            response: retryResponse,
            modelUsed: model,
            usedFallback: i > 0 || skippedByCircuitBreaker.length > 0,
            latencyMs: Date.now() - startedAt,
            skippedByCircuitBreaker,
            primaryErrorMessage,
          };
        } catch (retryErr) {
          err = retryErr;
        }
      }

      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (i === 0) primaryErrorMessage = msg;

      if (isQuotaOrOverloadError(err)) {
        trippedModels.set(model, Date.now() + CIRCUIT_BREAKER_TTL_MS);
      }

      console.warn(
        `[DentaMatch SmartRouter] Model ${model} failed (${i + 1}/${executionChain.length}):`,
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
