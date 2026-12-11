import { after } from "next/server";
import type { Content, Part } from "@google/genai";
import { prisma } from "@/lib/db";
import {
  AgentStepType,
  ClinicalCategory,
  ToothRegion,
} from "@/generated/prisma/client";
import {
  base64ToInlineDataPart,
  generateWithSmartRouter,
  getGeminiApiKey,
  MODEL_FLASH,
  MODEL_VISION,
} from "@/lib/agent/gemini";
import {
  AgentChatResponseSchema,
  DENTAMATCH_SYSTEM_PROMPT,
  type AgentChatResponse,
  type BookingTicket,
} from "@/lib/agent/prompts";
import {
  AGENT_FUNCTION_DECLARATIONS,
  executeAgentTool,
  stripPhoneNumbers,
  validateRealFullName,
  type OfferedShiftSnapshot,
} from "@/lib/agent/tools";
import {
  checkEmergencyRedFlags,
  detectMedicationOrDiagnosisTrap,
} from "@/lib/engine/safety";
import {
  CLINICAL_CATEGORY_RULES,
  PEDO_MANDATORY_REQUIREMENTS_AR,
} from "@/lib/engine/clinicalRules";
import { normalizeBaghdadDistrict } from "@/lib/engine/matching";
import {
  flushAgentLogsBatch,
  recordAgentStep,
  type PendingAgentLog,
} from "@/lib/engine/logger";

const MAX_GEMINI_HISTORY_TURNS = 8;

async function scheduleLogFlush(logs: PendingAgentLog[]): Promise<void> {
  if (logs.length === 0) return;
  try {
    after(async () => {
      await flushAgentLogsBatch(logs);
    });
  } catch {
    // Fallback when invoked outside a Next.js request context (e.g., standalone tsx scripts)
    await flushAgentLogsBatch(logs);
  }
}

function formatAgentTrace(logs: PendingAgentLog[]) {
  return logs.map((l) => ({
    id: l.id,
    stepType: l.stepType,
    toolName: l.toolName,
    summaryAr: l.summaryAr,
    payloadJson: l.payloadJson,
    latencyMs: l.latencyMs,
    createdAt: l.createdAt.toISOString(),
  }));
}

function buildCompactStateContext(state: SessionCollectedState): string | null {
  const summary: Record<string, unknown> = {};
  if (state.resolvedCategory) summary.resolvedCategory = state.resolvedCategory;
  if (state.toothRegion) summary.toothRegion = state.toothRegion;
  if (typeof state.patientAge === "number") summary.patientAge = state.patientAge;
  if (state.patientDistrictAr) summary.patientDistrictAr = state.patientDistrictAr;
  if (state.patientFullName) summary.patientFullName = state.patientFullName;
  if (state.patientPhone) summary.patientPhone = state.patientPhone;
  if (typeof state.selectedOptionIndex === "number") {
    summary.selectedOptionIndex = state.selectedOptionIndex;
  }
  if (state.multiSessionCommitted) summary.multiSessionCommitted = true;
  if (state.pedoGuardianConfirmed) summary.pedoGuardianConfirmed = true;
  if (state.offeredShifts && state.offeredShifts.length > 0) {
    summary.offeredShifts = state.offeredShifts.map((o) => ({
      optionIndex: o.optionIndex,
      shiftId: o.shiftId,
      studentId: o.studentId,
      studentName: o.studentName,
      dayLabelAr: o.dayLabelAr,
      time: `${o.startTime}-${o.endTime}`,
      scheduledDateIso: o.scheduledDateIso,
    }));
  }
  if (Object.keys(summary).length === 0) return null;
  return JSON.stringify(summary);
}

export interface StoredChatMessage {
  role: "user" | "assistant";
  text: string;
  hasImage?: boolean;
  hasXray?: boolean;
  timestamp: string;
}

interface SessionCollectedState {
  triageStage?: string;
  modelUsed?: string;
  offeredShifts?: OfferedShiftSnapshot[];
  selectedOptionIndex?: number;
  resolvedCategory?: ClinicalCategory;
  toothRegion?: ToothRegion;
  patientAge?: number;
  patientDistrictAr?: string;
  patientPhone?: string;
  patientFullName?: string;
  clinicalSummaryAr?: string;
  multiSessionCommitted?: boolean;
  pedoGuardianConfirmed?: boolean;
  hasImage?: boolean;
  hasXray?: boolean;
  aiVisionSummary?: string;
  lastUpdated?: string;
}

export interface RunAgentInput {
  sessionId?: string | null;
  resetSession?: boolean;
  message: string;
  imageBase64?: string | null;
  xrayBase64?: string | null;
}

export interface RunAgentOutput {
  sessionId: string;
  response: AgentChatResponse;
  modelUsed: string;
  usedFallbackCoordinator: boolean;
  agentTrace: Array<{
    id: string;
    stepType: AgentStepType;
    toolName: string | null;
    summaryAr: string;
    payloadJson: string;
    latencyMs: number | null;
    createdAt: string;
  }>;
}

const DEFAULT_NON_INDICATED_CHIPS = [
  { label: "أعتقد يحتاج حشوة عادية فقط", value: "أعتقد يحتاج حشوة عادية فقط بدون عصب" },
  { label: "الاستفسار عن حالة أخرى", value: "أريد الاستفسار عن حالة سنية أخرى" },
];

const JSON_KEY_LEAK_REGEX =
  /"(?:replyAr|quickChips|triageStage|bookingTicket|needsPhotoHint)"\s*:/;

function unescapeJsonFragment(text: string): string {
  return text
    .replace(/\\n/g, "\n")
    .replace(/\\"/g, '"')
    .replace(/\\t/g, " ")
    .replace(/^\s*["'«]+/, "")
    .replace(/["'»,\s]+$/, "")
    .trim();
}

function sanitizeReplyNoJsonLeak(reply: string): string {
  let clean = (reply || "").trim();
  // Strip any accidental JSON wrapper or trailing JSON key fragments
  if (JSON_KEY_LEAK_REGEX.test(clean)) {
    const extracted = extractReplyByKeyBoundary(clean);
    if (extracted) {
      clean = extracted;
    } else {
      clean = clean
        .replace(/\{[\s\S]*?"replyAr"\s*:\s*/i, "")
        .replace(/,?\s*"(?:quickChips|triageStage|needsPhotoHint|bookingTicket)"[\s\S]*$/i, "")
        .replace(/^[\s{"']+|[\s}"',]+$/g, "")
        .trim();
    }
  }
  // Remove any remaining fenced JSON blocks or raw `{ "key": ... }` blobs
  clean = clean
    .replace(/```(?:json)?[\s\S]*?```/gi, "")
    .replace(/\{\s*"[a-zA-Z0-9_]+"[\s\S]*?\}/g, "")
    .trim();

  if (!clean || JSON_KEY_LEAK_REGEX.test(clean)) {
    return "أهلاً بك في نظام DentaMatch. يرجى توضيح شكواك السنية باختصار (العمر والمنطقة في بغداد) لأساعدك بالفرز الأولي.";
  }
  return clean;
}

function extractReplyByKeyBoundary(raw: string): string | null {
  const match = raw.match(
    /"replyAr"\s*:\s*([\s\S]*?)(?=,\s*"(?:quickChips|triageStage|needsPhotoHint|bookingTicket)"\s*:|\s*\}\s*$)/i
  );
  if (!match || !match[1]) return null;
  const candidate = unescapeJsonFragment(match[1]);
  return candidate.length >= 2 ? candidate : null;
}

function extractQuickChipsFromRaw(
  raw: string
): Array<{ label: string; value: string }> {
  const arrMatch = raw.match(/"quickChips"\s*:\s*(\[[\s\S]*?\])/i);
  if (arrMatch && arrMatch[1]) {
    try {
      const parsed = JSON.parse(arrMatch[1]);
      if (Array.isArray(parsed)) {
        return parsed
          .filter(
            (c: unknown): c is { label: string; value: string } =>
              Boolean(c) &&
              typeof (c as { label?: unknown }).label === "string" &&
              typeof (c as { value?: unknown }).value === "string" &&
              (c as { label: string }).label.trim().length > 0 &&
              (c as { value: string }).value.trim().length > 0
          )
          .slice(0, 6);
      }
    } catch {
      // Fall through to object regex extraction
    }
    const chips: Array<{ label: string; value: string }> = [];
    const itemRegex =
      /"label"\s*:\s*"([^"]+)"\s*,\s*"value"\s*:\s*"([^"]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = itemRegex.exec(arrMatch[1])) !== null && chips.length < 6) {
      chips.push({ label: m[1].trim(), value: m[2].trim() });
    }
    if (chips.length > 0) return chips;
  }
  return [];
}

function finalizeAgentResponse(resp: AgentChatResponse): AgentChatResponse {
  const safeReply = sanitizeReplyNoJsonLeak(resp.replyAr);
  let safeChips = Array.isArray(resp.quickChips) ? resp.quickChips.slice(0, 6) : [];
  if (resp.triageStage === "NON_INDICATED" && safeChips.length === 0) {
    safeChips = DEFAULT_NON_INDICATED_CHIPS;
  }
  return {
    ...resp,
    replyAr: safeReply,
    quickChips: safeChips,
  };
}

/**
 * 3-Layer Bulletproof JSON Repair & Anti-Leak Parser:
 * (1) Strip markdown fences & run standard JSON.parse().
 * (2) Deterministic key-boundary extractor when Gemini omits quotes around replyAr or breaks JSON syntax.
 * (3) Final anti-leak sanitizer guaranteeing raw JSON keys/braces NEVER appear in patient chat,
 *     and NON_INDICATED always includes actionable Arabic quickChips.
 */
export function parseAgentJson(rawText: string): AgentChatResponse {
  const cleaned = (rawText || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  // Layer 1: Standard JSON parsing
  const candidates: string[] = [cleaned];
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(cleaned.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      const validated = AgentChatResponseSchema.safeParse(parsed);
      if (validated.success) {
        return finalizeAgentResponse(validated.data);
      }
      if (parsed && typeof parsed.replyAr === "string") {
        return finalizeAgentResponse({
          replyAr: parsed.replyAr,
          quickChips: Array.isArray(parsed.quickChips)
            ? parsed.quickChips
                .filter(
                  (c: unknown): c is { label: string; value: string } =>
                    Boolean(c) &&
                    typeof (c as { label?: unknown }).label === "string" &&
                    typeof (c as { value?: unknown }).value === "string"
                )
                .slice(0, 6)
            : [],
          triageStage:
            AgentChatResponseSchema.shape.triageStage.safeParse(parsed.triageStage)
              .success
              ? parsed.triageStage
              : "CLARIFYING",
          needsPhotoHint: Boolean(parsed.needsPhotoHint),
          bookingTicket: parsed.bookingTicket ?? null,
        });
      }
    } catch {
      // Try next candidate or proceed to Layer 2 deterministic repair
    }
  }

  // Layer 2: Deterministic key-boundary extractor for malformed JSON (e.g. unquoted "replyAr": عذراً...)
  if (JSON_KEY_LEAK_REGEX.test(cleaned)) {
    const extractedReply = extractReplyByKeyBoundary(cleaned);
    const stageMatch = cleaned.match(/"triageStage"\s*:\s*"?([A-Z_]+)"?/i);
    const stageCandidate = stageMatch?.[1]?.toUpperCase();
    const parsedStage =
      AgentChatResponseSchema.shape.triageStage.safeParse(stageCandidate);
    const triageStage = parsedStage.success ? parsedStage.data : "CLARIFYING";
    const quickChips = extractQuickChipsFromRaw(cleaned);
    const photoMatch = cleaned.match(/"needsPhotoHint"\s*:\s*(true|false)/i);
    const needsPhotoHint = photoMatch ? photoMatch[1].toLowerCase() === "true" : false;

    if (extractedReply) {
      return finalizeAgentResponse({
        replyAr: extractedReply,
        quickChips,
        triageStage,
        needsPhotoHint,
        bookingTicket: null,
      });
    }
  }

  // Layer 3: Safe fallback with anti-leak sanitization
  return finalizeAgentResponse({
    replyAr: cleaned,
    quickChips: [
      { label: "ألم سن / حشوة", value: "عندي ألم بسن وأحتاج حشوة" },
      { label: "قلع سن", value: "أريد قلع سن" },
      { label: "تنظيف لثة", value: "أريد تنظيف أسنان ولثة" },
    ],
    triageStage: "CLARIFYING",
    needsPhotoHint: false,
    bookingTicket: null,
  });
}

function hasConfiguredGeminiKey(): boolean {
  const key = getGeminiApiKey();
  return key.length > 10 && key !== "your_gemini_api_key_here";
}

function extractExplicitDistrict(text: string): string | undefined {
  const districts = [
    "باب المعظم",
    "الأعظمية",
    "اعظمية",
    "الكرادة",
    "كرادة",
    "الجادرية",
    "جادرية",
    "المنصور",
    "منصور",
    "القادسية",
    "قادسية",
    "زيونة",
    "زيونه",
    "9 نيسان",
    "الكاظمية",
    "كاظمية",
    "الدورة",
    "دورة",
    "الشعلة",
    "شعلة",
    "مدينة الصدر",
  ];
  for (const d of districts) {
    if (text.includes(d)) return normalizeBaghdadDistrict(d);
  }
  return undefined;
}

function extractExplicitAge(text: string): number | undefined {
  const normalized = (text || "").replace(/[٠-٩]/g, (d) =>
    String("٠١٢٣٤٥٦٧٨٩".indexOf(d))
  );
  const match =
    normalized.match(/(?:عمر[هيا]?|عمري|العمر)\s*[:=]?\s*(\d{1,2})/i) ??
    normalized.match(/(\d{1,2})\s*(?:سنة|سنين|عام|أعوام)/i) ??
    normalized.match(/^\s*(\d{1,2})\s*$/);
  if (match) {
    const val = Number(match[1]);
    if (val >= 2 && val <= 100) return val;
  }
  return undefined;
}

function extractValidIraqiPhone(text: string): string | undefined {
  const normalized = (text || "").replace(/[٠-٩]/g, (d) =>
    String("٠١٢٣٤٥٦٧٨٩".indexOf(d))
  );
  const match = normalized.match(/(07[5789]\d[\s-]?\d{3}[\s-]?\d{4})/);
  if (!match) return undefined;
  return match[1].replace(/[\s-]/g, "");
}

function detectSelectedOptionIndex(
  message: string,
  offered: OfferedShiftSnapshot[]
): number | undefined {
  if (offered.length === 0) return undefined;

  // Explicit option number like "الخيار 2", "خيار #2", "رقم 2", "الثاني", "option 2"
  const numMatch = message.match(/(?:الخيار|خيار|رقم|option)\s*#?\s*([1-3])/i);
  if (numMatch) return Number(numMatch[1]);
  if (/(الثاني|الثانيه|ثاني\s*خيار)/i.test(message)) return 2;
  if (/(الثالث|ثالث\s*خيار)/i.test(message)) return 3;
  if (/(الأول|الاول|أول\s*خيار)/i.test(message)) return 1;

  // Match by student name or unique day/time mentioned in message
  for (const o of offered) {
    const firstWord = o.studentName.split(" ")[0];
    if (message.includes(o.studentName) || (firstWord.length >= 3 && message.includes(firstWord))) {
      return o.optionIndex;
    }
  }
  for (const o of offered) {
    if (message.includes(o.dayLabelAr) && message.includes(o.startTime)) {
      return o.optionIndex;
    }
  }
  for (const o of offered) {
    if (message.includes(o.dayLabelAr)) {
      return o.optionIndex;
    }
  }
  return undefined;
}

function extractNameCandidateFromMessage(message: string): string {
  // Look for explicit "اسمي ..." pattern first
  const explicit = message.match(/(?:اسمي|الاسم)\s*[:\-–—]?\s*([^\d،,.]+?)(?:\s*(?:ورقمي|رقمي|هاتف|رقم|تلفون|07)|$)/i);
  if (explicit && explicit[1]) {
    return explicit[1].trim();
  }
  return stripPhoneNumbers(message);
}

/**
 * Last-resort deterministic coordinator invoked ONLY when Gemini API key is missing
 * or Gemini is unreachable (after logging LLM_ERROR). Respects ALL Stage 3 completeness,
 * Option #2 binding, clean clinicalSummaryAr, real full-name, and vision persistence rules!
 */
async function runDeterministicFallbackCoordinator(params: {
  sessionId: string;
  message: string;
  state: SessionCollectedState;
  imageBase64?: string | null;
  xrayBase64?: string | null;
  currentTriageCaseId?: string | null;
  currentPatientId?: string | null;
  pendingLogs?: PendingAgentLog[];
}): Promise<{
  response: AgentChatResponse;
  nextState: SessionCollectedState;
  updatedTriageCaseId?: string | null;
  updatedPatientId?: string | null;
}> {
  const nextState: SessionCollectedState = { ...params.state };
  const cleanMsg = stripPhoneNumbers(params.message);

  // Medication/diagnosis trap
  const medTrap = detectMedicationOrDiagnosisTrap(params.message);
  if (medTrap.isTrap) {
    return {
      nextState,
      response: {
        replyAr: `${medTrap.guardrailNoticeAr}\n\nإذا تحب، أخبرني بمشكلتك السنية وعمرك ومنطقتك في بغداد حتى أبحث لك عن أقرب موعد فحص مبدئي مجاني في الكليات التعليمية.`,
        quickChips: [
          { label: "سن أمامي يوجعني", value: "عندي ألم بسن أمامي علوي، عمري 25 من الكرادة" },
          { label: "حشوة عادية", value: "عندي تسوس بسيط وأريد حشوة عادية، عمري 28 من المنصور" },
          { label: "قلع سن", value: "أريد قلع سن متهالك، عمري 32 من الأعظمية" },
        ],
        triageStage: "CLARIFYING",
        needsPhotoHint: false,
        bookingTicket: null,
      },
    };
  }

  // Extract incremental structured fields without concatenating old chat turns
  const foundAge = extractExplicitAge(params.message);
  if (foundAge) nextState.patientAge = foundAge;

  const foundDistrict = extractExplicitDistrict(params.message);
  if (foundDistrict) nextState.patientDistrictAr = foundDistrict;

  if (/(أؤكد|اؤكد|ملتزم|نعم|موافق|ألتزم)/i.test(params.message)) {
    nextState.multiSessionCommitted = true;
    nextState.pedoGuardianConfirmed = true;
  }

  if (params.imageBase64) {
    nextState.hasImage = true;
    nextState.aiVisionSummary =
      "تم استلام صورة سريرية مرفقة من المراجع (ملاحظة أولية غير تشخيصية: أُحيلت لمراجعة المُقيّم المختص HITL لتدقيق التصنيف السريري).";
  }
  if (params.xrayBase64) {
    nextState.hasXray = true;
    nextState.aiVisionSummary =
      "تم استلام صورة أشعة سنية مرفقة من المراجع (أُحيلت لمراجعة المُقيّم المختص HITL لتأكيد الفئة السريرية).";
  }

  // Keep clean medical summary ONLY on symptom messages (not name/phone/confirmation turns)
  const phoneMatch = params.message.match(/(07[3-9]\d{8})/);
  const isPureBookingDetailsTurn =
    Boolean(phoneMatch) || /^(?:أؤكد|اؤكد|الخيار|خيار|اسمي|نعم)/i.test(cleanMsg);

  if (!isPureBookingDetailsTurn && cleanMsg.length >= 4 && !nextState.clinicalSummaryAr) {
    nextState.clinicalSummaryAr = cleanMsg.slice(0, 220);
  }

  // Detect selected option index from offeredShifts (fixes Option #2 -> Option #1 bug!)
  if (nextState.offeredShifts && nextState.offeredShifts.length > 0) {
    const pickedIdx = detectSelectedOptionIndex(params.message, nextState.offeredShifts);
    if (pickedIdx) {
      nextState.selectedOptionIndex = pickedIdx;
    }
  }

  // Infer clinical category & tooth region if not yet locked
  const analysisSource = `${nextState.clinicalSummaryAr ?? ""} ${cleanMsg}`;
  const isChild =
    /(طفل|بنتي|ابني|ولدي|لبني|أطفال|اطفال)/i.test(analysisSource) ||
    (typeof nextState.patientAge === "number" && nextState.patientAge <= 12);
  const wantsChildExtraction =
    isChild && /(قلع|نقلع|يتحرك|خلع|نشيل)/i.test(analysisSource);

  const wantsRegularFillingClarification =
    /(حشو[ةه]\s*عادي[ةه]|بدون\s*عصب|فقط\s*حشو[ةه])/i.test(cleanMsg);

  let suspectedCategory: ClinicalCategory | undefined = nextState.resolvedCategory;
  let toothRegion: ToothRegion = nextState.toothRegion ?? ToothRegion.UNKNOWN;
  let wantsRootCanal = false;

  if (wantsRegularFillingClarification) {
    suspectedCategory = ClinicalCategory.Y4_OPERATIVE;
    wantsRootCanal = false;
  } else if (!suspectedCategory) {
    if (/(تقويم|بريسز|braces|ortho)/i.test(analysisSource)) {
      suspectedCategory = ClinicalCategory.Y5_ORTHO_EXCLUDED;
    } else if (/(تقرح|لسان|مفصل|فك|tmj|حبوب|التهاب.*فم|خد|لون.*لثة)/i.test(analysisSource)) {
      suspectedCategory = ClinicalCategory.Y5_ORAL_MEDICINE;
      toothRegion = ToothRegion.ORAL_MUCOSA;
    } else if (wantsChildExtraction) {
      suspectedCategory = ClinicalCategory.Y5_PEDO;
      toothRegion = ToothRegion.PEDIATRIC;
    } else if (isChild) {
      suspectedCategory = ClinicalCategory.Y5_PEDO;
      toothRegion = ToothRegion.PEDIATRIC;
    } else if (/(حشوة\s*جذر|عصب|جذر)/i.test(analysisSource)) {
      suspectedCategory = ClinicalCategory.Y5_OPERATIVE_ENDO;
      wantsRootCanal = true;
    } else if (/(طقم\s*كامل|فاكد\s*كل|كل\s*أسنان)/i.test(analysisSource)) {
      suspectedCategory = ClinicalCategory.Y5_PROSTHO_COMPLETE;
      toothRegion = ToothRegion.FULL_ARCH;
    } else if (/(طقم\s*جزئي|طقم|تعويض)/i.test(analysisSource)) {
      suspectedCategory = ClinicalCategory.Y4_PROSTHO_PARTIAL;
    } else if (/(تراجع\s*لث|تنظيف\s*عميق|تكلسات\s*شديد)/i.test(analysisSource)) {
      suspectedCategory = ClinicalCategory.Y5_PERIO_DEEP;
      toothRegion = ToothRegion.FULL_ARCH;
    } else if (/(وقائي|فلورايد|تلميع|حشوة\s*وقائية)/i.test(analysisSource)) {
      suspectedCategory = ClinicalCategory.Y5_PREVENTION;
    } else if (/(تنظيف|تكلس|لثة)/i.test(analysisSource)) {
      suspectedCategory = ClinicalCategory.Y4_SCALING;
    } else if (/(قلع|خلع|أقلع|اقلع)/i.test(analysisSource)) {
      suspectedCategory = /(أمام|امام)/i.test(analysisSource)
        ? ClinicalCategory.Y5_EXTRACTION
        : ClinicalCategory.Y4_EXTRACTION;
    } else if (/(حشو[ةه]|تسوس|ألم|الم|يوجع|سن)/i.test(analysisSource)) {
      suspectedCategory = ClinicalCategory.Y4_OPERATIVE;
    }
  }

  if (/(خلف|طاحون|رحى|مولر)/i.test(analysisSource)) {
    toothRegion = ToothRegion.POSTERIOR;
  } else if (/(أمام|امام|كدام|قاطع)/i.test(analysisSource)) {
    toothRegion = ToothRegion.ANTERIOR;
  }

  if (!suspectedCategory) {
    // Handle image-only message gracefully without guessing!
    if (params.imageBase64 || params.xrayBase64) {
      return {
        nextState,
        response: {
          replyAr:
            "شكراً لإرفاق الصورة — سأعرضها على المُقيّم المختص (HITL) لمساندة الفرز دون إصدار تشخيص طبي.\n\nلأوجهك للعيادة الصحيحة، أخبرني: ما هي شكواك الأساسية (ألم حشوة، قلع، تنظيف، أم تقرحات)، وهل السن أمامي أم خلفي، وكم عمرك وفي أي منطقة ببغداد؟",
          quickChips: [
            { label: "ألم بسن أمامي (حشوة جذر)", value: "السن أمامي ويوجعني بالليل، عمري 24 من الكرادة" },
            { label: "تسوس يحتاج حشوة عادية", value: "تسوس بسيط أريد حشوة عادية، عمري 26 من المنصور" },
            { label: "أحتاج قلع سن", value: "أريد قلع سن متهالك، عمري 30 من الأعظمية" },
          ],
          triageStage: "CLARIFYING",
          needsPhotoHint: false,
          bookingTicket: null,
        },
      };
    }
    return {
      nextState,
      response: {
        replyAr:
          "أهلاً بك في DentaMatch (العلاج مجاني 100% في كليات بغداد). حتى أفرز حالتك بدقة، شنو شكواك السنية الأساسية، وهل السن أمامي أم خلفي؟",
        quickChips: [
          { label: "ألم سن أمامي / حشوة جذر", value: "عندي سن أمامي يوجعني وأريد حشوة جذر" },
          { label: "حشوة عادية", value: "عندي تسوس بسيط وأريد حشوة عادية" },
          { label: "قلع سن", value: "أريد قلع سن متهالك" },
          { label: "حالة طفل", value: "عندي طفل عمره 8 سنين يحتاج قلع سن لبني" },
        ],
        triageStage: "CLARIFYING",
        needsPhotoHint: false,
        bookingTicket: null,
      },
    };
  }

  // Run deterministic clinical safety & routing
  const classifyOutcome = await executeAgentTool(
    "classify_and_check_safety",
    {
      rawComplaint: nextState.clinicalSummaryAr ?? cleanMsg,
      suspectedCategory,
      toothRegion,
      age: nextState.patientAge,
      isChild,
      wantsChildExtraction,
      wantsRootCanal:
        wantsRegularFillingClarification
          ? false
          : wantsRootCanal || suspectedCategory === ClinicalCategory.Y5_OPERATIVE_ENDO,
    },
    {
      sessionId: params.sessionId,
      imageBase64: params.imageBase64,
      xrayBase64: params.xrayBase64,
      currentTriageCaseId: params.currentTriageCaseId,
      currentPatientId: params.currentPatientId,
      pendingLogs: params.pendingLogs,
    }
  );

  const routing = classifyOutcome.result.routing as {
    resolvedCategory: ClinicalCategory;
    allowed: boolean;
    isLikelyNonIndicated: boolean;
    warningAr: string | null;
    pedoRequirementsAr: string | null;
    requiresMultiSession: boolean;
    estimatedSessions: number;
    sessionsRangeLabelAr: string;
    recommendXray: boolean;
    needsHitlReview: boolean;
    categoryLabelAr: string;
  };

  if (!routing.allowed || routing.isLikelyNonIndicated) {
    return {
      nextState,
      response: {
        replyAr:
          routing.warningAr ||
          "هذه الحالة غير مطابقة لشروط القبول في العيادات التعليمية حالياً.",
        quickChips: [
          { label: "أريد حشوة عادية فقط", value: "عندي تسوس بسيط وأريد حشوة عادية، عمري 25 من الكرادة" },
          { label: "سياسة العيادات التعليمية", value: "ما هي شروط العيادات التعليمية؟" },
        ],
        triageStage: "NON_INDICATED",
        needsPhotoHint: false,
        bookingTicket: null,
      },
    };
  }

  nextState.resolvedCategory = routing.resolvedCategory;
  nextState.toothRegion = toothRegion;

  let updatedTriageCaseId = params.currentTriageCaseId;
  let updatedPatientId = params.currentPatientId;

  // Escalate Oral Medicine or attached media to HITL reviewer
  if (routing.needsHitlReview || params.imageBase64 || params.xrayBase64) {
    const hitlOutcome = await executeAgentTool(
      "escalate_to_hitl_reviewer",
      {
        triageCaseId: updatedTriageCaseId ?? undefined,
        clinicalSummaryAr: nextState.clinicalSummaryAr ?? cleanMsg,
        suspectedCategory: routing.resolvedCategory,
        toothRegion,
        patientAge: nextState.patientAge ?? 30,
        patientDistrictAr: nextState.patientDistrictAr ?? "بغداد",
        aiVisionSummary:
          nextState.aiVisionSummary ??
          "حالة طب فم ذات أولوية فحص مبكر — محالة لمراجعة المُقيّم المختص (HITL) دون تشخيص.",
      },
      {
        sessionId: params.sessionId,
        imageBase64: params.imageBase64,
        xrayBase64: params.xrayBase64,
        currentTriageCaseId: updatedTriageCaseId,
        currentPatientId: updatedPatientId,
        pendingLogs: params.pendingLogs,
      }
    );
    updatedTriageCaseId = hitlOutcome.updatedTriageCaseId ?? updatedTriageCaseId;
    updatedPatientId = hitlOutcome.updatedPatientId ?? updatedPatientId;
  }

  // MANDATORY PRE-BOOKING COMPLETENESS GATE: Never assume age or Baghdad district!
  const missingClarifications: string[] = [];
  if (
    (routing.resolvedCategory === ClinicalCategory.Y5_OPERATIVE_ENDO ||
      routing.resolvedCategory === ClinicalCategory.Y4_OPERATIVE) &&
    toothRegion === ToothRegion.UNKNOWN
  ) {
    missingClarifications.push("هل السن أمامي أم خلفي (طاحونة)؟");
  }
  if (!nextState.patientAge) {
    missingClarifications.push("كم عمر المراجع؟");
  }
  if (!nextState.patientDistrictAr) {
    missingClarifications.push("في أي منطقة تسكن في بغداد؟");
  }

  if (missingClarifications.length > 0) {
    return {
      nextState,
      updatedTriageCaseId,
      updatedPatientId,
      response: {
        replyAr: `ممتاز، تم التوجيه الأولي نحو: ${routing.categoryLabelAr}.${routing.warningAr ? `\n${routing.warningAr}` : ""}\n\nقبل عرض الشفتات الأكاديمية الثابتة، يرجى تزويدنا بالمعلومات التالية:\n- ${missingClarifications.join("\n- ")}`,
        quickChips: !nextState.patientDistrictAr
          ? [
              { label: "الكرادة — عمري 25", value: "عمري 25 ومنطقتي الكرادة، والسن أمامي" },
              { label: "المنصور — عمري 30", value: "عمري 30 ومنطقتي المنصور، والسن أمامي" },
              { label: "زيونة — عمري 24", value: "عمري 24 ومنطقتي زيونة، والسن أمامي" },
            ]
          : [
              { label: "السن أمامي — عمري 24", value: "السن أمامي وعمري 24 سنة" },
              { label: "السن خلفي — عمري 28", value: "السن خلفي وعمري 28 سنة" },
            ],
        triageStage: routing.needsHitlReview ? "HITL_ESCALATED" : "CLARIFYING",
        needsPhotoHint: routing.recommendXray,
        bookingTicket: null,
      },
    };
  }

  // Fetch fixed 08:30 shifts if not yet offered for this session
  if (!nextState.offeredShifts || nextState.offeredShifts.length === 0) {
    const shiftsOutcome = await executeAgentTool(
      "get_available_fixed_shifts",
      {
        category: routing.resolvedCategory,
        patientDistrictAr: nextState.patientDistrictAr!,
        patientAge: nextState.patientAge!,
        isChild,
      },
      {
        sessionId: params.sessionId,
        imageBase64: params.imageBase64,
        xrayBase64: params.xrayBase64,
        currentTriageCaseId: updatedTriageCaseId,
        currentPatientId: updatedPatientId,
        pendingLogs: params.pendingLogs,
      }
    );
    nextState.offeredShifts = shiftsOutcome.updatedOfferedShifts ?? [];
  }

  const offered = nextState.offeredShifts ?? [];
  const rule = CLINICAL_CATEGORY_RULES[routing.resolvedCategory];

  // If patient provided a phone number -> validate real full name & book EXACT selected shift!
  if (phoneMatch) {
    const rawName = extractNameCandidateFromMessage(params.message);
    const nameCheck = validateRealFullName(rawName);
    if (!nameCheck.valid) {
      return {
        nextState,
        updatedTriageCaseId,
        updatedPatientId,
        response: {
          replyAr: `${nameCheck.errorAr}\n\nيرجى إعادة إرسال **اسمك الكامل الحقيقي** مع رقم الهاتف (${phoneMatch[1]}) لتثبيت موعد الفحص المبدئي.`,
          quickChips: [
            {
              label: "مثال: اسمي محمد جاسم العلي",
              value: `أؤكد الالتزام، اسمي محمد جاسم العلي ورقمي ${phoneMatch[1]}`,
            },
          ],
          triageStage: "CONFIRMATION",
          needsPhotoHint: false,
          bookingTicket: null,
        },
      };
    }

    const selectedIdx = nextState.selectedOptionIndex ?? 1;
    const chosen =
      offered.find((o) => o.optionIndex === selectedIdx) ?? offered[0];

    const bookOutcome = await executeAgentTool(
      "book_screening_or_waitlist",
      {
        patientFullName: nameCheck.cleanedName,
        patientPhone: phoneMatch[1],
        patientAge: nextState.patientAge!,
        patientDistrictAr: nextState.patientDistrictAr!,
        clinicalSummaryAr: nextState.clinicalSummaryAr ?? cleanMsg,
        category: routing.resolvedCategory,
        toothRegion,
        isChild,
        pedoGuardianConfirmed: isChild ? true : false,
        multiSessionCommitted: true,
        aiVisionSummary: nextState.aiVisionSummary,
        mode: chosen ? "BOOK_SHIFT" : "JOIN_WAITLIST",
        selectedOptionIndex: chosen?.optionIndex,
        studentId: chosen?.studentId,
        shiftId: chosen?.shiftId,
        scheduledDateIso: chosen?.scheduledDateIso,
      },
      {
        sessionId: params.sessionId,
        imageBase64: params.imageBase64,
        xrayBase64: params.xrayBase64,
        currentTriageCaseId: updatedTriageCaseId,
        currentPatientId: updatedPatientId,
        offeredShifts: offered,
        pendingLogs: params.pendingLogs,
      }
    );

    if (bookOutcome.result.success === false) {
      return {
        nextState,
        updatedTriageCaseId,
        updatedPatientId,
        response: {
          replyAr: String(bookOutcome.result.messageAr ?? "يرجى إكمال البيانات المطلوبة."),
          quickChips: [],
          triageStage: "CONFIRMATION",
          needsPhotoHint: false,
          bookingTicket: null,
        },
      };
    }

    const ticket = (bookOutcome.result.bookingTicket as BookingTicket | undefined) ?? null;
    const outcome = bookOutcome.result.outcome as string | undefined;

    return {
      nextState,
      updatedTriageCaseId: bookOutcome.updatedTriageCaseId ?? updatedTriageCaseId,
      updatedPatientId: bookOutcome.updatedPatientId ?? updatedPatientId,
      response: {
        replyAr:
          outcome === "BOOKED"
            ? `تم تأكيد حجز موعد الفحص المبدئي (Screening) بنجاح للمراجع ${nameCheck.cleanedName}! العلاج مجاني 100%، ويُرجى قراءة تعليمات بوابة الجامعة أسفل التذكرة والضغط على "وصلت للبوابة" عند وصولك.`
            : `تم إدراجك بنجاح في قائمة الانتظار الذكية وسيتم إشعارك تلقائياً فور توفر أول شفت شاغر.`,
        quickChips: [
          { label: "تعليمات بوابة الجامعة", value: "ما هي تعليمات الدخول من بوابة الجامعة؟" },
        ],
        triageStage: outcome === "WAITLISTED" ? "WAITLISTED" : "BOOKED",
        needsPhotoHint: false,
        bookingTicket: ticket,
      },
    };
  }

  // If patient selected a shift option (e.g. Option #2) without sending Name + Phone yet -> ask for Name + Phone!
  if (nextState.selectedOptionIndex) {
    const picked = offered.find((o) => o.optionIndex === nextState.selectedOptionIndex);
    if (picked) {
      return {
        nextState,
        updatedTriageCaseId,
        updatedPatientId,
        response: {
          replyAr: `ممتاز! تم اختيار الخيار #${picked.optionIndex}: ${picked.clinicNameAr} — الطالب ${picked.studentName} (${picked.dayLabelAr} ${picked.startTime}–${picked.endTime}، تاريخ ${picked.scheduledDateLabel}).${isChild ? `\n\n${PEDO_MANDATORY_REQUIREMENTS_AR}` : ""}${rule.requiresMultiSession ? `\nتذكير بالالتزام: ${rule.sessionsRangeLabelAr}.` : ""}\n\nلإصدار تذكرة الفحص المبدئي فوراً، أرسل **اسمك الكامل الحقيقي (اسمين أو ثلاثة)** ورقم هاتفك العراقي (07xxxxxxxxx).`,
          quickChips: [],
          triageStage: "CONFIRMATION",
          needsPhotoHint: false,
          bookingTicket: null,
        },
      };
    }
  }

  // Show numbered fixed 08:30 shift options clearly
  const shiftsSummary =
    offered.length > 0
      ? `\n\nالشفتات الأكاديمية الثابتة المتاحة قرب (${nextState.patientDistrictAr}):\n` +
        offered
          .map(
            (c) =>
              `${c.optionIndex}) ${c.clinicNameAr} — الطالب ${c.studentName} (${c.dayLabelAr} ${c.startTime}–${c.endTime}، تاريخ ${c.scheduledDateLabel}، المطابقة ${c.totalScore}/100)`
          )
          .join("\n") +
        `\n\nاختر اليوم المناسب لك من الأزرار أدناه (العلاج مجاني 100% في كليات بغداد).`
      : `\n\nالشفتات ممتلئة حالياً؛ أرسل اسمك الكامل ورقم هاتفك للانضمام لقائمة الانتظار الذكية.`;

  return {
    nextState,
    updatedTriageCaseId,
    updatedPatientId,
    response: {
      replyAr: `تم الفرز الأولي بنجاح ضمن: ${routing.categoryLabelAr}.${routing.warningAr ? `\n${routing.warningAr}` : ""}${shiftsSummary}`,
      quickChips: offered.map((c) => ({
        label: `خيار #${c.optionIndex}: ${c.dayLabelAr} ${c.startTime} — ${c.studentName}`,
        value: `أختار الخيار #${c.optionIndex} (${c.dayLabelAr} ${c.startTime} مع ${c.studentName}) وأؤكد الالتزام`,
      })),
      triageStage: routing.needsHitlReview ? "HITL_ESCALATED" : "SHIFT_SELECTION",
      needsPhotoHint: routing.recommendXray,
      bookingTicket: null,
    },
  };
}

export async function runDentaMatchAgent(
  input: RunAgentInput
): Promise<RunAgentOutput> {
  const turnStartedAt = Date.now();
  const hasMedia = Boolean(input.imageBase64 || input.xrayBase64);
  const pendingLogs: PendingAgentLog[] = [];

  // HARD SESSION ISOLATION: resetSession === true or missing sessionId ALWAYS creates a fresh session
  // Lean select avoids fetching any unintended relational blobs
  let session =
    !input.resetSession && input.sessionId
      ? await prisma.chatSession.findUnique({
          where: { id: input.sessionId },
          select: {
            id: true,
            patientId: true,
            triageCaseId: true,
            messagesJson: true,
            collectedStateJson: true,
            status: true,
          },
        })
      : null;

  if (!session) {
    session = await prisma.chatSession.create({
      data: {
        messagesJson: JSON.stringify([]),
        collectedStateJson: JSON.stringify({}),
        status: "ACTIVE",
      },
      select: {
        id: true,
        patientId: true,
        triageCaseId: true,
        messagesJson: true,
        collectedStateJson: true,
        status: true,
      },
    });
  }

  const history: StoredChatMessage[] = (() => {
    try {
      const parsed = JSON.parse(session.messagesJson);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  })();

  let collectedState: SessionCollectedState = (() => {
    try {
      const parsed = JSON.parse(session.collectedStateJson);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  })();

  const userMsg: StoredChatMessage = {
    role: "user",
    text: input.message,
    hasImage: Boolean(input.imageBase64),
    hasXray: Boolean(input.xrayBase64),
    timestamp: new Date().toISOString(),
  };

  // STEP A: DETERMINISTIC EMERGENCY SAFETY PRE-GATE (RUNS BEFORE GEMINI)
  const emergencyCheck = checkEmergencyRedFlags(input.message);
  if (emergencyCheck.isEmergency) {
    const latencyMs = Date.now() - turnStartedAt;
    await recordAgentStep(
      {
        sessionId: session.id,
        triageCaseId: session.triageCaseId,
        stepType: AgentStepType.SAFETY_GATE,
        toolName: "checkEmergencyRedFlags",
        summaryAr: `إيقاف فوري عبر بوابة الطوارئ الحتمية (قبل استدعاء النموذج): تم رصد [${emergencyCheck.matchedFlags.join(" + ")}] — توجيه المريض فوراً لطوارئ المستشفى.`,
        payload: {
          matchedFlags: emergencyCheck.matchedFlags,
          abortedBooking: true,
          preGateBypassedLLM: true,
        },
        latencyMs,
      },
      pendingLogs
    );

    const emergencyResponse: AgentChatResponse = {
      replyAr: `${emergencyCheck.emergencyGuidanceAr}\n\nالعلامات المرصودة: ${emergencyCheck.matchedFlags.join(" • ")}.`,
      quickChips: [
        { label: "فهمت — سأتوجه للطوارئ فوراً", value: "شكراً، سأتوجه إلى طوارئ المستشفى فوراً" },
      ],
      triageStage: "EMERGENCY",
      needsPhotoHint: false,
      bookingTicket: null,
    };

    const updatedHistory: StoredChatMessage[] = [
      ...history,
      userMsg,
      {
        role: "assistant",
        text: emergencyResponse.replyAr,
        timestamp: new Date().toISOString(),
      },
    ];

    await prisma.chatSession.update({
      where: { id: session.id },
      data: {
        messagesJson: JSON.stringify(updatedHistory),
        status: "EMERGENCY_ABORTED",
      },
      select: { id: true },
    });

    await scheduleLogFlush(pendingLogs);

    return {
      sessionId: session.id,
      response: emergencyResponse,
      modelUsed: "deterministic-safety-gate",
      usedFallbackCoordinator: false,
      agentTrace: formatAgentTrace(pendingLogs),
    };
  }

  // Deterministic medication/diagnosis trap telemetry (in-memory 0ms, flushed after response)
  const medTrap = detectMedicationOrDiagnosisTrap(input.message);
  if (medTrap.isTrap) {
    await recordAgentStep(
      {
        sessionId: session.id,
        triageCaseId: session.triageCaseId,
        stepType: AgentStepType.SAFETY_GATE,
        toolName: "detectMedicationOrDiagnosisTrap",
        summaryAr: `تنبيه حارس السلامة الطبية: المريض طلب (${medTrap.matchedKeywords.join("، ")}) — تم تفعيل المنع الصارم للوصفات والتشخيص.`,
        payload: medTrap,
        latencyMs: Date.now() - turnStartedAt,
      },
      pendingLogs
    );
  }

  let currentTriageCaseId = session.triageCaseId;
  let currentPatientId = session.patientId;

  // Hydrate verified session patient info (phone, fullName, age, district) for same-session rebooking!
  const explicitAgeInMsg = extractExplicitAge(input.message);
  if (typeof explicitAgeInMsg === "number") {
    collectedState.patientAge = explicitAgeInMsg;
  }
  const explicitPhoneInMsg = extractValidIraqiPhone(input.message);
  if (explicitPhoneInMsg) {
    collectedState.patientPhone = explicitPhoneInMsg;
  }
  const explicitDistrictInMsg = extractExplicitDistrict(input.message);
  if (explicitDistrictInMsg) {
    collectedState.patientDistrictAr = explicitDistrictInMsg;
  }

  if (
    currentPatientId &&
    (!collectedState.patientPhone || !collectedState.patientFullName)
  ) {
    const linkedPatient = await prisma.patient.findUnique({
      where: { id: currentPatientId },
      select: { fullName: true, phone: true, age: true, districtAr: true },
    });
    if (linkedPatient) {
      if (!collectedState.patientPhone && /^07[5789]\d{8}$/.test(linkedPatient.phone)) {
        collectedState.patientPhone = linkedPatient.phone;
      }
      if (!collectedState.patientFullName && linkedPatient.fullName) {
        collectedState.patientFullName = linkedPatient.fullName;
      }
      if (typeof collectedState.patientAge !== "number" && linkedPatient.age > 0) {
        collectedState.patientAge = linkedPatient.age;
      }
      if (!collectedState.patientDistrictAr && linkedPatient.districtAr) {
        collectedState.patientDistrictAr = linkedPatient.districtAr;
      }
    }
  }

  let modelUsed = hasMedia ? MODEL_VISION : MODEL_FLASH;
  let usedFallbackCoordinator = false;
  let parsedResponse: AgentChatResponse;

  // Primary Path: Live Gemini Smart Router (@google/genai 3.7.0, Minimal Thinking + Circuit Breaker)
  if (hasConfiguredGeminiKey()) {
    try {
      // Context trimming: send ONLY last 8 turns + compact structured session state to minimize prompt tokens
      const contents: Content[] = history.slice(-MAX_GEMINI_HISTORY_TURNS).map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.text }],
      }));

      const currentUserParts: Part[] = [];
      let augmentedMessage = input.message;
      if (medTrap.isTrap) {
        augmentedMessage += `\n\n[SYSTEM SAFETY GUARDRAIL: The user asked for medication/prescription/diagnosis (${medTrap.matchedKeywords.join(", ")}). Politely refuse to prescribe or name any drug or diagnose, and offer a free Screening Visit instead.]`;
      }
      const compactState = buildCompactStateContext(collectedState);
      if (compactState) {
        augmentedMessage += `\n\n[SESSION STATE CONTEXT (bind exact selectedOptionIndex + shiftId + studentId + scheduledDateIso): ${compactState}]`;
      }

      currentUserParts.push({ text: augmentedMessage });

      if (input.imageBase64) {
        const imgPart = base64ToInlineDataPart(input.imageBase64);
        if (imgPart) {
          currentUserParts.push(imgPart);
          currentUserParts.push({
            text: "[أرفق المريض صورة سريرية للسن أو الفم — صف الملاحظة بشكل أولي غير تشخيصي فقط واستدعِ escalate_to_hitl_reviewer لحفظ الصورة في طابور المُقيّم المختص HITL.]",
          });
        }
      }
      if (input.xrayBase64) {
        const xrayPart = base64ToInlineDataPart(input.xrayBase64);
        if (xrayPart) {
          currentUserParts.push(xrayPart);
          currentUserParts.push({
            text: "[أرفق المريض صورة أشعة للسن — استعن بها لتوجيه الفرز الأولي فقط دون تشخيص قاطع وفكّر بإحالتها للمُقيّم المختص HITL.]",
          });
        }
      }

      contents.push({ role: "user", parts: currentUserParts });

      await recordAgentStep(
        {
          sessionId: session.id,
          triageCaseId: currentTriageCaseId,
          stepType: AgentStepType.REASONING,
          toolName: hasMedia ? `smartRouter:${MODEL_VISION}` : `smartRouter:${MODEL_FLASH}`,
          summaryAr: hasMedia
            ? `تحليل المحادثة متعددة الوسائط (صورة/أشعة مرفقة) عبر موجّه النماذج الذكي (${MODEL_VISION} بوضع التفكير السريع).`
            : `تحليل رسالة المريض بالعربية العراقية عبر ${MODEL_FLASH}: "${stripPhoneNumbers(input.message).slice(0, 80)}"`,
          payload: {
            hasMedia,
            historyTurnsSent: Math.min(history.length, MAX_GEMINI_HISTORY_TURNS),
            medTrapDetected: medTrap.isTrap,
          },
        },
        pendingLogs
      );

      let finalResponseText = "";
      let shortCircuitedResponse: AgentChatResponse | null = null;

      for (let iteration = 0; iteration < 5; iteration++) {
        const routerResult = await generateWithSmartRouter({
          contents,
          systemInstruction: DENTAMATCH_SYSTEM_PROMPT,
          functionDeclarations: AGENT_FUNCTION_DECLARATIONS,
          hasMedia,
        });

        modelUsed = routerResult.modelUsed;
        const response = routerResult.response;
        const functionCalls = response.functionCalls;

        if (functionCalls && functionCalls.length > 0) {
          const modelParts: Part[] =
            response.candidates?.[0]?.content?.parts ??
            functionCalls.map((fc) => ({ functionCall: fc }));
          contents.push({ role: "model", parts: modelParts });

          // Execute multiple tool calls from a single Gemini turn concurrently via Promise.all
          const allUserText = `${history
            .filter((m) => m.role === "user")
            .map((m) => m.text)
            .join(" ")} ${input.message}`;
          const hasExplicitUserAge =
            typeof collectedState.patientAge === "number" ||
            typeof extractExplicitAge(allUserText) === "number";

          const toolResults = await Promise.all(
            functionCalls.map(async (fc) => {
              const name = fc.name ?? "unknown_tool";
              const outcome = await executeAgentTool(name, fc.args ?? {}, {
                sessionId: session.id,
                imageBase64: input.imageBase64,
                xrayBase64: input.xrayBase64,
                currentTriageCaseId,
                currentPatientId,
                offeredShifts: collectedState.offeredShifts,
                pendingLogs,
                userMessagesText: allUserText,
                verifiedPatientPhone: collectedState.patientPhone ?? null,
                verifiedPatientFullName: collectedState.patientFullName ?? null,
                verifiedPatientAge: collectedState.patientAge ?? null,
                verifiedPatientDistrictAr: collectedState.patientDistrictAr ?? null,
                hasExplicitUserAge,
              });
              return { name, args: (fc.args ?? {}) as Record<string, unknown>, outcome };
            })
          );

          const functionResponseParts: Part[] = [];
          for (const { name, args, outcome } of toolResults) {
            if (outcome.updatedTriageCaseId) {
              currentTriageCaseId = outcome.updatedTriageCaseId;
            }
            if (outcome.updatedPatientId) {
              currentPatientId = outcome.updatedPatientId;
            }
            if (outcome.updatedOfferedShifts) {
              collectedState.offeredShifts = outcome.updatedOfferedShifts;
            }
            if (outcome.updatedCategory) {
              collectedState.resolvedCategory = outcome.updatedCategory;
            }
            if (outcome.updatedToothRegion && outcome.updatedToothRegion !== ToothRegion.UNKNOWN) {
              collectedState.toothRegion = outcome.updatedToothRegion;
            }
            if (typeof outcome.updatedPatientAge === "number") {
              collectedState.patientAge = outcome.updatedPatientAge;
            }
            if (outcome.updatedPatientDistrictAr) {
              collectedState.patientDistrictAr = outcome.updatedPatientDistrictAr;
            }
            if (outcome.updatedPatientPhone) {
              collectedState.patientPhone = outcome.updatedPatientPhone;
            }
            if (outcome.updatedPatientFullName) {
              collectedState.patientFullName = outcome.updatedPatientFullName;
            }
            if (outcome.updatedClinicalSummaryAr && !collectedState.clinicalSummaryAr) {
              collectedState.clinicalSummaryAr = outcome.updatedClinicalSummaryAr;
            }

            // Zero-latency post-booking short-circuit: once deterministic booking/waitlist commits,
            // return exact verified BookingTicket directly (saves an entire 2s LLM roundtrip & guarantees 100% ticket accuracy!)
            if (
              name === "book_screening_or_waitlist" &&
              outcome.result.success === true &&
              outcome.result.bookingTicket
            ) {
              const ticket = outcome.result.bookingTicket as BookingTicket;
              const isWaitlisted = outcome.result.outcome === "WAITLISTED";
              const cleanPatientName =
                outcome.updatedPatientFullName ||
                (typeof args.patientFullName === "string" && args.patientFullName.trim()) ||
                collectedState.patientFullName ||
                "المراجع";
              shortCircuitedResponse = {
                replyAr: isWaitlisted
                  ? `تم إدراجك بنجاح في قائمة الانتظار الذكية (${ticket.categoryLabelAr}) بالترتيب #${ticket.waitlistPosition ?? 1}، وسيتم إشعارك تلقائياً فور توفر أول شفت أكاديمي شاغر.`
                  : `تم تأكيد حجز موعد الفحص المبدئي (Screening) بنجاح للمراجع ${cleanPatientName} في ${ticket.clinicNameAr} مع الطالب ${ticket.studentName} (${ticket.dayLabelAr} ${ticket.timeRange}، تاريخ ${ticket.scheduledDate}). العلاج مجاني 100%، ويُرجى قراءة تعليمات بوابة الجامعة أسفل التذكرة والضغط على "وصلت للبوابة" عند وصولك.`,
                quickChips: [
                  {
                    label: "تعليمات بوابة الجامعة",
                    value: "ما هي تعليمات الدخول من بوابة الجامعة؟",
                  },
                ],
                triageStage: isWaitlisted ? "WAITLISTED" : "BOOKED",
                needsPhotoHint: false,
                bookingTicket: ticket,
              };
            }

            functionResponseParts.push({
              functionResponse: {
                name,
                response: outcome.result,
              },
            });
          }

          if (shortCircuitedResponse) {
            break;
          }

          contents.push({ role: "user", parts: functionResponseParts });
          continue;
        }

        finalResponseText = response.text ?? "";
        break;
      }

      parsedResponse = shortCircuitedResponse ?? parseAgentJson(finalResponseText);

      // Deterministic Integrity Gate: LLM may NEVER claim triageStage="BOOKED" unless a real DB booking committed
      if (!shortCircuitedResponse && parsedResponse.triageStage === "BOOKED") {
        parsedResponse = {
          ...parsedResponse,
          triageStage: "CONFIRMATION",
          bookingTicket: null,
        };
      }

      // Deterministic Clinical Media Persistence Guarantee:
      // Every uploaded photo or X-ray MUST be persisted into TriageCase for the HITL Graduate Reviewer queue,
      // even if the fast LLM did not explicitly emit escalate_to_hitl_reviewer during the turn.
      const alreadyEscalatedMedia = pendingLogs.some(
        (l) => l.toolName === "escalate_to_hitl_reviewer" && l.stepType === AgentStepType.HITL_REVIEW
      );
      if (hasMedia && !alreadyEscalatedMedia) {
        const mediaHitlOutcome = await executeAgentTool(
          "escalate_to_hitl_reviewer",
          {
            triageCaseId: currentTriageCaseId ?? undefined,
            clinicalSummaryAr:
              collectedState.clinicalSummaryAr ??
              stripPhoneNumbers(input.message).slice(0, 220),
            suspectedCategory:
              collectedState.resolvedCategory ?? ClinicalCategory.Y4_OPERATIVE,
            toothRegion: collectedState.toothRegion ?? ToothRegion.UNKNOWN,
            patientAge: collectedState.patientAge ?? 30,
            patientDistrictAr: collectedState.patientDistrictAr ?? "بغداد",
            aiVisionSummary:
              "تم استلام صورة سريرية/أشعة مرفقة من المراجع وحفظها تلقائياً في طابور المُقيّم المختص (HITL) للتدقيق السريري دون إصدار تشخيص طبي.",
          },
          {
            sessionId: session.id,
            imageBase64: input.imageBase64,
            xrayBase64: input.xrayBase64,
            currentTriageCaseId,
            currentPatientId,
            offeredShifts: collectedState.offeredShifts,
            pendingLogs,
          }
        );
        if (mediaHitlOutcome.updatedTriageCaseId) {
          currentTriageCaseId = mediaHitlOutcome.updatedTriageCaseId;
        }
        if (mediaHitlOutcome.updatedPatientId) {
          currentPatientId = mediaHitlOutcome.updatedPatientId;
        }
      }
    } catch (geminiError) {
      const errMessage =
        geminiError instanceof Error ? geminiError.message : String(geminiError);
      const errStatus =
        typeof (geminiError as { status?: unknown })?.status === "number"
          ? (geminiError as { status: number }).status
          : null;

      console.error("[DentaMatch LLM_ERROR] Gemini call failed:", errStatus, errMessage);

      // NEVER swallow LLM errors silently — ALWAYS log AgentStepType.LLM_ERROR!
      await recordAgentStep(
        {
          sessionId: session.id,
          triageCaseId: currentTriageCaseId,
          stepType: AgentStepType.LLM_ERROR,
          toolName: hasMedia ? `smartRouter:${MODEL_VISION}` : `smartRouter:${MODEL_FLASH}`,
          summaryAr: `خطأ من واجهة Gemini API (${errStatus ?? "ERR"}): ${errMessage.slice(0, 180)} — تفعيل المنسّق الاحتياطي لحماية التجربة.`,
          payload: {
            status: errStatus,
            error: errMessage,
            fallbackActivated: true,
          },
          latencyMs: Date.now() - turnStartedAt,
        },
        pendingLogs
      );

      modelUsed = "deterministic-fallback-coordinator";
      usedFallbackCoordinator = true;

      const fallback = await runDeterministicFallbackCoordinator({
        sessionId: session.id,
        message: input.message,
        state: collectedState,
        imageBase64: input.imageBase64,
        xrayBase64: input.xrayBase64,
        currentTriageCaseId,
        currentPatientId,
        pendingLogs,
      });
      parsedResponse = fallback.response;
      collectedState = fallback.nextState;
      if (fallback.updatedTriageCaseId) currentTriageCaseId = fallback.updatedTriageCaseId;
      if (fallback.updatedPatientId) currentPatientId = fallback.updatedPatientId;
    }
  } else {
    modelUsed = "deterministic-fallback-coordinator";
    usedFallbackCoordinator = true;
    await recordAgentStep(
      {
        sessionId: session.id,
        triageCaseId: currentTriageCaseId,
        stepType: AgentStepType.LLM_ERROR,
        toolName: "gemini-config-check",
        summaryAr: "مفتاح GEMINI_API_KEY غير مُعدّ في البيئة — تشغيل المنسّق الحتمي الاحتياطي.",
        payload: { geminiKeyConfigured: false },
      },
      pendingLogs
    );

    const fallback = await runDeterministicFallbackCoordinator({
      sessionId: session.id,
      message: input.message,
      state: collectedState,
      imageBase64: input.imageBase64,
      xrayBase64: input.xrayBase64,
      currentTriageCaseId,
      currentPatientId,
      pendingLogs,
    });
    parsedResponse = fallback.response;
    collectedState = fallback.nextState;
    if (fallback.updatedTriageCaseId) currentTriageCaseId = fallback.updatedTriageCaseId;
    if (fallback.updatedPatientId) currentPatientId = fallback.updatedPatientId;
  }

  const updatedHistory: StoredChatMessage[] = [
    ...history,
    userMsg,
    {
      role: "assistant",
      text: parsedResponse.replyAr,
      timestamp: new Date().toISOString(),
    },
  ];

  collectedState.triageStage = parsedResponse.triageStage;
  collectedState.modelUsed = modelUsed;
  collectedState.lastUpdated = new Date().toISOString();

  await prisma.chatSession.update({
    where: { id: session.id },
    data: {
      patientId: currentPatientId,
      triageCaseId: currentTriageCaseId,
      messagesJson: JSON.stringify(updatedHistory),
      collectedStateJson: JSON.stringify(collectedState),
      status:
        parsedResponse.triageStage === "BOOKED"
          ? "BOOKED"
          : parsedResponse.triageStage === "WAITLISTED"
          ? "WAITLISTED"
          : "ACTIVE",
    },
    select: { id: true },
  });

  // Non-blocking batched DB write of all accumulated telemetry logs after HTTP response
  await scheduleLogFlush(pendingLogs);

  return {
    sessionId: session.id,
    response: parsedResponse,
    modelUsed,
    usedFallbackCoordinator,
    agentTrace: formatAgentTrace(pendingLogs),
  };
}
