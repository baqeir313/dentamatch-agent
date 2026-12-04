import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  AcademicYear,
  ClinicalCategory,
  VerificationStatus,
} from "@/generated/prisma/client";

export const dynamic = "force-dynamic";

const ShiftInputSchema = z.object({
  category: z.nativeEnum(ClinicalCategory),
  dayOfWeek: z.number().int().min(0).max(6),
  dayLabelAr: z.string().min(2),
  startTime: z.string().min(4),
  endTime: z.string().min(4),
  maxPatientsPerShift: z.number().int().min(1).max(10).default(2),
});

const RequirementInputSchema = z.object({
  category: z.nativeEnum(ClinicalCategory),
  requiredCount: z.number().int().min(1).max(30),
  completedCount: z.number().int().min(0).max(30).default(0),
});

const CreateStudentSchema = z.object({
  fullName: z.string().trim().min(3),
  phone: z.string().trim().min(7),
  universityIdNo: z.string().trim().min(3),
  idCardImageUrl: z.string().max(2_800_000).nullable().optional(),
  year: z.nativeEnum(AcademicYear),
  groupName: z.string().trim().min(2).default("Group A"),
  clinicId: z.string().min(1),
  shifts: z.array(ShiftInputSchema).min(1),
  requirements: z.array(RequirementInputSchema).min(1),
});

export async function GET() {
  try {
    const [students, clinics] = await Promise.all([
      prisma.dentalStudent.findMany({
        orderBy: [{ verificationStatus: "asc" }, { createdAt: "desc" }],
        include: {
          clinic: true,
          shifts: {
            orderBy: { dayOfWeek: "asc" },
          },
          requirements: {
            orderBy: { category: "asc" },
          },
          appointments: {
            orderBy: { scheduledDate: "asc" },
            include: {
              patient: true,
              shift: true,
              triageCase: true,
            },
          },
        },
      }),
      prisma.clinic.findMany({ orderBy: { nameAr: "asc" } }),
    ]);

    return NextResponse.json({ students, clinics }, { status: 200 });
  } catch (error) {
    console.error("[GET /api/students] Error:", error);
    return NextResponse.json(
      { error: "تعذّر جلب بيانات الطلبة" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = CreateStudentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "بيانات تسجيل الطالب غير مكتملة", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const student = await prisma.dentalStudent.create({
      data: {
        fullName: data.fullName,
        phone: data.phone,
        universityIdNo: data.universityIdNo,
        idCardImageUrl: data.idCardImageUrl ?? null,
        year: data.year,
        groupName: data.groupName,
        verificationStatus: VerificationStatus.PENDING,
        clinicId: data.clinicId,
        shifts: {
          create: data.shifts.map((s) => ({
            category: s.category,
            dayOfWeek: s.dayOfWeek,
            dayLabelAr: s.dayLabelAr,
            startTime: s.startTime,
            endTime: s.endTime,
            maxPatientsPerShift: s.maxPatientsPerShift,
            isActive: true,
          })),
        },
        requirements: {
          create: data.requirements.map((r) => ({
            category: r.category,
            requiredCount: r.requiredCount,
            completedCount: r.completedCount,
          })),
        },
      },
      include: {
        clinic: true,
        shifts: true,
        requirements: true,
        appointments: true,
      },
    });

    return NextResponse.json({ student }, { status: 201 });
  } catch (error) {
    console.error("[POST /api/students] Error:", error);
    return NextResponse.json(
      {
        error: "تعذّر تسجيل الطالب (تأكد من عدم تكرار رقم الهوية الجامعية)",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 400 }
    );
  }
}
