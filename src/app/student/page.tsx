"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  X,
  Zap,
} from "lucide-react";
import {
  ACTIVE_CATEGORY_OPTIONS,
  APPOINTMENT_STATUS_AR,
  CATEGORY_LABELS_AR,
  DAYS_AR,
  ELIGIBILITY_AR,
} from "@/lib/clinicalLabels";

interface ClinicItem {
  id: string;
  nameAr: string;
  universityAr: string;
  districtAr: string;
}

interface ShiftItem {
  id: string;
  category: string;
  dayOfWeek: number;
  dayLabelAr: string;
  startTime: string;
  endTime: string;
  maxPatientsPerShift: number;
  isActive: boolean;
}

interface RequirementItem {
  id: string;
  category: string;
  requiredCount: number;
  completedCount: number;
}

interface StudentAppointmentItem {
  id: string;
  appointmentType: string;
  sessionNumber: number;
  totalPlannedSessions: number;
  scheduledDate: string;
  status: string;
  cancellationReason: string | null;
  patient: {
    id: string;
    fullName: string;
    phone: string;
    age: number;
    districtAr: string;
    reliabilityScore: number;
  };
  shift: ShiftItem;
  triageCase: {
    id: string;
    rawComplaint: string;
    suspectedCategory: string;
    aiVisionSummary: string | null;
    imageBase64: string | null;
    xrayBase64: string | null;
    eligibility: string;
    estimatedSessions: number;
  };
}

interface StudentRecord {
  id: string;
  fullName: string;
  phone: string;
  universityIdNo: string;
  year: "YEAR_4" | "YEAR_5";
  groupName: string;
  verificationStatus: "PENDING" | "VERIFIED" | "REJECTED";
  clinic: ClinicItem;
  shifts: ShiftItem[];
  requirements: RequirementItem[];
  appointments: StudentAppointmentItem[];
}

export default function StudentDashboardPage() {
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [clinics, setClinics] = useState<ClinicItem[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    type: "success" | "warning" | "error";
    title: string;
    detail: string;
  } | null>(null);

  // Clinical Override Modal state
  const [overrideTarget, setOverrideTarget] = useState<StudentAppointmentItem | null>(null);
  const [overrideMode, setOverrideMode] = useState<"NON_INDICATED" | "REROUTE">("REROUTE");
  const [overrideCategory, setOverrideCategory] = useState<string>("Y4_OPERATIVE");
  const [overrideNotes, setOverrideNotes] = useState<string>("");

  // Register Student Modal state
  const [showRegisterModal, setShowRegisterModal] = useState<boolean>(false);
  const [regForm, setRegForm] = useState({
    fullName: "",
    phone: "",
    universityIdNo: "",
    year: "YEAR_5" as "YEAR_4" | "YEAR_5",
    groupName: "Group A",
    clinicId: "",
    category: "Y5_OPERATIVE_ENDO",
    dayOfWeek: 1,
    startTime: "08:30",
    endTime: "12:00",
    maxPatientsPerShift: 2,
    requiredCount: 6,
    idCardImageUrl: "",
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/students", { cache: "no-store" });
      const data = await res.json();
      const list: StudentRecord[] = data.students ?? [];
      const clinicList: ClinicItem[] = data.clinics ?? [];
      setStudents(list);
      setClinics(clinicList);

      setSelectedStudentId((prev) => {
        if (prev && list.some((s) => s.id === prev)) return prev;
        return list[0]?.id ?? "";
      });

      if (clinicList.length > 0) {
        setRegForm((prev) => ({
          ...prev,
          clinicId: prev.clinicId || clinicList[0].id,
        }));
      }
    } catch {
      setBanner({
        type: "error",
        title: "تعذّر تحميل بيانات الطلبة",
        detail: "يرجى المحاولة مرة أخرى.",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const currentStudent =
    students.find((s) => s.id === selectedStudentId) ?? students[0] ?? null;

  const handleConfirmIndicated = async (apptId: string) => {
    setActionBusy(apptId);
    setBanner(null);
    try {
      const res = await fetch(`/api/appointments/${apptId}/override`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision: "INDICATED",
          reviewerNotes: "تم فحص الحالة واعتماد صلاحيتها (Indicated) من قبل المشرف السريري.",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل التأكيد");
      setBanner({
        type: "success",
        title: "تم اعتماد الحالة (Indicated) وتحديث رصيد التخرج",
        detail: data.summaryAr,
      });
      await loadData();
    } catch (err) {
      setBanner({
        type: "error",
        title: "تعذّر تأكيد الحالة",
        detail: err instanceof Error ? err.message : "خطأ غير متوقع",
      });
    } finally {
      setActionBusy(null);
    }
  };

  const handleCancelAndBackfill = async (apptId: string) => {
    setActionBusy(apptId);
    setBanner(null);
    try {
      const res = await fetch(`/api/appointments/${apptId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cancelledBy: "PATIENT",
          reason: "اعتذار المريض قبل بدء الشفت الأكاديمي",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل الإلغاء");
      setBanner({
        type: data.promoted ? "success" : "warning",
        title: data.promoted
          ? `تم التعويض التلقائي الفوري للكرسي خلال ${data.latencyMs}ms (Auto-Backfill)`
          : "تم إلغاء الموعد وتحرير الكرسي",
        detail: `${data.notificationAr} (تم خصم ${Math.abs(data.reliabilityDelta)} نقطة من موثوقية المريض المعتذر لتصبح ${data.previousPatientNewReliability}%).`,
      });
      await loadData();
    } catch (err) {
      setBanner({
        type: "error",
        title: "تعذّر تنفيذ الإلغاء والتعويض التلقائي",
        detail: err instanceof Error ? err.message : "خطأ غير متوقع",
      });
    } finally {
      setActionBusy(null);
    }
  };

  const handleSubmitOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideTarget) return;
    setActionBusy(overrideTarget.id);
    setBanner(null);
    try {
      const res = await fetch(`/api/appointments/${overrideTarget.id}/override`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision: overrideMode,
          actualCategory: overrideMode === "REROUTE" ? overrideCategory : undefined,
          reviewerNotes:
            overrideNotes.trim() ||
            (overrideMode === "REROUTE"
              ? "إعادة توجيه سريري بعد الفحص المبدئي"
              : "الحالة غير مطابقة لمتطلبات هذه العيادة"),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل التجاوز السريري");
      setBanner({
        type: "success",
        title:
          overrideMode === "REROUTE"
            ? "تم تنفيذ إعادة التوجيه السريري وتعويض الكرسي (Clinical Override)"
            : "تم تسجيل عدم المطابقة (Non-Indicated) وتفعيل التعويض التلقائي",
        detail: data.summaryAr,
      });
      setOverrideTarget(null);
      setOverrideNotes("");
      await loadData();
    } catch (err) {
      setBanner({
        type: "error",
        title: "فشل تنفيذ التجاوز السريري",
        detail: err instanceof Error ? err.message : "خطأ غير متوقع",
      });
    } finally {
      setActionBusy(null);
    }
  };

  const handleRegisterStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionBusy("register");
    try {
      const dayObj = DAYS_AR.find((d) => d.dayOfWeek === Number(regForm.dayOfWeek)) ?? DAYS_AR[1];
      const res = await fetch("/api/students", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: regForm.fullName,
          phone: regForm.phone,
          universityIdNo: regForm.universityIdNo,
          year: regForm.year,
          groupName: regForm.groupName,
          clinicId: regForm.clinicId,
          idCardImageUrl: regForm.idCardImageUrl || null,
          shifts: [
            {
              category: regForm.category,
              dayOfWeek: dayObj.dayOfWeek,
              dayLabelAr: dayObj.label,
              startTime: regForm.startTime,
              endTime: regForm.endTime,
              maxPatientsPerShift: Number(regForm.maxPatientsPerShift),
            },
          ],
          requirements: [
            {
              category: regForm.category,
              requiredCount: Number(regForm.requiredCount),
              completedCount: 0,
            },
          ],
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "تعذّر التسجيل");
      setShowRegisterModal(false);
      setRegForm((prev) => ({
        ...prev,
        fullName: "",
        phone: "",
        universityIdNo: "",
        idCardImageUrl: "",
      }));
      setBanner({
        type: "success",
        title: "تم تسجيل الطالب بنجاح (بانتظار توثيق الهوية الجامعية)",
        detail: `أُضيف الطالب ${data.student.fullName} إلى طابور التوثيق في صفحة الكلية (/admin).`,
      });
      await loadData();
      setSelectedStudentId(data.student.id);
    } catch (err) {
      setBanner({
        type: "error",
        title: "تعذّر تسجيل الطالب",
        detail: err instanceof Error ? err.message : "خطأ غير متوقع",
      });
    } finally {
      setActionBusy(null);
    }
  };

  const handleIdFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setRegForm((prev) => ({ ...prev, idCardImageUrl: String(reader.result) }));
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Top Bar */}
      <div className="border-b border-slate-900 pb-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold tracking-wider uppercase text-[#0D6E6E] mb-1">
            لوحة طالب طب الأسنان — المرحلتين الرابعة والخامسة
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0F172A]">
            إدارة متطلبات التخرج، الشفتات الثابتة، والقرار السريري
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedStudentId}
            onChange={(e) => setSelectedStudentId(e.target.value)}
            className="px-3 py-2 text-sm font-semibold bg-white border border-slate-900 rounded-none min-w-[260px]"
          >
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.fullName} ({s.year === "YEAR_5" ? "خامسة" : "رابعة"} — {s.clinic.universityAr})
                {s.verificationStatus === "PENDING" ? " [قيد التدقيق]" : ""}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void loadData()}
            className="p-2.5 bg-white border border-slate-300 hover:border-slate-900 rounded-none"
            title="تحديث البيانات"
          >
            <RefreshCw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowRegisterModal(true)}
            className="px-4 py-2 text-xs sm:text-sm font-bold bg-[#0D6E6E] hover:bg-[#095454] text-white border border-slate-900 flex items-center gap-1.5 rounded-none"
          >
            <UserPlus className="w-4 h-4" />
            <span>تسجيل طالب جديد</span>
          </button>
        </div>
      </div>

      {/* Action Feedback Banner */}
      {banner && (
        <div
          className={`p-4 border-2 rounded-none flex items-start justify-between gap-3 ${
            banner.type === "success"
              ? "bg-[#0D6E6E]/5 border-[#0D6E6E] text-[#0F172A]"
              : banner.type === "warning"
              ? "bg-[#B45309]/5 border-[#B45309] text-[#0F172A]"
              : "bg-[#B91C1C]/5 border-[#B91C1C] text-[#0F172A]"
          }`}
        >
          <div className="space-y-1">
            <div className="font-bold text-sm flex items-center gap-2">
              {banner.type === "success" ? (
                <Zap className="w-4 h-4 text-[#0D6E6E]" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-[#B91C1C]" />
              )}
              <span>{banner.title}</span>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">{banner.detail}</p>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="p-1 hover:bg-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {loading || !currentStudent ? (
        <div className="bg-white border border-slate-300 p-10 text-center text-sm text-slate-500">
          جارٍ تحميل لوحة الطالب من قاعدة بيانات Neon...
        </div>
      ) : (
        <div className="space-y-6">
          {/* Student Profile Header Strip */}
          <div className="bg-white border border-slate-900 p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl font-extrabold text-[#0F172A]">
                  {currentStudent.fullName}
                </h2>
                <span
                  className={`px-2.5 py-0.5 text-xs font-bold border rounded-none ${
                    currentStudent.verificationStatus === "VERIFIED"
                      ? "bg-[#0D6E6E] text-white border-[#0D6E6E]"
                      : currentStudent.verificationStatus === "PENDING"
                      ? "bg-[#B45309]/10 text-[#B45309] border-[#B45309]"
                      : "bg-[#B91C1C]/10 text-[#B91C1C] border-[#B91C1C]"
                  }`}
                >
                  {currentStudent.verificationStatus === "VERIFIED"
                    ? "موثّق (VERIFIED)"
                    : currentStudent.verificationStatus === "PENDING"
                    ? "قيد التدقيق (PENDING)"
                    : "مرفوض"}
                </span>
              </div>
              <div className="text-xs text-slate-600 flex flex-wrap gap-4 tabular-nums">
                <span>الهوية الجامعية: <strong>{currentStudent.universityIdNo}</strong></span>
                <span>{currentStudent.groupName}</span>
                <span>{currentStudent.clinic.nameAr} ({currentStudent.clinic.districtAr})</span>
                <span>الهاتف: {currentStudent.phone}</span>
              </div>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-600 border border-slate-300 px-3 py-2 bg-[#F8F9FA]">
              <ShieldCheck className="w-4 h-4 text-[#0D6E6E]" />
              <span>مطابقة تلقائية للشفتات الثابتة فقط</span>
            </div>
          </div>

          {/* Requirements Grid + Fixed Shifts Table */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Graduation Requirements Grid */}
            <div className="lg:col-span-5 bg-white border border-slate-900">
              <div className="px-4 py-3 border-b border-slate-900 bg-[#0F172A] text-white text-sm font-bold">
                متطلبات التخرج السريرية (Graduation Quotas)
              </div>
              <div className="p-4 space-y-4">
                {currentStudent.requirements.map((req) => {
                  const pct = Math.min(
                    100,
                    Math.round((req.completedCount / Math.max(1, req.requiredCount)) * 100)
                  );
                  return (
                    <div key={req.id} className="border border-slate-200 p-3 bg-[#F8F9FA]">
                      <div className="flex items-center justify-between text-xs font-bold mb-2">
                        <span>{CATEGORY_LABELS_AR[req.category] ?? req.category}</span>
                        <span className="tabular-nums text-[#0D6E6E]">
                          {req.completedCount} / {req.requiredCount} ({pct}%)
                        </span>
                      </div>
                      <div className="w-full h-2.5 bg-slate-200 border border-slate-300">
                        <div
                          className="h-full bg-[#0D6E6E] transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Fixed Clinic Shifts Table */}
            <div className="lg:col-span-7 bg-white border border-slate-900">
              <div className="px-4 py-3 border-b border-slate-900 bg-[#0F172A] text-white text-sm font-bold flex items-center justify-between">
                <span>الشفتات الأكاديمية الثابتة (Fixed Non-Negotiable Shifts)</span>
                <Clock className="w-4 h-4" />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-100 border-b border-slate-300 text-slate-700">
                    <tr>
                      <th className="p-3 font-bold">العيادة السريرية</th>
                      <th className="p-3 font-bold">اليوم الثابت</th>
                      <th className="p-3 font-bold">الوقت</th>
                      <th className="p-3 font-bold">السعة/شفت</th>
                      <th className="p-3 font-bold">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {currentStudent.shifts.map((shift) => (
                      <tr key={shift.id}>
                        <td className="p-3 font-semibold">
                          {CATEGORY_LABELS_AR[shift.category] ?? shift.category}
                        </td>
                        <td className="p-3 font-bold">{shift.dayLabelAr}</td>
                        <td className="p-3 font-mono tabular-nums">
                          {shift.startTime} – {shift.endTime}
                        </td>
                        <td className="p-3 tabular-nums font-bold">
                          {shift.maxPatientsPerShift} مراجع
                        </td>
                        <td className="p-3">
                          <span className="px-2 py-0.5 bg-[#0D6E6E]/10 text-[#0D6E6E] border border-[#0D6E6E] font-bold">
                            نشط
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Upcoming Appointments & Clinical Actions */}
          <div className="bg-white border border-slate-900">
            <div className="px-4 py-3 border-b border-slate-900 bg-[#0F172A] text-white flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold">
                <Calendar className="w-4 h-4" />
                <span>المواعيد والإجراءات السريرية الحية ({currentStudent.appointments.length})</span>
              </div>
              <span className="text-[11px] text-slate-300">
                بروتوكول المرحلتين: فحص مبدئي ← Indicated أو إعادة توجيه أو تعويض فوري
              </span>
            </div>

            {currentStudent.appointments.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                لا توجد مواعيد مسجلة لهذا الطالب حالياً. اختر الطالب "علي حسن الكعبي" أو "مصطفى طارق الجبوري" لمعاينة المواعيد النشطة.
              </div>
            ) : (
              <div className="divide-y divide-slate-300">
                {currentStudent.appointments.map((appt) => {
                  const isActive =
                    appt.status === "SCHEDULED" || appt.status === "CONFIRMED";
                  return (
                    <div key={appt.id} className="p-4 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-extrabold text-base text-[#0F172A]">
                              {appt.patient.fullName}
                            </span>
                            <span className="px-2 py-0.5 text-[11px] font-bold border border-slate-900 bg-slate-100 tabular-nums">
                              الموثوقية: {appt.patient.reliabilityScore}%
                            </span>
                            <span
                              className={`px-2 py-0.5 text-[11px] font-bold border ${
                                appt.status === "COMPLETED"
                                  ? "bg-[#0D6E6E] text-white border-[#0D6E6E]"
                                  : appt.status === "CONFIRMED" || appt.status === "SCHEDULED"
                                  ? "bg-[#0D6E6E]/10 text-[#0D6E6E] border-[#0D6E6E]"
                                  : "bg-[#B91C1C]/10 text-[#B91C1C] border-[#B91C1C]"
                              }`}
                            >
                              {APPOINTMENT_STATUS_AR[appt.status] ?? appt.status}
                            </span>
                            <span className="px-2 py-0.5 text-[11px] font-semibold bg-slate-50 border border-slate-300 tabular-nums">
                              {appt.appointmentType === "SCREENING"
                                ? "زيارة فحص مبدئي"
                                : `جلسة علاجية ${appt.sessionNumber}/${appt.totalPlannedSessions}`}
                            </span>
                          </div>
                          <div className="text-xs text-slate-600 flex flex-wrap gap-3 tabular-nums">
                            <span>العمر: {appt.patient.age} سنة</span>
                            <span>المنطقة: {appt.patient.districtAr}</span>
                            <span>الهاتف: {appt.patient.phone}</span>
                            <span>
                              الشفت: {appt.shift.dayLabelAr} {appt.shift.startTime}–{appt.shift.endTime} (
                              {appt.scheduledDate.slice(0, 10)})
                            </span>
                            <span>
                              الصلاحية: <strong>{ELIGIBILITY_AR[appt.triageCase.eligibility] ?? appt.triageCase.eligibility}</strong>
                            </span>
                          </div>
                        </div>

                        {isActive && (
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={actionBusy === appt.id}
                              onClick={() => void handleConfirmIndicated(appt.id)}
                              className="px-3 py-2 text-xs font-bold bg-[#0D6E6E] hover:bg-[#095454] text-white border border-slate-900 flex items-center gap-1.5 rounded-none disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>تأكيد الصلاحية (Indicated)</span>
                            </button>

                            <button
                              type="button"
                              disabled={actionBusy === appt.id}
                              onClick={() => {
                                setOverrideTarget(appt);
                                setOverrideMode("REROUTE");
                                setOverrideCategory("Y4_OPERATIVE");
                                setOverrideNotes("");
                              }}
                              className="px-3 py-2 text-xs font-bold bg-white hover:bg-[#B45309] hover:text-white text-[#B45309] border border-[#B45309] rounded-none disabled:opacity-50"
                            >
                              غير مطابقة / إعادة توجيه (Clinical Override)
                            </button>

                            <button
                              type="button"
                              disabled={actionBusy === appt.id}
                              onClick={() => void handleCancelAndBackfill(appt.id)}
                              className="px-3 py-2 text-xs font-bold bg-[#B91C1C] hover:bg-red-800 text-white border border-slate-900 rounded-none disabled:opacity-50"
                            >
                              محاكاة اعتذار المريض (Cancel & Auto-Backfill)
                            </button>
                          </div>
                        )}
                      </div>

                      {/* AI Triage Summary & Optional Media */}
                      <div className="bg-[#F8F9FA] border border-slate-200 p-3 text-xs space-y-1.5">
                        <div>
                          <strong className="text-slate-900">شكوى المراجع:</strong>{" "}
                          <span className="text-slate-700">{appt.triageCase.rawComplaint}</span>
                        </div>
                        {appt.triageCase.aiVisionSummary && (
                          <div className="text-[#0D6E6E]">
                            <strong>ملخص الفرز الذكي:</strong> {appt.triageCase.aiVisionSummary}
                          </div>
                        )}
                        {(appt.triageCase.imageBase64 || appt.triageCase.xrayBase64) && (
                          <div className="pt-2 flex gap-2">
                            {appt.triageCase.imageBase64 && (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={appt.triageCase.imageBase64}
                                alt="صورة سريرية مرفقة"
                                className="h-20 border border-slate-400 object-cover"
                              />
                            )}
                            {appt.triageCase.xrayBase64 && (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={appt.triageCase.xrayBase64}
                                alt="صورة أشعة مرفقة"
                                className="h-20 border border-slate-400 object-cover"
                              />
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Clinical Override Modal */}
      {overrideTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border-2 border-slate-900 w-full max-w-lg rounded-none">
            <div className="px-4 py-3 bg-[#0F172A] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">
                التجاوز وإعادة التوجيه السريري — {overrideTarget.patient.fullName}
              </h3>
              <button type="button" onClick={() => setOverrideTarget(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitOverride} className="p-4 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setOverrideMode("REROUTE")}
                  className={`p-2.5 font-bold border rounded-none ${
                    overrideMode === "REROUTE"
                      ? "bg-[#0D6E6E] text-white border-[#0D6E6E]"
                      : "bg-white text-slate-700 border-slate-300"
                  }`}
                >
                  إعادة توجيه لعيادة أخرى (Reroute)
                </button>
                <button
                  type="button"
                  onClick={() => setOverrideMode("NON_INDICATED")}
                  className={`p-2.5 font-bold border rounded-none ${
                    overrideMode === "NON_INDICATED"
                      ? "bg-[#B91C1C] text-white border-[#B91C1C]"
                      : "bg-white text-slate-700 border-slate-300"
                  }`}
                >
                  غير مطابقة نهائياً (Non-Indicated)
                </button>
              </div>

              {overrideMode === "REROUTE" && (
                <div>
                  <label className="block font-bold mb-1">العيادة الصحيحة الفعلية بعد الفحص:</label>
                  <select
                    value={overrideCategory}
                    onChange={(e) => setOverrideCategory(e.target.value)}
                    className="w-full p-2.5 border border-slate-900 bg-white rounded-none"
                  >
                    {ACTIVE_CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block font-bold mb-1">ملاحظة المشرف السريري:</label>
                <textarea
                  rows={3}
                  value={overrideNotes}
                  onChange={(e) => setOverrideNotes(e.target.value)}
                  placeholder="مثال: السن يحتاج حشوة عادية في المرحلة الرابعة بدلاً من حشوة جذر..."
                  className="w-full p-2.5 border border-slate-300 focus:border-slate-900 focus:outline-none rounded-none"
                />
              </div>

              <div className="bg-[#F8F9FA] border border-slate-200 p-2.5 text-[11px] text-slate-600">
                سيقوم المحرك الحتمي تلقائياً بتحرير كرسي الطالب الحالي وتفعيل <strong>Auto-Backfill</strong> لترقية المريض #1 من قائمة الانتظار.
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setOverrideTarget(null)}
                  className="px-4 py-2 border border-slate-300 font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={actionBusy === overrideTarget.id}
                  className="px-4 py-2 bg-[#0F172A] hover:bg-[#0D6E6E] text-white font-bold border border-slate-900"
                >
                  تنفيذ القرار السريري
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Register New Student Modal */}
      {showRegisterModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border-2 border-slate-900 w-full max-w-xl rounded-none">
            <div className="px-4 py-3 bg-[#0F172A] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Plus className="w-4 h-4" />
                <span>تسجيل طالب طب أسنان جديد وتحديد شفته الثابت</span>
              </h3>
              <button type="button" onClick={() => setShowRegisterModal(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleRegisterStudent} className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">الاسم الكامل *</label>
                  <input
                    required
                    value={regForm.fullName}
                    onChange={(e) => setRegForm({ ...regForm, fullName: e.target.value })}
                    placeholder="مثال: سيف الدين خالد العاني"
                    className="w-full p-2 border border-slate-300 rounded-none"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">رقم الهوية الجامعية *</label>
                  <input
                    required
                    value={regForm.universityIdNo}
                    onChange={(e) => setRegForm({ ...regForm, universityIdNo: e.target.value })}
                    placeholder="مثال: UOB-DENT-5-999"
                    className="w-full p-2 border border-slate-300 rounded-none"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">رقم الهاتف *</label>
                  <input
                    required
                    value={regForm.phone}
                    onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })}
                    placeholder="07701234567"
                    className="w-full p-2 border border-slate-300 rounded-none"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">المرحلة الدراسية</label>
                  <select
                    value={regForm.year}
                    onChange={(e) =>
                      setRegForm({ ...regForm, year: e.target.value as "YEAR_4" | "YEAR_5" })
                    }
                    className="w-full p-2 border border-slate-300 bg-white rounded-none"
                  >
                    <option value="YEAR_4">المرحلة الرابعة (Year 4)</option>
                    <option value="YEAR_5">المرحلة الخامسة (Year 5)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">الكلية / الجامعة</label>
                  <select
                    value={regForm.clinicId}
                    onChange={(e) => setRegForm({ ...regForm, clinicId: e.target.value })}
                    className="w-full p-2 border border-slate-300 bg-white rounded-none"
                  >
                    {clinics.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nameAr}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">الكروب الأكاديمي</label>
                  <input
                    value={regForm.groupName}
                    onChange={(e) => setRegForm({ ...regForm, groupName: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded-none"
                  />
                </div>
              </div>

              <div className="border-t border-slate-200 pt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-bold mb-1">عيادة الشفت الثابت ومتطلب التخرج</label>
                  <select
                    value={regForm.category}
                    onChange={(e) => setRegForm({ ...regForm, category: e.target.value })}
                    className="w-full p-2 border border-slate-300 bg-white rounded-none"
                  >
                    {ACTIVE_CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold mb-1">اليوم الثابت</label>
                  <select
                    value={regForm.dayOfWeek}
                    onChange={(e) =>
                      setRegForm({ ...regForm, dayOfWeek: Number(e.target.value) })
                    }
                    className="w-full p-2 border border-slate-300 bg-white rounded-none"
                  >
                    {DAYS_AR.map((d) => (
                      <option key={d.dayOfWeek} value={d.dayOfWeek}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold mb-1">العدد المطلوب للتخرج (Quota)</label>
                  <input
                    type="number"
                    min={1}
                    max={25}
                    value={regForm.requiredCount}
                    onChange={(e) =>
                      setRegForm({ ...regForm, requiredCount: Number(e.target.value) })
                    }
                    className="w-full p-2 border border-slate-300 rounded-none tabular-nums"
                  />
                </div>

                <div>
                  <label className="block font-bold mb-1">بداية الشفت</label>
                  <input
                    value={regForm.startTime}
                    onChange={(e) => setRegForm({ ...regForm, startTime: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded-none font-mono"
                  />
                </div>

                <div>
                  <label className="block font-bold mb-1">نهاية الشفت</label>
                  <input
                    value={regForm.endTime}
                    onChange={(e) => setRegForm({ ...regForm, endTime: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded-none font-mono"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block font-bold mb-1">صورة الهوية الجامعية (اختياري)</label>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleIdFileUpload}
                    className="w-full p-1.5 border border-slate-300 bg-[#F8F9FA] rounded-none"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowRegisterModal(false)}
                  className="px-4 py-2 border border-slate-300 font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={actionBusy === "register"}
                  className="px-4 py-2 bg-[#0D6E6E] hover:bg-[#095454] text-white font-bold border border-slate-900"
                >
                  إرسال للتوثيق
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
