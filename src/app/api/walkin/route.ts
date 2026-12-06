import { NextResponse } from "next/server";
import { z } from "zod";
import { ClinicalCategory } from "@/generated/prisma/client";
import { matchInstantWalkin } from "@/lib/engine/walkin";

export const dynamic = "force-dynamic";

const WalkinSchema = z.object({
  clinicId: z.string().min(1),
  category: z.nativeEnum(ClinicalCategory),
  sourceType: z.enum(["COMPANION_PLUS_ONE", "RADIOLOGY_WALKIN"]),
  guestName: z.string().max(120).optional(),
  notes: z.string().max(400).optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = WalkinSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "بيانات تحويل المراجع الحاضر غير مكتملة", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const result = await matchInstantWalkin({
      clinicId: parsed.data.clinicId,
      category: parsed.data.category,
      sourceType: parsed.data.sourceType,
      guestName: parsed.data.guestName,
      notes: parsed.data.notes,
      sessionId: "walkin-instant-referral",
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    console.error("[POST /api/walkin] Error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error && error.message === "NO_VERIFIED_STUDENT_IN_CLINIC_FOR_CATEGORY"
            ? "لا يوجد طالب موثّق بهذه الفئة داخل نفس الكلية حالياً."
            : "تعذّر تحويل المراجع الحاضر",
      },
      { status: 400 }
    );
  }
}
