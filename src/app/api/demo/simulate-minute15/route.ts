import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  AppointmentStatus,
  WaitlistStatus,
  WaitlistTier,
} from "@/generated/prisma/client";
import { triggerAutoBackfill } from "@/lib/engine/backfill";

export const dynamic = "force-dynamic";

const Minute15Schema = z.object({
  appointmentId: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const parsed = Minute15Schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "بيانات المحاكاة غير صالحة" }, { status: 400 });
    }

    let targetId = parsed.data.appointmentId;
    if (!targetId) {
      const primary = await prisma.appointment.findFirst({
        where: {
          id: "appt-demo-primary-endo",
          status: { in: [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED] },
        },
      });

      if (primary) {
        targetId = primary.id;
      } else {
        const standbyCats = await prisma.waitlistEntry.findMany({
          where: {
            status: WaitlistStatus.WAITING,
            tier: WaitlistTier.ON_CAMPUS_STANDBY,
          },
          select: { targetCategory: true },
          distinct: ["targetCategory"],
        });
        const cats = standbyCats.map((s) => s.targetCategory);
        const active = await prisma.appointment.findFirst({
          where: {
            status: { in: [AppointmentStatus.SCHEDULED, AppointmentStatus.CONFIRMED] },
            ...(cats.length > 0 ? { shift: { category: { in: cats } } } : {}),
          },
          orderBy: { createdAt: "asc" },
        });
        targetId = active?.id;
      }
    }

    if (!targetId) {
      return NextResponse.json(
        {
          error:
            "لا يوجد موعد نشط متاح لمحاكاة إنذار الدقيقة 15 — اضغط (إعادة ضبط بيانات العرض) أولاً.",
        },
        { status: 404 }
      );
    }

    const result = await triggerAutoBackfill({
      appointmentId: targetId,
      cancelledBy: "NO_SHOW",
      backfillMode: "INTRA_SHIFT_15MIN_CAMPUS",
      reason:
        "إنذار الدقيقة 15 (08:45 صباحاً) — تأخر المريض قبل قيد إغلاق الاستقبال بعد 30 دقيقة، تفعيل احتياط الحرم الجامعي فوراً",
      sessionId: "demo-minute-15-alarm",
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    console.error("[POST /api/demo/simulate-minute15] Error:", error);
    return NextResponse.json(
      {
        error: "تعذّرت محاكاة إنذار الدقيقة 15",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
