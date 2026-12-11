"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Clock,
  ListOrdered,
  MapPin,
  ShieldCheck,
  UserCheck,
  XCircle,
} from "lucide-react";
import {
  BAGHDAD_FREE_POLICY_AR,
  DEFAULT_GATE_PROTOCOL_AR,
} from "@/lib/clinicalLabels";
import { formatSessionsAr } from "@/lib/arabicPlural";

export interface BookingTicketData {
  appointmentId?: string;
  waitlistPosition?: number;
  clinicNameAr: string;
  studentName: string;
  studentPhone?: string | null;
  category?: string;
  categoryLabelAr: string;
  clinicalSummaryAr?: string;
  dayLabelAr: string;
  timeRange: string;
  scheduledDate: string;
  estimatedSessions: number;
  appointmentType: "SCREENING";
  feePolicyAr?: string;
  gateProtocolAr?: string;
  pedoRequirementsAr?: string | null;
  isPediatric?: boolean;
  isMultiClinic?: boolean;
}

interface BookingTicketCardProps {
  ticket: BookingTicketData;
  isWaitlist?: boolean;
  onStartNewCase?: () => void;
}

export function BookingTicketCard({
  ticket,
  isWaitlist = false,
  onStartNewCase,
}: BookingTicketCardProps) {
  const [gateBusy, setGateBusy] = useState(false);
  const [gateConfirmedMsg, setGateConfirmedMsg] = useState<string | null>(null);
  const [cancelStep, setCancelStep] = useState<"idle" | "confirm" | "busy" | "done">("idle");
  const [cancelPromoted, setCancelPromoted] = useState<boolean>(false);
  const [cancelResultMsg, setCancelResultMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleGateArrival = async () => {
    if (!ticket.appointmentId || gateBusy) return;
    setGateBusy(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/appointments/${ticket.appointmentId}/gate-arrival`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "تعذّر إرسال إشعار البوابة");
      setGateConfirmedMsg(
        data.messageAr ||
          "تم إشعار الطالب بنزوله لبوابة التفتيش لتسجيل دخولك بدفتر الأمنية."
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "خطأ غير متوقع");
    } finally {
      setGateBusy(false);
    }
  };

  const handlePatientCancel = async () => {
    if (!ticket.appointmentId) return;
    setCancelStep("busy");
    setActionError(null);
    try {
      const res = await fetch(`/api/appointments/${ticket.appointmentId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cancelledBy: "PATIENT",
          backfillMode: "PRE_SHIFT_EXTERNAL",
          reason: "اعتذار المريض مباشرة من تذكرة الحجز",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "تعذّر إلغاء الموعد");
      setCancelStep("done");
      const didPromote = Boolean(data.promoted);
      setCancelPromoted(didPromote);
      const promotedName =
        data.promotedPatientName || data.promotedAppointment?.patientName;
      setCancelResultMsg(
        didPromote
          ? `تم إلغاء الموعد وترقية مريض بديل تلقائياً (Auto-Backfill) لكرسي الطالب${promotedName ? ` (${promotedName})` : ""}.`
          : "تم إلغاء الموعد وتحرير كرسي الطالب بنجاح."
      );
    } catch (err) {
      setCancelStep("idle");
      setActionError(err instanceof Error ? err.message : "خطأ غير متوقع");
    }
  };

  return (
    <div
      className={`mt-3 border-2 rounded-none bg-white ${
        cancelStep === "done"
          ? "border-slate-400 opacity-90"
          : isWaitlist
          ? "border-[#B45309]"
          : "border-[#0D6E6E]"
      }`}
    >
      {/* Header */}
      <div
        className={`px-3.5 py-2 flex items-center justify-between text-white text-xs font-bold ${
          cancelStep === "done"
            ? "bg-slate-600"
            : isWaitlist
            ? "bg-[#B45309]"
            : "bg-[#0D6E6E]"
        }`}
      >
        <div className="flex items-center gap-2">
          {isWaitlist ? (
            <ListOrdered className="w-4 h-4" />
          ) : (
            <CheckSquare className="w-4 h-4" />
          )}
          <span>
            {cancelStep === "done"
              ? cancelPromoted
                ? "موعد مُلغى — تم تعويض الكرسي تلقائياً (Auto-Backfill)"
                : "موعد مُلغى — تم تحرير كرسي الطالب"
              : isWaitlist
              ? `تذكرة قائمة الانتظار الذكية — الترتيب #${ticket.waitlistPosition ?? 1}`
              : "تذكرة موعد الفحص المبدئي (Screening Visit)"}
          </span>
        </div>
        {ticket.appointmentId && (
          <span className="font-mono text-[10px] opacity-90 tabular-nums">
            #{ticket.appointmentId.slice(-6).toUpperCase()}
          </span>
        )}
      </div>

      {/* 100% Free Reassurance Badge */}
      <div className="px-3.5 py-2 bg-[#0D6E6E]/10 border-b border-[#0D6E6E]/30 text-[11px] font-bold text-[#0D6E6E] flex items-center gap-1.5">
        <ShieldCheck className="w-4 h-4 shrink-0" />
        <span>{ticket.feePolicyAr || BAGHDAD_FREE_POLICY_AR}</span>
      </div>

      {/* Core Grid */}
      <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-800">
        <div className="flex items-start gap-2">
          <MapPin className="w-4 h-4 text-[#0D6E6E] shrink-0 mt-0.5" />
          <div>
            <div className="text-[11px] text-slate-500">العيادة التعليمية</div>
            <div className="font-bold">{ticket.clinicNameAr}</div>
          </div>
        </div>

        <div className="flex items-start gap-2">
          <UserCheck className="w-4 h-4 text-[#0D6E6E] shrink-0 mt-0.5" />
          <div>
            <div className="text-[11px] text-slate-500">الطالب المعالج / المسار</div>
            <div className="font-bold">{ticket.studentName}</div>
            {ticket.studentPhone ? (
              <div className="text-[11px] text-[#0D6E6E] font-mono tabular-nums">
                {ticket.studentPhone}
              </div>
            ) : (
              <div className="text-[10px] text-slate-500">
                رقم الطالب محمي للخصوصية (التواصل عبر النظام عند البوابة)
              </div>
            )}
          </div>
        </div>

        <div className="flex items-start gap-2">
          <Calendar className="w-4 h-4 text-[#0D6E6E] shrink-0 mt-0.5" />
          <div>
            <div className="text-[11px] text-slate-500">يوم الشفت الثابت والتاريخ</div>
            <div className="font-bold tabular-nums">
              {ticket.dayLabelAr} —{" "}
              <span dir="ltr" className="inline-block tabular-nums">
                {ticket.scheduledDate}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2">
          <Clock className="w-4 h-4 text-[#0D6E6E] shrink-0 mt-0.5" />
          <div>
            <div className="text-[11px] text-slate-500">الوقت الثابت والجلسات المتوقعة</div>
            <div className="font-bold tabular-nums">
              <span dir="ltr" className="inline-block tabular-nums">
                {ticket.timeRange}
              </span>{" "}
              ({formatSessionsAr(ticket.estimatedSessions)})
            </div>
          </div>
        </div>
      </div>

      {/* Clean Clinical Summary */}
      {ticket.clinicalSummaryAr && (
        <div className="mx-3.5 mb-2.5 p-2 bg-[#F8F9FA] border border-slate-200 text-[11px] text-slate-700">
          <strong>الملخص السريري:</strong> {ticket.clinicalSummaryAr}
        </div>
      )}

      {/* University Gate Security Protocol Box */}
      <div className="mx-3.5 mb-2.5 p-2.5 bg-slate-50 border border-slate-900 text-[11px] text-slate-800 space-y-1">
        <div className="font-extrabold text-[#0F172A]">
          بروتوكول بوابة التفتيش الجامعية (هام جداً):
        </div>
        <p className="leading-relaxed">
          {ticket.gateProtocolAr || DEFAULT_GATE_PROTOCOL_AR}
        </p>
      </div>

      {/* Mandatory Pedo IDs Checklist */}
      {(ticket.isPediatric || ticket.pedoRequirementsAr) && (
        <div className="mx-3.5 mb-2.5 p-2.5 bg-[#B45309]/10 border border-[#B45309] text-[11px] text-slate-900 space-y-1">
          <div className="font-extrabold text-[#B45309] flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>قائمة المتطلبات الإلزامية لحالات الأطفال:</span>
          </div>
          <p className="leading-relaxed">
            {ticket.pedoRequirementsAr ||
              "(1) هوية الطفل، (2) هوية ولي الأمر، (3) حضور ولي الأمر شخصياً لتوقيع التعهد الخطي داخل العيادة."}
          </p>
        </div>
      )}

      {/* Interactive Patient Action Bar */}
      {!isWaitlist && ticket.appointmentId && cancelStep !== "done" && (
        <div className="px-3.5 py-2.5 bg-slate-50 border-t border-slate-300 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={gateBusy || Boolean(gateConfirmedMsg)}
              onClick={() => void handleGateArrival()}
              className={`px-3 py-1.5 text-xs font-bold border rounded-none flex items-center gap-1.5 transition-colors ${
                gateConfirmedMsg
                  ? "bg-emerald-700 text-white border-emerald-700"
                  : "bg-[#0D6E6E] hover:bg-[#095454] text-white border-slate-900"
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {gateConfirmedMsg
                  ? "تم إشعار الطالب بوصولك للبوابة"
                  : gateBusy
                  ? "جارٍ إرسال الإشعار..."
                  : "وصلت للبوابة (I'm at the Gate)"}
              </span>
            </button>

            {cancelStep === "idle" && (
              <button
                type="button"
                onClick={() => setCancelStep("confirm")}
                className="px-3 py-1.5 text-xs font-bold bg-white hover:bg-[#B91C1C] hover:text-white text-[#B91C1C] border border-[#B91C1C] rounded-none flex items-center gap-1"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>اعتذار / إلغاء الموعد</span>
              </button>
            )}

            {cancelStep === "confirm" && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handlePatientCancel()}
                  className="px-3 py-1.5 text-xs font-bold bg-[#B91C1C] text-white border border-slate-900 rounded-none"
                >
                  تأكيد الإلغاء وتحرير الكرسي
                </button>
                <button
                  type="button"
                  onClick={() => setCancelStep("idle")}
                  className="px-2.5 py-1.5 text-xs font-bold bg-white border border-slate-300 rounded-none"
                >
                  تراجع
                </button>
              </div>
            )}

            {cancelStep === "busy" && (
              <span className="text-xs text-slate-600 font-semibold">
                جارٍ الإلغاء وتفعيل التعويض التلقائي...
              </span>
            )}
          </div>

          {gateConfirmedMsg && (
            <div className="p-2 bg-emerald-50 border border-emerald-700 text-[11px] font-bold text-emerald-900">
              {gateConfirmedMsg}
            </div>
          )}

          {actionError && (
            <div className="p-2 bg-red-50 border border-[#B91C1C] text-[11px] font-bold text-[#B91C1C]">
              {actionError}
            </div>
          )}
        </div>
      )}

      {cancelResultMsg && (
        <div className="px-3.5 py-2.5 bg-amber-50 border-t border-[#B45309] text-[11px] font-bold text-slate-900">
          {cancelResultMsg}
        </div>
      )}

      {/* Footer */}
      <div className="px-3.5 py-2 bg-white border-t border-slate-200 text-[11px] text-slate-700 flex flex-wrap items-center justify-between gap-2">
        <span>
          <strong>القسم:</strong> {ticket.categoryLabelAr}
        </span>
        {onStartNewCase && (
          <button
            type="button"
            onClick={onStartNewCase}
            className="text-[#0D6E6E] font-bold underline hover:text-slate-900"
          >
            حجز لحالة أخرى / شخص آخر
          </button>
        )}
      </div>
    </div>
  );
}
