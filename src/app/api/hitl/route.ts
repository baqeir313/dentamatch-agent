import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  AgentStepType,
  ClinicalCategory,
  ClinicalEligibility,
} from "@/generated/prisma/client";
import { CLINICAL_CATEGORY_RULES } from "@/lib/engine/clinicalRules";
import { logAgentStep } from "@/lib/engine/logger";

export const dynamic = "force-dynamic";

const HitlReviewSchema = z.object({
  triageCaseId: z.string().min(1),
  eligibility: z.enum([
    ClinicalEligibility.INDICATED,
    ClinicalEligibility.NON_INDICATED,
    ClinicalEligibility.PENDING_SCREENING,
  ]),
  suspectedCategory: z.nativeEnum(ClinicalCategory).optional(),
  reviewerNotes: z.string().trim().min(2).max(1200),
});

export async function GET() {
  try {
    const cases = await prisma.triageCase.findMany({
      where: {
        OR: [
          { needsHitlReview: true },
          { imageBase64: { not: null } },
          { xrayBase64: { not: null } },
        ],
      },
      orderBy: [{ needsHitlReview: "desc" }, { createdAt: "desc" }],
      include: {
        patient: true,
        appointments: {
          include: {
            student: { include: { clinic: true } },
            shift: true,
          },
        },
      },
    });

    return NextResponse.json({ cases }, { status: 200 });
  } catch (error) {
    console.error("[GET /api/hitl] Error:", error);
    return NextResponse.json(
      { error: "تعذّر جلب طابور المُقيّم المختص" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = HitlReviewSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "بيانات قرار المُقيّم غير مكتملة", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const startedAt = Date.now();
    const updated = await prisma.triageCase.update({
      where: { id: parsed.data.triageCaseId },
      data: {
        eligibility: parsed.data.eligibility,
        ...(parsed.data.suspectedCategory
          ? { suspectedCategory: parsed.data.suspectedCategory }
          : {}),
        reviewerNotes: parsed.data.reviewerNotes,
        needsHitlReview: false,
      },
      include: { patient: true },
    });

    const rule = CLINICAL_CATEGORY_RULES[updated.suspectedCategory];

    await logAgentStep({
      triageCaseId: updated.id,
      stepType: AgentStepType.HITL_REVIEW,
      toolName: "submitHitlDecision",
      summaryAr: `قرار المُقيّم المختص لحالة ${updated.patient.fullName}: (${updated.eligibility}) — العيادة المعتمدة: ${rule.shortLabelAr}. ملاحظة: ${parsed.data.reviewerNotes}`,
      payload: {
        triageCaseId: updated.id,
        eligibility: updated.eligibility,
        suspectedCategory: updated.suspectedCategory,
        reviewerNotes: parsed.data.reviewerNotes,
      },
      latencyMs: Date.now() - startedAt,
    });

    return NextResponse.json({ triageCase: updated }, { status: 200 });
  } catch (error) {
    console.error("[POST /api/hitl] Error:", error);
    return NextResponse.json(
      { error: "تعذّر حفظ قرار المُقيّم المختص" },
      { status: 500 }
    );
  }
}
