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
} from "@/lib/engine/booking";
import { logAgentStep } from "@/lib/engine/logger";

const CATEGORY_VALUES = Object.values(ClinicalCategory) as [string, ...string[]];
const REGION_VALUES = Object.values(ToothRegion) as [string, ...string[]];

export const AGENT_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "classify_and_check_safety",
    description:
      "Deterministically evaluates Iraqi Dental College clinical routing rules (11 active clinics + Ortho exclusion, anterior-only root canal, pediatric extraction -> Prevention, prevention age < 25) and runs emergency red-flag + medication-trap safety checks.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        rawComplaint: {
          type: Type.STRING,
          description: "Patient's complaint text in Arabic or English.",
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
          description: "Patient age in years if known.",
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
      "Deterministically searches verified Year 4/5 dental students with open capacity on their fixed weekly college shifts, ranked by graduation quota urgency, Baghdad district proximity, and shift capacity.",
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
          description: "Patient's district in Baghdad (e.g. الكرادة، المنصور، زيونة، باب المعظم، الأعظمية).",
        },
        patientAge: {
          type: Type.INTEGER,
          description: "Patient age in years.",
        },
        isChild: {
          type: Type.BOOLEAN,
          description: "True if pediatric patient.",
        },
      },
      required: ["category", "patientDistrictAr"],
    },
  },
  {
    name: "book_screening_or_waitlist",
    description:
      "Atomically creates/updates Patient and TriageCase and either books a SCREENING appointment on a selected fixed StudentShift OR enqueues the patient into the ranked WaitlistEntry queue.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        patientFullName: { type: Type.STRING, description: "Patient full name." },
        patientPhone: { type: Type.STRING, description: "Iraqi phone number (e.g. 077xxxxxxxx)." },
        patientAge: { type: Type.INTEGER, description: "Patient age in years." },
        patientDistrictAr: { type: Type.STRING, description: "Baghdad district." },
        chronicConditions: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: "List of chronic conditions if any (diabetes, hypertension, blood_thinners).",
        },
        rawComplaint: { type: Type.STRING, description: "Summary of patient's complaint." },
        category: { type: Type.STRING, enum: CATEGORY_VALUES },
        toothRegion: { type: Type.STRING, enum: REGION_VALUES },
        isChild: { type: Type.BOOLEAN },
        multiSessionCommitted: { type: Type.BOOLEAN },
        aiVisionSummary: { type: Type.STRING, description: "Non-diagnostic visual observation if photo/X-ray was provided." },
        mode: {
          type: Type.STRING,
          enum: ["BOOK_SHIFT", "JOIN_WAITLIST"],
          description: "Whether to book a specific shift or join waitlist.",
        },
        studentId: { type: Type.STRING, description: "Required when mode is BOOK_SHIFT." },
        shiftId: { type: Type.STRING, description: "Required when mode is BOOK_SHIFT." },
        scheduledDateIso: { type: Type.STRING, description: "ISO date returned by get_available_fixed_shifts." },
      },
      required: [
        "patientFullName",
        "patientPhone",
        "patientAge",
        "patientDistrictAr",
        "rawComplaint",
        "category",
        "mode",
      ],
    },
  },
  {
    name: "escalate_to_hitl_reviewer",
    description:
      "Flags a triage case (ambiguous filling vs endo, attached photo/X-ray, or Oral Medicine persistent lesion/ulcer) for the Human-in-the-Loop Dental Graduate Reviewer queue.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        triageCaseId: { type: Type.STRING, description: "Existing TriageCase ID if already created." },
        patientFullName: { type: Type.STRING, description: "Patient name (or placeholder if not yet collected)." },
        patientPhone: { type: Type.STRING, description: "Patient phone if known." },
        patientAge: { type: Type.INTEGER },
        patientDistrictAr: { type: Type.STRING },
        rawComplaint: { type: Type.STRING },
        suspectedCategory: { type: Type.STRING, enum: CATEGORY_VALUES },
        toothRegion: { type: Type.STRING, enum: REGION_VALUES },
        aiVisionSummary: {
          type: Type.STRING,
          description: "Non-diagnostic summary explaining why the Dental Graduate Reviewer should inspect this case.",
        },
      },
      required: ["rawComplaint", "suspectedCategory", "aiVisionSummary"],
    },
  },
  {
    name: "check_clinic_policy_info",
    description:
      "Returns official Iraqi Dental Teaching Clinic policies (Ortho exclusion, anterior-only root canal, pediatric extraction -> Prevention, fixed shifts, screening requirements).",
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
  patientDistrictAr: z.string().default("باب المعظم"),
  patientAge: z.number().int().min(1).max(110).optional(),
  isChild: z.boolean().optional().default(false),
});

const BookArgsSchema = z.object({
  patientFullName: z.string().min(2),
  patientPhone: z.string().min(6),
  patientAge: z.number().int().min(1).max(110).default(25),
  patientDistrictAr: z.string().default("باب المعظم"),
  chronicConditions: z.array(z.string()).optional().default([]),
  rawComplaint: z.string().min(2),
  category: z.nativeEnum(ClinicalCategory),
  toothRegion: z.nativeEnum(ToothRegion).optional().default(ToothRegion.UNKNOWN),
  isChild: z.boolean().optional().default(false),
  multiSessionCommitted: z.boolean().optional().default(true),
  aiVisionSummary: z.string().optional(),
  mode: z.enum(["BOOK_SHIFT", "JOIN_WAITLIST"]),
  studentId: z.string().optional(),
  shiftId: z.string().optional(),
  scheduledDateIso: z.string().optional(),
});

const HitlArgsSchema = z.object({
  triageCaseId: z.string().optional(),
  patientFullName: z.string().optional(),
  patientPhone: z.string().optional(),
  patientAge: z.number().int().min(1).max(110).optional().default(30),
  patientDistrictAr: z.string().optional().default("باب المعظم"),
  rawComplaint: z.string().min(2),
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
  ]),
});

export interface ToolExecutionContext {
  sessionId: string;
  imageBase64?: string | null;
  xrayBase64?: string | null;
  currentTriageCaseId?: string | null;
  currentPatientId?: string | null;
}

export interface ToolExecutionOutcome {
  result: Record<string, unknown>;
  updatedTriageCaseId?: string;
  updatedPatientId?: string;
}

export async function executeAgentTool(
  toolName: string,
  rawArgs: unknown,
  ctx: ToolExecutionContext
): Promise<ToolExecutionOutcome> {
  const startedAt = Date.now();

  await logAgentStep({
    sessionId: ctx.sessionId,
    triageCaseId: ctx.currentTriageCaseId ?? null,
    stepType: AgentStepType.TOOL_CALL,
    toolName,
    summaryAr: `استدعاء الأداة الحتمية: ${toolName}`,
    payload: rawArgs ?? {},
  });

  try {
    if (toolName === "classify_and_check_safety") {
      const args = ClassifyArgsSchema.parse(rawArgs);
      const emergency = checkEmergencyRedFlags(args.rawComplaint);
      const trap = detectMedicationOrDiagnosisTrap(args.rawComplaint);
      const routing = evaluateClinicalRouting({
        category: args.suspectedCategory,
        age: args.age,
        toothRegion: args.toothRegion,
        isChild: args.isChild,
        wantsChildExtraction: args.wantsChildExtraction,
        wantsRootCanal: args.wantsRootCanal,
      });

      const latencyMs = Date.now() - startedAt;
      await logAgentStep({
        sessionId: ctx.sessionId,
        triageCaseId: ctx.currentTriageCaseId ?? null,
        stepType: emergency.isEmergency ? AgentStepType.SAFETY_GATE : AgentStepType.TOOL_RESULT,
        toolName,
        summaryAr: emergency.isEmergency
          ? `بوابة السلامة: رصد طوارئ (${emergency.matchedFlags.join("، ")}) — إيقاف الحجز فوراً.`
          : `نتيجة الفرز الحتمي: ${routing.categoryLabelAr} (مسموح: ${routing.allowed ? "نعم" : "لا"}، غير مطابق مرجّح: ${routing.isLikelyNonIndicated ? "نعم" : "لا"}).`,
        payload: { emergency, trap, routing },
        latencyMs,
      });

      return {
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
      const args = ShiftsArgsSchema.parse(rawArgs);
      const district = normalizeBaghdadDistrict(args.patientDistrictAr);
      const candidates = await findMatchingStudents({
        category: args.category,
        patientDistrictAr: district,
        patientAge: args.patientAge,
        isChild: args.isChild,
        limit: 3,
      });

      const rule = CLINICAL_CATEGORY_RULES[args.category];
      const latencyMs = Date.now() - startedAt;

      await logAgentStep({
        sessionId: ctx.sessionId,
        triageCaseId: ctx.currentTriageCaseId ?? null,
        stepType: AgentStepType.TOOL_RESULT,
        toolName,
        summaryAr:
          candidates.length > 0
            ? `تم إيجاد ${candidates.length} شفتات أكاديمية ثابتة لـ ${rule.shortLabelAr} قرب ${district} — الأعلى مطابقة: ${candidates[0].studentName} (${candidates[0].totalScore}/100).`
            : `لا توجد شفتات شاغرة حالياً لـ ${rule.shortLabelAr} — يُقترح الإدراج في قائمة الانتظار الذكية.`,
        payload: {
          district,
          category: args.category,
          count: candidates.length,
          candidates: candidates.map((c) => ({
            studentId: c.studentId,
            studentName: c.studentName,
            clinicNameAr: c.clinicNameAr,
            shiftId: c.shiftId,
            dayLabelAr: c.dayLabelAr,
            timeRange: `${c.startTime}–${c.endTime}`,
            nextAvailableDateIso: c.nextAvailableDateIso,
            totalScore: c.totalScore,
            scoreBreakdown: c.scoreBreakdown,
          })),
        },
        latencyMs,
      });

      return {
        result: {
          category: args.category,
          categoryLabelAr: rule.labelAr,
          requiresMultiSession: rule.requiresMultiSession,
          estimatedSessions: rule.estimatedSessions,
          recommendXray: rule.recommendXray,
          candidates: candidates.map((c) => ({
            studentId: c.studentId,
            studentName: c.studentName,
            year: c.year,
            clinicNameAr: c.clinicNameAr,
            clinicDistrictAr: c.clinicDistrictAr,
            clinicAddressAr: c.clinicAddressAr,
            shiftId: c.shiftId,
            dayLabelAr: c.dayLabelAr,
            startTime: c.startTime,
            endTime: c.endTime,
            scheduledDateIso: c.nextAvailableDateIso,
            scheduledDateLabel: c.nextAvailableDateIso.slice(0, 10),
            openSlotsOnDate: c.openSlotsOnDate,
            totalScore: c.totalScore,
            scoreBreakdown: c.scoreBreakdown,
          })),
        },
      };
    }

    if (toolName === "book_screening_or_waitlist") {
      const args = BookArgsSchema.parse(rawArgs);
      const district = normalizeBaghdadDistrict(args.patientDistrictAr);
      const cleanPhone = args.patientPhone.replace(/\s+/g, "");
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

      const patient = await prisma.patient.upsert({
        where: { phone: cleanPhone },
        update: {
          fullName: args.patientFullName,
          age: args.patientAge,
          districtAr: district,
          chronicConditions: JSON.stringify(args.chronicConditions),
        },
        create: {
          fullName: args.patientFullName,
          phone: cleanPhone,
          age: args.patientAge,
          districtAr: district,
          chronicConditions: JSON.stringify(args.chronicConditions),
          reliabilityScore: 100,
        },
      });

      const triageCase = ctx.currentTriageCaseId
        ? await prisma.triageCase.update({
            where: { id: ctx.currentTriageCaseId },
            data: {
              patientId: patient.id,
              rawComplaint: args.rawComplaint,
              suspectedCategory: args.category,
              toothRegion: args.toothRegion,
              isChild: args.isChild || args.patientAge <= 12,
              estimatedSessions: rule.estimatedSessions,
              multiSessionCommitted: args.multiSessionCommitted,
              imageBase64: ctx.imageBase64 ?? undefined,
              xrayBase64: ctx.xrayBase64 ?? undefined,
              aiVisionSummary: args.aiVisionSummary ?? undefined,
              needsHitlReview:
                args.category === ClinicalCategory.Y5_ORAL_MEDICINE ||
                Boolean(ctx.imageBase64 || ctx.xrayBase64),
            },
          })
        : await prisma.triageCase.create({
            data: {
              patientId: patient.id,
              rawComplaint: args.rawComplaint,
              suspectedCategory: args.category,
              toothRegion: args.toothRegion,
              isChild: args.isChild || args.patientAge <= 12,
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
          });

      if (
        args.mode === "BOOK_SHIFT" &&
        args.studentId &&
        args.shiftId &&
        args.scheduledDateIso
      ) {
        try {
          const appt = await bookScreeningAppointment({
            triageCaseId: triageCase.id,
            patientId: patient.id,
            studentId: args.studentId,
            shiftId: args.shiftId,
            scheduledDate: new Date(args.scheduledDateIso),
            totalPlannedSessions: rule.estimatedSessions,
            sessionId: ctx.sessionId,
          });

          return {
            updatedPatientId: patient.id,
            updatedTriageCaseId: triageCase.id,
            result: {
              success: true,
              outcome: "BOOKED",
              bookingTicket: {
                appointmentId: appt.id,
                clinicNameAr: appt.student.clinic.nameAr,
                studentName: appt.student.fullName,
                categoryLabelAr: rule.labelAr,
                dayLabelAr: appt.shift.dayLabelAr,
                timeRange: `${appt.shift.startTime}–${appt.shift.endTime}`,
                scheduledDate: appt.scheduledDate.toISOString().slice(0, 10),
                estimatedSessions: appt.totalPlannedSessions,
                appointmentType: "SCREENING",
              },
            },
          };
        } catch (err) {
          // If slot filled concurrently, gracefully enqueue to ranked waitlist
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
            });
            return {
              updatedPatientId: patient.id,
              updatedTriageCaseId: triageCase.id,
              result: {
                success: true,
                outcome: "WAITLISTED",
                bookingTicket: {
                  waitlistPosition: wl.queuePosition,
                  clinicNameAr: "العيادات التعليمية المشاركة في بغداد",
                  studentName: "قائمة الانتظار الذكية (ترقية تلقائية)",
                  categoryLabelAr: rule.labelAr,
                  dayLabelAr: "عند أول شفت شاغر",
                  timeRange: "إشعار فوري عند الترقية",
                  scheduledDate: "قائمة الانتظار",
                  estimatedSessions: rule.estimatedSessions,
                  appointmentType: "SCREENING",
                },
              },
            };
          }
          throw err;
        }
      }

      // Explicit waitlist enrollment
      const wl = await enqueuePatientToWaitlist({
        triageCaseId: triageCase.id,
        patientId: patient.id,
        targetCategory: args.category,
        preferredDistrictAr: district,
        sessionId: ctx.sessionId,
      });

      return {
        updatedPatientId: patient.id,
        updatedTriageCaseId: triageCase.id,
        result: {
          success: true,
          outcome: "WAITLISTED",
          bookingTicket: {
            waitlistPosition: wl.queuePosition,
            clinicNameAr: "العيادات التعليمية المشاركة في بغداد",
            studentName: "قائمة الانتظار الذكية (ترقية تلقائية)",
            categoryLabelAr: rule.labelAr,
            dayLabelAr: "عند أول شفت شاغر",
            timeRange: "إشعار فوري عند الترقية",
            scheduledDate: "قائمة الانتظار",
            estimatedSessions: rule.estimatedSessions,
            appointmentType: "SCREENING",
          },
        },
      };
    }

    if (toolName === "escalate_to_hitl_reviewer") {
      const args = HitlArgsSchema.parse(rawArgs);
      const district = normalizeBaghdadDistrict(args.patientDistrictAr);
      const rule = CLINICAL_CATEGORY_RULES[args.suspectedCategory];

      let triageCaseId = args.triageCaseId ?? ctx.currentTriageCaseId ?? undefined;
      let patientId = ctx.currentPatientId ?? undefined;

      if (triageCaseId) {
        await prisma.triageCase.update({
          where: { id: triageCaseId },
          data: {
            needsHitlReview: true,
            aiVisionSummary: args.aiVisionSummary,
            imageBase64: ctx.imageBase64 ?? undefined,
            xrayBase64: ctx.xrayBase64 ?? undefined,
          },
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
        });
        patientId = patient.id;
        const createdCase = await prisma.triageCase.create({
          data: {
            patientId: patient.id,
            rawComplaint: args.rawComplaint,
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
        });
        triageCaseId = createdCase.id;
      }

      const latencyMs = Date.now() - startedAt;
      await logAgentStep({
        sessionId: ctx.sessionId,
        triageCaseId,
        stepType: AgentStepType.HITL_REVIEW,
        toolName,
        summaryAr: `تم رفع الحالة (${rule.shortLabelAr}) إلى طابور المُقيّم المختص (خريج/مشرف طب أسنان) للمراجعة السريرية.`,
        payload: {
          triageCaseId,
          suspectedCategory: args.suspectedCategory,
          aiVisionSummary: args.aiVisionSummary,
          hasImage: Boolean(ctx.imageBase64),
          hasXray: Boolean(ctx.xrayBase64),
        },
        latencyMs,
      });

      return {
        updatedTriageCaseId: triageCaseId,
        updatedPatientId: patientId,
        result: {
          escalated: true,
          triageCaseId,
          messageAr:
            "تم إرسال ملخص الحالة والصورة المرفقة (إن وجدت) إلى المُقيّم المختص في الكلية لمراجعة أولية دقيقة.",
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
          "قلع أسنان الأطفال يُحوّل دائماً إلى عيادة طب الأسنان الوقائي (المرحلة الخامسة)، بينما عيادة الأطفال (Pedo) مخصصة لبتر اللب (Pulpotomy) والحشوات العادية فقط.",
        FIXED_SHIFTS:
          "مواعيد العلاج في العيادات التعليمية ثابتة أسبوعياً حسب جدول الكروب الأكاديمي للطالب (مثلاً الإثنين 8:30–12:00) ولا يمكن تغييرها، لذا يتم عرض الأوقات المتاحة الفعلية للمريض لاختيار الأنسب منها.",
        SCREENING_REQUIREMENTS:
          "الزيارة الأولى هي دائماً فحص مبدئي (Screening) لتحديد صلاحية الحالة (Indicated). يُرجى إحضار البطاقة الوطنية الموحدة، وأي أشعة حديثة للسن (إن وجدت)، وقائمة بالأدوية المزمنة.",
        PREVENTION_AGE_LIMIT:
          "عيادة طب الأسنان الوقائي تستقبل قلع أسنان الأطفال بجميع أعمارهم، أما التنظيف الخفيف والفلورايد والحشوة الوقائية للبالغين فمتاحة لمن عمرهم أقل من 25 سنة في بغداد والمستنصرية (وأقل من 22 سنة في الفراهيدي).",
      };

      const latencyMs = Date.now() - startedAt;
      await logAgentStep({
        sessionId: ctx.sessionId,
        triageCaseId: ctx.currentTriageCaseId ?? null,
        stepType: AgentStepType.TOOL_RESULT,
        toolName,
        summaryAr: `استرجاع سياسة الكلية الرسمية (${args.topic}).`,
        payload: { topic: args.topic, policyAr: policies[args.topic] },
        latencyMs,
      });

      return {
        result: {
          topic: args.topic,
          policyAr: policies[args.topic],
        },
      };
    }

    return {
      result: { error: `Unknown tool: ${toolName}` },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await logAgentStep({
      sessionId: ctx.sessionId,
      triageCaseId: ctx.currentTriageCaseId ?? null,
      stepType: AgentStepType.TOOL_RESULT,
      toolName,
      summaryAr: `تعذّر تنفيذ الأداة ${toolName}: ${message}`,
      payload: { error: message },
      latencyMs: Date.now() - startedAt,
    });
    return {
      result: { error: message },
    };
  }
}
