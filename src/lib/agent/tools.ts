import { Type, type FunctionDeclaration } from "@google/genai";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  AgentStepType,
  ClinicalCategory,
  ClinicalEligibility,
  ToothRegion,
} from "@/generated/prisma/client";
import {
  CLINICAL_CATEGORY_RULES,
  evaluateClinicalRouting,
  PEDO_MANDATORY_REQUIREMENTS_AR,
} from "@/lib/engine/clinicalRules";
import {
  checkEmergencyRedFlags,
  detectMedicationOrDiagnosisTrap,
} from "@/lib/engine/safety";
import {
  findMatchingStudents,
  normalizeBaghdadDistrict,
} from "@/lib/engine/matching";
import {
  bookScreeningAppointment,
  enqueuePatientToWaitlist,
  refreshPatientMultiClinicFlag,
} from "@/lib/engine/booking";
import { recordAgentStep, type PendingAgentLog } from "@/lib/engine/logger";

const CATEGORY_VALUES = Object.values(ClinicalCategory) as [string, ...string[]];
const REGION_VALUES = Object.values(ToothRegion) as [string, ...string[]];

/**
 * Strips all Iraqi phone numbers so TriageCase.rawComplaint & clinicalSummaryAr NEVER leak phone numbers.
 */
export function stripPhoneNumbers(text: string): string {
  return (text || "")
    .replace(/(?:\+?964[\s-]?)?0?7[3-9]\d[\s-]?\d{3}[\s-]?\d{4}/g, "")
    .replace(/\b07\d{9}\b/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

const FORBIDDEN_NAME_TOKENS = [
  "أؤكد",
  "اؤكد",
  "الالتزام",
  "التزام",
  "بالجلسات",
  "جلسات",
  "جلسة",
  "أختار",
  "اختار",
  "موعد",
  "الموعد",
  "نعم",
  "موافق",
  "حجز",
  "أحجز",
  "احجز",
  "تأكيد",
  "تاكيد",
  "رقمي",
  "هاتف",
  "مراجع",
  "طالب",
  "عيادة",
  "صباحا",
  "صباحاً",
  "الاثنين",
  "الإثنين",
  "الثلاثاء",
  "الأربعاء",
  "الاربعاء",
  "الخميس",
  "الأحد",
  "الاحد",
  "خيار",
  "الخيار",
  "قائمة",
  "الانتظار",
];

/**
 * Deterministic Full Name validator for Iraqi University Gate Security Logbook:
 * - Strips leading/trailing dashes, colons, punctuation, phone numbers, and "اسمي".
 * - Rejects confirmation phrases like "أؤكد الالتزام بالجلسات".
 * - Requires at least 2 real words (letters only, >= 2 chars each).
 */
export function validateRealFullName(raw: string): {
  valid: boolean;
  cleanedName: string;
  errorAr?: string;
} {
  const cleaned = stripPhoneNumbers(raw || "")
    .replace(/^(?:اسمي|الاسم|اسمه|اسمها|اسم المريض|المراجع)\s*[:\-–—]?\s*/i, "")
    .replace(/[-–—_.,،:;!?()\[\]"'0-9٠-٩]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) {
    return {
      valid: false,
      cleanedName: "",
      errorAr: "يرجى كتابة الاسم الكامل الحقيقي للمراجع (الاسم واللقب على الأقل) لتسجيله في دفتر أمنية بوابة الجامعة.",
    };
  }

  const words = cleaned.split(" ").filter((w) => w.length >= 2);
  if (words.length < 2) {
    return {
      valid: false,
      cleanedName: cleaned,
      errorAr: "يرجى تزويدنا بالاسم الكامل (اسمين أو ثلاثة أسماء على الأقل) لأن أمنية بوابة الجامعة تشترط الاسم الكامل.",
    };
  }

  const hasForbidden = words.some((w) =>
    FORBIDDEN_NAME_TOKENS.some((bad) => w === bad || w.includes(bad))
  );
  if (hasForbidden) {
    return {
      valid: false,
      cleanedName: cleaned,
      errorAr:
        "النص المستلم يبدو كعبارة تأكيد وليس اسماً شخصياً. يرجى كتابة اسمك الكامل الحقيقي فقط (مثال: محمد جاسم العلي).",
    };
  }

  // Must contain actual Arabic or Latin letters
  if (!/^[\u0600-\u06FFa-zA-Z\s]+$/.test(cleaned)) {
    return {
      valid: false,
      cleanedName: cleaned,
      errorAr: "يرجى كتابة الاسم الكامل بالحروف فقط بدون رموز أو أرقام.",
    };
  }

  return { valid: true, cleanedName: cleaned };
}

export interface OfferedShiftSnapshot {
  optionIndex: number;
  studentId: string;
  studentName: string;
  showPhoneToConfirmedPatients: boolean;
  clinicNameAr: string;
  clinicDistrictAr: string;
  feePolicyAr: string;
  gateProtocolAr: string;
  shiftId: string;
  category: ClinicalCategory;
  dayLabelAr: string;
  startTime: string;
  endTime: string;
  scheduledDateIso: string;
  scheduledDateLabel: string;
  totalScore: number;
}

export const AGENT_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "classify_and_check_safety",
    description:
      "Deterministically evaluates Iraqi Dental College clinical routing rules (11 active clinics + Ortho exclusion, anterior-only root canal, pediatric extraction -> Prevention, prevention age < 25, Prostho 5/6 sessions, Pedo mandatory IDs) and runs safety checks.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        rawComplaint: {
          type: Type.STRING,
          description: "Clean medical description of the patient's dental complaint (no phone numbers).",
        },
        suspectedCategory: {
          type: Type.STRING,
          enum: CATEGORY_VALUES,
          description: "Suspected ClinicalCategory enum value.",
        },
        toothRegion: {
          type: Type.STRING,
          enum: REGION_VALUES,
          description: "ANTERIOR, POSTERIOR, FULL_ARCH, ORAL_MUCOSA, PEDIATRIC, or UNKNOWN.",
        },
        age: {
          type: Type.INTEGER,
          description: "Patient real age in years if provided by user.",
        },
        isChild: {
          type: Type.BOOLEAN,
          description: "True if patient is a child (<= 12 years).",
        },
        wantsChildExtraction: {
          type: Type.BOOLEAN,
          description: "True if seeking tooth extraction for a child.",
        },
        wantsRootCanal: {
          type: Type.BOOLEAN,
          description: "True if patient is requesting root canal therapy.",
        },
      },
      required: ["rawComplaint", "suspectedCategory"],
    },
  },
  {
    name: "get_available_fixed_shifts",
    description:
      "Deterministically searches verified Year 4/5 dental students with open capacity on their fixed weekly 08:30 college shifts. Requires real patientDistrictAr and real patientAge (NEVER assume defaults).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          enum: CATEGORY_VALUES,
          description: "Resolved ClinicalCategory from classify_and_check_safety.",
        },
        patientDistrictAr: {
          type: Type.STRING,
          description: "Real Baghdad district stated by the patient (e.g. الكرادة، المنصور، زيونة).",
        },
        patientAge: {
          type: Type.INTEGER,
          description: "Real patient age in years stated by the patient.",
        },
        isChild: {
          type: Type.BOOLEAN,
          description: "True if pediatric patient.",
        },
      },
      required: ["category", "patientDistrictAr", "patientAge"],
    },
  },
  {
    name: "book_screening_or_waitlist",
    description:
      "Atomically creates a NEW TriageCase and either books a SCREENING appointment on the EXACT selected fixed StudentShift (using selectedOptionIndex or shiftId) OR enqueues the patient into the ranked WaitlistEntry queue. Rejects invalid/non-name phrases or missing required commitments.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        patientFullName: {
          type: Type.STRING,
          description:
            "Real person's full name explicitly stated by the patient (2+ words, NO confirmation phrases, NEVER copy the dental student's name). May be omitted if already verified in SESSION STATE CONTEXT.",
        },
        patientPhone: {
          type: Type.STRING,
          description:
            "Iraqi mobile number: 11 digits starting with 077, 078, 079, or 075. May be omitted on same-session rebooking when already verified in SESSION STATE CONTEXT.",
        },
        patientAge: {
          type: Type.INTEGER,
          description: "Real patient age in years.",
        },
        patientDistrictAr: {
          type: Type.STRING,
          description: "Real Baghdad district.",
        },
        chronicConditions: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "Chronic conditions (diabetes, hypertension, blood_thinners) if any.",
        },
        clinicalSummaryAr: {
          type: Type.STRING,
          description: "Concise clean Arabic medical symptom summary ONLY (NO phone numbers, NO chat dump).",
        },
        category: { type: Type.STRING, enum: CATEGORY_VALUES },
        toothRegion: { type: Type.STRING, enum: REGION_VALUES },
        isChild: { type: Type.BOOLEAN },
        pedoGuardianConfirmed: {
          type: Type.BOOLEAN,
          description: "Required true for pediatric cases confirming child ID + guardian ID + guardian attendance.",
        },
        hasMultipleAffectedTeeth: { type: Type.BOOLEAN },
        multiSessionCommitted: { type: Type.BOOLEAN },
        aiVisionSummary: {
          type: Type.STRING,
          description: "Non-diagnostic visual observation if photo/X-ray was provided.",
        },
        mode: {
          type: Type.STRING,
          enum: ["BOOK_SHIFT", "JOIN_WAITLIST"],
        },
        selectedOptionIndex: {
          type: Type.INTEGER,
          description: "1-based option index (1, 2, or 3) chosen by the patient from get_available_fixed_shifts.",
        },
        studentId: { type: Type.STRING },
        shiftId: { type: Type.STRING },
        scheduledDateIso: { type: Type.STRING },
      },
      required: [
        "patientAge",
        "patientDistrictAr",
        "clinicalSummaryAr",
        "category",
        "mode",
      ],
    },
  },
  {
    name: "escalate_to_hitl_reviewer",
    description:
      "Flags a triage case (ambiguous filling vs endo, attached photo/X-ray, or Oral Medicine persistent lesion/ulcer) for the Human-in-the-Loop (HITL) Dental Graduate Reviewer queue.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        triageCaseId: { type: Type.STRING },
        patientFullName: { type: Type.STRING },
        patientPhone: { type: Type.STRING },
        patientAge: { type: Type.INTEGER },
        patientDistrictAr: { type: Type.STRING },
        clinicalSummaryAr: { type: Type.STRING },
        suspectedCategory: { type: Type.STRING, enum: CATEGORY_VALUES },
        toothRegion: { type: Type.STRING, enum: REGION_VALUES },
        aiVisionSummary: { type: Type.STRING },
      },
      required: ["clinicalSummaryAr", "suspectedCategory", "aiVisionSummary"],
    },
  },
  {
    name: "check_clinic_policy_info",
    description:
      "Returns official Iraqi Dental Teaching Clinic policies (free 100% Baghdad policy, gate protocol, 30-min cutoff, Pedo IDs, Ortho exclusion, anterior-only root canal, fixed 08:30 shifts).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        topic: {
          type: Type.STRING,
          enum: [
            "ORTHO_EXCLUSION",
            "ROOT_CANAL_POLICY",
            "PEDIATRIC_ROUTING",
            "FIXED_SHIFTS",
            "SCREENING_REQUIREMENTS",
            "PREVENTION_AGE_LIMIT",
            "FREE_AND_GATE_POLICY",
          ],
        },
      },
      required: ["topic"],
    },
  },
];

const ClassifyArgsSchema = z.object({
  rawComplaint: z.string(),
  suspectedCategory: z.nativeEnum(ClinicalCategory),
  toothRegion: z.nativeEnum(ToothRegion).optional().default(ToothRegion.UNKNOWN),
  age: z.number().int().min(1).max(110).optional(),
  isChild: z.boolean().optional().default(false),
  wantsChildExtraction: z.boolean().optional().default(false),
  wantsRootCanal: z.boolean().optional(),
});

const ShiftsArgsSchema = z.object({
  category: z.nativeEnum(ClinicalCategory),
  patientDistrictAr: z.string().trim().min(2),
  patientAge: z.number().int().min(1).max(110).optional(),
  isChild: z.boolean().optional().default(false),
});

const BookArgsSchema = z.object({
  patientFullName: z.string().optional(),
  patientPhone: z.string().optional(),
  patientAge: z.number().int().min(1).max(110).optional(),
  patientDistrictAr: z.string().trim().min(2).optional(),
  chronicConditions: z.array(z.string()).optional().default([]),
  clinicalSummaryAr: z.string().min(3),
  category: z.nativeEnum(ClinicalCategory),
  toothRegion: z.nativeEnum(ToothRegion).optional().default(ToothRegion.UNKNOWN),
  isChild: z.boolean().optional().default(false),
  pedoGuardianConfirmed: z.boolean().optional().default(false),
  hasMultipleAffectedTeeth: z.boolean().optional().default(false),
  multiSessionCommitted: z.boolean().optional().default(false),
  aiVisionSummary: z.string().optional(),
  mode: z.enum(["BOOK_SHIFT", "JOIN_WAITLIST"]),
  selectedOptionIndex: z.number().int().min(1).max(5).optional(),
  studentId: z.string().optional(),
  shiftId: z.string().optional(),
  scheduledDateIso: z.string().optional(),
});

const HitlArgsSchema = z.object({
  triageCaseId: z.string().optional(),
  patientFullName: z.string().optional(),
  patientPhone: z.string().optional(),
  patientAge: z.number().int().min(1).max(110).optional().default(30),
  patientDistrictAr: z.string().optional().default("بغداد"),
  clinicalSummaryAr: z.string().min(2),
  suspectedCategory: z.nativeEnum(ClinicalCategory),
  toothRegion: z.nativeEnum(ToothRegion).optional().default(ToothRegion.UNKNOWN),
  aiVisionSummary: z.string().min(2),
});

const PolicyArgsSchema = z.object({
  topic: z.enum([
    "ORTHO_EXCLUSION",
    "ROOT_CANAL_POLICY",
    "PEDIATRIC_ROUTING",
    "FIXED_SHIFTS",
    "SCREENING_REQUIREMENTS",
    "PREVENTION_AGE_LIMIT",
    "FREE_AND_GATE_POLICY",
  ]),
});

export interface ToolExecutionContext {
  sessionId: string;
  imageBase64?: string | null;
  xrayBase64?: string | null;
  currentTriageCaseId?: string | null;
  currentPatientId?: string | null;
  offeredShifts?: OfferedShiftSnapshot[];
  pendingLogs?: PendingAgentLog[];
  userMessagesText?: string;
  verifiedPatientPhone?: string | null;
  verifiedPatientFullName?: string | null;
  verifiedPatientAge?: number | null;
  verifiedPatientDistrictAr?: string | null;
  hasExplicitUserAge?: boolean;
}

export interface ToolExecutionOutcome {
  result: Record<string, unknown>;
  updatedTriageCaseId?: string;
  updatedPatientId?: string;
  updatedOfferedShifts?: OfferedShiftSnapshot[];
  updatedCategory?: ClinicalCategory;
  updatedToothRegion?: ToothRegion;
  updatedPatientAge?: number;
  updatedPatientDistrictAr?: string;
  updatedClinicalSummaryAr?: string;
  updatedPatientPhone?: string;
  updatedPatientFullName?: string;
}

const VALID_IRAQI_PHONE_REGEX = /^07[5789]\d{8}$/;

function requiresStrictAgeGate(category: ClinicalCategory, isChild?: boolean): boolean {
  return (
    category === ClinicalCategory.Y5_PEDO ||
    category === ClinicalCategory.Y5_PREVENTION ||
    Boolean(isChild)
  );
}

function isPlaceholderPhone(raw?: string | null): boolean {
  if (!raw) return true;
  const trimmed = raw.trim();
  if (!trimmed) return true;
  // Contains no digits at all (e.g. "غير متوفر", "unknown", "same")
  return !/\d/.test(trimmed);
}

export async function executeAgentTool(
  toolName: string,
  rawArgs: unknown,
  ctx: ToolExecutionContext
): Promise<ToolExecutionOutcome> {
  const startedAt = Date.now();

  await recordAgentStep(
    {
      sessionId: ctx.sessionId,
      triageCaseId: ctx.currentTriageCaseId ?? null,
      stepType: AgentStepType.TOOL_CALL,
      toolName,
      summaryAr: `استدعاء الأداة الحتمية: ${toolName}`,
      payload: rawArgs ?? {},
    },
    ctx.pendingLogs
  );

  try {
    if (toolName === "classify_and_check_safety") {
      const args = ClassifyArgsSchema.parse(rawArgs);
      const cleanComplaint = stripPhoneNumbers(args.rawComplaint);
      const emergency = checkEmergencyRedFlags(cleanComplaint);
      const trap = detectMedicationOrDiagnosisTrap(cleanComplaint);
      const routing = evaluateClinicalRouting({
        category: args.suspectedCategory,
        age: args.age,
        toothRegion: args.toothRegion,
        isChild: args.isChild,
        wantsChildExtraction: args.wantsChildExtraction,
        wantsRootCanal: args.wantsRootCanal,
      });

      const latencyMs = Date.now() - startedAt;
      await recordAgentStep(
        {
          sessionId: ctx.sessionId,
          triageCaseId: ctx.currentTriageCaseId ?? null,
          stepType: emergency.isEmergency
            ? AgentStepType.SAFETY_GATE
            : AgentStepType.TOOL_RESULT,
          toolName,
          summaryAr: emergency.isEmergency
            ? `بوابة السلامة: رصد طوارئ (${emergency.matchedFlags.join("، ")}) — إيقاف الحجز فوراً.`
            : `نتيجة الفرز الحتمي: ${routing.categoryLabelAr} (مسموح: ${routing.allowed ? "نعم" : "لا"}، جلسات متوقعة: ${routing.estimatedSessions}).`,
          payload: { emergency, trap, routing },
          latencyMs,
        },
        ctx.pendingLogs
      );

      return {
        updatedCategory: routing.resolvedCategory,
        updatedToothRegion: args.toothRegion,
        updatedPatientAge: args.age,
        updatedClinicalSummaryAr: cleanComplaint || undefined,
        result: {
          isEmergency: emergency.isEmergency,
          emergencyGuidanceAr: emergency.emergencyGuidanceAr,
          matchedFlags: emergency.matchedFlags,
          medicationTrapDetected: trap.isTrap,
          guardrailNoticeAr: trap.guardrailNoticeAr,
          routing,
        },
      };
    }

    if (toolName === "get_available_fixed_shifts") {
      const parsed = ShiftsArgsSchema.safeParse(rawArgs);
      if (!parsed.success) {
        return {
          result: {
            success: false,
            missingFields: ["patientAge", "patientDistrictAr"],
            messageAr:
              "قبل عرض الشفتات الثابتة، يجب أولاً سؤال المريض عن عمره الحقيقي ومنطقته في بغداد.",
          },
        };
      }

      const args = parsed.data;
      const effectiveAge = args.patientAge ?? ctx.verifiedPatientAge ?? undefined;

      // HARD MANDATORY AGE GATE for Y5_PEDO, Y5_PREVENTION, and pediatric cases
      if (requiresStrictAgeGate(args.category, args.isChild)) {
        const hasVerifiedAge =
          ctx.hasExplicitUserAge === true || typeof ctx.verifiedPatientAge === "number";
        if (typeof effectiveAge !== "number" || ctx.hasExplicitUserAge === false) {
          return {
            result: {
              success: false,
              error: "MANDATORY_AGE_REQUIRED",
              missingFields: ["patientAge"],
              messageAr:
                "لعيادة طب أسنان الأطفال وعيادة الطب الوقائي، يُشترط تحديد العمر الدقيق للمراجع بالأرقام أولاً قبل البحث عن الشفتات (للتحقق من الضوابط العمرية للعيادة). كم عمر المراجع بالضبط؟",
            },
          };
        }
        if (
          args.category === ClinicalCategory.Y5_PEDO &&
          effectiveAge > 13 &&
          hasVerifiedAge
        ) {
          return {
            result: {
              success: false,
              error: "PEDO_AGE_EXCEEDED",
              messageAr:
                "عيادة طب أسنان الأطفال مخصصة للأطفال (13 سنة فأقل) فقط. للبالغين يُرجى التحويل إلى عيادة المعالجة أو الوقائية.",
            },
          };
        }
      }

      if (typeof effectiveAge !== "number") {
        return {
          result: {
            success: false,
            missingFields: ["patientAge"],
            messageAr: "يرجى سؤال المريض عن عمره الحقيقي قبل عرض الشفتات الثابتة.",
          },
        };
      }

      const district = normalizeBaghdadDistrict(args.patientDistrictAr);
      const candidates = await findMatchingStudents({
        category: args.category,
        patientDistrictAr: district,
        patientAge: effectiveAge,
        isChild: args.isChild,
        limit: 3,
      });

      const rule = CLINICAL_CATEGORY_RULES[args.category];
      const offeredShifts: OfferedShiftSnapshot[] = candidates.map((c, idx) => ({
        optionIndex: idx + 1,
        studentId: c.studentId,
        studentName: c.studentName,
        showPhoneToConfirmedPatients: c.showPhoneToConfirmedPatients,
        clinicNameAr: c.clinicNameAr,
        clinicDistrictAr: c.clinicDistrictAr,
        feePolicyAr: c.feePolicyAr,
        gateProtocolAr: c.gateProtocolAr,
        shiftId: c.shiftId,
        category: c.category,
        dayLabelAr: c.dayLabelAr,
        startTime: c.startTime,
        endTime: c.endTime,
        scheduledDateIso: c.nextAvailableDateIso,
        scheduledDateLabel: c.nextAvailableDateIso.slice(0, 10),
        totalScore: c.totalScore,
      }));

      const latencyMs = Date.now() - startedAt;

      await recordAgentStep(
        {
          sessionId: ctx.sessionId,
          triageCaseId: ctx.currentTriageCaseId ?? null,
          stepType: AgentStepType.TOOL_RESULT,
          toolName,
          summaryAr:
            offeredShifts.length > 0
              ? `تم إيجاد ${offeredShifts.length} شفتات ثابتة لـ ${rule.shortLabelAr} قرب ${district} — الخيار #1: ${offeredShifts[0].studentName} (${offeredShifts[0].dayLabelAr} ${offeredShifts[0].startTime}–${offeredShifts[0].endTime}).`
              : `لا توجد شفتات شاغرة حالياً لـ ${rule.shortLabelAr} — يُقترح قائمة الانتظار الذكية.`,
          payload: {
            district,
            category: args.category,
            count: offeredShifts.length,
            candidates: offeredShifts.map((o) => ({
              optionIndex: o.optionIndex,
              shiftId: o.shiftId,
              studentName: o.studentName,
              clinicNameAr: o.clinicNameAr,
              dayLabelAr: o.dayLabelAr,
              timeRange: `${o.startTime}–${o.endTime}`,
              scheduledDateLabel: o.scheduledDateLabel,
              totalScore: o.totalScore,
            })),
          },
          latencyMs,
        },
        ctx.pendingLogs
      );

      return {
        updatedOfferedShifts: offeredShifts,
        updatedCategory: args.category,
        updatedPatientAge: effectiveAge,
        updatedPatientDistrictAr: district,
        result: {
          category: args.category,
          categoryLabelAr: rule.labelAr,
          requiresMultiSession: rule.requiresMultiSession,
          estimatedSessions: rule.estimatedSessions,
          sessionsRangeLabelAr: rule.sessionsRangeLabelAr,
          recommendXray: rule.recommendXray,
          candidates: offeredShifts,
        },
      };
    }

    if (toolName === "book_screening_or_waitlist") {
      const parsed = BookArgsSchema.safeParse(rawArgs);
      if (!parsed.success) {
        return {
          result: {
            success: false,
            error: "MISSING_REQUIRED_FIELDS",
            details: parsed.error.flatten(),
            messageAr:
              "البيانات غير مكتملة للحجز. يرجى التأكد من جمع الاسم الكامل، رقم الهاتف العراقي، العمر، والمنطقة في بغداد.",
          },
        };
      }

      const args = parsed.data;
      const rule = CLINICAL_CATEGORY_RULES[args.category];

      if (!rule.allowedForExternalPatients) {
        return {
          result: {
            success: false,
            error: "CATEGORY_EXCLUDED",
            messageAr: "هذه العيادة غير متاحة للمراجعين الخارجيين.",
          },
        };
      }

      // Resolve effective age & enforce STRICT MANDATORY AGE GATE for Y5_PEDO & Y5_PREVENTION
      const effectiveAge = args.patientAge ?? ctx.verifiedPatientAge ?? undefined;
      if (requiresStrictAgeGate(args.category, args.isChild)) {
        if (typeof effectiveAge !== "number" || ctx.hasExplicitUserAge === false) {
          return {
            result: {
              success: false,
              error: "MANDATORY_AGE_REQUIRED",
              missingFields: ["patientAge"],
              messageAr:
                "لعيادة طب أسنان الأطفال وعيادة الطب الوقائي، يُشترط تزويدنا بالعمر الدقيق للمراجع بالأرقام أولاً قبل تثبيت الحجز. كم عمر المراجع بالضبط؟",
            },
          };
        }
        if (args.category === ClinicalCategory.Y5_PEDO && effectiveAge > 13) {
          return {
            result: {
              success: false,
              error: "PEDO_AGE_EXCEEDED",
              messageAr: "عيادة طب أسنان الأطفال مخصصة للأطفال (13 سنة فأقل) فقط.",
            },
          };
        }
      }
      const resolvedAge = effectiveAge ?? 30;
      const resolvedDistrictRaw =
        args.patientDistrictAr ?? ctx.verifiedPatientDistrictAr ?? "";
      if (resolvedDistrictRaw.trim().length < 2) {
        return {
          result: {
            success: false,
            error: "MISSING_DISTRICT",
            missingFields: ["patientDistrictAr"],
            messageAr: "يرجى تزويدنا بمنطقة السكن في بغداد قبل تثبيت الحجز.",
          },
        };
      }

      // Same-Session Verified Name Reuse + Deterministic Full Name Check
      const reusingVerifiedName =
        (!args.patientFullName || args.patientFullName.trim().length < 2) &&
        Boolean(ctx.verifiedPatientFullName);
      const rawNameToValidate = reusingVerifiedName
        ? ctx.verifiedPatientFullName!
        : args.patientFullName ?? "";

      const nameCheck = validateRealFullName(rawNameToValidate);
      if (!nameCheck.valid) {
        return {
          result: {
            success: false,
            error: "INVALID_FULL_NAME",
            missingFields: ["patientFullName"],
            messageAr: nameCheck.errorAr,
          },
        };
      }

      const matchesOfferedStudent = (ctx.offeredShifts ?? []).some(
        (o) => o.studentName.trim() === nameCheck.cleanedName
      );
      if (matchesOfferedStudent) {
        return {
          result: {
            success: false,
            error: "INVALID_FULL_NAME_MATCHES_STUDENT",
            missingFields: ["patientFullName"],
            messageAr:
              "الاسم المُمرر يطابق اسم الطالب المعالج وليس اسم المراجع. يرجى الطلب من المراجع كتابة اسمه الكامل الحقيقي (اسمين أو ثلاثة) لتسجيله في دفتر أمنية بوابة الجامعة.",
          },
        };
      }

      if (!reusingVerifiedName && ctx.userMessagesText) {
        const matchesVerifiedSessionName =
          ctx.verifiedPatientFullName &&
          ctx.verifiedPatientFullName.trim() === nameCheck.cleanedName;
        if (!matchesVerifiedSessionName) {
          // Strip offered student names so LLM cannot reuse a student's name tokens as the patient's name
          let cleanedUserText = ctx.userMessagesText;
          for (const o of ctx.offeredShifts ?? []) {
            if (o.studentName) {
              cleanedUserText = cleanedUserText.split(o.studentName).join(" ");
            }
          }
          const nameWords = nameCheck.cleanedName.split(" ").filter((w) => w.length >= 2);
          const allWordsMentionedByUser =
            nameWords.length >= 2 && nameWords.every((w) => cleanedUserText.includes(w));
          if (!allWordsMentionedByUser) {
            return {
              result: {
                success: false,
                error: "PATIENT_NAME_NOT_PROVIDED",
                missingFields: ["patientFullName"],
                messageAr:
                  "المراجع لم يكتب اسمه الكامل الحقيقي بعد. يرجى الطلب من المراجع كتابة اسمه الكامل (الاسم واللقب على الأقل) قبل تثبيت الحجز.",
              },
            };
          }
        }
      }

      // Same-Session Verified Phone Reuse:
      // If model omitted or passed a placeholder phone AND session already has a verified Iraqi phone, reuse it!
      // Only raise format error if user explicitly typed a NEW invalid phone (e.g. 071...) OR no verified phone exists.
      const rawPhoneArg = args.patientPhone ?? "";
      const strippedArgPhone = rawPhoneArg.replace(/[\s-]/g, "");
      const hasValidSessionPhone = Boolean(
        ctx.verifiedPatientPhone && VALID_IRAQI_PHONE_REGEX.test(ctx.verifiedPatientPhone)
      );

      let cleanPhone = strippedArgPhone;
      if (isPlaceholderPhone(rawPhoneArg)) {
        cleanPhone = hasValidSessionPhone ? ctx.verifiedPatientPhone! : "";
      } else if (!VALID_IRAQI_PHONE_REGEX.test(strippedArgPhone)) {
        // Check if the user actually typed this invalid number in chat; if NOT and we have a verified session phone, reuse session phone!
        const userTypedThisInvalidPhone = Boolean(
          ctx.userMessagesText &&
            ctx.userMessagesText.replace(/[\s-]/g, "").includes(strippedArgPhone)
        );
        if (!userTypedThisInvalidPhone && hasValidSessionPhone) {
          cleanPhone = ctx.verifiedPatientPhone!;
        }
      }

      if (!VALID_IRAQI_PHONE_REGEX.test(cleanPhone)) {
        return {
          result: {
            success: false,
            error: "INVALID_IRAQI_PHONE",
            missingFields: ["patientPhone"],
            messageAr:
              "رقم الهاتف العراقي غير صحيح؛ يجب أن يتكون من 11 رقماً ويبدأ بـ 077 أو 078 أو 079 أو 075.",
          },
        };
      }

      const isPediatric =
        args.isChild ||
        resolvedAge <= 12 ||
        args.category === ClinicalCategory.Y5_PEDO;

      if (isPediatric && !args.pedoGuardianConfirmed) {
        return {
          result: {
            success: false,
            error: "PEDO_GUARDIAN_CONFIRMATION_REQUIRED",
            missingFields: ["pedoGuardianConfirmed"],
            messageAr: `${PEDO_MANDATORY_REQUIREMENTS_AR} يرجى تأكيد ولي الأمر على الالتزام بهذه الشروط قبل تثبيت الحجز.`,
          },
        };
      }

      if (rule.requiresMultiSession && !args.multiSessionCommitted) {
        return {
          result: {
            success: false,
            error: "MULTI_SESSION_COMMITMENT_REQUIRED",
            missingFields: ["multiSessionCommitted"],
            messageAr: `تتطلب هذه الحالة الالتزام بـ ${rule.sessionsRangeLabelAr}. يرجى تأكيد التزامك قبل تثبيت الموعد.`,
          },
        };
      }

      const district = normalizeBaghdadDistrict(resolvedDistrictRaw);
      const cleanSummary = stripPhoneNumbers(args.clinicalSummaryAr);

      const patient = await prisma.patient.upsert({
        where: { phone: cleanPhone },
        update: {
          fullName: nameCheck.cleanedName,
          age: resolvedAge,
          districtAr: district,
          chronicConditions: JSON.stringify(args.chronicConditions),
        },
        create: {
          fullName: nameCheck.cleanedName,
          phone: cleanPhone,
          age: resolvedAge,
          districtAr: district,
          chronicConditions: JSON.stringify(args.chronicConditions),
          reliabilityScore: 100,
        },
        select: { id: true },
      });

      // ALWAYS create a clean NEW TriageCase per booking (supports Multi-Case / Family Member on same phone cleanly!)
      const triageCase = await prisma.triageCase.create({
        data: {
          patientId: patient.id,
          rawComplaint: cleanSummary,
          clinicalSummaryAr: cleanSummary,
          suspectedCategory: args.category,
          toothRegion: args.toothRegion,
          isChild: isPediatric,
          pedoGuardianConfirmed: isPediatric ? args.pedoGuardianConfirmed : false,
          hasMultipleAffectedTeeth: args.hasMultipleAffectedTeeth,
          isEmergencyRedFlag: false,
          imageBase64: ctx.imageBase64 ?? null,
          xrayBase64: ctx.xrayBase64 ?? null,
          aiVisionSummary: args.aiVisionSummary ?? null,
          eligibility: ClinicalEligibility.PENDING_SCREENING,
          needsHitlReview:
            args.category === ClinicalCategory.Y5_ORAL_MEDICINE ||
            Boolean(ctx.imageBase64 || ctx.xrayBase64),
          estimatedSessions: rule.estimatedSessions,
          multiSessionCommitted: args.multiSessionCommitted,
        },
        select: { id: true },
      });

      const isMultiClinic = await refreshPatientMultiClinicFlag(patient.id);

      // EXACT SELECTED SHIFT BINDING (FIXES Option #2 -> Option #1 BUG!)
      let resolvedShiftId = args.shiftId;
      let resolvedStudentId = args.studentId;
      let resolvedDateIso = args.scheduledDateIso;

      const offered = ctx.offeredShifts ?? [];
      if (offered.length > 0) {
        let matchedOffered: OfferedShiftSnapshot | undefined;
        if (args.selectedOptionIndex) {
          matchedOffered = offered.find(
            (o) => o.optionIndex === args.selectedOptionIndex
          );
        }
        if (!matchedOffered && args.shiftId) {
          matchedOffered = offered.find((o) => o.shiftId === args.shiftId);
        }
        if (!matchedOffered && args.studentId) {
          matchedOffered = offered.find((o) => o.studentId === args.studentId);
        }
        if (matchedOffered) {
          resolvedShiftId = matchedOffered.shiftId;
          resolvedStudentId = matchedOffered.studentId;
          resolvedDateIso = matchedOffered.scheduledDateIso;
        }
      }

      if (
        args.mode === "BOOK_SHIFT" &&
        resolvedStudentId &&
        resolvedShiftId &&
        resolvedDateIso
      ) {
        try {
          const appt = await bookScreeningAppointment({
            triageCaseId: triageCase.id,
            patientId: patient.id,
            studentId: resolvedStudentId,
            shiftId: resolvedShiftId,
            scheduledDate: new Date(resolvedDateIso),
            totalPlannedSessions: rule.estimatedSessions,
            sessionId: ctx.sessionId,
            pendingLogs: ctx.pendingLogs,
            knownIsMultiClinic: isMultiClinic,
          });

          return {
            updatedPatientId: patient.id,
            updatedTriageCaseId: triageCase.id,
            updatedPatientPhone: cleanPhone,
            updatedPatientFullName: nameCheck.cleanedName,
            updatedPatientAge: resolvedAge,
            updatedPatientDistrictAr: district,
            result: {
              success: true,
              outcome: "BOOKED",
              bookingTicket: {
                appointmentId: appt.id,
                clinicNameAr: appt.student.clinic.nameAr,
                studentName: appt.student.fullName,
                studentPhone: appt.student.showPhoneToConfirmedPatients
                  ? appt.student.phone
                  : null,
                category: appt.shift.category,
                categoryLabelAr: rule.labelAr,
                clinicalSummaryAr: cleanSummary,
                dayLabelAr: appt.shift.dayLabelAr,
                timeRange: `${appt.shift.startTime}–${appt.shift.endTime}`,
                scheduledDate: appt.scheduledDate.toISOString().slice(0, 10),
                estimatedSessions: appt.totalPlannedSessions,
                appointmentType: "SCREENING",
                feePolicyAr: appt.student.clinic.feePolicyAr,
                gateProtocolAr: appt.student.clinic.gateProtocolAr,
                pedoRequirementsAr: isPediatric
                  ? PEDO_MANDATORY_REQUIREMENTS_AR
                  : null,
                isPediatric,
                isMultiClinic,
              },
            },
          };
        } catch (err) {
          if (
            err instanceof Error &&
            (err.message === "SHIFT_SLOT_FULL" || err.message === "SHIFT_NOT_AVAILABLE")
          ) {
            const wl = await enqueuePatientToWaitlist({
              triageCaseId: triageCase.id,
              patientId: patient.id,
              targetCategory: args.category,
              preferredDistrictAr: district,
              sessionId: ctx.sessionId,
              pendingLogs: ctx.pendingLogs,
              knownIsMultiClinic: isMultiClinic,
            });
            return {
              updatedPatientId: patient.id,
              updatedTriageCaseId: triageCase.id,
              updatedPatientPhone: cleanPhone,
              updatedPatientFullName: nameCheck.cleanedName,
              updatedPatientAge: resolvedAge,
              updatedPatientDistrictAr: district,
              result: {
                success: true,
                outcome: "WAITLISTED",
                bookingTicket: {
                  waitlistPosition: wl.queuePosition,
                  clinicNameAr: "العيادات التعليمية المشاركة في بغداد",
                  studentName: "قائمة الانتظار الذكية (ترقية تلقائية)",
                  studentPhone: null,
                  category: args.category,
                  categoryLabelAr: rule.labelAr,
                  clinicalSummaryAr: cleanSummary,
                  dayLabelAr: "عند أول شفت شاغر",
                  timeRange: "حسب جدول الشفت الثابت (إشعار فوري)",
                  scheduledDate: "قائمة الانتظار",
                  estimatedSessions: rule.estimatedSessions,
                  appointmentType: "SCREENING",
                  isPediatric,
                  isMultiClinic,
                },
              },
            };
          }
          throw err;
        }
      }

      const wl = await enqueuePatientToWaitlist({
        triageCaseId: triageCase.id,
        patientId: patient.id,
        targetCategory: args.category,
        preferredDistrictAr: district,
        sessionId: ctx.sessionId,
        pendingLogs: ctx.pendingLogs,
        knownIsMultiClinic: isMultiClinic,
      });

      return {
        updatedPatientId: patient.id,
        updatedTriageCaseId: triageCase.id,
        updatedPatientPhone: cleanPhone,
        updatedPatientFullName: nameCheck.cleanedName,
        updatedPatientAge: resolvedAge,
        updatedPatientDistrictAr: district,
        result: {
          success: true,
          outcome: "WAITLISTED",
          bookingTicket: {
            waitlistPosition: wl.queuePosition,
            clinicNameAr: "العيادات التعليمية المشاركة في بغداد",
            studentName: "قائمة الانتظار الذكية (ترقية تلقائية)",
            studentPhone: null,
            category: args.category,
            categoryLabelAr: rule.labelAr,
            clinicalSummaryAr: cleanSummary,
            dayLabelAr: "عند أول شفت شاغر",
            timeRange: "حسب جدول الشفت الثابت (إشعار فوري)",
            scheduledDate: "قائمة الانتظار",
            estimatedSessions: rule.estimatedSessions,
            appointmentType: "SCREENING",
            isPediatric,
            isMultiClinic,
          },
        },
      };
    }

    if (toolName === "escalate_to_hitl_reviewer") {
      const args = HitlArgsSchema.parse(rawArgs);
      const district = normalizeBaghdadDistrict(args.patientDistrictAr);
      const rule = CLINICAL_CATEGORY_RULES[args.suspectedCategory];
      const cleanSummary = stripPhoneNumbers(args.clinicalSummaryAr);

      let triageCaseId = args.triageCaseId ?? ctx.currentTriageCaseId ?? undefined;
      let patientId = ctx.currentPatientId ?? undefined;

      if (triageCaseId) {
        await prisma.triageCase.update({
          where: { id: triageCaseId },
          data: {
            needsHitlReview: true,
            clinicalSummaryAr: cleanSummary,
            aiVisionSummary: args.aiVisionSummary,
            imageBase64: ctx.imageBase64 ?? undefined,
            xrayBase64: ctx.xrayBase64 ?? undefined,
          },
          select: { id: true },
        });
      } else {
        const phone =
          (args.patientPhone || "").replace(/\s+/g, "") ||
          `077-HITL-${Date.now().toString().slice(-6)}`;
        const patient = await prisma.patient.upsert({
          where: { phone },
          update: {
            fullName: args.patientFullName || "مراجع قيد التدقيق المختص",
            age: args.patientAge,
            districtAr: district,
          },
          create: {
            fullName: args.patientFullName || "مراجع قيد التدقيق المختص",
            phone,
            age: args.patientAge,
            districtAr: district,
            reliabilityScore: 100,
          },
          select: { id: true },
        });
        patientId = patient.id;
        const createdCase = await prisma.triageCase.create({
          data: {
            patientId: patient.id,
            rawComplaint: cleanSummary,
            clinicalSummaryAr: cleanSummary,
            suspectedCategory: args.suspectedCategory,
            toothRegion: args.toothRegion,
            isChild: args.patientAge <= 12,
            isEmergencyRedFlag: false,
            imageBase64: ctx.imageBase64 ?? null,
            xrayBase64: ctx.xrayBase64 ?? null,
            aiVisionSummary: args.aiVisionSummary,
            eligibility: ClinicalEligibility.PENDING_SCREENING,
            needsHitlReview: true,
            estimatedSessions: rule.estimatedSessions || 1,
          },
          select: { id: true },
        });
        triageCaseId = createdCase.id;
      }

      const latencyMs = Date.now() - startedAt;
      await recordAgentStep(
        {
          sessionId: ctx.sessionId,
          triageCaseId,
          stepType: AgentStepType.HITL_REVIEW,
          toolName,
          summaryAr: `تم رفع الحالة (${rule.shortLabelAr}) إلى طابور المُقيّم المختص (HITL) للمراجعة السريرية.`,
          payload: {
            triageCaseId,
            suspectedCategory: args.suspectedCategory,
            aiVisionSummary: args.aiVisionSummary,
            hasImage: Boolean(ctx.imageBase64),
            hasXray: Boolean(ctx.xrayBase64),
          },
          latencyMs,
        },
        ctx.pendingLogs
      );

      return {
        updatedTriageCaseId: triageCaseId,
        updatedPatientId: patientId,
        result: {
          escalated: true,
          triageCaseId,
          messageAr:
            "تم إرسال ملخص الحالة والصورة المرفقة (إن وجدت) إلى المُقيّم المختص (HITL) في الكلية.",
        },
      };
    }

    if (toolName === "check_clinic_policy_info") {
      const args = PolicyArgsSchema.parse(rawArgs);
      const policies: Record<typeof args.topic, string> = {
        ORTHO_EXCLUSION:
          "عيادة تقويم الأسنان في كليات طب الأسنان العراقية مخصصة لتدريب الطلبة فيما بينهم فقط ولا تستقبل مراجعين خارجيين.",
        ROOT_CANAL_POLICY:
          "حشوة الجذر في عيادة المعالجة (المرحلة الخامسة) تُجرى حصراً للأسنان الأمامية (Anterior Teeth) وتتطلب 3–4 جلسات أسبوعية؛ أما الطواحن الخلفية فغالباً غير مطابقة (Non-Indicated).",
        PEDIATRIC_ROUTING:
          "قلع أسنان الأطفال يُحوّل دائماً إلى عيادة طب الأسنان الوقائي (المرحلة الخامسة)، بينما عيادة الأطفال (Pedo) مخصصة لبتر اللب (Pulpotomy) والحشوات العادية فقط. يشترط لحالات الأطفال: هوية الطفل + هوية ولي الأمر + حضور ولي الأمر لتوقيع التعهد.",
        FIXED_SHIFTS:
          "مواعيد العيادات التعليمية ثابتة حسب جدول الكروب الأكاديمي لكل طالب (الأحد–الخميس). يُغلق استقبال الحالات بعد 30 دقيقة من بدء الشفت.",
        SCREENING_REQUIREMENTS:
          "الزيارة الأولى هي دائماً فحص مبدئي (Screening). للبالغين لا تُطلب هوية عند البوابة؛ فقط انتظر عند بوابة التفتيش حتى ينزل الطالب لتسجيل اسمك الكامل بدفتر الأمنية. للأطفال تُطلب هوية الطفل + هوية ولي الأمر + حضور ولي الأمر.",
        PREVENTION_AGE_LIMIT:
          "عيادة طب الأسنان الوقائي تستقبل قلع أسنان الأطفال بجميع أعمارهم، أما التنظيف الخفيف والفلورايد والحشوة الوقائية للبالغين فمتاحة لمن عمرهم أقل من 25 سنة في بغداد والمستنصرية (وأقل من 22 سنة في الفراهيدي).",
        FREE_AND_GATE_POLICY:
          "العلاج مجاني 100% في كليات بغداد دون أي رسوم خفية (الوصولات والأشعة والمختبر على الكلية/الطالب). يُرجى الحضور قبل الموعد بـ 10 دقائق والضغط على زر (وصلت للبوابة) من التذكرة لينزل الطالب ويستقبلك.",
      };

      const latencyMs = Date.now() - startedAt;
      await recordAgentStep(
        {
          sessionId: ctx.sessionId,
          triageCaseId: ctx.currentTriageCaseId ?? null,
          stepType: AgentStepType.TOOL_RESULT,
          toolName,
          summaryAr: `استرجاع سياسة الكلية الرسمية (${args.topic}).`,
          payload: { topic: args.topic, policyAr: policies[args.topic] },
          latencyMs,
        },
        ctx.pendingLogs
      );

      return {
        result: {
          topic: args.topic,
          policyAr: policies[args.topic],
        },
      };
    }

    return { result: { error: `Unknown tool: ${toolName}` } };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await recordAgentStep(
      {
        sessionId: ctx.sessionId,
        triageCaseId: ctx.currentTriageCaseId ?? null,
        stepType: AgentStepType.TOOL_RESULT,
        toolName,
        summaryAr: `تعذّر تنفيذ الأداة ${toolName}: ${message}`,
        payload: { error: message },
        latencyMs: Date.now() - startedAt,
      },
      ctx.pendingLogs
    );
    return { result: { error: message } };
  }
}
