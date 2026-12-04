import { NextResponse } from "next/server";
import { z } from "zod";
import { ClinicalCategory } from "@/generated/prisma/client";
import { clinicalOverrideReroute } from "@/lib/engine/override";

export const dynamic = "force-dynamic";

const OverrideSchema = z.object({
  decision: z.enum(["INDICATED", "NON_INDICATED", "REROUTE"]),
  actualCategory: z.nativeEnum(ClinicalCategory).optional(),
  reviewerNotes: z.string().max(1000).optional(),
  sessionId: z.string().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = OverrideSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "بيانات التقييم السريري غير صالحة", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    if (parsed.data.decision === "REROUTE" && !parsed.data.actualCategory) {
      return NextResponse.json(
        { error: "يجب تحديد العيادة الصحيحة عند اختيار إعادة التوجيه (REROUTE)" },
        { status: 400 }
      );
    }

    const result = await clinicalOverrideReroute({
      appointmentId: id,
      decision: parsed.data.decision,
      actualCategory: parsed.data.actualCategory,
      reviewerNotes: parsed.data.reviewerNotes,
      sessionId: parsed.data.sessionId ?? null,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    console.error("[POST /api/appointments/[id]/override] Error:", error);
    return NextResponse.json(
      {
        error: "تعذّر تطبيق القرار السريري",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
