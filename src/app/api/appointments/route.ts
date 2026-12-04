import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [appointments, waitlist] = await Promise.all([
      prisma.appointment.findMany({
        orderBy: [{ createdAt: "desc" }, { scheduledDate: "asc" }],
        include: {
          patient: true,
          student: {
            include: { clinic: true },
          },
          shift: true,
          triageCase: true,
        },
      }),
      prisma.waitlistEntry.findMany({
        orderBy: [{ status: "asc" }, { priorityScore: "desc" }, { createdAt: "asc" }],
        include: {
          patient: true,
          triageCase: true,
        },
      }),
    ]);

    return NextResponse.json({ appointments, waitlist }, { status: 200 });
  } catch (error) {
    console.error("[GET /api/appointments] Error:", error);
    return NextResponse.json(
      { error: "تعذّر جلب جدول المواعيد وقائمة الانتظار" },
      { status: 500 }
    );
  }
}
