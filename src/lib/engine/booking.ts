import { prisma } from "@/lib/db";
import {
  AgentStepType,
  AppointmentStatus,
  AppointmentType,
  ClinicalCategory,
  WaitlistStatus,
} from "@/generated/prisma/client";
import { CLINICAL_CATEGORY_RULES } from "@/lib/engine/clinicalRules";
import { isSameUtcDate } from "@/lib/engine/matching";
import { logAgentStep } from "@/lib/engine/logger";

export interface BookScreeningInput {
  triageCaseId: string;
  patientId: string;
  studentId: string;
  shiftId: string;
  scheduledDate: Date;
  totalPlannedSessions?: number;
  sessionId?: string | null;
}

export async function bookScreeningAppointment(input: BookScreeningInput) {
  const startedAt = Date.now();

  const appointment = await prisma.$transaction(async (tx) => {
    const shift = await tx.studentShift.findUnique({
      where: { id: input.shiftId },
      include: {
        student: { include: { clinic: true } },
        appointments: {
          where: {
            status: {
              in: [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED],
            },
          },
        },
      },
    });

    if (!shift || shift.studentId !== input.studentId || !shift.isActive) {
      throw new Error("SHIFT_NOT_AVAILABLE");
    }

    const bookedSameDay = shift.appointments.filter((a) =>
      isSameUtcDate(new Date(a.scheduledDate), input.scheduledDate)
    ).length;

    if (bookedSameDay >= shift.maxPatientsPerShift) {
      throw new Error("SHIFT_SLOT_FULL");
    }

    const created = await tx.appointment.create({
      data: {
        triageCaseId: input.triageCaseId,
        patientId: input.patientId,
        studentId: input.studentId,
        shiftId: input.shiftId,
        appointmentType: AppointmentType.SCREENING,
        sessionNumber: 1,
        totalPlannedSessions: input.totalPlannedSessions ?? 1,
        scheduledDate: input.scheduledDate,
        status: AppointmentStatus.SCHEDULED,
        notifiedAt: new Date(),
      },
      include: {
        patient: true,
        student: { include: { clinic: true } },
        shift: true,
        triageCase: true,
      },
    });

    return created;
  });

  const latencyMs = Date.now() - startedAt;
  const rule = CLINICAL_CATEGORY_RULES[appointment.shift.category];

  await logAgentStep({
    sessionId: input.sessionId ?? null,
    triageCaseId: input.triageCaseId,
    stepType: AgentStepType.TOOL_RESULT,
    toolName: "bookScreeningAppointment",
    summaryAr: `تم تأكيد حجز موعد الفحص المبدئي (Screening) للمريض ${appointment.patient.fullName} مع الطالب ${appointment.student.fullName} في ${appointment.student.clinic.nameAr} (${appointment.shift.dayLabelAr} ${appointment.shift.startTime}–${appointment.shift.endTime}).`,
    payload: {
      appointmentId: appointment.id,
      category: appointment.shift.category,
      categoryLabelAr: rule.labelAr,
      clinicNameAr: appointment.student.clinic.nameAr,
      studentName: appointment.student.fullName,
      scheduledDate: appointment.scheduledDate.toISOString(),
      totalPlannedSessions: appointment.totalPlannedSessions,
    },
    latencyMs,
  });

  return appointment;
}

export interface EnqueueWaitlistInput {
  triageCaseId: string;
  patientId: string;
  targetCategory: ClinicalCategory;
  preferredDistrictAr: string;
  sessionId?: string | null;
}

export async function enqueuePatientToWaitlist(input: EnqueueWaitlistInput) {
  const startedAt = Date.now();

  const patient = await prisma.patient.findUnique({
    where: { id: input.patientId },
  });

  if (!patient) {
    throw new Error("PATIENT_NOT_FOUND");
  }

  const rule = CLINICAL_CATEGORY_RULES[input.targetCategory];
  const categoryPriorityBonus = Math.max(0, rule.priorityWeight - 1.0);
  const priorityScore = Number(
    (patient.reliabilityScore * 0.5 + categoryPriorityBonus * 20 + 30).toFixed(2)
  );

  const entry = await prisma.waitlistEntry.create({
    data: {
      triageCaseId: input.triageCaseId,
      patientId: input.patientId,
      targetCategory: input.targetCategory,
      preferredDistrictAr: input.preferredDistrictAr,
      priorityScore,
      status: WaitlistStatus.WAITING,
    },
    include: {
      patient: true,
      triageCase: true,
    },
  });

  const higherRankedCount = await prisma.waitlistEntry.count({
    where: {
      targetCategory: input.targetCategory,
      status: WaitlistStatus.WAITING,
      OR: [
        { priorityScore: { gt: priorityScore } },
        {
          priorityScore,
          createdAt: { lt: entry.createdAt },
        },
      ],
    },
  });

  const queuePosition = higherRankedCount + 1;
  const latencyMs = Date.now() - startedAt;

  await logAgentStep({
    sessionId: input.sessionId ?? null,
    triageCaseId: input.triageCaseId,
    stepType: AgentStepType.TOOL_RESULT,
    toolName: "enqueuePatientToWaitlist",
    summaryAr: `تم إدراج المريض ${patient.fullName} في قائمة الانتظار الذكية للعيادة (${rule.shortLabelAr}) بالترتيب #${queuePosition} (درجة الأولوية ${priorityScore} — موثوقية ${patient.reliabilityScore}%).`,
    payload: {
      waitlistEntryId: entry.id,
      queuePosition,
      priorityScore,
      reliabilityScore: patient.reliabilityScore,
      targetCategory: input.targetCategory,
    },
    latencyMs,
  });

  return { entry, queuePosition };
}
