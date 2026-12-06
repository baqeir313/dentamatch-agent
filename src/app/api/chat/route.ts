import { NextResponse } from "next/server";
import { z } from "zod";
import { runDentaMatchAgent } from "@/lib/agent/orchestrator";

export const dynamic = "force-dynamic";

const MAX_BASE64_LENGTH = 4_200_000; // ~3MB binary image / 4MB JSON payload

const ChatRequestSchema = z
  .object({
    sessionId: z.string().nullable().optional(),
    resetSession: z.boolean().optional().default(false),
    message: z.string().trim().max(3000).optional().default(""),
    imageBase64: z.string().max(MAX_BASE64_LENGTH).nullable().optional(),
    xrayBase64: z.string().max(MAX_BASE64_LENGTH).nullable().optional(),
  })
  .refine(
    (data) =>
      data.message.length > 0 ||
      Boolean(data.imageBase64) ||
      Boolean(data.xrayBase64),
    {
      message: "يرجى كتابة رسالة أو إرفاق صورة للسن أو أشعة.",
    }
  );

export async function POST(request: Request) {
  try {
    const rawBody = await request.json();
    const parsed = ChatRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "حجم الصورة كبير جداً أو البيانات غير صالحة (الحد الأقصى 3 ميغابايت).",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const effectiveMessage =
      parsed.data.message ||
      (parsed.data.xrayBase64
        ? "أرفقت صورة أشعة للسن، يرجى الاطلاع عليها ومساعدتي بالفرز الأولي."
        : "أرفقت صورة سريرية للسن أو الفم، يرجى الاطلاع عليها ومساعدتي بالفرز الأولي.");

    const result = await runDentaMatchAgent({
      sessionId: parsed.data.resetSession ? null : parsed.data.sessionId ?? null,
      resetSession: parsed.data.resetSession,
      message: effectiveMessage,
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
