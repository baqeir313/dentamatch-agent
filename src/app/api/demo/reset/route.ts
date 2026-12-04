import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { seedDemoDatabase } from "../../../../../prisma/seed";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const counts = await seedDemoDatabase(prisma);
    return NextResponse.json(
      {
        reset: true,
        messageAr: "تمت إعادة ضبط بيانات العرض الحي بنجاح إلى الحالة القياسية النظيفة.",
        counts,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[POST /api/demo/reset] Error:", error);
    return NextResponse.json(
      {
        error: "تعذّرت إعادة ضبط بيانات العرض",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
