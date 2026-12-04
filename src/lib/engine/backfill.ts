import { prisma } from "@/lib/db";
import {
  AgentStepType,
  AppointmentStatus,
  AppointmentType,
  WaitlistStatus,
} from "@/generated/prisma/client";
import { CLINICAL_CATEGORY_RULES } from "@/lib/engine/clinicalRules";
import { logAgentStep } from "@/lib/engine/logger";

export type CancelledByActor = "PATIENT" | "NO_SHOW" | "STUDENT";

export interface TriggerAutoBackfillInput {
  appointmentId: string;
  cancelledBy: CancelledByActor;
  reason?: string;
  sessionId?: string | null;
  skipStatusUpdate?: boolean;
}

export interface AutoBackfillResult {
  cancelledAppointmentId: string;
  previousPatientName: string;
  previousPatientNewReliability: number;
  reliabilityDelta: number;
  promoted: boolean;
  promotedAppointment: {
    id: string;
    patientName: string;
    patientPhone: string;
    patientReliabilityScore: number;
    studentName: string;
    clinicNameAr: string;
    dayLabelAr: string;
    timeRange: string;
    scheduledDate: string;
    waitlistEntryId: string;
    priorityScore: number;
  } | null;
  notificationAr: string;
  latencyMs: number;
}

export async function triggerAutoBackfill(
  input: TriggerAutoBackfillInput
): Promise<AutoBackfillResult> {
  const startedAt = Date.now();

  const txResult = await prisma.$transaction(async (tx) => {
    const appt = await tx.appointment.findUnique({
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

    const nextStatus: AppointmentStatus =
      input.cancelledBy === "NO_SHOW"
        ? AppointmentStatus.NO_SHOW
        : input.cancelledBy === "STUDENT"
        ? AppointmentStatus.CANCELLED_BY_STUDENT
        : AppointmentStatus.CANCELLED_BY_PATIENT;

    if (!input.skipStatusUpdate) {
      await tx.appointment.update({
        where: { id: appt.id },
        data: {
          status: nextStatus,
          cancellationReason:
            input.reason ??
            (input.cancelledBy === "NO_SHOW"
              ? "تغيب المريض عن الموعد (No-Show)"
              : input.cancelledBy === "STUDENT"
              ? "تحرير الكرسي من العيادة التعليمية"
              : "اعتذار طارئ من المريض قبل الموعد"),
        },
      });
    }

    // Apply reliability penalty strictly on patient cancel or no-show
    let reliabilityDelta = 0;
    let updatedReliability = appt.patient.reliabilityScore;
    if (input.cancelledBy === "PATIENT" || input.cancelledBy === "NO_SHOW") {
      reliabilityDelta = input.cancelledBy === "NO_SHOW" ? -25 : -15;
      updatedReliability = Math.max(10, appt.patient.reliabilityScore + reliabilityDelta);
      await tx.patient.update({
        where: { id: appt.patientId },
        data: {
          reliabilityScore: updatedReliability,
          cancelledCount:
            input.cancelledBy === "PATIENT"
              ? { increment: 1 }
              : appt.patient.cancelledCount,
          noShowCount:
            input.cancelledBy === "NO_SHOW"
              ? { increment: 1 }
              : appt.patient.noShowCount,
        },
      });
    }

    // Find highest-ranked WAITING patient matching the freed shift's exact clinical category
    const nextCandidate = await tx.waitlistEntry.findFirst({
      where: {
        targetCategory: appt.shift.category,
        status: WaitlistStatus.WAITING,
        patientId: { not: appt.patientId },
      },
      orderBy: [{ priorityScore: "desc" }, { createdAt: "asc" }],
      include: {
        patient: true,
        triageCase: true,
      },
    });

    if (!nextCandidate) {
      return {
        appt,
        updatedReliability,
        reliabilityDelta,
        promotedAppointment: null,
        promotedEntry: null,
      };
    }

    // Atomically create replacement appointment on the exact freed chair & fixed shift
    const replacement = await tx.appointment.create({
      data: {
        triageCaseId: nextCandidate.triageCaseId,
        patientId: nextCandidate.patientId,
        studentId: appt.studentId,
        shiftId: appt.shiftId,
        appointmentType: AppointmentType.SCREENING,
        sessionNumber: 1,
        totalPlannedSessions: nextCandidate.triageCase.estimatedSessions || 1,
        scheduledDate: appt.scheduledDate,
        status: AppointmentStatus.CONFIRMED,
        notifiedAt: new Date(),
      },
      include: {
        patient: true,
        student: { include: { clinic: true } },
        shift: true,
      },
    });

    const promotedEntry = await tx.waitlistEntry.update({
      where: { id: nextCandidate.id },
      data: {
        status: WaitlistStatus.PROMOTED,
        promotedAppointmentId: replacement.id,
      },
    });

    return {
      appt,
      updatedReliability,
      reliabilityDelta,
      promotedAppointment: replacement,
      promotedEntry,
    };
  });

  const latencyMs = Date.now() - startedAt;
  const rule = CLINICAL_CATEGORY_RULES[txResult.appt.shift.category];

  const notificationAr = txResult.promotedAppointment
    ? `تم تعويض كرسي الطالب ${txResult.appt.student.fullName} تلقائياً خلال ${latencyMs}ms: تمت ترقية المريض ${txResult.promotedAppointment.patient.fullName} (الأولوية #1 — موثوقية ${txResult.promotedAppointment.patient.reliabilityScore}%) من قائمة الانتظار إلى شفت ${txResult.appt.shift.dayLabelAr} (${txResult.appt.shift.startTime}–${txResult.appt.shift.endTime}) في ${txResult.appt.student.clinic.nameAr}.`
    : `تم إلغاء الموعد وتحرير كرسي الطالب ${txResult.appt.student.fullName} (${rule.shortLabelAr})؛ لا يوجد حالياً مرضى في قائمة الانتظار لهذه الفئة.`;

  await logAgentStep({
    sessionId: input.sessionId ?? null,
    triageCaseId: txResult.promotedAppointment?.triageCaseId ?? txResult.appt.triageCaseId,
    stepType: AgentStepType.AUTO_BACKFILL,
    toolName: "triggerAutoBackfill",
    summaryAr: notificationAr,
    payload: {
      cancelledAppointmentId: txResult.appt.id,
      cancelledBy: input.cancelledBy,
      previousPatient: txResult.appt.patient.fullName,
      reliabilityDelta: txResult.reliabilityDelta,
      previousPatientNewReliability: txResult.updatedReliability,
      promoted: Boolean(txResult.promotedAppointment),
      promotedAppointmentId: txResult.promotedAppointment?.id ?? null,
      promotedPatientName: txResult.promotedAppointment?.patient.fullName ?? null,
      promotedWaitlistEntryId: txResult.promotedEntry?.id ?? null,
      freedShift: `${txResult.appt.shift.dayLabelAr} ${txResult.appt.shift.startTime}-${txResult.appt.shift.endTime}`,
      latencyMs,
    },
    latencyMs,
  });

  return {
    cancelledAppointmentId: txResult.appt.id,
    previousPatientName: txResult.appt.patient.fullName,
    previousPatientNewReliability: txResult.updatedReliability,
    reliabilityDelta: txResult.reliabilityDelta,
    promoted: Boolean(txResult.promotedAppointment),
    promotedAppointment: txResult.promotedAppointment
      ? {
          id: txResult.promotedAppointment.id,
          patientName: txResult.promotedAppointment.patient.fullName,
          patientPhone: txResult.promotedAppointment.patient.phone,
          patientReliabilityScore: txResult.promotedAppointment.patient.reliabilityScore,
          studentName: txResult.promotedAppointment.student.fullName,
          clinicNameAr: txResult.promotedAppointment.student.clinic.nameAr,
          dayLabelAr: txResult.promotedAppointment.shift.dayLabelAr,
          timeRange: `${txResult.promotedAppointment.shift.startTime}–${txResult.promotedAppointment.shift.endTime}`,
          scheduledDate: txResult.promotedAppointment.scheduledDate.toISOString(),
          waitlistEntryId: txResult.promotedEntry!.id,
          priorityScore: txResult.promotedEntry!.priorityScore,
        }
      : null,
    notificationAr,
    latencyMs,
  };
}
