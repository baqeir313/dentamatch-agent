import { NextResponse } from "next/server";
import { z } from "zod";
import { advanceTreatmentSession } from "@/lib/engine/lifecycle";

export const dynamic = "force-dynamic";

const SessionActionSchema = z.object({
  mode: z.enum(["NEXT_SESSION", "LAB_REDO", "COMPLETE_TREATMENT"]),
  reason: z.string().max(400).optional(),
  expectedScheduledDate: z.string().max(40).optional(),
  sessionId: z.string().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = SessionActionSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "إجراء الجلسة العلاجية غير صالح", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const result = await advanceTreatmentSession({
      appointmentId: id,
      mode: parsed.data.mode,
      reason: parsed.data.reason,
      expectedScheduledDate: parsed.data.expectedScheduledDate,
      sessionId: parsed.data.sessionId ?? null,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    console.error("[POST /api/appointments/[id]/session] Error:", error);
    return NextResponse.json(
      {
        error: "تعذّر تحديث حالة الجلسة العلاجية",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
