import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { AgentStepType } from "@/generated/prisma/client";
import { logAgentStep } from "@/lib/engine/logger";

export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const startedAt = Date.now();
    const now = new Date();

    const updated = await prisma.appointment.update({
      where: { id },
      data: {
        gateArrivedAt: now,
        patientConfirmedAt: now,
        humanEscalationRequired: false,
      },
      include: {
        patient: true,
        student: { include: { clinic: true } },
        shift: true,
      },
    });

    const summaryAr = `وصل المريض ${updated.patient.fullName} إلى بوابة التفتيش الجامعية في ${updated.student.clinic.nameAr} — تم إشعار الطالب ${updated.student.fullName} للنزول وتسجيل اسمه بدفتر الأمنية.`;

    await logAgentStep({
      triageCaseId: updated.triageCaseId,
      stepType: AgentStepType.GATE_ARRIVAL,
      toolName: "notifyGateArrival",
      summaryAr,
      payload: {
        appointmentId: updated.id,
        patientName: updated.patient.fullName,
        studentName: updated.student.fullName,
        clinicNameAr: updated.student.clinic.nameAr,
        gateArrivedAt: now.toISOString(),
      },
      latencyMs: Date.now() - startedAt,
    });

    return NextResponse.json(
      {
        arrived: true,
        gateArrivedAt: now.toISOString(),
        messageAr:
          "تم إشعار الطالب بنزوله لبوابة التفتيش لتسجيل دخولك بدفتر الأمنية — يرجى الانتظار عند البوابة وعدم الدخول وحدك.",
        appointment: updated,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[POST /api/appointments/[id]/gate-arrival] Error:", error);
    return NextResponse.json(
      { error: "تعذّر تسجيل الوصول لبوابة الجامعة" },
      { status: 500 }
    );
  }
}
