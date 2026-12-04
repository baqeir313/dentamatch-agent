import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { AgentStepType, VerificationStatus } from "@/generated/prisma/client";
import { logAgentStep } from "@/lib/engine/logger";

export const dynamic = "force-dynamic";

const VerifySchema = z.object({
  status: z.enum([VerificationStatus.VERIFIED, VerificationStatus.REJECTED]),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = VerifySchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "حالة التوثيق غير صالحة", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const updated = await prisma.dentalStudent.update({
      where: { id },
      data: { verificationStatus: parsed.data.status },
      include: { clinic: true },
    });

    await logAgentStep({
      stepType: AgentStepType.HITL_REVIEW,
      toolName: "verifyStudentUniversityId",
      summaryAr:
        parsed.data.status === VerificationStatus.VERIFIED
          ? `تم توثيق هوية الطالب ${updated.fullName} (${updated.universityIdNo}) وتفعيل شفتاته في محرك المطابقة.`
          : `تم رفض طلب توثيق هوية الطالب ${updated.fullName} (${updated.universityIdNo}).`,
      payload: {
        studentId: updated.id,
        universityIdNo: updated.universityIdNo,
        verificationStatus: updated.verificationStatus,
      },
    });

    return NextResponse.json({ student: updated }, { status: 200 });
  } catch (error) {
    console.error("[PATCH /api/students/[id]/verify] Error:", error);
    return NextResponse.json(
      { error: "تعذّر تحديث حالة توثيق الطالب" },
      { status: 500 }
    );
  }
}
