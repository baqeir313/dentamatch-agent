import { NextResponse } from "next/server";
import { z } from "zod";
import { triggerAutoBackfill } from "@/lib/engine/backfill";

export const dynamic = "force-dynamic";

const CancelSchema = z.object({
  cancelledBy: z.enum(["PATIENT", "NO_SHOW", "STUDENT"]).default("PATIENT"),
  backfillMode: z
    .enum(["PRE_SHIFT_EXTERNAL", "INTRA_SHIFT_15MIN_CAMPUS"])
    .default("PRE_SHIFT_EXTERNAL"),
  reason: z.string().max(400).optional(),
  sessionId: z.string().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const rawBody = await request.json().catch(() => ({}));
    const parsed = CancelSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "بيانات الإلغاء غير صالحة", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const result = await triggerAutoBackfill({
      appointmentId: id,
      cancelledBy: parsed.data.cancelledBy,
      backfillMode: parsed.data.backfillMode,
      reason: parsed.data.reason,
      sessionId: parsed.data.sessionId ?? null,
    });

    return NextResponse.json(
      {
        ...result,
        promotedPatientName: result.promotedAppointment?.patientName ?? null,
        messageAr: result.notificationAr,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[POST /api/appointments/[id]/cancel] Error:", error);
    return NextResponse.json(
      {
        error: "تعذّر تنفيذ الإلغاء والتعويض التلقائي",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
