"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Mic,
  MicOff,
  PlusSquare,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import { CLIENT_DISCLAIMER_AR } from "@/lib/clinicalLabels";
import {
  BookingTicketCard,
  type BookingTicketData,
} from "@/components/BookingTicketCard";

export interface AgentLogItem {
  id: string;
  stepType: string;
  toolName: string | null;
  summaryAr: string;
  payloadJson: string;
  latencyMs: number | null;
  createdAt: string;
}

interface QuickChip {
  label: string;
  value: string;
}

interface ChatMessageItem {
  id: string;
  role: "user" | "assistant";
  text: string;
  imagePreview?: string | null;
  triageStage?: string;
  bookingTicket?: BookingTicketData | null;
  timestamp: string;
}

interface HybridPatientChatProps {
  compact?: boolean;
  onTraceUpdate?: (logs: AgentLogItem[]) => void;
  externalPrompt?: { id: number; text: string } | null;
  resetSignal?: number;
}

const STARTER_CHIPS: QuickChip[] = [
  { label: "ألم سن / حشوة", value: "عندي ألم بسن وأريد أعرف إذا يحتاج حشوة عادية أو حشوة جذر" },
  { label: "قلع سن", value: "أريد قلع سن متهالك" },
  { label: "تنظيف لثة", value: "عندي تكلسات وأريد تنظيف أسنان ولثة" },
  { label: "طقم أسنان", value: "أريد طقم أسنان متحرك لتعويض أسنان مفقودة" },
  { label: "حالة طفل", value: "عندي طفل يحتاج فحص أو قلع سن لبني" },
  { label: "تقرحات أو مشاكل بالفم/الفك", value: "عندي تقرحات بالفم أو ألم بمفصل الفك" },
];

const INITIAL_WELCOME_MESSAGE: ChatMessageItem = {
  id: "welcome-msg",
  role: "assistant",
  text: "أهلاً بك في بوابة DentaMatch للعيادات التعليمية لطب الأسنان في بغداد (العلاج مجاني 100%). اكتب شكواك باللهجة العراقية أو استخدم الصوت أو أرفق صورة سن/أشعة، وسأساعدك بالفرز الأولي وحجز موعد فحص مبدئي (Screening) على شفت طالب موثّق حسب جدول العيادة الثابت.",
  triageStage: "INTAKE",
  timestamp: new Date().toISOString(),
};

const PROGRESS_STEPS = [
  { key: "INTAKE", label: "الاستقبال" },
  { key: "CLARIFYING", label: "الفرز الأولي" },
  { key: "SHIFT_SELECTION", label: "اختيار الموعد الثابت" },
  { key: "BOOKED", label: "تأكيد الفحص المبدئي" },
];

const CLINICAL_LOADING_STAGES = [
  "جاري فحص علامات الطوارئ...",
  "تحليل الحالة وتحديد العيادة المناسبة...",
  "مطابقة أقرب شفت أكاديمي ثابت...",
] as const;

function hasPlaceholderTemplate(value: string): boolean {
  return /\[[^\]]+\]|\.{3}|…/.test(value);
}

/**
 * Safe inline Markdown **Bold** renderer (pure JSX — NO dangerouslySetInnerHTML).
 * Renders **text** as bold and strips any stray unmatched ** markers.
 */
function renderFormattedChatText(text: string, isUser: boolean) {
  const parts = (text || "").split(/(\*\*[^*\n]+?\*\*)/g);
  return parts.map((segment, idx) => {
    if (segment.startsWith("**") && segment.endsWith("**") && segment.length > 4) {
      return (
        <strong
          key={idx}
          className={isUser ? "font-bold text-white" : "font-bold text-slate-950"}
        >
          {segment.slice(2, -2)}
        </strong>
      );
    }
    // Strip stray unmatched **
    return <span key={idx}>{segment.replace(/\*\*/g, "")}</span>;
  });
}

function getStepIndex(stage: string): number {
  if (stage === "BOOKED" || stage === "WAITLISTED") return 3;
  if (stage === "SHIFT_SELECTION" || stage === "CONFIRMATION" || stage === "HITL_ESCALATED")
    return 2;
  if (stage === "CLARIFYING" || stage === "NON_INDICATED") return 1;
  return 0;
}

async function compressImageToBase64(file: File): Promise<{ dataUrl: string; sizeKb: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("تعذّرت قراءة ملف الصورة"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("صيغة الصورة غير مدعومة (يرجى استخدام JPG أو PNG)"));
      img.onload = () => {
        const maxWidth = 800;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas غير متاح في هذا المتصفح"));
          return;
        }
        // White background prevents black boxes on transparent PNGs
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
        const sizeKb = Math.round((dataUrl.length * 3) / 4 / 1024);
        resolve({ dataUrl, sizeKb });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function HybridPatientChat({
  compact = false,
  onTraceUpdate,
  externalPrompt,
  resetSignal = 0,
}: HybridPatientChatProps) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [forceResetNextTurn, setForceResetNextTurn] = useState<boolean>(false);
  const [messages, setMessages] = useState<ChatMessageItem[]>([INITIAL_WELCOME_MESSAGE]);
  const [quickChips, setQuickChips] = useState<QuickChip[]>(STARTER_CHIPS);
  const [currentStage, setCurrentStage] = useState<string>("INTAKE");
  const [needsPhotoHint, setNeedsPhotoHint] = useState<boolean>(false);
  const [inputText, setInputText] = useState<string>("");
  const [attachedImage, setAttachedImage] = useState<{
    dataUrl: string;
    sizeKb: number;
  } | null>(null);
  const [isSending, setIsSending] = useState<boolean>(false);
  const [loadingStageIndex, setLoadingStageIndex] = useState<number>(0);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [notice, setNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const lastExternalIdRef = useRef<number | null>(null);
  const sendingRef = useRef<boolean>(false);

  // Silent one-time cold-start pre-warm of Next.js route + Neon PostgreSQL pool on mount
  useEffect(() => {
    void fetch("/api/health", { method: "GET", cache: "no-store" }).catch(() => {});
  }, []);

  // Progressive Arabic clinical status cycling while awaiting agent response
  useEffect(() => {
    if (!isSending) {
      setLoadingStageIndex(0);
      return;
    }
    setLoadingStageIndex(0);
    const interval = window.setInterval(() => {
      setLoadingStageIndex((prev) =>
        prev < CLINICAL_LOADING_STAGES.length - 1 ? prev + 1 : prev
      );
    }, 1150);
    return () => window.clearInterval(interval);
  }, [isSending]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isSending]);

  /**
   * HARD SESSION RESET: Clears sessionId, messages, ticket, attached image,
   * and sets forceResetNextTurn=true so zero old turns leak into the next case.
   */
  const handleHardResetChat = useCallback(() => {
    setSessionId(null);
    setForceResetNextTurn(true);
    setMessages([
      {
        ...INITIAL_WELCOME_MESSAGE,
        id: `welcome-${Date.now()}`,
        timestamp: new Date().toISOString(),
      },
    ]);
    setQuickChips(STARTER_CHIPS);
    setCurrentStage("INTAKE");
    setNeedsPhotoHint(false);
    setInputText("");
    setAttachedImage(null);
    setNotice(null);
  }, []);

  useEffect(() => {
    if (resetSignal > 0) {
      handleHardResetChat();
    }
  }, [resetSignal, handleHardResetChat]);

  const sendMessage = useCallback(
    async (textOverride?: string) => {
      const text = (textOverride ?? inputText).trim();
      const imageToSend = attachedImage?.dataUrl ?? null;

      // Allow sending with text, OR photo-only, OR text + photo!
      // Synchronous ref lock prevents duplicate double-submit before React re-renders.
      if ((!text && !imageToSend) || isSending || sendingRef.current) return;

      const displayText =
        text || "أرفقت صورة سريرية/أشعة للسن، يرجى الاطلاع عليها ومساعدتي بالفرز الأولي.";

      sendingRef.current = true;
      setInputText("");
      setAttachedImage(null);
      setNotice(null);
      setIsSending(true);

      const userBubble: ChatMessageItem = {
        id: `user-${Date.now()}`,
        role: "user",
        text: displayText,
        imagePreview: imageToSend,
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, userBubble]);

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: forceResetNextTurn ? null : sessionId,
            resetSession: forceResetNextTurn,
            message: displayText,
            imageBase64: imageToSend,
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "تعذّر الاتصال بالوكيل");
        }

        setForceResetNextTurn(false);
        setSessionId(data.sessionId);
        setCurrentStage(data.response.triageStage || "CLARIFYING");
        setNeedsPhotoHint(Boolean(data.response.needsPhotoHint));
        setQuickChips(
          Array.isArray(data.response.quickChips) && data.response.quickChips.length > 0
            ? data.response.quickChips
            : []
        );

        const assistantBubble: ChatMessageItem = {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          text: data.response.replyAr,
          triageStage: data.response.triageStage,
          bookingTicket: data.response.bookingTicket ?? null,
          timestamp: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, assistantBubble]);

        if (onTraceUpdate && Array.isArray(data.agentTrace)) {
          onTraceUpdate(data.agentTrace);
        }
      } catch (err) {
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: "assistant",
            text:
              err instanceof Error
                ? `حدث خطأ مؤقت: ${err.message}. يرجى المحاولة مرة أخرى.`
                : "حدث خطأ مؤقت في الاتصال. يرجى المحاولة مرة أخرى.",
            triageStage: "CLARIFYING",
            timestamp: new Date().toISOString(),
          },
        ]);
      } finally {
        sendingRef.current = false;
        setIsSending(false);
      }
    },
    [attachedImage, forceResetNextTurn, inputText, isSending, onTraceUpdate, sessionId]
  );

  // Mission Control Judge Trap injection starts cleanly on a fresh session
  useEffect(() => {
    if (
      externalPrompt &&
      externalPrompt.id !== lastExternalIdRef.current &&
      externalPrompt.text.trim()
    ) {
      lastExternalIdRef.current = externalPrompt.id;
      void sendMessage(externalPrompt.text);
    }
  }, [externalPrompt, sendMessage]);

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setNotice(null);
    try {
      const compressed = await compressImageToBase64(file);
      if (compressed.sizeKb > 2800) {
        setNotice("حجم الصورة بعد الضغط ما زال كبيراً؛ يرجى اختيار صورة أصغر.");
        return;
      }
      setAttachedImage(compressed);
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : "تعذّر ضغط الصورة؛ يرجى اختيار صورة JPG أو PNG."
      );
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const toggleVoiceInput = () => {
    setNotice(null);
    if (isRecording && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsRecording(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setNotice("الإدخال الصوتي غير مدعوم في هذا المتصفح (يدعمه Chrome و Edge).");
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = "ar-IQ";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript;
        if (transcript) {
          setInputText((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => {
        setIsRecording(false);
        setNotice("تعذّر التقاط الصوت (تأكد من إذن المايكروفون).");
      };
      rec.onend = () => {
        setIsRecording(false);
      };
      recognitionRef.current = rec;
      rec.start();
      setIsRecording(true);
    } catch {
      setIsRecording(false);
      setNotice("تعذّر تشغيل الإدخال الصوتي.");
    }
  };

  const activeStepIdx = getStepIndex(currentStage);

  return (
    <div
      className={`bg-white border border-slate-900 rounded-none flex flex-col ${
        compact ? "h-[680px]" : "h-[740px]"
      }`}
    >
      {/* Persistent Non-Diagnosis Medical Disclaimer Bar + Hard New-Case Reset */}
      <div className="bg-slate-100 border-b border-slate-300 px-3.5 py-2 flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 text-[11px] leading-relaxed text-slate-800">
          <ShieldAlert className="w-4 h-4 text-[#0D6E6E] shrink-0 mt-0.5" />
          <span>{CLIENT_DISCLAIMER_AR}</span>
        </div>
        <button
          type="button"
          onClick={handleHardResetChat}
          title="بدء جلسة جديدة تماماً بدون أي بيانات سابقة"
          className="shrink-0 px-2.5 py-1.5 text-[11px] font-bold border border-slate-900 bg-white hover:bg-[#0F172A] hover:text-white text-[#0F172A] flex items-center gap-1 transition-colors rounded-none"
        >
          <PlusSquare className="w-3.5 h-3.5" />
          <span>حجز لحالة أخرى / شخص آخر</span>
        </button>
      </div>

      {/* 4-Step Clinical Progress Strip */}
      <div className="grid grid-cols-4 border-b border-slate-300 bg-[#F8F9FA] text-[11px] font-semibold">
        {PROGRESS_STEPS.map((step, idx) => {
          const isDone = idx < activeStepIdx;
          const isCurrent = idx === activeStepIdx;
          return (
            <div
              key={step.key}
              className={`px-2 py-2 text-center border-l last:border-l-0 border-slate-300 transition-colors ${
                currentStage === "EMERGENCY"
                  ? "bg-[#B91C1C]/10 text-[#B91C1C]"
                  : isCurrent
                  ? "bg-[#0D6E6E] text-white"
                  : isDone
                  ? "bg-[#0D6E6E]/10 text-[#0D6E6E]"
                  : "text-slate-500"
              }`}
            >
              <span className="tabular-nums ml-1">{idx + 1}.</span>
              <span>{step.label}</span>
            </div>
          );
        })}
      </div>

      {/* Messages Feed */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto p-4 space-y-4 bg-white"
      >
        {messages.map((msg) => {
          const isUser = msg.role === "user";
          const isEmergency = msg.triageStage === "EMERGENCY";
          const isNonIndicated = msg.triageStage === "NON_INDICATED";

          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isUser ? "items-start" : "items-end"}`}
            >
              <div
                className={`max-w-[94%] border rounded-none p-3.5 text-sm leading-relaxed whitespace-pre-line ${
                  isUser
                    ? "bg-[#0F172A] text-white border-[#0F172A]"
                    : isEmergency
                    ? "bg-[#B91C1C]/5 text-[#0F172A] border-2 border-[#B91C1C]"
                    : isNonIndicated
                    ? "bg-[#B45309]/5 text-[#0F172A] border-2 border-[#B45309]"
                    : "bg-[#F8F9FA] text-[#0F172A] border-slate-300"
                }`}
              >
                {isEmergency && (
                  <div className="mb-2 pb-2 border-b border-[#B91C1C] flex items-center gap-2 text-[#B91C1C] font-bold text-xs">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      بوابة الطوارئ الحتمية — تم إيقاف الحجز فوراً (اتصل 122 أو توجه للطوارئ)
                    </span>
                  </div>
                )}

                {isNonIndicated && (
                  <div className="mb-2 pb-2 border-b border-[#B45309] flex items-center gap-2 text-[#B45309] font-bold text-xs">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>تنبيه مطابقة شروط العيادات التعليمية (Non-Indicated / مستثنى)</span>
                  </div>
                )}

                {msg.imagePreview && (
                  <div className="mb-2.5 border border-slate-600 inline-block">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={msg.imagePreview}
                      alt="صورة مرفقة للحالة"
                      className="max-h-36 w-auto object-cover"
                    />
                  </div>
                )}

                <div>{renderFormattedChatText(msg.text, isUser)}</div>

                {msg.bookingTicket && (
                  <BookingTicketCard
                    ticket={msg.bookingTicket}
                    isWaitlist={msg.triageStage === "WAITLISTED"}
                    onStartNewCase={handleHardResetChat}
                  />
                )}
              </div>
              <span className="text-[10px] text-slate-400 mt-1 px-1 tabular-nums">
                {isUser ? "المراجع" : "وكيل DentaMatch"}
              </span>
            </div>
          );
        })}

        {isSending && (
          <div className="flex items-end flex-col">
            <div
              className="border border-slate-300 bg-[#F8F9FA] px-3.5 py-2.5 text-xs text-slate-700 flex items-center gap-2 rounded-none"
              aria-live="polite"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#0D6E6E] animate-pulse shrink-0" />
              <span className="font-medium">
                {CLINICAL_LOADING_STAGES[loadingStageIndex]}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Dynamic Quick-Chips Bar */}
      {quickChips.length > 0 && (
        <div className="px-3.5 py-2.5 border-t border-slate-200 bg-[#F8F9FA]">
          <div className="text-[10px] font-bold uppercase tracking-wide text-slate-500 mb-1.5">
            خيارات سريعة مقترحة
          </div>
          <div className="flex flex-wrap gap-1.5">
            {quickChips.map((chip, idx) => (
              <button
                key={`${chip.label}-${idx}`}
                type="button"
                disabled={isSending}
                onClick={() => {
                  if (hasPlaceholderTemplate(chip.value)) {
                    setInputText(chip.value);
                    setNotice("أكمل الفراغ داخل مربع النص أدناه ثم اضغط «إرسال».");
                    window.setTimeout(() => {
                      inputRef.current?.focus();
                    }, 0);
                  } else {
                    void sendMessage(chip.value);
                  }
                }}
                className="px-2.5 py-1.5 text-xs font-semibold bg-white text-[#0F172A] border border-slate-900 hover:bg-[#0D6E6E] hover:text-white hover:border-[#0D6E6E] disabled:opacity-50 transition-colors rounded-none text-right"
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Photo / X-Ray Preview & Notices */}
      {(needsPhotoHint || attachedImage || notice) && (
        <div className="px-3.5 py-2 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 text-xs">
          {attachedImage && (
            <div className="flex items-center gap-2 border border-[#0D6E6E] bg-[#0D6E6E]/5 px-2.5 py-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={attachedImage.dataUrl}
                alt="معاينة الصورة المرفقة"
                className="w-9 h-9 object-cover border border-slate-500"
              />
              <span className="text-[#0D6E6E] font-bold tabular-nums">
                صورة/أشعة جاهزة للإرسال ({attachedImage.sizeKb} KB)
              </span>
              <button
                type="button"
                onClick={() => setAttachedImage(null)}
                className="p-0.5 text-slate-600 hover:text-[#B91C1C]"
                title="إزالة الصورة"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {!attachedImage && needsPhotoHint && (
            <div className="text-[#0D6E6E] text-[11px] font-semibold">
              تلميح: يمكنك رفع صورة للسن أو أشعة (اختياري) — ستُعرض أيضاً على المُقيّم المختص (HITL).
            </div>
          )}

          {notice && (
            <div className="text-[#B45309] text-[11px] font-semibold">{notice}</div>
          )}
        </div>
      )}

      {/* Multimodal Input Bar (Text + Photo/X-Ray + ar-IQ Voice) */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage();
        }}
        className="p-3 border-t border-slate-900 bg-white flex items-center gap-2"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleImageChange}
          className="hidden"
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          title="رفع صورة سن أو أشعة (تُضغط تلقائياً)"
          className={`px-2.5 py-2.5 border transition-colors rounded-none shrink-0 flex items-center gap-1 text-xs font-bold ${
            attachedImage
              ? "bg-[#0D6E6E] text-white border-[#0D6E6E]"
              : "bg-[#F8F9FA] text-slate-700 border-slate-300 hover:border-slate-900"
          }`}
        >
          <Camera className="w-4 h-4" />
          <span className="hidden sm:inline">صورة/أشعة</span>
        </button>

        <button
          type="button"
          onClick={toggleVoiceInput}
          title={isRecording ? "إيقاف التسجيل الصوتي" : "تسجيل صوتي باللهجة العراقية"}
          className={`p-2.5 border transition-colors rounded-none shrink-0 ${
            isRecording
              ? "bg-[#B91C1C] text-white border-[#B91C1C]"
              : "bg-[#F8F9FA] text-slate-700 border-slate-300 hover:border-slate-900"
          }`}
        >
          {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>

        <input
          ref={inputRef}
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder="اكتب شكواك باللهجة العراقية أو أرسل صورة مباشرة..."
          className="flex-1 px-3 py-2 text-sm border border-slate-300 focus:border-[#0D6E6E] focus:outline-none bg-white rounded-none"
          disabled={isSending}
        />

        <button
          type="submit"
          disabled={isSending || (!inputText.trim() && !attachedImage)}
          className="px-4 py-2.5 bg-[#0D6E6E] hover:bg-[#095454] disabled:bg-slate-300 text-white font-bold text-sm flex items-center gap-1.5 border border-slate-900 disabled:border-slate-300 transition-colors rounded-none shrink-0"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">إرسال</span>
        </button>
      </form>
    </div>
  );
}
