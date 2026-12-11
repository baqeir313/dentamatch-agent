import { prisma } from "@/lib/db";
import {
  AcademicYear,
  AgentStepType,
  AppointmentStatus,
  ClinicalCategory,
  ClinicalEligibility,
} from "@/generated/prisma/client";
import { CLINICAL_CATEGORY_RULES } from "@/lib/engine/clinicalRules";
import { findMatchingStudents } from "@/lib/engine/matching";
import { bookScreeningAppointment, enqueuePatientToWaitlist } from "@/lib/engine/booking";
import { triggerAutoBackfill } from "@/lib/engine/backfill";
import { confirmIndicatedAndStartTreatment } from "@/lib/engine/lifecycle";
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

  // BRANCH 1: INDICATED -> Separated Treatment Lifecycle (moves to IN_TREATMENT, NEVER increments completedCount!)
  if (input.decision === "INDICATED") {
    const started = await confirmIndicatedAndStartTreatment({
      appointmentId: appt.id,
      reviewerNotes: input.reviewerNotes,
      sessionId: input.sessionId ?? null,
    });

    return {
      decision: "INDICATED" as const,
      appointmentId: appt.id,
      status: started.appointment.status,
      summaryAr: started.summaryAr,
      backfill: null,
      reroutedAppointmentId: null,
      sameDayCrossStageHandoff: false,
      sameClinic: true,
      sameDay: true,
      targetClinicNameAr: appt.student.clinic.nameAr,
      targetDayLabelAr: appt.shift.dayLabelAr,
      targetTimeRange: `${appt.shift.startTime}–${appt.shift.endTime}`,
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
      summaryAr,
      backfill,
      reroutedAppointmentId: null,
      sameDayCrossStageHandoff: false,
      sameClinic: false,
      sameDay: false,
      targetClinicNameAr: null,
      targetDayLabelAr: null,
      targetTimeRange: null,
    };
  }

  // BRANCH 3: REROUTE -> Check Same-Day Cross-Stage Handoff (Y5 -> Y4 same college, later shift SAME DAY) FIRST!
  if (!input.actualCategory || input.actualCategory === ClinicalCategory.Y5_ORTHO_EXCLUDED) {
    throw new Error("VALID_ACTUAL_CATEGORY_REQUIRED");
  }

  const targetRule = CLINICAL_CATEGORY_RULES[input.actualCategory];
  const isY5ToY4Downgrade =
    appt.student.year === AcademicYear.YEAR_5 && targetRule.year === AcademicYear.YEAR_4;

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

  // STRICT 3-TIER PRIORITY CASCADE:
  // Tier 1: EXACT SAME CLINIC + EXACT SAME DAY (preferring later shift same day, then any open same-day shift)
  // Tier 2: EXACT SAME CLINIC, another open day
  // Tier 3: Cross-university fallback preferring original clinic
  let matches = await findMatchingStudents({
    category: input.actualCategory,
    patientDistrictAr: appt.patient.districtAr,
    patientAge: appt.patient.age,
    isChild: appt.triageCase.isChild,
    exactClinicId: appt.student.clinicId,
    exactDayOfWeek: appt.shift.dayOfWeek,
    minStartTime: appt.shift.startTime,
    targetExactDate: new Date(appt.scheduledDate),
    excludeStudentId: appt.studentId,
    limit: 3,
  });

  if (matches.length === 0) {
    matches = await findMatchingStudents({
      category: input.actualCategory,
      patientDistrictAr: appt.patient.districtAr,
      patientAge: appt.patient.age,
      isChild: appt.triageCase.isChild,
      exactClinicId: appt.student.clinicId,
      exactDayOfWeek: appt.shift.dayOfWeek,
      targetExactDate: new Date(appt.scheduledDate),
      excludeStudentId: appt.studentId,
      limit: 3,
    });
  }

  if (matches.length === 0) {
    // Tier 2: Same clinic, another open day
    matches = await findMatchingStudents({
      category: input.actualCategory,
      patientDistrictAr: appt.patient.districtAr,
      patientAge: appt.patient.age,
      isChild: appt.triageCase.isChild,
      exactClinicId: appt.student.clinicId,
      excludeStudentId: appt.studentId,
      limit: 3,
    });
  }

  if (matches.length === 0) {
    // Tier 3: Fallback across other clinics preferring the original clinic
    matches = await findMatchingStudents({
      category: input.actualCategory,
      patientDistrictAr: appt.patient.districtAr,
      patientAge: appt.patient.age,
      isChild: appt.triageCase.isChild,
      preferredClinicId: appt.student.clinicId,
      excludeStudentId: appt.studentId,
      limit: 3,
    });
  }

  let reroutedAppointmentId: string | null = null;
  let rerouteDetailAr = "";
  let sameClinic = false;
  let sameDay = false;
  let sameDayCrossStageHandoff = false;
  let targetClinicNameAr: string | null = null;
  let targetDayLabelAr: string | null = null;
  let targetTimeRange: string | null = null;

  if (matches.length > 0) {
    const best = matches[0];
    sameClinic = best.clinicId === appt.student.clinicId;
    sameDay = best.dayOfWeek === appt.shift.dayOfWeek;
    sameDayCrossStageHandoff = sameClinic && sameDay && isY5ToY4Downgrade;
    targetClinicNameAr = best.clinicNameAr;
    targetDayLabelAr = best.dayLabelAr;
    targetTimeRange = `${best.startTime}–${best.endTime}`;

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
    rerouteDetailAr =
      sameClinic && sameDay
        ? `تحويل فوري بنفس الكلية ونفس اليوم${isY5ToY4Downgrade ? " (Y5 → Y4 Same-Day Handoff)" : ""}: تم تحويل المريض ${appt.patient.fullName} داخل ${best.clinicNameAr} إلى الطالب ${best.studentName} يوم ${best.dayLabelAr} (${targetTimeRange}) دون تأجيله أسبوعاً.`
        : `تم تحويل المريض ${appt.patient.fullName} إلى الطالب ${best.studentName} (${best.clinicNameAr} — ${best.dayLabelAr} ${targetTimeRange}).`;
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
      sameClinic,
      sameDay,
      sameDayCrossStageHandoff,
      targetClinicNameAr,
      targetDayLabelAr,
      targetTimeRange,
      reroutedAppointmentId,
      backfillPromoted: backfill.promoted,
      promotedPatient: backfill.promotedAppointment?.patientName ?? null,
    },
    latencyMs,
  });

  return {
    decision: "REROUTE" as const,
    appointmentId: appt.id,
    summaryAr,
    backfill,
    reroutedAppointmentId,
    sameDayCrossStageHandoff,
    sameClinic,
    sameDay,
    targetClinicNameAr,
    targetDayLabelAr,
    targetTimeRange,
  };
}
