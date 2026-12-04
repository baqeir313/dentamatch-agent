import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const sessionId = searchParams.get("sessionId");
    const limitParam = Number(searchParams.get("limit") ?? "50");
    const take = Number.isFinite(limitParam)
      ? Math.max(1, Math.min(100, Math.round(limitParam)))
      : 50;

    const logs = await prisma.agentLog.findMany({
      where: sessionId ? { sessionId } : undefined,
      orderBy: { createdAt: "desc" },
      take,
    });

    return NextResponse.json({ logs }, { status: 200 });
  } catch (error) {
    console.error("[GET /api/agent-logs] Error:", error);
    return NextResponse.json(
      { error: "تعذّر جلب سجل تفكير الوكيل" },
      { status: 500 }
    );
  }
}
