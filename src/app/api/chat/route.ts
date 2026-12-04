import { NextResponse } from "next/server";
import { z } from "zod";
import { runDentaMatchAgent } from "@/lib/agent/orchestrator";

export const dynamic = "force-dynamic";

const MAX_BASE64_LENGTH = 2_800_000; // ~2MB binary image

const ChatRequestSchema = z.object({
  sessionId: z.string().nullable().optional(),
  message: z.string().trim().min(1, "يرجى كتابة رسالتك أولاً").max(3000),
  imageBase64: z.string().max(MAX_BASE64_LENGTH).nullable().optional(),
  xrayBase64: z.string().max(MAX_BASE64_LENGTH).nullable().optional(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = ChatRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "بيانات الطلب غير صالحة",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const result = await runDentaMatchAgent({
      sessionId: parsed.data.sessionId ?? null,
      message: parsed.data.message,
      imageBase64: parsed.data.imageBase64 ?? null,
      xrayBase64: parsed.data.xrayBase64 ?? null,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    console.error("[POST /api/chat] Error:", error);
    return NextResponse.json(
      {
        error: "حدث خطأ مؤقت أثناء معالجة الرسالة",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}
