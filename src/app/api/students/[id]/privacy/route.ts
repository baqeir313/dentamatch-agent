import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

const PrivacySchema = z.object({
  showPhoneToConfirmedPatients: z.boolean(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = PrivacySchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "بيانات إعداد الخصوصية غير صالحة" },
        { status: 400 }
      );
    }

    const updated = await prisma.dentalStudent.update({
      where: { id },
      data: {
        showPhoneToConfirmedPatients: parsed.data.showPhoneToConfirmedPatients,
      },
      select: {
        id: true,
        fullName: true,
        showPhoneToConfirmedPatients: true,
      },
    });

    return NextResponse.json({ student: updated }, { status: 200 });
  } catch (error) {
    console.error("[PATCH /api/students/[id]/privacy] Error:", error);
    return NextResponse.json(
      { error: "تعذّر تحديث إعداد خصوصية رقم الهاتف" },
      { status: 500 }
    );
  }
}
