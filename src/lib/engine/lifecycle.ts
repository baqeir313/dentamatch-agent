import { prisma } from "@/lib/db";
import {
  AgentStepType,
  AppointmentStatus,
  AppointmentType,
  ClinicalEligibility,
} from "@/generated/prisma/client";
import { logAgentStep } from "@/lib/engine/logger";

export interface ConfirmIndicatedInput {
  appointmentId: string;
  totalPlannedSessions?: number;
  reviewerNotes?: string;
  sessionId?: string | null;
}

/**
 * Stage 2 Separated Lifecycle:
 * Confirming a screening case as INDICATED transitions the appointment into IN_TREATMENT (Session 1 of N).
 * CRITICAL: Does NOT increment StudentRequirement.completedCount! Only COMPLETE_TREATMENT does.
 */
export async function confirmIndicatedAndStartTreatment(
  input: ConfirmIndicatedInput
) {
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

  const plannedSessions = Math.max(
    input.totalPlannedSessions ?? 0,
    appt.totalPlannedSessions,
    appt.triageCase.estimatedSessions,
    1
  );

  const updated = await prisma.$transaction(async (tx) => {
    await tx.triageCase.update({
      where: { id: appt.triageCaseId },
      data: {
        eligibility: ClinicalEligibility.INDICATED,
        needsHitlReview: false,
        estimatedSessions: plannedSessions,
        reviewerNotes:
          input.reviewerNotes ??
          appt.triageCase.reviewerNotes ??
          "تم فحص الحالة واعتماد صلاحيتها (Indicated) وبدء الجلسات العلاجية.",
      },
    });

    return tx.appointment.update({
      where: { id: appt.id },
      data: {
        status: AppointmentStatus.IN_TREATMENT,
        appointmentType: AppointmentType.TREATMENT_SESSION,
        sessionNumber: 1,
        totalPlannedSessions: plannedSessions,
        humanEscalationRequired: false,
      },
      include: {
        patient: true,
        student: { include: { clinic: true } },
        shift: true,
        triageCase: true,
      },
    });
  }, { maxWait: 10_000, timeout: 20_000 });

  const latencyMs = Date.now() - startedAt;
  const summaryAr = `تم اعتماد صلاحية الحالة (Indicated) ونقل المريض ${updated.patient.fullName} إلى مرحلة العلاج الفعلي (IN_TREATMENT — الجلسة 1 من ${plannedSessions}). لن يُضاف رصيد التخرج إلا بعد إتمام العلاج بالكامل.`;

  await logAgentStep({
    sessionId: input.sessionId ?? null,
    triageCaseId: updated.triageCaseId,
    stepType: AgentStepType.CLINICAL_OVERRIDE,
    toolName: "confirmIndicatedAndStartTreatment",
    summaryAr,
    payload: {
      appointmentId: updated.id,
      status: updated.status,
      sessionNumber: 1,
      totalPlannedSessions: plannedSessions,
      requirementIncremented: false,
    },
    latencyMs,
  });

  return {
    appointment: updated,
    summaryAr,
    latencyMs,
  };
}

export type SessionActionMode =
  | "NEXT_SESSION"
  | "LAB_REDO"
  | "COMPLETE_TREATMENT";

export interface AdvanceSessionInput {
  appointmentId: string;
  mode: SessionActionMode;
  reason?: string;
  sessionId?: string | null;
}

export async function advanceTreatmentSession(input: AdvanceSessionInput) {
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

  if (input.mode === "NEXT_SESSION") {
    const nextSession = Math.min(appt.totalPlannedSessions, appt.sessionNumber + 1);
    const nextDate = new Date(appt.scheduledDate);
    nextDate.setUTCDate(nextDate.getUTCDate() + 7);

    const updated = await prisma.appointment.update({
      where: { id: appt.id },
      data: {
        status: AppointmentStatus.IN_TREATMENT,
        appointmentType: AppointmentType.TREATMENT_SESSION,
        sessionNumber: nextSession,
        scheduledDate: nextDate,
      },
      include: { patient: true, student: true, shift: true },
    });

    const summaryAr = `تمت جدولة الجلسة العلاجية ${nextSession} من ${appt.totalPlannedSessions} للمريض ${appt.patient.fullName} على نفس الشفت الثابت (${appt.shift.dayLabelAr} ${nextDate.toISOString().slice(0, 10)}).`;

    await logAgentStep({
      sessionId: input.sessionId ?? null,
      triageCaseId: appt.triageCaseId,
      stepType: AgentStepType.CLINICAL_OVERRIDE,
      toolName: "advanceTreatmentSession:NEXT_SESSION",
      summaryAr,
      payload: {
        appointmentId: appt.id,
        sessionNumber: nextSession,
        totalPlannedSessions: appt.totalPlannedSessions,
        scheduledDate: nextDate.toISOString(),
        requirementIncremented: false,
      },
      latencyMs: Date.now() - startedAt,
    });

    return { mode: input.mode, appointment: updated, summaryAr, requirementIncremented: false };
  }

  if (input.mode === "LAB_REDO") {
    const nextDate = new Date(appt.scheduledDate);
    nextDate.setUTCDate(nextDate.getUTCDate() + 7);
    const reasonText =
      input.reason?.trim() || "إعادة طبعة / تعديل عمل المختبر (+7 أيام على نفس الشفت الثابت)";

    const updated = await prisma.appointment.update({
      where: { id: appt.id },
      data: {
        status: AppointmentStatus.IN_TREATMENT,
        labRedoCount: { increment: 1 },
        lastLabRedoReason: reasonText,
        scheduledDate: nextDate,
      },
      include: { patient: true, student: true, shift: true },
    });

    const summaryAr = `تم تسجيل إعادة جلسة/خطأ مختبر (Lab Redo #${updated.labRedoCount}) للمريض ${appt.patient.fullName}: تم ترحيل الموعد +7 أيام (${nextDate.toISOString().slice(0, 10)}) مع الإبقاء على الجلسة ${appt.sessionNumber}/${appt.totalPlannedSessions} دون التأثير على رصيد التخرج.`;

    await logAgentStep({
      sessionId: input.sessionId ?? null,
      triageCaseId: appt.triageCaseId,
      stepType: AgentStepType.CLINICAL_OVERRIDE,
      toolName: "advanceTreatmentSession:LAB_REDO",
      summaryAr,
      payload: {
        appointmentId: appt.id,
        sessionNumber: appt.sessionNumber,
        labRedoCount: updated.labRedoCount,
        lastLabRedoReason: reasonText,
        scheduledDate: nextDate.toISOString(),
        requirementIncremented: false,
      },
      latencyMs: Date.now() - startedAt,
    });

    return { mode: input.mode, appointment: updated, summaryAr, requirementIncremented: false };
  }

  // COMPLETE_TREATMENT — ONLY HERE do we increment StudentRequirement.completedCount + 1!
  const txResult = await prisma.$transaction(async (tx) => {
    const updatedAppt = await tx.appointment.update({
      where: { id: appt.id },
      data: {
        status: AppointmentStatus.COMPLETED,
        sessionNumber: appt.totalPlannedSessions,
      },
      include: { patient: true, student: true, shift: true },
    });

    await tx.triageCase.update({
      where: { id: appt.triageCaseId },
      data: { eligibility: ClinicalEligibility.INDICATED },
    });

    await tx.patient.update({
      where: { id: appt.patientId },
      data: {
        completedVisits: { increment: 1 },
        reliabilityScore: Math.min(100, appt.patient.reliabilityScore + 5),
      },
    });

    const requirement = await tx.studentRequirement.upsert({
      where: {
        studentId_category: {
          studentId: appt.studentId,
          category: appt.shift.category,
        },
      },
      update: { completedCount: { increment: 1 } },
      create: {
        studentId: appt.studentId,
        category: appt.shift.category,
        requiredCount: 5,
        completedCount: 1,
      },
    });

    return { updatedAppt, requirement };
  }, { maxWait: 10_000, timeout: 20_000 });

  const summaryAr = `تم إتمام خطة العلاج بالكامل للمريض ${appt.patient.fullName} مع الطالب ${appt.student.fullName} — تم احتساب (+1) في متطلبات التخرج ليصبح الرصيد (${txResult.requirement.completedCount}/${txResult.requirement.requiredCount}).`;

  await logAgentStep({
    sessionId: input.sessionId ?? null,
    triageCaseId: appt.triageCaseId,
    stepType: AgentStepType.CLINICAL_OVERRIDE,
    toolName: "advanceTreatmentSession:COMPLETE_TREATMENT",
    summaryAr,
    payload: {
      appointmentId: appt.id,
      status: AppointmentStatus.COMPLETED,
      requirementIncremented: true,
      completedCount: txResult.requirement.completedCount,
      requiredCount: txResult.requirement.requiredCount,
    },
    latencyMs: Date.now() - startedAt,
  });

  return {
    mode: input.mode,
    appointment: txResult.updatedAppt,
    requirement: txResult.requirement,
    summaryAr,
    requirementIncremented: true,
  };
}
