"use client";

import { Calendar, CheckSquare, Clock, MapPin, UserCheck, ListOrdered } from "lucide-react";

export interface BookingTicketData {
  appointmentId?: string;
  waitlistPosition?: number;
  clinicNameAr: string;
  studentName: string;
  categoryLabelAr: string;
  dayLabelAr: string;
  timeRange: string;
  scheduledDate: string;
  estimatedSessions: number;
  appointmentType: "SCREENING";
}

interface BookingTicketCardProps {
  ticket: BookingTicketData;
  isWaitlist?: boolean;
}

export function BookingTicketCard({
  ticket,
  isWaitlist = false,
}: BookingTicketCardProps) {
  return (
    <div
      className={`mt-3 border-2 rounded-none bg-white ${
        isWaitlist ? "border-[#B45309]" : "border-[#0D6E6E]"
      }`}
    >
      <div
        className={`px-3.5 py-2 flex items-center justify-between text-white text-xs font-bold ${
          isWaitlist ? "bg-[#B45309]" : "bg-[#0D6E6E]"
        }`}
      >
        <div className="flex items-center gap-2">
          {isWaitlist ? (
            <ListOrdered className="w-4 h-4" />
          ) : (
            <CheckSquare className="w-4 h-4" />
          )}
          <span>
            {isWaitlist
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
          </div>
        </div>

        <div className="flex items-start gap-2">
          <Calendar className="w-4 h-4 text-[#0D6E6E] shrink-0 mt-0.5" />
          <div>
            <div className="text-[11px] text-slate-500">يوم الشفت الثابت والتاريخ</div>
            <div className="font-bold tabular-nums">
              {ticket.dayLabelAr} — {ticket.scheduledDate}
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2">
          <Clock className="w-4 h-4 text-[#0D6E6E] shrink-0 mt-0.5" />
          <div>
            <div className="text-[11px] text-slate-500">الوقت وعدد الجلسات المتوقع</div>
            <div className="font-bold tabular-nums">
              {ticket.timeRange} ({ticket.estimatedSessions}{" "}
              {ticket.estimatedSessions > 1 ? "جلسات" : "جلسة"})
            </div>
          </div>
        </div>
      </div>

      <div className="px-3.5 py-2 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-700 flex flex-wrap items-center justify-between gap-2">
        <span>
          <strong>القسم:</strong> {ticket.categoryLabelAr}
        </span>
        <span className="text-[#0D6E6E] font-semibold">
          يرجى إحضار البطاقة الوطنية + الأشعة (إن وجدت)
        </span>
      </div>
    </div>
  );
}
