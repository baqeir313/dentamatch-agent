import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const startedAt = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json(
      {
        ok: true,
        region: "fra1",
        dbLatencyMs: Date.now() - startedAt,
        ts: new Date().toISOString(),
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[GET /api/health] DB ping failed:", error);
    return NextResponse.json(
      {
        ok: false,
        region: "fra1",
        error: error instanceof Error ? error.message : "Database ping failed",
      },
      { status: 503 }
    );
  }
}
