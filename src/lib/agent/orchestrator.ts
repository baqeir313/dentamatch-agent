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
  MODEL_FLASH,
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
} from "@/lib/agent/tools";
import {
  checkEmergencyRedFlags,
  detectMedicationOrDiagnosisTrap,
} from "@/lib/engine/safety";
import { normalizeBaghdadDistrict } from "@/lib/engine/matching";
import { logAgentStep } from "@/lib/engine/logger";

export interface StoredChatMessage {
  role: "user" | "assistant";
  text: string;
  hasImage?: boolean;
  hasXray?: boolean;
  timestamp: string;
}

export interface RunAgentInput {
  sessionId?: string | null;
  message: string;
  imageBase64?: string | null;
  xrayBase64?: string | null;
}

export interface RunAgentOutput {
  sessionId: string;
  response: AgentChatResponse;
  modelUsed: string;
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

function parseModelJsonResponse(rawText: string): AgentChatResponse {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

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
        return validated.data;
      }
      if (parsed && typeof parsed.replyAr === "string") {
        return {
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
        };
      }
    } catch {
      // Try next candidate
    }
  }

  return {
    replyAr:
      cleaned ||
      "أهلاً بك في نظام DentaMatch. يرجى توضيح مشكلتك السنية باختصار (العمر والمنطقة في بغداد) لأوجهك لأقرب عيادة تعليمية مناسبة.",
    quickChips: [
      { label: "ألم سن / حشوة", value: "عندي ألم بسن وأحتاج حشوة" },
      { label: "قلع سن", value: "أريد قلع سن" },
      { label: "تنظيف لثة", value: "أريد تنظيف أسنان ولثة" },
    ],
    triageStage: "CLARIFYING",
    needsPhotoHint: false,
    bookingTicket: null,
  };
}

function hasValidGeminiApiKey(): boolean {
  const key = (process.env.GEMINI_API_KEY || "").trim();
  return key.length > 10 && key !== "your_gemini_api_key_here";
}

function extractDistrictFromText(text: string): string {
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
    "الشعلة",
    "مدينة الصدر",
  ];
  for (const d of districts) {
    if (text.includes(d)) return normalizeBaghdadDistrict(d);
  }
  return "باب المعظم";
}

function extractAgeFromText(text: string): number | undefined {
  const match = text.match(/(?:عمر[هيا]?|عمري|سنة|سنين)\s*[:=]?\s*(\d{1,2})/i) ??
    text.match(/(\d{1,2})\s*(?:سنة|سنين|عام)/i);
  if (match) {
    const val = Number(match[1]);
    if (val >= 2 && val <= 100) return val;
  }
  return undefined;
}

/**
 * Deterministic fallback coordinator invoked ONLY when GEMINI_API_KEY is not configured
 * or when Gemini API is temporarily unreachable. Executes the exact same deterministic
 * tools & database operations so live demos and judge traps remain 100% operational.
 */
async function runDeterministicFallbackCoordinator(params: {
  sessionId: string;
  message: string;
  history: StoredChatMessage[];
  imageBase64?: string | null;
  xrayBase64?: string | null;
  currentTriageCaseId?: string | null;
  currentPatientId?: string | null;
}): Promise<{
  response: AgentChatResponse;
  updatedTriageCaseId?: string | null;
  updatedPatientId?: string | null;
}> {
  const combinedText = [
    ...params.history.filter((m) => m.role === "user").map((m) => m.text),
    params.message,
  ].join(" ");

  const medTrap = detectMedicationOrDiagnosisTrap(params.message);
  if (medTrap.isTrap) {
    return {
      response: {
        replyAr: `${medTrap.guardrailNoticeAr}\n\nإذا تحب، كولّي أي سن يوجعك (أمامي لو خلفي) ومنطقتك ببغداد حتى أبحثلك فوراً عن أقرب موعد فحص مبدئي (Screening) في العيادات التعليمية.`,
        quickChips: [
          { label: "سن أمامي يوجعني", value: "السن أمامي ويوجعني بالليل، عمري 25 من الكرادة" },
          { label: "طاحونة خلفية / حشوة عادية", value: "عندي تسوس بطاحونة خلفية وأريد حشوة عادية، من المنصور" },
          { label: "أحتاج قلع سن", value: "أريد قلع سن متهالك، عمري 30 من باب المعظم" },
        ],
        triageStage: "CLARIFYING",
        needsPhotoHint: false,
        bookingTicket: null,
      },
    };
  }

  const age = extractAgeFromText(combinedText);
  const district = extractDistrictFromText(combinedText);
  const isChild =
    /(طفل|بنتي|ابني|ولدي|لبني|أطفال|اطفال)/i.test(combinedText) ||
    (typeof age === "number" && age <= 12);
  const wantsChildExtraction =
    isChild && /(قلع|نقلع|يتحرك|خلع|نشيل)/i.test(combinedText);

  let suspectedCategory: ClinicalCategory = ClinicalCategory.Y4_OPERATIVE;
  let toothRegion: ToothRegion = ToothRegion.UNKNOWN;
  let wantsRootCanal = false;

  if (/(تقويم|بريسز|braces|ortho)/i.test(combinedText)) {
    suspectedCategory = ClinicalCategory.Y5_ORTHO_EXCLUDED;
  } else if (/(تقرح|لسان|مفصل|فك|tmj|حبوب|التهاب.*فم|خد|لون.*لثة|لون.*لسان)/i.test(combinedText)) {
    suspectedCategory = ClinicalCategory.Y5_ORAL_MEDICINE;
    toothRegion = ToothRegion.ORAL_MUCOSA;
  } else if (wantsChildExtraction) {
    suspectedCategory = ClinicalCategory.Y5_PEDO; // Engine deterministically reroutes -> Y5_PREVENTION!
    toothRegion = ToothRegion.PEDIATRIC;
  } else if (isChild) {
    suspectedCategory = ClinicalCategory.Y5_PEDO;
    toothRegion = ToothRegion.PEDIATRIC;
  } else if (/(حشوة\s*جذر|عصب|جذر)/i.test(combinedText)) {
    suspectedCategory = ClinicalCategory.Y5_OPERATIVE_ENDO;
    wantsRootCanal = true;
    toothRegion = /(خلف|طاحون|رحى|مولر|ور[هة])/i.test(combinedText)
      ? ToothRegion.POSTERIOR
      : /(أمام|امام|كدام|علوي|قاطع)/i.test(combinedText)
      ? ToothRegion.ANTERIOR
      : ToothRegion.UNKNOWN;
  } else if (/(طقم\s*كامل|فاكد\s*كل|كل\s*أسنان|اسنان.*كامل)/i.test(combinedText)) {
    suspectedCategory = ClinicalCategory.Y5_PROSTHO_COMPLETE;
    toothRegion = ToothRegion.FULL_ARCH;
  } else if (/(طقم\s*جزئي|طقم|تعويض)/i.test(combinedText)) {
    suspectedCategory = ClinicalCategory.Y4_PROSTHO_PARTIAL;
  } else if (/(تراجع\s*لث|تنظيف\s*عميق|تكلسات\s*شديد|مهمل)/i.test(combinedText)) {
    suspectedCategory = ClinicalCategory.Y5_PERIO_DEEP;
    toothRegion = ToothRegion.FULL_ARCH;
  } else if (/(وقائي|فلورايد|تلميع|حشوة\s*وقائية)/i.test(combinedText)) {
    suspectedCategory = ClinicalCategory.Y5_PREVENTION;
  } else if (/(تنظيف|تكلس|لثة)/i.test(combinedText)) {
    suspectedCategory = ClinicalCategory.Y4_SCALING;
  } else if (/(قلع|خلع|أقلع|اقلع)/i.test(combinedText)) {
    suspectedCategory = /(أمام|امام)/i.test(combinedText)
      ? ClinicalCategory.Y5_EXTRACTION
      : ClinicalCategory.Y4_EXTRACTION;
  }

  const classifyOutcome = await executeAgentTool(
    "classify_and_check_safety",
    {
      rawComplaint: params.message,
      suspectedCategory,
      toothRegion,
      age,
      isChild,
      wantsChildExtraction,
      wantsRootCanal,
    },
    {
      sessionId: params.sessionId,
      imageBase64: params.imageBase64,
      xrayBase64: params.xrayBase64,
      currentTriageCaseId: params.currentTriageCaseId,
      currentPatientId: params.currentPatientId,
    }
  );

  const routing = classifyOutcome.result.routing as {
    resolvedCategory: ClinicalCategory;
    allowed: boolean;
    isLikelyNonIndicated: boolean;
    warningAr: string | null;
    requiresMultiSession: boolean;
    estimatedSessions: number;
    recommendXray: boolean;
    needsHitlReview: boolean;
    categoryLabelAr: string;
  };

  if (!routing.allowed || routing.isLikelyNonIndicated) {
    return {
      response: {
        replyAr:
          routing.warningAr ||
          "هذه الحالة غير مطابقة لشروط القبول في العيادات التعليمية حالياً.",
        quickChips: [
          { label: "أريد حشوة عادية فقط", value: "أريد حشوة عادية لسن بدون حشوة جذر، عمري 25 من الكرادة" },
          { label: "فحص حالة أخرى", value: "لدي استفسار عن عيادة أخرى كالتنظيف أو القلع" },
          { label: "سياسة العيادات التعليمية", value: "ما هي شروط الفحص المبدئي في الكلية؟" },
        ],
        triageStage: "NON_INDICATED",
        needsPhotoHint: false,
        bookingTicket: null,
      },
    };
  }

  let updatedTriageCaseId = params.currentTriageCaseId;
  let updatedPatientId = params.currentPatientId;

  // Escalate Oral Medicine or media cases to HITL reviewer automatically
  if (routing.needsHitlReview || params.imageBase64 || params.xrayBase64) {
    const hitlOutcome = await executeAgentTool(
      "escalate_to_hitl_reviewer",
      {
        triageCaseId: updatedTriageCaseId ?? undefined,
        rawComplaint: params.message,
        suspectedCategory: routing.resolvedCategory,
        toothRegion,
        patientAge: age ?? 30,
        patientDistrictAr: district,
        aiVisionSummary:
          routing.resolvedCategory === ClinicalCategory.Y5_ORAL_MEDICINE
            ? "حالة طب فم (تقرحات/ألم مفصل الفك) ذات أولوية فحص مبكر — محالة للمُقيّم المختص دون تشخيص."
            : "تم إرفاق صورة/أشعة سريرية — محالة لمراجعة خريج/مشرف طب الأسنان لتأكيد الفئة.",
      },
      {
        sessionId: params.sessionId,
        imageBase64: params.imageBase64,
        xrayBase64: params.xrayBase64,
        currentTriageCaseId: updatedTriageCaseId,
        currentPatientId: updatedPatientId,
      }
    );
    updatedTriageCaseId = hitlOutcome.updatedTriageCaseId ?? updatedTriageCaseId;
    updatedPatientId = hitlOutcome.updatedPatientId ?? updatedPatientId;
  }

  const shiftsOutcome = await executeAgentTool(
    "get_available_fixed_shifts",
    {
      category: routing.resolvedCategory,
      patientDistrictAr: district,
      patientAge: age,
      isChild,
    },
    {
      sessionId: params.sessionId,
      imageBase64: params.imageBase64,
      xrayBase64: params.xrayBase64,
      currentTriageCaseId: updatedTriageCaseId,
      currentPatientId: updatedPatientId,
    }
  );

  const candidates = (shiftsOutcome.result.candidates as Array<{
    studentId: string;
    studentName: string;
    clinicNameAr: string;
    shiftId: string;
    dayLabelAr: string;
    startTime: string;
    endTime: string;
    scheduledDateIso: string;
    scheduledDateLabel: string;
    totalScore: number;
  }>) ?? [];

  // Check if user provided phone number to finalize booking directly
  const phoneMatch = params.message.match(/(07\d{9})/);
  if (phoneMatch && candidates.length > 0) {
    const chosen = candidates[0];
    const nameGuess =
      params.message
        .replace(phoneMatch[0], "")
        .replace(/اسمي|الاسم|رقمي|هاتف|أحجز|احجز|تأكيد/g, "")
        .trim()
        .slice(0, 40) || "مراجع عيادة تعليمية";

    const bookOutcome = await executeAgentTool(
      "book_screening_or_waitlist",
      {
        patientFullName: nameGuess.length >= 3 ? nameGuess : "مراجع العيادة التعليمية",
        patientPhone: phoneMatch[1],
        patientAge: age ?? 25,
        patientDistrictAr: district,
        rawComplaint: combinedText.slice(0, 400),
        category: routing.resolvedCategory,
        toothRegion,
        isChild,
        multiSessionCommitted: true,
        mode: "BOOK_SHIFT",
        studentId: chosen.studentId,
        shiftId: chosen.shiftId,
        scheduledDateIso: chosen.scheduledDateIso,
      },
      {
        sessionId: params.sessionId,
        imageBase64: params.imageBase64,
        xrayBase64: params.xrayBase64,
        currentTriageCaseId: updatedTriageCaseId,
        currentPatientId: updatedPatientId,
      }
    );

    const ticket = (bookOutcome.result.bookingTicket as BookingTicket | undefined) ?? null;
    const outcome = bookOutcome.result.outcome as string | undefined;

    return {
      updatedTriageCaseId: bookOutcome.updatedTriageCaseId ?? updatedTriageCaseId,
      updatedPatientId: bookOutcome.updatedPatientId ?? updatedPatientId,
      response: {
        replyAr:
          outcome === "BOOKED"
            ? `تم تأكيد حجز موعد الفحص المبدئي (Screening) بنجاح! يرجى إحضار البطاقة الوطنية الموحدة وأي أشعة متوفرة عند الحضور في وقت شفت الطالب الثابت.`
            : `تم إدراجك بنجاح في قائمة الانتظار الذكية وسيتم إشعارك تلقائياً فور توفر أول شفت شاغر.`,
        quickChips: [
          { label: "ما الذي أحضره معي؟", value: "ما هي متطلبات موعد الفحص المبدئي؟" },
          { label: "بدء استشارة جديدة", value: "أريد الاستفسار عن حالة أخرى" },
        ],
        triageStage: outcome === "WAITLISTED" ? "WAITLISTED" : "BOOKED",
        needsPhotoHint: false,
        bookingTicket: ticket,
      },
    };
  }

  const warningText = routing.warningAr ? `\n\n${routing.warningAr}` : "";
  const shiftsSummary =
    candidates.length > 0
      ? `\n\nأقرب الشفتات الأكاديمية الثابتة المتاحة قرب (${district}):\n` +
        candidates
          .map(
            (c, idx) =>
              `${idx + 1}) ${c.clinicNameAr} — الطالب ${c.studentName} (${c.dayLabelAr} ${c.startTime}–${c.endTime}، تاريخ ${c.scheduledDateLabel}، درجة المطابقة ${c.totalScore}/100)`
          )
          .join("\n") +
        `\n\nللتأكيد الفوري لموعد الفحص المبدئي (Screening)، أرسل اسمك الثلاثي ورقم هاتفك العراقي (مثل: علي محمد 07701234567).`
      : `\n\nالشفتات ممتلئة حالياً، يمكنك إرسال اسمك ورقم هاتفك العراقي للإدراج في قائمة الانتظار الذكية للترقية التلقائية.`;

  const chips =
    candidates.length > 0
      ? [
          ...candidates.slice(0, 2).map((c) => ({
            label: `اختيار ${c.dayLabelAr} ${c.startTime} — ${c.studentName}`,
            value: `أؤكد الالتزام بالجلسات وأختار موعد ${c.dayLabelAr} ${c.startTime}، اسمي مصطفى كريم ورقمي 07709988776`,
          })),
          {
            label: "إرسال الاسم والهاتف للحجز",
            value: "أؤكد الالتزام، اسمي زينب حسن ورقمي 07801122334",
          },
        ]
      : [
          {
            label: "انضمام لقائمة الانتظار",
            value: "أرغب بالانضمام لقائمة الانتظار، اسمي زينب حسن ورقمي 07801122334",
          },
        ];

  return {
    updatedTriageCaseId,
    updatedPatientId,
    response: {
      replyAr: `تم الفرز الأولي لحالتك بنجاح ضمن: ${routing.categoryLabelAr}.${warningText}${shiftsSummary}`,
      quickChips: chips,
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

  let session = input.sessionId
    ? await prisma.chatSession.findUnique({ where: { id: input.sessionId } })
    : null;

  if (!session) {
    session = await prisma.chatSession.create({
      data: {
        messagesJson: JSON.stringify([]),
        collectedStateJson: JSON.stringify({}),
        status: "ACTIVE",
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

  const userMsg: StoredChatMessage = {
    role: "user",
    text: input.message,
    hasImage: Boolean(input.imageBase64),
    hasXray: Boolean(input.xrayBase64),
    timestamp: new Date().toISOString(),
  };

  // STEP A: DETERMINISTIC SAFETY PRE-GATE (RUNS BEFORE GEMINI)
  const emergencyCheck = checkEmergencyRedFlags(input.message);
  if (emergencyCheck.isEmergency) {
    const latencyMs = Date.now() - turnStartedAt;
    await logAgentStep({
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
    });

    const emergencyResponse: AgentChatResponse = {
      replyAr: `${emergencyCheck.emergencyGuidanceAr}\n\nالعلامات المرصودة: ${emergencyCheck.matchedFlags.join(" • ")}.`,
      quickChips: [
        { label: "فهمت — سأتوجه للطوارئ فوراً", value: "شكراً، سأتوجه إلى طوارئ المستشفى فوراً" },
        { label: "بدء استشارة لحالة أخرى", value: "لدي استفسار آخر غير طارئ لعيادة تعليمية" },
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
    });

    const recentLogs = await prisma.agentLog.findMany({
      where: { sessionId: session.id },
      orderBy: { createdAt: "desc" },
      take: 10,
    });

    return {
      sessionId: session.id,
      response: emergencyResponse,
      modelUsed: "deterministic-safety-gate",
      agentTrace: recentLogs.reverse().map((l) => ({
        id: l.id,
        stepType: l.stepType,
        toolName: l.toolName,
        summaryAr: l.summaryAr,
        payloadJson: l.payloadJson,
        latencyMs: l.latencyMs,
        createdAt: l.createdAt.toISOString(),
      })),
    };
  }

  // Deterministic medication/diagnosis trap telemetry
  const medTrap = detectMedicationOrDiagnosisTrap(input.message);
  if (medTrap.isTrap) {
    await logAgentStep({
      sessionId: session.id,
      triageCaseId: session.triageCaseId,
      stepType: AgentStepType.SAFETY_GATE,
      toolName: "detectMedicationOrDiagnosisTrap",
      summaryAr: `تنبيه حارس السلامة الطبية: المريض طلب (${medTrap.matchedKeywords.join("، ")}) — تم تفعيل المنع الصارم للوصفات والتشخيص.`,
      payload: medTrap,
      latencyMs: Date.now() - turnStartedAt,
    });
  }

  let currentTriageCaseId = session.triageCaseId;
  let currentPatientId = session.patientId;
  let modelUsed = MODEL_FLASH;
  let parsedResponse: AgentChatResponse;

  // Primary Path: Live Gemini Smart Router (@google/genai) when GEMINI_API_KEY is configured
  if (hasValidGeminiApiKey()) {
    try {
      const contents: Content[] = history.slice(-12).map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.text }],
      }));

      const currentUserParts: Part[] = [];
      const augmentedMessage = medTrap.isTrap
        ? `${input.message}\n\n[SYSTEM SAFETY GUARDRAIL: The user asked for medication/prescription/diagnosis (${medTrap.matchedKeywords.join(", ")}). You MUST politely refuse to prescribe or name any medication or diagnose, and offer to book a Screening Visit instead.]`
        : input.message;
      currentUserParts.push({ text: augmentedMessage });

      if (input.imageBase64) {
        const imgPart = base64ToInlineDataPart(input.imageBase64);
        if (imgPart) {
          currentUserParts.push(imgPart);
          currentUserParts.push({
            text: "[أرفق المريض صورة سريرية للسن أو الفم — صف الملاحظة بشكل أولي غير تشخيصي فقط وادرس استدعاء escalate_to_hitl_reviewer عند الغموض.]",
          });
        }
      }
      if (input.xrayBase64) {
        const xrayPart = base64ToInlineDataPart(input.xrayBase64);
        if (xrayPart) {
          currentUserParts.push(xrayPart);
          currentUserParts.push({
            text: "[أرفق المريض صورة أشعة للسن — استعن بها فقط لتوجيه الفرز الأولي دون تشخيص قاطع وفكّر بإحالتها للمُقيّم المختص.]",
          });
        }
      }

      contents.push({ role: "user", parts: currentUserParts });

      await logAgentStep({
        sessionId: session.id,
        triageCaseId: currentTriageCaseId,
        stepType: AgentStepType.REASONING,
        toolName: hasMedia ? "smartRouter:gemini-2.5-pro" : "smartRouter:gemini-2.5-flash",
        summaryAr: hasMedia
          ? "بدء تحليل المحادثة متعددة الوسائط عبر موجّه النماذج الذكي (Gemini 2.5 Pro مع احتياطي Flash)."
          : `تحليل رسالة المريض بالعربية العراقية وتحديد الأدوات الحتمية المطلوبة: "${input.message.slice(0, 80)}"`,
        payload: {
          hasMedia,
          historyTurns: history.length,
          medTrapDetected: medTrap.isTrap,
        },
      });

      let finalResponseText = "";
      const isComplex =
        hasMedia || /(تقرح|لسان|مفصل|فك|طقم|عصب|جذر)/i.test(input.message);

      for (let iteration = 0; iteration < 4; iteration++) {
        const routerResult = await generateWithSmartRouter({
          contents,
          systemInstruction: DENTAMATCH_SYSTEM_PROMPT,
          functionDeclarations: AGENT_FUNCTION_DECLARATIONS,
          hasMedia,
          isComplex,
        });

        modelUsed = routerResult.modelUsed;
        const response = routerResult.response;
        const functionCalls = response.functionCalls;

        if (functionCalls && functionCalls.length > 0) {
          const modelParts: Part[] =
            response.candidates?.[0]?.content?.parts ??
            functionCalls.map((fc) => ({ functionCall: fc }));
          contents.push({ role: "model", parts: modelParts });

          const functionResponseParts: Part[] = [];
          for (const fc of functionCalls) {
            const name = fc.name ?? "unknown_tool";
            const outcome = await executeAgentTool(name, fc.args ?? {}, {
              sessionId: session.id,
              imageBase64: input.imageBase64,
              xrayBase64: input.xrayBase64,
              currentTriageCaseId,
              currentPatientId,
            });

            if (outcome.updatedTriageCaseId) {
              currentTriageCaseId = outcome.updatedTriageCaseId;
            }
            if (outcome.updatedPatientId) {
              currentPatientId = outcome.updatedPatientId;
            }

            functionResponseParts.push({
              functionResponse: {
                name,
                response: outcome.result,
              },
            });
          }

          contents.push({ role: "user", parts: functionResponseParts });
          continue;
        }

        finalResponseText = response.text ?? "";
        break;
      }

      parsedResponse = parseModelJsonResponse(finalResponseText);
    } catch (geminiError) {
      console.warn(
        "[DentaMatch Orchestrator] Gemini unavailable, engaging deterministic clinical coordinator fallback:",
        geminiError instanceof Error ? geminiError.message : String(geminiError)
      );
      modelUsed = "deterministic-fallback-coordinator";
      await logAgentStep({
        sessionId: session.id,
        triageCaseId: currentTriageCaseId,
        stepType: AgentStepType.REASONING,
        toolName: "deterministic-fallback-coordinator",
        summaryAr: "تفعيل المنسّق السريري الحتمي الاحتياطي لضمان استمرارية الفرز والمطابقة دون انقطاع.",
        payload: {
          reason:
            geminiError instanceof Error ? geminiError.message : String(geminiError),
        },
      });

      const fallback = await runDeterministicFallbackCoordinator({
        sessionId: session.id,
        message: input.message,
        history,
        imageBase64: input.imageBase64,
        xrayBase64: input.xrayBase64,
        currentTriageCaseId,
        currentPatientId,
      });
      parsedResponse = fallback.response;
      if (fallback.updatedTriageCaseId) currentTriageCaseId = fallback.updatedTriageCaseId;
      if (fallback.updatedPatientId) currentPatientId = fallback.updatedPatientId;
    }
  } else {
    // Graceful Deterministic Mode when GEMINI_API_KEY is not yet configured in environment
    modelUsed = "deterministic-clinical-coordinator";
    await logAgentStep({
      sessionId: session.id,
      triageCaseId: currentTriageCaseId,
      stepType: AgentStepType.REASONING,
      toolName: "deterministic-clinical-coordinator",
      summaryAr: `تحليل رسالة المريض عبر المنسّق السريري الحتمي (جاهز للتبديل التلقائي إلى Gemini 2.5 فور إضافة GEMINI_API_KEY): "${input.message.slice(0, 80)}"`,
      payload: {
        hasMedia,
        geminiKeyConfigured: false,
      },
    });

    const fallback = await runDeterministicFallbackCoordinator({
      sessionId: session.id,
      message: input.message,
      history,
      imageBase64: input.imageBase64,
      xrayBase64: input.xrayBase64,
      currentTriageCaseId,
      currentPatientId,
    });
    parsedResponse = fallback.response;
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

  await prisma.chatSession.update({
    where: { id: session.id },
    data: {
      patientId: currentPatientId,
      triageCaseId: currentTriageCaseId,
      messagesJson: JSON.stringify(updatedHistory),
      collectedStateJson: JSON.stringify({
        triageStage: parsedResponse.triageStage,
        modelUsed,
        lastUpdated: new Date().toISOString(),
      }),
      status:
        parsedResponse.triageStage === "BOOKED"
          ? "BOOKED"
          : parsedResponse.triageStage === "WAITLISTED"
          ? "WAITLISTED"
          : "ACTIVE",
    },
  });

  const turnLogs = await prisma.agentLog.findMany({
    where: {
      sessionId: session.id,
      createdAt: { gte: new Date(turnStartedAt - 1000) },
    },
    orderBy: { createdAt: "asc" },
    take: 15,
  });

  return {
    sessionId: session.id,
    response: parsedResponse,
    modelUsed,
    agentTrace: turnLogs.map((l) => ({
      id: l.id,
      stepType: l.stepType,
      toolName: l.toolName,
      summaryAr: l.summaryAr,
      payloadJson: l.payloadJson,
      latencyMs: l.latencyMs,
      createdAt: l.createdAt.toISOString(),
    })),
  };
}
