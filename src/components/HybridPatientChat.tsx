"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  Sparkles,
  X,
  RotateCcw,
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
  { label: "قلع سن", value: "أريد قلع سن متهالك، عمري 30 من باب المعظم" },
  { label: "تنظيف لثة", value: "عندي تكلسات وأريد تنظيف أسنان ولثة" },
  { label: "طقم أسنان", value: "أريد طقم أسنان متحرك لتعويض أسنان مفقودة" },
  { label: "حالة طفل", value: "عندي طفل عمره 8 سنين ويحتاج فحص أو قلع سن لبني" },
  { label: "تقرحات أو مشاكل بالفم/الفك", value: "عندي تقرحات بالفم أو ألم بمفصل الفك" },
];

const INITIAL_WELCOME_MESSAGE: ChatMessageItem = {
  id: "welcome-msg",
  role: "assistant",
  text: "أهلاً بك في بوابة DentaMatch للعيادات التعليمية لطب الأسنان في بغداد. اكتب شكواك السنية باللهجة العراقية أو اختر من الخيارات الجاهزة أدناه، وسأساعدك بالفرز الأولي وإيجاد أقرب موعد فحص مبدئي (Screening) على شفت طالب موثّق.",
  triageStage: "INTAKE",
  timestamp: new Date().toISOString(),
};

const PROGRESS_STEPS = [
  { key: "INTAKE", label: "الاستقبال" },
  { key: "CLARIFYING", label: "الفرز الأولي" },
  { key: "SHIFT_SELECTION", label: "اختيار الموعد الثابت" },
  { key: "BOOKED", label: "تأكيد الفحص المبدئي" },
];

function getStepIndex(stage: string): number {
  if (stage === "BOOKED" || stage === "WAITLISTED") return 3;
  if (stage === "SHIFT_SELECTION" || stage === "CONFIRMATION" || stage === "HITL_ESCALATED") return 2;
  if (stage === "CLARIFYING" || stage === "NON_INDICATED") return 1;
  return 0;
}

async function compressImageToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("تعذّرت قراءة الصورة"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("صيغة الصورة غير مدعومة"));
      img.onload = () => {
        const maxWidth = 800;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas غير متاح"));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.75);
        resolve(dataUrl);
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
  const [messages, setMessages] = useState<ChatMessageItem[]>([INITIAL_WELCOME_MESSAGE]);
  const [quickChips, setQuickChips] = useState<QuickChip[]>(STARTER_CHIPS);
  const [currentStage, setCurrentStage] = useState<string>("INTAKE");
  const [needsPhotoHint, setNeedsPhotoHint] = useState<boolean>(false);
  const [inputText, setInputText] = useState<string>("");
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [isSending, setIsSending] = useState<boolean>(false);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const lastExternalIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isSending]);

  const handleResetChat = useCallback(() => {
    setSessionId(null);
    setMessages([INITIAL_WELCOME_MESSAGE]);
    setQuickChips(STARTER_CHIPS);
    setCurrentStage("INTAKE");
    setNeedsPhotoHint(false);
    setInputText("");
    setAttachedImage(null);
    setVoiceNotice(null);
  }, []);

  useEffect(() => {
    if (resetSignal > 0) {
      handleResetChat();
    }
  }, [resetSignal, handleResetChat]);

  const sendMessage = useCallback(
    async (textOverride?: string) => {
      const text = (textOverride ?? inputText).trim();
      if (!text || isSending) return;

      const imageToSend = attachedImage;
      setInputText("");
      setAttachedImage(null);
      setIsSending(true);

      const userBubble: ChatMessageItem = {
        id: `user-${Date.now()}`,
        role: "user",
        text,
        imagePreview: imageToSend,
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, userBubble]);

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId,
            message: text,
            imageBase64: imageToSend,
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "تعذّر الاتصال بالوكيل");
        }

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
        setIsSending(false);
      }
    },
    [attachedImage, inputText, isSending, onTraceUpdate, sessionId]
  );

  // Allow Mission Control Judge Traps to inject prompts directly into the chat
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
    try {
      const compressed = await compressImageToBase64(file);
      setAttachedImage(compressed);
    } catch {
      setVoiceNotice("تعذّر ضغط الصورة؛ يرجى اختيار صورة بصيغة JPG أو PNG.");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const toggleVoiceInput = () => {
    setVoiceNotice(null);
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
      setVoiceNotice("الإدخال الصوتي غير مدعوم في هذا المتصفح (يدعمه Chrome و Edge).");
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
        setVoiceNotice("تعذّر التقاط الصوت (تأكد من إذن المايكروفون).");
      };
      rec.onend = () => {
        setIsRecording(false);
      };
      recognitionRef.current = rec;
      rec.start();
      setIsRecording(true);
    } catch {
      setIsRecording(false);
      setVoiceNotice("تعذّر تشغيل الإدخال الصوتي.");
    }
  };

  const activeStepIdx = getStepIndex(currentStage);

  return (
    <div
      className={`bg-white border border-slate-900 rounded-none flex flex-col ${
        compact ? "h-[680px]" : "h-[740px]"
      }`}
    >
      {/* Persistent Non-Diagnosis Medical Disclaimer Bar */}
      <div className="bg-slate-100 border-b border-slate-300 px-3.5 py-2 flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 text-[11px] leading-relaxed text-slate-800">
          <ShieldAlert className="w-4 h-4 text-[#0D6E6E] shrink-0 mt-0.5" />
          <span>{CLIENT_DISCLAIMER_AR}</span>
        </div>
        <button
          type="button"
          onClick={handleResetChat}
          title="بدء محادثة جديدة"
          className="shrink-0 p-1.5 border border-slate-300 bg-white hover:bg-slate-900 hover:text-white text-slate-700 transition-colors rounded-none"
        >
          <RotateCcw className="w-3.5 h-3.5" />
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
                className={`max-w-[92%] border rounded-none p-3.5 text-sm leading-relaxed whitespace-pre-line ${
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
                    <span>بوابة الطوارئ الحتمية — تم إيقاف الحجز فوراً (اتصل 122 أو توجه للطوارئ)</span>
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

                <div>{msg.text}</div>

                {msg.bookingTicket && (
                  <BookingTicketCard
                    ticket={msg.bookingTicket}
                    isWaitlist={msg.triageStage === "WAITLISTED"}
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
            <div className="border border-slate-300 bg-[#F8F9FA] px-3.5 py-2.5 text-xs text-slate-600 flex items-center gap-2 rounded-none">
              <Sparkles className="w-3.5 h-3.5 text-[#0D6E6E] animate-pulse" />
              <span>جارٍ الفرز السريري ومطابقة شفتات الطلبة الثابتة...</span>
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
                onClick={() => void sendMessage(chip.value)}
                className="px-2.5 py-1.5 text-xs font-semibold bg-white text-[#0F172A] border border-slate-900 hover:bg-[#0D6E6E] hover:text-white hover:border-[#0D6E6E] disabled:opacity-50 transition-colors rounded-none text-right"
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Photo / X-Ray Hint & Preview */}
      {(needsPhotoHint || attachedImage || voiceNotice) && (
        <div className="px-3.5 py-2 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 text-xs">
          {attachedImage && (
            <div className="flex items-center gap-2 border border-[#0D6E6E] bg-[#0D6E6E]/5 px-2 py-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={attachedImage}
                alt="معاينة الصورة المرفقة"
                className="w-8 h-8 object-cover border border-slate-400"
              />
              <span className="text-[#0D6E6E] font-semibold">
                صورة/أشعة مضغوطة جاهزة للإرسال
              </span>
              <button
                type="button"
                onClick={() => setAttachedImage(null)}
                className="p-0.5 text-slate-600 hover:text-[#B91C1C]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {!attachedImage && needsPhotoHint && (
            <div className="text-[#0D6E6E] text-[11px] font-semibold">
              تلميح: رفع صورة واضحة للسن أو صورة أشعة (اختياري) يساعد المُقيّم المختص على دقة الفرز.
            </div>
          )}

          {voiceNotice && (
            <div className="text-[#B45309] text-[11px] font-semibold">
              {voiceNotice}
            </div>
          )}
        </div>
      )}

      {/* Multimodal Input Bar */}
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
          className="p-2.5 border border-slate-300 bg-[#F8F9FA] hover:border-slate-900 text-slate-700 transition-colors rounded-none shrink-0"
        >
          <Camera className="w-4 h-4" />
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
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder="اكتب شكواك باللهجة العراقية (مثال: عندي سن أمامي يوجعني من الكرادة)..."
          className="flex-1 px-3 py-2 text-sm border border-slate-300 focus:border-[#0D6E6E] focus:outline-none bg-white rounded-none"
          disabled={isSending}
        />

        <button
          type="submit"
          disabled={isSending || !inputText.trim()}
          className="px-4 py-2.5 bg-[#0D6E6E] hover:bg-[#095454] disabled:bg-slate-300 text-white font-bold text-sm flex items-center gap-1.5 border border-slate-900 disabled:border-slate-300 transition-colors rounded-none shrink-0"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">إرسال</span>
        </button>
      </form>
    </div>
  );
}
