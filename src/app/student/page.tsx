"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  FlaskConical,
  Lock,
  MapPin,
  MessageCircle,
  PhoneCall,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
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
import { formatVisitorsAr } from "@/lib/arabicPlural";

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
  gateArrivedAt: string | null;
  humanEscalationRequired: boolean;
  labRedoCount: number;
  lastLabRedoReason: string | null;
  backfillTierUsed: string | null;
  patient: {
    id: string;
    fullName: string;
    phone: string;
    age: number;
    districtAr: string;
    reliabilityScore: number;
    isMultiClinic: boolean;
    additionalNeedsAr: string | null;
  };
  shift: ShiftItem;
  triageCase: {
    id: string;
    rawComplaint: string;
    clinicalSummaryAr: string | null;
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
  showPhoneToConfirmedPatients: boolean;
  clinic: ClinicItem;
  shifts: ShiftItem[];
  requirements: RequirementItem[];
  appointments: StudentAppointmentItem[];
}

function buildWhatsAppHref(phone: string, patientName: string, dayLabel: string, startTime: string): string {
  const digits = phone.replace(/\D/g, "");
  const intl = digits.startsWith("0") ? `964${digits.slice(1)}` : digits;
  const text = encodeURIComponent(
    `مرحباً ${patientName}، تذكير بموعد الفحص المبدئي المجاني في العيادة التعليمية يوم ${dayLabel} الساعة ${startTime} صباحاً. يرجى الحضور قبل الموعد بـ 10 دقائق والضغط على زر "وصلت للبوابة" عند وصولك.`
  );
  return `https://wa.me/${intl}?text=${text}`;
}

async function compressIdImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("تعذّرت قراءة صورة الهوية"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("صيغة صورة غير مدعومة"));
      img.onload = () => {
        const maxWidth = 800;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("Canvas غير متاح"));
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.72));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const INACTIVE_APPT_STATUSES = new Set([
  "CANCELLED_BY_PATIENT",
  "CANCELLED_BY_STUDENT",
  "NO_SHOW",
  "REROUTED",
]);

function getAppointmentSortRank(status: string): number {
  switch (status) {
    case "IN_TREATMENT":
      return 0;
    case "CONFIRMED":
      return 1;
    case "SCHEDULED":
      return 2;
    case "COMPLETED":
      return 3;
    default:
      return 4;
  }
}

function sortStudentAppointments(list: StudentAppointmentItem[]): StudentAppointmentItem[] {
  return [...list].sort((a, b) => {
    const rankDiff = getAppointmentSortRank(a.status) - getAppointmentSortRank(b.status);
    if (rankDiff !== 0) return rankDiff;
    return new Date(a.scheduledDate).getTime() - new Date(b.scheduledDate).getTime();
  });
}

export default function StudentDashboardPage() {
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [clinics, setClinics] = useState<ClinicItem[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string>("");
  const [caseTab, setCaseTab] = useState<"screening" | "treatment">("screening");
  const [loading, setLoading] = useState<boolean>(true);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const sessionActionLockRef = useRef<Set<string>>(new Set());
  const [banner, setBanner] = useState<{
    type: "success" | "warning" | "error";
    title: string;
    detail: string;
  } | null>(null);

  // Clinical Override Modal
  const [overrideTarget, setOverrideTarget] = useState<StudentAppointmentItem | null>(null);
  const [overrideMode, setOverrideMode] = useState<"NON_INDICATED" | "REROUTE">("REROUTE");
  const [overrideCategory, setOverrideCategory] = useState<string>("Y4_OPERATIVE");
  const [overrideNotes, setOverrideNotes] = useState<string>("");

  // Walk-in / Plus-One Modal
  const [showWalkinModal, setShowWalkinModal] = useState<boolean>(false);
  const [walkinForm, setWalkinForm] = useState({
    sourceType: "COMPANION_PLUS_ONE" as "COMPANION_PLUS_ONE" | "RADIOLOGY_WALKIN",
    category: "Y4_OPERATIVE",
    guestName: "",
    notes: "",
  });

  // Register Student Modal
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
    endTime: "11:00",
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

  const screeningAppointments = sortStudentAppointments(
    (currentStudent?.appointments ?? []).filter((a) => a.status !== "IN_TREATMENT")
  );
  const activeTreatmentAppointments = sortStudentAppointments(
    (currentStudent?.appointments ?? []).filter((a) => a.status === "IN_TREATMENT")
  );

  const handleTogglePrivacy = async () => {
    if (!currentStudent) return;
    setActionBusy("privacy");
    try {
      const nextVal = !currentStudent.showPhoneToConfirmedPatients;
      const res = await fetch(`/api/students/${currentStudent.id}/privacy`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ showPhoneToConfirmedPatients: nextVal }),
      });
      if (!res.ok) throw new Error("فشل تحديث إعداد الخصوصية");
      setBanner({
        type: "success",
        title: "تم تحديث إعداد خصوصية رقم الهاتف",
        detail: nextVal
          ? "سيظهر رقم هاتفك فقط للمرضى المثبّتين بعد تأكيد الحجز."
          : "رقم هاتفك مخفي الآن عن جميع المرضى (التواصل يتم عبر تنبيهات البوابة فقط).",
      });
      await loadData();
    } catch (err) {
      setBanner({
        type: "error",
        title: "تعذّر تحديث الخصوصية",
        detail: err instanceof Error ? err.message : "خطأ غير متوقع",
      });
    } finally {
      setActionBusy(null);
    }
  };

  const handleConfirmIndicated = async (apptId: string) => {
    setActionBusy(apptId);
    setBanner(null);
    try {
      const res = await fetch(`/api/appointments/${apptId}/override`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision: "INDICATED",
          reviewerNotes: "تم اعتماد صلاحية الحالة (Indicated) ونقلها إلى العلاج الفعلي.",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل التأكيد");
      setBanner({
        type: "success",
        title: "تم اعتماد الصلاحية وبدء خطة العلاج (IN_TREATMENT)",
        detail: data.summaryAr,
      });
      setCaseTab("treatment");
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

  const handleSessionAction = async (
    apptId: string,
    mode: "NEXT_SESSION" | "LAB_REDO" | "COMPLETE_TREATMENT",
    expectedScheduledDate?: string
  ) => {
    // Synchronous ref lock prevents double-click / double-submit (+14d bug protection)
    if (sessionActionLockRef.current.has(apptId) || actionBusy === apptId) return;
    sessionActionLockRef.current.add(apptId);
    setActionBusy(apptId);
    setBanner(null);
    try {
      const res = await fetch(`/api/appointments/${apptId}/session`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          expectedScheduledDate,
          reason:
            mode === "LAB_REDO"
              ? "إعادة طبعة / تعديل عمل المختبر (+7 أيام على نفس الشفت الثابت)"
              : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل تحديث الجلسة");
      setBanner({
        type: mode === "LAB_REDO" ? "warning" : "success",
        title:
          mode === "COMPLETE_TREATMENT"
            ? "تم إتمام العلاج بالكامل واحتساب (+1) في متطلبات التخرج!"
            : mode === "LAB_REDO"
            ? "تم تسجيل إعادة الجلسة / خطأ مختبر (Lab Redo +7 أيام)"
            : "تمت جدولة الجلسة العلاجية القادمة بنجاح",
        detail: data.summaryAr,
      });
      await loadData();
    } catch (err) {
      setBanner({
        type: "error",
        title: "تعذّر تحديث الجلسة",
        detail: err instanceof Error ? err.message : "خطأ غير متوقع",
      });
    } finally {
      sessionActionLockRef.current.delete(apptId);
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
          backfillMode: "PRE_SHIFT_EXTERNAL",
          reason: "اعتذار / غياب المريض عن الشفت الأكاديمي",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "فشل الإلغاء");
      setBanner({
        type: data.promoted ? "success" : "warning",
        title: data.promoted
          ? `تم التعويض التلقائي الفوري للكرسي خلال ${data.latencyMs}ms (Auto-Backfill)`
          : "تم إلغاء الموعد وتحرير الكرسي",
        detail: `${data.notificationAr} (موثوقية المريض المعتذر أصبحت ${data.previousPatientNewReliability}%).`,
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
      const isSameClinicAndDay = Boolean(data.sameClinic && data.sameDay);
      setBanner({
        type:
          overrideMode === "REROUTE" && !isSameClinicAndDay
            ? "warning"
            : "success",
        title:
          overrideMode === "REROUTE"
            ? isSameClinicAndDay
              ? "تم التحويل الفوري بنفس الكلية ونفس اليوم"
              : "تنبيه: تم التحويل لجامعة/يوم بديل لعدم توفر كرسي شاغر بنفس الكلية واليوم"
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

  const handleSubmitWalkin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentStudent) return;
    setActionBusy("walkin");
    setBanner(null);
    try {
      const res = await fetch("/api/walkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clinicId: currentStudent.clinic.id,
          category: walkinForm.category,
          sourceType: walkinForm.sourceType,
          guestName: walkinForm.guestName.trim() || undefined,
          notes: walkinForm.notes.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "تعذّر تحويل المراجع الحاضر");
      setShowWalkinModal(false);
      setWalkinForm((prev) => ({ ...prev, guestName: "", notes: "" }));
      setBanner({
        type: "success",
        title: `تم التحويل الفوري بنجاح إلى الزميل ${data.matchedStudentName} (${data.latencyMs}ms)`,
        detail: data.summaryAr,
      });
      await loadData();
    } catch (err) {
      setBanner({
        type: "error",
        title: "تعذّر تحويل المراجع الحاضر",
        detail: err instanceof Error ? err.message : "خطأ غير متوقع",
      });
    } finally {
      setActionBusy(null);
    }
  };

  const handleRegisterStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regForm.idCardImageUrl) {
      setBanner({
        type: "error",
        title: "صورة الهوية الجامعية مطلوبة",
        detail: "يرجى رفع صورة واضحة للهوية الجامعية لإرسال الطلب إلى عمادة الكلية للتوثيق.",
      });
      return;
    }
    setActionBusy("register");
    try {
      const dayObj =
        DAYS_AR.find((d) => d.dayOfWeek === Number(regForm.dayOfWeek)) ?? DAYS_AR[1];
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
          idCardImageUrl: regForm.idCardImageUrl,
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
        title: "تم تسجيل الطالب وإرسال صورة الهوية الجامعية للتوثيق (PENDING)",
        detail: `أُضيف الطالب ${data.student.fullName} إلى تبويب توثيق الهويات في لوحة الكلية (/admin).`,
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

  const handleIdFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressIdImage(file);
      setRegForm((prev) => ({ ...prev, idCardImageUrl: compressed }));
    } catch {
      setBanner({
        type: "error",
        title: "تعذّرت قراءة صورة الهوية",
        detail: "يرجى اختيار صورة بصيغة JPG أو PNG.",
      });
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Top Bar */}
      <div className="border-b border-slate-900 pb-4 flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="text-[11px] font-bold tracking-wider uppercase text-[#0D6E6E]">
              لوحة طالب طب الأسنان — المرحلتين الرابعة والخامسة
            </span>
            <span className="px-2 py-0.5 text-[10px] font-extrabold bg-[#B45309] text-white border border-slate-900 rounded-none">
              وضع العرض التجريبي (Demo Mode)
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0F172A]">
            متطلبات التخرج، الشفتات الثابتة، وامتصاص الغياب
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedStudentId}
            onChange={(e) => setSelectedStudentId(e.target.value)}
            className="px-3 py-2 text-sm font-semibold bg-white border border-slate-900 rounded-none min-w-[240px]"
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
            onClick={() => setShowWalkinModal(true)}
            className="px-3.5 py-2 text-xs font-extrabold bg-[#0F172A] hover:bg-[#0D6E6E] text-white border border-slate-900 flex items-center gap-1.5 rounded-none"
          >
            <Users className="w-4 h-4" />
            <span>تحويل مراجع حاضر الآن (مرافق / أشعة)</span>
          </button>

          <button
            type="button"
            onClick={() => setShowRegisterModal(true)}
            className="px-3.5 py-2 text-xs font-bold bg-[#0D6E6E] hover:bg-[#095454] text-white border border-slate-900 flex items-center gap-1.5 rounded-none"
          >
            <UserPlus className="w-4 h-4" />
            <span>تسجيل طالب جديد</span>
          </button>

          <button
            type="button"
            onClick={() => void loadData()}
            className="p-2.5 bg-white border border-slate-300 hover:border-slate-900 rounded-none"
            title="تحديث البيانات"
          >
            <RefreshCw className="w-4 h-4" />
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
          <button type="button" onClick={() => setBanner(null)} className="p-1 hover:bg-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {loading || !currentStudent ? (
        <div className="bg-white border border-slate-300 p-10 text-center text-sm text-slate-500">
          جارٍ تحميل لوحة الطالب من Neon PostgreSQL...
        </div>
      ) : (
        <div className="space-y-6">
          {/* Student Profile Header Strip + Privacy Toggle */}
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
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={actionBusy === "privacy"}
                onClick={() => void handleTogglePrivacy()}
                className={`px-3 py-2 text-xs font-bold border flex items-center gap-2 rounded-none transition-colors ${
                  currentStudent.showPhoneToConfirmedPatients
                    ? "bg-[#0D6E6E]/10 text-[#0D6E6E] border-[#0D6E6E]"
                    : "bg-[#F8F9FA] text-slate-800 border-slate-900"
                }`}
              >
                <Lock className="w-3.5 h-3.5" />
                <span>
                  إظهار رقمي للمرضى المثبّتين فقط:{" "}
                  <strong>{currentStudent.showPhoneToConfirmedPatients ? "مفعّل" : "مخفي"}</strong>
                </span>
              </button>

              <div className="flex items-center gap-1.5 text-xs text-slate-600 border border-slate-300 px-3 py-2 bg-[#F8F9FA]">
                <ShieldCheck className="w-4 h-4 text-[#0D6E6E]" />
                <span>شفتات أكاديمية ثابتة</span>
              </div>
            </div>
          </div>

          {/* Requirements Grid + Fixed Shifts Table */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white border border-slate-900">
              <div className="px-4 py-3 border-b border-slate-900 bg-[#0F172A] text-white text-sm font-bold flex items-center justify-between">
                <span>متطلبات التخرج السريرية</span>
                <span className="text-[10px] font-mono text-slate-300">+1 ONLY ON COMPLETE</span>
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
                        <div className="h-full bg-[#0D6E6E] transition-all" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-7 bg-white border border-slate-900">
              <div className="px-4 py-3 border-b border-slate-900 bg-[#0F172A] text-white text-sm font-bold flex items-center justify-between">
                <span>الشفتات الأكاديمية الثابتة (Fixed Academic Shifts)</span>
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
                          <span dir="ltr" className="inline-block tabular-nums">
                            {shift.startTime}–{shift.endTime}
                          </span>
                        </td>
                        <td className="p-3 tabular-nums font-bold">
                          {formatVisitorsAr(shift.maxPatientsPerShift)}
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

          {/* Separated 2-Tab Student Cases Console */}
          <div className="bg-white border border-slate-900">
            <div className="flex flex-wrap items-center justify-between border-b border-slate-900 bg-[#0F172A] text-white">
              <div className="flex">
                <button
                  type="button"
                  onClick={() => setCaseTab("screening")}
                  className={`px-4 py-3 text-xs sm:text-sm font-bold flex items-center gap-2 border-l border-slate-700 ${
                    caseTab === "screening"
                      ? "bg-[#0D6E6E] text-white"
                      : "bg-[#0F172A] text-slate-300 hover:text-white"
                  }`}
                >
                  <Calendar className="w-4 h-4" />
                  <span>مواعيد الفحص المبدئي (Screening)</span>
                  <span className="px-1.5 py-0.5 text-[10px] bg-white text-[#0F172A] tabular-nums">
                    {screeningAppointments.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setCaseTab("treatment")}
                  className={`px-4 py-3 text-xs sm:text-sm font-bold flex items-center gap-2 border-l border-slate-700 ${
                    caseTab === "treatment"
                      ? "bg-[#0D6E6E] text-white"
                      : "bg-[#0F172A] text-slate-300 hover:text-white"
                  }`}
                >
                  <FlaskConical className="w-4 h-4" />
                  <span>الحالات قيد العلاج (Active Multi-Session)</span>
                  <span className="px-1.5 py-0.5 text-[10px] bg-amber-400 text-slate-950 tabular-nums">
                    {activeTreatmentAppointments.length}
                  </span>
                </button>
              </div>
            </div>

            {/* TAB A: SCREENING APPOINTMENTS */}
            {caseTab === "screening" && (
              <>
                {screeningAppointments.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    لا توجد مواعيد فحص مبدئي لهذا الطالب حالياً.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-300">
                    {screeningAppointments.map((appt) => {
                      const isActive =
                        appt.status === "SCHEDULED" || appt.status === "CONFIRMED";
                      const isInactive = INACTIVE_APPT_STATUSES.has(appt.status);
                      return (
                        <div
                          key={appt.id}
                          className={`p-4 space-y-3 ${
                            isInactive ? "opacity-65 bg-slate-50" : ""
                          }`}
                        >
                          {/* AI-First -> Human Escalation Banner */}
                          {isActive && appt.humanEscalationRequired && (
                            <div className="p-2.5 bg-amber-50 border-2 border-[#B45309] flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-2 font-bold text-[#B45309]">
                                <AlertTriangle className="w-4 h-4 shrink-0" />
                                <span>
                                  تصعيد بشري مطلوب (AI-First → Human): لم يؤكد المريض تذكير الحضور منذ أكثر من ساعتين — يُنصح بالتواصل المباشر!
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <a
                                  href={`tel:${appt.patient.phone}`}
                                  className="px-2.5 py-1 bg-[#0F172A] text-white font-bold flex items-center gap-1 rounded-none"
                                >
                                  <PhoneCall className="w-3.5 h-3.5" />
                                  <span>اتصال مباشر</span>
                                </a>
                                <a
                                  href={buildWhatsAppHref(
                                    appt.patient.phone,
                                    appt.patient.fullName,
                                    appt.shift.dayLabelAr,
                                    appt.shift.startTime
                                  )}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="px-2.5 py-1 bg-emerald-700 text-white font-bold flex items-center gap-1 rounded-none"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  <span>تذكير واتساب</span>
                                </a>
                              </div>
                            </div>
                          )}

                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-extrabold text-base text-[#0F172A]">
                                  {appt.patient.fullName}
                                </span>

                                {appt.gateArrivedAt && (
                                  <span className="px-2 py-0.5 text-[11px] font-extrabold bg-emerald-600 text-white border border-slate-900 flex items-center gap-1">
                                    <MapPin className="w-3 h-3" />
                                    <span>وصل للبوابة! انزل لتسجيل اسمه بالأمنية</span>
                                  </span>
                                )}

                                {appt.patient.isMultiClinic && (
                                  <span className="px-2 py-0.5 text-[10px] font-bold bg-sky-100 text-sky-900 border border-sky-700">
                                    Multi-Clinic (يغطي أكثر من متطلب)
                                  </span>
                                )}

                                <span className="px-2 py-0.5 text-[11px] font-bold border border-slate-900 bg-slate-100 tabular-nums">
                                  الموثوقية: {appt.patient.reliabilityScore}%
                                </span>

                                <span
                                  className={`px-2 py-0.5 text-[11px] font-bold border ${
                                    appt.status === "COMPLETED"
                                      ? "bg-[#0D6E6E] text-white border-[#0D6E6E]"
                                      : isActive
                                      ? "bg-[#0D6E6E]/10 text-[#0D6E6E] border-[#0D6E6E]"
                                      : "bg-[#B91C1C]/10 text-[#B91C1C] border-[#B91C1C]"
                                  }`}
                                >
                                  {APPOINTMENT_STATUS_AR[appt.status] ?? appt.status}
                                </span>
                              </div>

                              <div className="text-xs text-slate-600 flex flex-wrap gap-3 tabular-nums">
                                <span>العمر: {appt.patient.age} سنة</span>
                                <span>المنطقة: {appt.patient.districtAr}</span>
                                <span>الهاتف: {appt.patient.phone}</span>
                                <span>
                                  الشفت: {appt.shift.dayLabelAr}{" "}
                                  <span dir="ltr" className="inline-block tabular-nums">
                                    {appt.shift.startTime}–{appt.shift.endTime}
                                  </span>{" "}
                                  (
                                  <span dir="ltr" className="inline-block tabular-nums">
                                    {appt.scheduledDate.slice(0, 10)}
                                  </span>
                                  )
                                </span>
                                <span>
                                  الجلسات المتوقعة: <strong>{appt.totalPlannedSessions}</strong>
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
                                  <span>تأكيد الصلاحية (بدء العلاج)</span>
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
                                  اعتذار / غياب (Auto-Backfill)
                                </button>
                              </div>
                            )}
                          </div>

                          {/* Clean Clinical Summary (NO phone leaks!) + Direct Reminder Links */}
                          <div className="bg-[#F8F9FA] border border-slate-200 p-3 text-xs space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <strong className="text-slate-900">الملخص السريري:</strong>{" "}
                                <span className="text-slate-700">
                                  {appt.triageCase.clinicalSummaryAr || appt.triageCase.rawComplaint}
                                </span>
                              </div>
                              {isActive && !appt.humanEscalationRequired && (
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <a
                                    href={`tel:${appt.patient.phone}`}
                                    className="px-2 py-1 border border-slate-300 bg-white hover:border-slate-900 text-[11px] font-bold flex items-center gap-1"
                                  >
                                    <PhoneCall className="w-3 h-3" />
                                    <span>اتصال</span>
                                  </a>
                                  <a
                                    href={buildWhatsAppHref(
                                      appt.patient.phone,
                                      appt.patient.fullName,
                                      appt.shift.dayLabelAr,
                                      appt.shift.startTime
                                    )}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="px-2 py-1 border border-emerald-700 bg-emerald-50 text-emerald-900 text-[11px] font-bold flex items-center gap-1"
                                  >
                                    <MessageCircle className="w-3 h-3" />
                                    <span>واتساب</span>
                                  </a>
                                </div>
                              )}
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
                                    className="h-24 border border-slate-900 object-cover"
                                  />
                                )}
                                {appt.triageCase.xrayBase64 && (
                                  /* eslint-disable-next-line @next/next/no-img-element */
                                  <img
                                    src={appt.triageCase.xrayBase64}
                                    alt="صورة أشعة مرفقة"
                                    className="h-24 border border-slate-900 object-cover"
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
              </>
            )}

            {/* TAB B: ACTIVE MULTI-SESSION TREATMENT */}
            {caseTab === "treatment" && (
              <>
                {activeTreatmentAppointments.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    لا توجد حالات قيد العلاج الفعلي حالياً. اضغط «تأكيد الصلاحية (بدء العلاج)» على أي موعد فحص مبدئي لنقله هنا دون احتساب التخرج مبكراً.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-300">
                    {activeTreatmentAppointments.map((appt) => (
                      <div key={appt.id} className="p-4 space-y-3 bg-[#0D6E6E]/[0.02]">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-extrabold text-base text-[#0F172A]">
                                {appt.patient.fullName}
                              </span>
                              <span className="px-2.5 py-0.5 text-xs font-extrabold bg-[#0D6E6E] text-white tabular-nums">
                                الجلسة {appt.sessionNumber} من {appt.totalPlannedSessions}
                              </span>
                              {appt.labRedoCount > 0 && (
                                <span className="px-2 py-0.5 text-[11px] font-bold bg-[#B45309]/10 text-[#B45309] border border-[#B45309] tabular-nums">
                                  إعادة مختبر (Lab Redo): {appt.labRedoCount}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-600 flex flex-wrap gap-3 tabular-nums">
                              <span>
                                العيادة: <strong>{CATEGORY_LABELS_AR[appt.shift.category] ?? appt.shift.category}</strong>
                              </span>
                              <span>
                                الموعد القادم:{" "}
                                <strong>
                                  {appt.shift.dayLabelAr}{" "}
                                  <span dir="ltr" className="inline-block tabular-nums">
                                    {appt.scheduledDate.slice(0, 10)}
                                  </span>
                                </strong>{" "}
                                (
                                <span dir="ltr" className="inline-block tabular-nums">
                                  {appt.shift.startTime}–{appt.shift.endTime}
                                </span>
                                )
                              </span>
                              <span>الهاتف: {appt.patient.phone}</span>
                            </div>
                            {appt.lastLabRedoReason && (
                              <div className="text-[11px] text-[#B45309] font-semibold">
                                آخر سبب إعادة مختبر: {appt.lastLabRedoReason}
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={actionBusy === appt.id || appt.sessionNumber >= appt.totalPlannedSessions}
                              onClick={() =>
                                void handleSessionAction(appt.id, "NEXT_SESSION", appt.scheduledDate)
                              }
                              className="px-3 py-2 text-xs font-bold bg-white hover:bg-slate-900 hover:text-white text-[#0F172A] border border-slate-900 rounded-none disabled:opacity-40"
                            >
                              جدولة الجلسة القادمة (+7 أيام)
                            </button>

                            <button
                              type="button"
                              disabled={actionBusy === appt.id}
                              onClick={() =>
                                void handleSessionAction(appt.id, "LAB_REDO", appt.scheduledDate)
                              }
                              className="px-3 py-2 text-xs font-bold bg-[#B45309]/10 hover:bg-[#B45309] hover:text-white text-[#B45309] border border-[#B45309] rounded-none disabled:opacity-50"
                            >
                              {actionBusy === appt.id
                                ? "جارٍ التحديث..."
                                : "إعادة الجلسة / خطأ مختبر (Lab Redo)"}
                            </button>

                            <button
                              type="button"
                              disabled={actionBusy === appt.id}
                              onClick={() => void handleSessionAction(appt.id, "COMPLETE_TREATMENT")}
                              className="px-3 py-2 text-xs font-extrabold bg-[#0D6E6E] hover:bg-[#095454] text-white border border-slate-900 flex items-center gap-1.5 rounded-none disabled:opacity-50"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>إتمام العلاج بالكامل (+1 تخرج)</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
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
                  placeholder="مثال: السن يحتاج حشوة عادية بالرابعة — تحويل بنفس اليوم شفت 10:30..."
                  className="w-full p-2.5 border border-slate-300 focus:border-slate-900 focus:outline-none rounded-none"
                />
              </div>

              <div className="bg-[#F8F9FA] border border-slate-200 p-2.5 text-[11px] text-slate-600">
                عند خفض الحالة من المرحلة الخامسة إلى الرابعة، يبحث المحرك أولاً عن طالب مرحلة رابعة في <strong>نفس الكلية ونفس اليوم</strong> (شفت <span dir="ltr" className="inline-block tabular-nums font-bold">10:30–13:00</span>) لتحويل المريض خلال 30–60 دقيقة بدلاً من تأجيله أسبوعاً، ويعوّض كرسيك تلقائياً.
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

      {/* Walk-in / Companion Plus-One / Radiology Modal */}
      {showWalkinModal && currentStudent && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border-2 border-slate-900 w-full max-w-md rounded-none">
            <div className="px-4 py-3 bg-[#0F172A] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Users className="w-4 h-4" />
                <span>تحويل مراجع حاضر الآن (مرافق / أشعة)</span>
              </h3>
              <button type="button" onClick={() => setShowWalkinModal(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitWalkin} className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setWalkinForm({ ...walkinForm, sourceType: "COMPANION_PLUS_ONE" })
                  }
                  className={`p-2 font-bold border ${
                    walkinForm.sourceType === "COMPANION_PLUS_ONE"
                      ? "bg-[#0D6E6E] text-white border-[#0D6E6E]"
                      : "bg-white text-slate-700 border-slate-300"
                  }`}
                >
                  مرافق مريض (Plus-One)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setWalkinForm({ ...walkinForm, sourceType: "RADIOLOGY_WALKIN" })
                  }
                  className={`p-2 font-bold border ${
                    walkinForm.sourceType === "RADIOLOGY_WALKIN"
                      ? "bg-[#0D6E6E] text-white border-[#0D6E6E]"
                      : "bg-white text-slate-700 border-slate-300"
                  }`}
                >
                  محوّل من الأشعة (Radiology)
                </button>
              </div>

              <div>
                <label className="block font-bold mb-1">العيادة المناسبة لحالة المراجع الحاضر:</label>
                <select
                  value={walkinForm.category}
                  onChange={(e) => setWalkinForm({ ...walkinForm, category: e.target.value })}
                  className="w-full p-2 border border-slate-900 bg-white rounded-none"
                >
                  {ACTIVE_CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold mb-1">اسم المراجع الحاضر (اختياري):</label>
                <input
                  value={walkinForm.guestName}
                  onChange={(e) => setWalkinForm({ ...walkinForm, guestName: e.target.value })}
                  placeholder="مثال: علي حسين (مرافق مريض)"
                  className="w-full p-2 border border-slate-300 rounded-none"
                />
              </div>

              <div>
                <label className="block font-bold mb-1">ملاحظة سريرية سريعة:</label>
                <input
                  value={walkinForm.notes}
                  onChange={(e) => setWalkinForm({ ...walkinForm, notes: e.target.value })}
                  placeholder="مثال: يحتاج تنظيف لثة أو حشوة عادية وهو حاضر الآن"
                  className="w-full p-2 border border-slate-300 rounded-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowWalkinModal(false)}
                  className="px-4 py-2 border border-slate-300 font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={actionBusy === "walkin"}
                  className="px-4 py-2 bg-[#0D6E6E] text-white font-bold border border-slate-900"
                >
                  توجيه فوري لأعلى زميل احتياجاً
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Register New Student Modal (Mandatory Compressed ID Photo) */}
      {showRegisterModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border-2 border-slate-900 w-full max-w-xl rounded-none">
            <div className="px-4 py-3 bg-[#0F172A] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Plus className="w-4 h-4" />
                <span>تسجيل طالب طب أسنان جديد وتوثيق الهوية الجامعية</span>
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
                  <label className="block font-bold mb-1">العدد المطلوب للتخرج</label>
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
                  <label className="block font-bold mb-1">بداية الشفت الثابت</label>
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
                  <label className="block font-bold mb-1">
                    صورة الهوية الجامعية * (تُضغط تلقائياً وترسل لعمادة الكلية)
                  </label>
                  <input
                    type="file"
                    accept="image/*"
                    required
                    onChange={handleIdFileUpload}
                    className="w-full p-1.5 border border-slate-900 bg-[#F8F9FA] rounded-none"
                  />
                  {regForm.idCardImageUrl && (
                    <div className="mt-2 flex items-center gap-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={regForm.idCardImageUrl}
                        alt="معاينة الهوية الجامعية"
                        className="h-14 border border-slate-900 object-cover"
                      />
                      <span className="text-[#0D6E6E] font-bold">
                        تم تجهيز صورة الهوية الجامعية بنجاح
                      </span>
                    </div>
                  )}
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
