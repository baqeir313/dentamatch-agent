import { prisma } from "@/lib/db";
import {
  AgentStepType,
  AppointmentStatus,
  AppointmentType,
  ClinicalCategory,
  WaitlistStatus,
  WaitlistTier,
} from "@/generated/prisma/client";
import { CLINICAL_CATEGORY_RULES } from "@/lib/engine/clinicalRules";
import { isSameUtcDate } from "@/lib/engine/matching";
import { recordAgentStep, type PendingAgentLog } from "@/lib/engine/logger";

export async function refreshPatientMultiClinicFlag(patientId: string): Promise<boolean> {
  const cases = await prisma.triageCase.findMany({
    where: { patientId },
    select: { suspectedCategory: true, hasMultipleAffectedTeeth: true },
  });

  const distinctCategories = new Set(cases.map((c) => c.suspectedCategory));
  const hasMultipleTeeth = cases.some((c) => c.hasMultipleAffectedTeeth);
  const isMultiClinic = distinctCategories.size > 1 || hasMultipleTeeth;

  if (isMultiClinic) {
    await prisma.patient.update({
      where: { id: patientId },
      data: { isMultiClinic: true },
    });
  }

  return isMultiClinic;
}

export interface BookScreeningInput {
  triageCaseId: string;
  patientId: string;
  studentId: string;
  shiftId: string;
  scheduledDate: Date;
  totalPlannedSessions?: number;
  sessionId?: string | null;
  pendingLogs?: PendingAgentLog[];
  knownIsMultiClinic?: boolean;
}

export async function bookScreeningAppointment(input: BookScreeningInput) {
  const startedAt = Date.now();

  const appointment = await prisma.$transaction(async (tx) => {
    const shift = await tx.studentShift.findUnique({
      where: { id: input.shiftId },
      select: {
        id: true,
        studentId: true,
        isActive: true,
        maxPatientsPerShift: true,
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
          select: { scheduledDate: true },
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
        patient: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            isMultiClinic: true,
          },
        },
        student: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            showPhoneToConfirmedPatients: true,
            clinic: {
              select: {
                id: true,
                nameAr: true,
                feePolicyAr: true,
                gateProtocolAr: true,
              },
            },
          },
        },
        shift: {
          select: {
            id: true,
            category: true,
            dayLabelAr: true,
            startTime: true,
            endTime: true,
          },
        },
      },
    });

    return created;
  }, { maxWait: 10_000, timeout: 20_000 });

  // Multi-Clinic Patient Detection (skip duplicate query if caller already refreshed)
  const isMultiClinic =
    typeof input.knownIsMultiClinic === "boolean"
      ? input.knownIsMultiClinic
      : await refreshPatientMultiClinicFlag(input.patientId);

  const latencyMs = Date.now() - startedAt;
  const rule = CLINICAL_CATEGORY_RULES[appointment.shift.category];

  await recordAgentStep(
    {
      sessionId: input.sessionId ?? null,
      triageCaseId: input.triageCaseId,
      stepType: AgentStepType.TOOL_RESULT,
      toolName: "bookScreeningAppointment",
      summaryAr: `تم تأكيد حجز موعد الفحص المبدئي (Screening) للمريض ${appointment.patient.fullName} مع الطالب ${appointment.student.fullName} في ${appointment.student.clinic.nameAr} (${appointment.shift.dayLabelAr} ${appointment.shift.startTime}–${appointment.shift.endTime}).${isMultiClinic ? " [مراجع متعدد العيادات Multi-Clinic]" : ""}`,
      payload: {
        appointmentId: appointment.id,
        shiftId: appointment.shiftId,
        studentId: appointment.studentId,
        category: appointment.shift.category,
        categoryLabelAr: rule.labelAr,
        clinicNameAr: appointment.student.clinic.nameAr,
        studentName: appointment.student.fullName,
        scheduledDate: appointment.scheduledDate.toISOString(),
        totalPlannedSessions: appointment.totalPlannedSessions,
        isMultiClinic,
      },
      latencyMs,
    },
    input.pendingLogs
  );

  return appointment;
}

export interface EnqueueWaitlistInput {
  triageCaseId: string;
  patientId: string;
  targetCategory: ClinicalCategory;
  preferredDistrictAr: string;
  tier?: WaitlistTier;
  campusRoleLabelAr?: string | null;
  sessionId?: string | null;
  pendingLogs?: PendingAgentLog[];
  knownIsMultiClinic?: boolean;
}

export async function enqueuePatientToWaitlist(input: EnqueueWaitlistInput) {
  const startedAt = Date.now();

  const patient = await prisma.patient.findUnique({
    where: { id: input.patientId },
    select: { id: true, fullName: true, reliabilityScore: true },
  });

  if (!patient) {
    throw new Error("PATIENT_NOT_FOUND");
  }

  const rule = CLINICAL_CATEGORY_RULES[input.targetCategory];
  const categoryPriorityBonus = Math.max(0, rule.priorityWeight - 1.0);
  const priorityScore = Number(
    (patient.reliabilityScore * 0.5 + categoryPriorityBonus * 20 + 30).toFixed(2)
  );
  const tier = input.tier ?? WaitlistTier.EXTERNAL;

  const entry = await prisma.waitlistEntry.create({
    data: {
      triageCaseId: input.triageCaseId,
      patientId: input.patientId,
      targetCategory: input.targetCategory,
      preferredDistrictAr: input.preferredDistrictAr,
      priorityScore,
      tier,
      campusRoleLabelAr: input.campusRoleLabelAr ?? null,
      status: WaitlistStatus.WAITING,
    },
    select: {
      id: true,
      triageCaseId: true,
      patientId: true,
      targetCategory: true,
      preferredDistrictAr: true,
      priorityScore: true,
      tier: true,
      campusRoleLabelAr: true,
      status: true,
      createdAt: true,
    },
  });

  const [, higherRankedCount] = await Promise.all([
    typeof input.knownIsMultiClinic === "boolean"
      ? Promise.resolve(input.knownIsMultiClinic)
      : refreshPatientMultiClinicFlag(input.patientId),
    prisma.waitlistEntry.count({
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
    }),
  ]);

  const queuePosition = higherRankedCount + 1;
  const latencyMs = Date.now() - startedAt;

  await recordAgentStep(
    {
      sessionId: input.sessionId ?? null,
      triageCaseId: input.triageCaseId,
      stepType: AgentStepType.TOOL_RESULT,
      toolName: "enqueuePatientToWaitlist",
      summaryAr: `تم إدراج المريض ${patient.fullName} في قائمة الانتظار الذكية (${tier === WaitlistTier.ON_CAMPUS_STANDBY ? "احتياط داخل الحرم" : "خارجي"}) لعيادة ${rule.shortLabelAr} بالترتيب #${queuePosition} (أولوية ${priorityScore}).`,
      payload: {
        waitlistEntryId: entry.id,
        tier,
        queuePosition,
        priorityScore,
        reliabilityScore: patient.reliabilityScore,
        targetCategory: input.targetCategory,
      },
      latencyMs,
    },
    input.pendingLogs
  );

  return { entry, queuePosition };
}
