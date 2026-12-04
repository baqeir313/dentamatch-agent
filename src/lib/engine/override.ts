import { prisma } from "@/lib/db";
import {
  AgentStepType,
  AppointmentStatus,
  AppointmentType,
  ClinicalCategory,
  ClinicalEligibility,
} from "@/generated/prisma/client";
import { CLINICAL_CATEGORY_RULES } from "@/lib/engine/clinicalRules";
import { findMatchingStudents } from "@/lib/engine/matching";
import { bookScreeningAppointment, enqueuePatientToWaitlist } from "@/lib/engine/booking";
import { triggerAutoBackfill } from "@/lib/engine/backfill";
import { logAgentStep } from "@/lib/engine/logger";

export type ClinicalOverrideDecision = "INDICATED" | "NON_INDICATED" | "REROUTE";

export interface ClinicalOverrideInput {
  appointmentId: string;
  decision: ClinicalOverrideDecision;
  actualCategory?: ClinicalCategory;
  reviewerNotes?: string;
  sessionId?: string | null;
}

export async function clinicalOverrideReroute(input: ClinicalOverrideInput) {
  const startedAt = Date.now();

  const appt = await prisma.appointment.findUnique({
    where: { id: input.appointmentId },
    include: {
      patient: true,
      student: { include: { clinic: true } },
      shift: true,
      triageCase: true,
    },
  });

  if (!appt) {
    throw new Error("APPOINTMENT_NOT_FOUND");
  }

  // BRANCH 1: INDICATED -> Confirm eligibility, complete screening, increment quota, schedule multi-session follow-ups
  if (input.decision === "INDICATED") {
    const plannedSessions = Math.max(
      appt.totalPlannedSessions,
      appt.triageCase.estimatedSessions,
      1
    );

    const followUpIds: string[] = [];

    await prisma.$transaction(async (tx) => {
      await tx.triageCase.update({
        where: { id: appt.triageCaseId },
        data: {
          eligibility: ClinicalEligibility.INDICATED,
          needsHitlReview: false,
          reviewerNotes: input.reviewerNotes ?? appt.triageCase.reviewerNotes,
        },
      });

      await tx.appointment.update({
        where: { id: appt.id },
        data: {
          status: AppointmentStatus.COMPLETED,
        },
      });

      await tx.patient.update({
        where: { id: appt.patientId },
        data: {
          completedVisits: { increment: 1 },
          reliabilityScore: Math.min(100, appt.patient.reliabilityScore + 5),
        },
      });

      await tx.studentRequirement.upsert({
        where: {
          studentId_category: {
            studentId: appt.studentId,
            category: appt.shift.category,
          },
        },
        update: {
          completedCount: { increment: 1 },
        },
        create: {
          studentId: appt.studentId,
          category: appt.shift.category,
          requiredCount: 5,
          completedCount: 1,
        },
      });

      // Automatically schedule follow-up TREATMENT_SESSION visits on subsequent weeks of the student's fixed shift
      if (plannedSessions > 1) {
        for (let sessionNum = 2; sessionNum <= plannedSessions; sessionNum++) {
          const nextDate = new Date(appt.scheduledDate);
          nextDate.setUTCDate(nextDate.getUTCDate() + (sessionNum - 1) * 7);
          const followUp = await tx.appointment.create({
            data: {
              triageCaseId: appt.triageCaseId,
              patientId: appt.patientId,
              studentId: appt.studentId,
              shiftId: appt.shiftId,
              appointmentType: AppointmentType.TREATMENT_SESSION,
              sessionNumber: sessionNum,
              totalPlannedSessions: plannedSessions,
              scheduledDate: nextDate,
              status: AppointmentStatus.CONFIRMED,
              notifiedAt: new Date(),
            },
          });
          followUpIds.push(followUp.id);
        }
      }
    });

    const latencyMs = Date.now() - startedAt;
    const summaryAr =
      followUpIds.length > 0
        ? `تم اعتماد صلاحية الحالة (Indicated) للمريض ${appt.patient.fullName} مع الطالب ${appt.student.fullName}، وتحديث رصيد التخرج، وجدولة ${followUpIds.length} جلسات علاجية لاحقة تلقائياً على نفس شفت الطالب الثابت.`
        : `تم اعتماد صلاحية الحالة (Indicated) وإتمام الفحص للمريض ${appt.patient.fullName} مع الطالب ${appt.student.fullName} وتحديث رصيد متطلبات التخرج.`;

    await logAgentStep({
      sessionId: input.sessionId ?? null,
      triageCaseId: appt.triageCaseId,
      stepType: AgentStepType.CLINICAL_OVERRIDE,
      toolName: "clinicalOverrideReroute",
      summaryAr,
      payload: {
        decision: "INDICATED",
        appointmentId: appt.id,
        followUpSessionIds: followUpIds,
        totalPlannedSessions: plannedSessions,
      },
      latencyMs,
    });

    return {
      decision: "INDICATED" as const,
      appointmentId: appt.id,
      followUpSessionIds: followUpIds,
      summaryAr,
      backfill: null,
      reroutedAppointmentId: null,
    };
  }

  // BRANCH 2: NON_INDICATED -> Mark Non-Indicated, free chair, trigger Auto-Backfill
  if (input.decision === "NON_INDICATED") {
    await prisma.triageCase.update({
      where: { id: appt.triageCaseId },
      data: {
        eligibility: ClinicalEligibility.NON_INDICATED,
        needsHitlReview: false,
        reviewerNotes:
          input.reviewerNotes ??
          "الحالة غير مطابقة لشروط هذه العيادة التعليمية بعد الفحص السريري.",
      },
    });

    await prisma.appointment.update({
      where: { id: appt.id },
      data: {
        status: AppointmentStatus.CANCELLED_BY_STUDENT,
        cancellationReason: input.reviewerNotes ?? "غير مطابقة للشروط (Non-Indicated)",
      },
    });

    const backfill = await triggerAutoBackfill({
      appointmentId: appt.id,
      cancelledBy: "STUDENT",
      reason: "تحرير الكرسي بعد قرار عدم المطابقة السريرية (Non-Indicated)",
      sessionId: input.sessionId ?? null,
      skipStatusUpdate: true,
    });

    const latencyMs = Date.now() - startedAt;
    const summaryAr = `تم تسجيل الحالة كغير مطابقة (Non-Indicated) وتحرير كرسي الطالب ${appt.student.fullName}. ${backfill.notificationAr}`;

    await logAgentStep({
      sessionId: input.sessionId ?? null,
      triageCaseId: appt.triageCaseId,
      stepType: AgentStepType.CLINICAL_OVERRIDE,
      toolName: "clinicalOverrideReroute",
      summaryAr,
      payload: {
        decision: "NON_INDICATED",
        appointmentId: appt.id,
        backfillPromoted: backfill.promoted,
        promotedPatient: backfill.promotedAppointment?.patientName ?? null,
      },
      latencyMs,
    });

    return {
      decision: "NON_INDICATED" as const,
      appointmentId: appt.id,
      followUpSessionIds: [],
      summaryAr,
      backfill,
      reroutedAppointmentId: null,
    };
  }

  // BRANCH 3: REROUTE -> Reclassify to actualCategory, prefer SAME clinic, book/waitlist patient, backfill freed chair
  if (!input.actualCategory || input.actualCategory === ClinicalCategory.Y5_ORTHO_EXCLUDED) {
    throw new Error("VALID_ACTUAL_CATEGORY_REQUIRED");
  }

  const targetRule = CLINICAL_CATEGORY_RULES[input.actualCategory];

  await prisma.triageCase.update({
    where: { id: appt.triageCaseId },
    data: {
      suspectedCategory: input.actualCategory,
      estimatedSessions: targetRule.estimatedSessions,
      needsHitlReview: false,
      reviewerNotes:
        input.reviewerNotes ??
        `إعادة توجيه سريري بعد الفحص المبدئي إلى ${targetRule.labelAr}`,
    },
  });

  await prisma.appointment.update({
    where: { id: appt.id },
    data: {
      status: AppointmentStatus.REROUTED,
      cancellationReason: `إعادة توجيه إلى ${targetRule.shortLabelAr}`,
    },
  });

  // Prefer SAME clinic first
  const matches = await findMatchingStudents({
    category: input.actualCategory,
    patientDistrictAr: appt.patient.districtAr,
    patientAge: appt.patient.age,
    isChild: appt.triageCase.isChild,
    preferredClinicId: appt.student.clinicId,
    excludeStudentId: appt.studentId,
    limit: 3,
  });

  let reroutedAppointmentId: string | null = null;
  let rerouteDetailAr = "";

  if (matches.length > 0) {
    const best = matches[0];
    const newAppt = await bookScreeningAppointment({
      triageCaseId: appt.triageCaseId,
      patientId: appt.patientId,
      studentId: best.studentId,
      shiftId: best.shiftId,
      scheduledDate: best.nextAvailableDate,
      totalPlannedSessions: targetRule.estimatedSessions,
      sessionId: input.sessionId ?? null,
    });
    reroutedAppointmentId = newAppt.id;
    rerouteDetailAr = `تم تحويل المريض ${appt.patient.fullName} تلقائياً إلى الطالب ${best.studentName} (${best.clinicNameAr} — ${best.dayLabelAr} ${best.startTime}–${best.endTime}).`;
  } else {
    const wl = await enqueuePatientToWaitlist({
      triageCaseId: appt.triageCaseId,
      patientId: appt.patientId,
      targetCategory: input.actualCategory,
      preferredDistrictAr: appt.patient.districtAr,
      sessionId: input.sessionId ?? null,
    });
    rerouteDetailAr = `تم إدراج المريض ${appt.patient.fullName} بأولوية عالية في قائمة انتظار ${targetRule.shortLabelAr} (الترتيب #${wl.queuePosition}).`;
  }

  // Trigger Auto-Backfill on the original freed student chair
  const backfill = await triggerAutoBackfill({
    appointmentId: appt.id,
    cancelledBy: "STUDENT",
    reason: `تحرير الكرسي بعد إعادة توجيه الحالة إلى ${targetRule.shortLabelAr}`,
    sessionId: input.sessionId ?? null,
    skipStatusUpdate: true,
  });

  const latencyMs = Date.now() - startedAt;
  const summaryAr = `تم تنفيذ التجاوز وإعادة التوجيه السريري إلى ${targetRule.shortLabelAr}. ${rerouteDetailAr} ${backfill.notificationAr}`;

  await logAgentStep({
    sessionId: input.sessionId ?? null,
    triageCaseId: appt.triageCaseId,
    stepType: AgentStepType.CLINICAL_OVERRIDE,
    toolName: "clinicalOverrideReroute",
    summaryAr,
    payload: {
      decision: "REROUTE",
      originalAppointmentId: appt.id,
      actualCategory: input.actualCategory,
      reroutedAppointmentId,
      backfillPromoted: backfill.promoted,
      promotedPatient: backfill.promotedAppointment?.patientName ?? null,
    },
    latencyMs,
  });

  return {
    decision: "REROUTE" as const,
    appointmentId: appt.id,
    followUpSessionIds: [],
    summaryAr,
    backfill,
    reroutedAppointmentId,
  };
}
