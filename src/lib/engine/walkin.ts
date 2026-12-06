import { prisma } from "@/lib/db";
import {
  AgentStepType,
  AppointmentStatus,
  AppointmentType,
  BackfillTier,
  ClinicalCategory,
  ClinicalEligibility,
  ToothRegion,
  VerificationStatus,
} from "@/generated/prisma/client";
import { CLINICAL_CATEGORY_RULES } from "@/lib/engine/clinicalRules";
import { logAgentStep } from "@/lib/engine/logger";

export type WalkinSourceType = "COMPANION_PLUS_ONE" | "RADIOLOGY_WALKIN";

export interface MatchInstantWalkinInput {
  clinicId: string;
  category: ClinicalCategory;
  sourceType: WalkinSourceType;
  guestName?: string;
  notes?: string;
  sessionId?: string | null;
}

export async function matchInstantWalkin(input: MatchInstantWalkinInput) {
  const startedAt = Date.now();

  if (input.category === ClinicalCategory.Y5_ORTHO_EXCLUDED) {
    throw new Error("ORTHO_EXCLUDED");
  }

  const rule = CLINICAL_CATEGORY_RULES[input.category];

  // Find verified students in the SAME clinic with an active shift for this category
  const candidateShifts = await prisma.studentShift.findMany({
    where: {
      category: input.category,
      isActive: true,
      student: {
        clinicId: input.clinicId,
        verificationStatus: VerificationStatus.VERIFIED,
      },
    },
    include: {
      student: {
        include: {
          clinic: true,
          requirements: true,
        },
      },
      appointments: {
        where: {
          status: {
            in: [
              AppointmentStatus.SCHEDULED,
              AppointmentStatus.CONFIRMED,
              AppointmentStatus.IN_TREATMENT,
            ],
          },
        },
      },
    },
  });

  if (candidateShifts.length === 0) {
    throw new Error("NO_VERIFIED_STUDENT_IN_CLINIC_FOR_CATEGORY");
  }

  // Rank by highest remaining graduation quota, then lowest current active load
  const ranked = candidateShifts
    .map((shift) => {
      const req = shift.student.requirements.find((r) => r.category === shift.category);
      const remainingQuota = Math.max(0, (req?.requiredCount ?? 5) - (req?.completedCount ?? 0));
      const activeCount = shift.appointments.length;
      return { shift, remainingQuota, activeCount };
    })
    .sort((a, b) => {
      if (b.remainingQuota !== a.remainingQuota) return b.remainingQuota - a.remainingQuota;
      return a.activeCount - b.activeCount;
    });

  const best = ranked[0];
  const sourceLabelAr =
    input.sourceType === "COMPANION_PLUS_ONE"
      ? "مرافق مريض حاضر في العيادة (Plus-One)"
      : "مراجع محوّل من قسم الأشعة (Radiology Walk-in)";

  const guestDisplayName =
    (input.guestName || "").trim() ||
    (input.sourceType === "COMPANION_PLUS_ONE" ? "مرافق مراجع حاضر الآن" : "مراجع من قسم الأشعة");

  const uniqueWalkinPhone = `07799${Date.now().toString().slice(-6)}`;
  const now = new Date();

  const created = await prisma.$transaction(async (tx) => {
    const patient = await tx.patient.create({
      data: {
        fullName: guestDisplayName,
        phone: uniqueWalkinPhone,
        age: input.category === ClinicalCategory.Y5_PEDO ? 9 : 28,
        districtAr: best.shift.student.clinic.districtAr,
        reliabilityScore: 100,
      },
    });

    const triageCase = await tx.triageCase.create({
      data: {
        patientId: patient.id,
        rawComplaint: `${sourceLabelAr} — ${input.notes?.trim() || rule.labelAr}`,
        clinicalSummaryAr: `تحويل فوري من داخل الكلية (${sourceLabelAr}): ${input.notes?.trim() || rule.shortLabelAr}`,
        suspectedCategory: input.category,
        toothRegion: ToothRegion.UNKNOWN,
        isChild: input.category === ClinicalCategory.Y5_PEDO,
        eligibility: ClinicalEligibility.PENDING_SCREENING,
        estimatedSessions: rule.estimatedSessions,
        multiSessionCommitted: true,
      },
    });

    const appointment = await tx.appointment.create({
      data: {
        triageCaseId: triageCase.id,
        patientId: patient.id,
        studentId: best.shift.student.id,
        shiftId: best.shift.id,
        appointmentType: AppointmentType.SCREENING,
        sessionNumber: 1,
        totalPlannedSessions: rule.estimatedSessions,
        scheduledDate: now,
        status: AppointmentStatus.CONFIRMED,
        gateArrivedAt: now,
        notifiedAt: now,
        backfillTierUsed: BackfillTier.WALKIN_INSTANT,
      },
      include: {
        patient: true,
        student: { include: { clinic: true } },
        shift: true,
      },
    });

    return { patient, triageCase, appointment };
  }, { maxWait: 10_000, timeout: 20_000 });

  const latencyMs = Date.now() - startedAt;
  const summaryAr = `تحويل فوري ناجح (${sourceLabelAr}): تم توجيه ${guestDisplayName} مباشرة إلى الزميل ${best.shift.student.fullName} (أعلى احتياج تخرج: متبقي ${best.remainingQuota} حالات) في ${best.shift.student.clinic.nameAr} لعيادة ${rule.shortLabelAr}.`;

  await logAgentStep({
    sessionId: input.sessionId ?? null,
    triageCaseId: created.triageCase.id,
    stepType: AgentStepType.WALKIN_REFERRAL,
    toolName: "matchInstantWalkin",
    summaryAr,
    payload: {
      sourceType: input.sourceType,
      appointmentId: created.appointment.id,
      matchedStudentId: best.shift.student.id,
      matchedStudentName: best.shift.student.fullName,
      remainingQuota: best.remainingQuota,
      clinicNameAr: best.shift.student.clinic.nameAr,
      category: input.category,
    },
    latencyMs,
  });

  return {
    appointment: created.appointment,
    matchedStudentName: best.shift.student.fullName,
    matchedStudentGroup: best.shift.student.groupName,
    clinicNameAr: best.shift.student.clinic.nameAr,
    remainingQuota: best.remainingQuota,
    summaryAr,
    latencyMs,
  };
}
