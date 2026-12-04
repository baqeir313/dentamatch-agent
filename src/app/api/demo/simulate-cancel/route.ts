import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { AppointmentStatus, WaitlistStatus } from "@/generated/prisma/client";
import { triggerAutoBackfill } from "@/lib/engine/backfill";

export const dynamic = "force-dynamic";

const SimulateCancelSchema = z.object({
  appointmentId: z.string().optional(),
  cancelledBy: z.enum(["PATIENT", "NO_SHOW"]).default("PATIENT"),
  reason: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const parsed = SimulateCancelSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "بيانات المحاكاة غير صالحة" },
        { status: 400 }
      );
    }

    let targetId = parsed.data.appointmentId;

    if (!targetId) {
      // 1. Prefer the primary demo Anterior Root Canal appointment if still active
      const primaryDemo = await prisma.appointment.findFirst({
        where: {
          id: "appt-demo-primary-endo",
          status: { in: [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED] },
        },
      });

      if (primaryDemo) {
        targetId = primaryDemo.id;
      } else {
        // 2. Otherwise pick an active appointment whose shift category has a WAITING waitlist entry
        const waitingCategories = await prisma.waitlistEntry.findMany({
          where: { status: WaitlistStatus.WAITING },
          select: { targetCategory: true },
          distinct: ["targetCategory"],
        });
        const catList = waitingCategories.map((w) => w.targetCategory);

        const matchingActive = await prisma.appointment.findFirst({
          where: {
            status: { in: [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED] },
            ...(catList.length > 0 ? { shift: { category: { in: catList } } } : {}),
          },
          orderBy: { createdAt: "asc" },
        });

        targetId = matchingActive?.id;
      }
    }

    if (!targetId) {
      return NextResponse.json(
        {
          error:
            "لا يوجد موعد نشط متاح لمحاكاة الإلغاء — اضغط (إعادة ضبط بيانات العرض) لإعادة التهيئة.",
        },
        { status: 404 }
      );
    }

    const result = await triggerAutoBackfill({
      appointmentId: targetId,
      cancelledBy: parsed.data.cancelledBy,
      reason:
        parsed.data.reason ??
        "محاكاة إلغاء طارئ للمريض قبل بدء الشفت (عرض لجنة التحكيم)",
      sessionId: "demo-mission-control",
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    console.error("[POST /api/demo/simulate-cancel] Error:", error);
    return NextResponse.json(
      {
        error: "تعذّرت محاكاة الإلغاء الطارئ",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
