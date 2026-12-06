import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import {
  AppointmentStatus,
  VerificationStatus,
  WaitlistStatus,
} from "@/generated/prisma/client";
import { CLINICAL_CATEGORY_RULES } from "@/lib/engine/clinicalRules";
import { calculateShiftPoolMetrics } from "@/lib/engine/shiftPool";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [
      totalCases,
      hitlQueueCount,
      verifiedStudents,
      pendingStudents,
      appointments,
      waitlistEntries,
      triageCases,
      clinics,
      recentLogs,
      shiftPoolMetrics,
    ] = await Promise.all([
      prisma.triageCase.count(),
      prisma.triageCase.count({ where: { needsHitlReview: true } }),
      prisma.dentalStudent.count({ where: { verificationStatus: VerificationStatus.VERIFIED } }),
      prisma.dentalStudent.count({ where: { verificationStatus: VerificationStatus.PENDING } }),
      prisma.appointment.findMany({ select: { status: true } }),
      prisma.waitlistEntry.findMany({ select: { status: true } }),
      prisma.triageCase.findMany({ select: { suspectedCategory: true } }),
      prisma.clinic.findMany({
        include: {
          _count: { select: { students: true } },
        },
      }),
      prisma.agentLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
      calculateShiftPoolMetrics(),
    ]);

    const statusCounts: Record<string, number> = {};
    for (const a of appointments) {
      statusCounts[a.status] = (statusCounts[a.status] ?? 0) + 1;
    }

    const cancelledTotal =
      (statusCounts[AppointmentStatus.CANCELLED_BY_PATIENT] ?? 0) +
      (statusCounts[AppointmentStatus.NO_SHOW] ?? 0);
    const promotedWaitlistCount = waitlistEntries.filter(
      (w) => w.status === WaitlistStatus.PROMOTED
    ).length;
    const waitingWaitlistCount = waitlistEntries.filter(
      (w) => w.status === WaitlistStatus.WAITING
    ).length;

    const autoBackfillRecoveryRate =
      cancelledTotal > 0
        ? Math.min(100, Math.round((promotedWaitlistCount / cancelledTotal) * 100))
        : 100;

    const categoryMap = new Map<string, number>();
    for (const tc of triageCases) {
      categoryMap.set(
        tc.suspectedCategory,
        (categoryMap.get(tc.suspectedCategory) ?? 0) + 1
      );
    }

    const categoryDistribution = Array.from(categoryMap.entries())
      .map(([category, count]) => ({
        category,
        labelAr:
          CLINICAL_CATEGORY_RULES[category as keyof typeof CLINICAL_CATEGORY_RULES]
            ?.shortLabelAr ?? category,
        count,
      }))
      .sort((a, b) => b.count - a.count);

    return NextResponse.json(
      {
        kpis: {
          totalCases,
          verifiedStudents,
          pendingStudents,
          hitlQueueCount,
          activeAppointments:
            (statusCounts[AppointmentStatus.SCHEDULED] ?? 0) +
            (statusCounts[AppointmentStatus.CONFIRMED] ?? 0) +
            (statusCounts[AppointmentStatus.IN_TREATMENT] ?? 0),
          inTreatmentAppointments: statusCounts[AppointmentStatus.IN_TREATMENT] ?? 0,
          completedAppointments: statusCounts[AppointmentStatus.COMPLETED] ?? 0,
          cancelledAppointments: cancelledTotal,
          waitingWaitlistCount,
          promotedWaitlistCount,
          autoBackfillRecoveryRate,
        },
        appointmentsByStatus: statusCounts,
        categoryDistribution,
        clinics,
        recentLogs,
        shiftPoolMetrics,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[GET /api/admin/stats] Error:", error);
    return NextResponse.json(
      { error: "تعذّر جلب إحصائيات الكلية" },
      { status: 500 }
    );
  }
}
