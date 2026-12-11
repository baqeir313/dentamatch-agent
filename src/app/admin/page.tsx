"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Layers,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  XCircle,
} from "lucide-react";
import {
  ACTIVE_CATEGORY_OPTIONS,
  CATEGORY_LABELS_AR,
  ELIGIBILITY_AR,
} from "@/lib/clinicalLabels";
import {
  formatAppointmentsAr,
  formatChairsAr,
  formatPatientsAr,
  formatStudentsAr,
} from "@/lib/arabicPlural";

interface ShiftPoolItem {
  clinicId: string;
  clinicNameAr: string;
  dayOfWeek: number;
  dayLabelAr: string;
  totalStudentChairs: number;
  bookedChairs: number;
  recommendedOverbookingBuffer: number;
  historicalNoShowRatePct: number;
  campusStandbyAvailable: number;
  projectedUtilizationPct: number;
}

interface AdminStatsData {
  kpis: {
    totalCases: number;
    verifiedStudents: number;
    pendingStudents: number;
    hitlQueueCount: number;
    activeAppointments: number;
    inTreatmentAppointments?: number;
    completedAppointments: number;
    cancelledAppointments: number;
    waitingWaitlistCount: number;
    promotedWaitlistCount: number;
    autoBackfillRecoveryRate: number;
  };
  categoryDistribution: Array<{ category: string; labelAr: string; count: number }>;
  clinics: Array<{
    id: string;
    nameAr: string;
    districtAr: string;
    preventionMaxAge: number;
    _count: { students: number };
  }>;
  recentLogs: Array<{
    id: string;
    stepType: string;
    toolName: string | null;
    summaryAr: string;
    latencyMs: number | null;
    createdAt: string;
  }>;
  shiftPoolMetrics?: {
    overallNoShowRatePct: number;
    totalActiveChairs: number;
    totalCampusStandbyPool: number;
    recommendedRapidScreeningBufferTotal: number;
    projectedAbsorptionRatePct: number;
    pools: ShiftPoolItem[];
  };
}

interface HitlCaseItem {
  id: string;
  rawComplaint: string;
  clinicalSummaryAr: string | null;
  suspectedCategory: string;
  aiVisionSummary: string | null;
  imageBase64: string | null;
  xrayBase64: string | null;
  eligibility: string;
  needsHitlReview: boolean;
  reviewerNotes: string | null;
  createdAt: string;
  patient: {
    fullName: string;
    phone: string;
    age: number;
    districtAr: string;
  };
}

interface StudentVerifyItem {
  id: string;
  fullName: string;
  phone: string;
  universityIdNo: string;
  idCardImageUrl: string | null;
  year: "YEAR_4" | "YEAR_5";
  groupName: string;
  verificationStatus: "PENDING" | "VERIFIED" | "REJECTED";
  clinic: { nameAr: string; districtAr: string };
}

export default function AdminConsolePage() {
  const [activeTab, setActiveTab] = useState<"analytics" | "hitl" | "verify">("analytics");
  const [stats, setStats] = useState<AdminStatsData | null>(null);
  const [hitlCases, setHitlCases] = useState<HitlCaseItem[]>([]);
  const [students, setStudents] = useState<StudentVerifyItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [hitlDrafts, setHitlDrafts] = useState<
    Record<string, { eligibility: string; category: string; notes: string }>
  >({});

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [statsRes, hitlRes, studentsRes] = await Promise.all([
        fetch("/api/admin/stats", { cache: "no-store" }),
        fetch("/api/hitl", { cache: "no-store" }),
        fetch("/api/students", { cache: "no-store" }),
      ]);
      const [statsJson, hitlJson, studentsJson] = await Promise.all([
        statsRes.json(),
        hitlRes.json(),
        studentsRes.json(),
      ]);

      setStats(statsJson);
      const cases: HitlCaseItem[] = hitlJson.cases ?? [];
      setHitlCases(cases);
      setStudents(studentsJson.students ?? []);

      setHitlDrafts((prev) => {
        const next = { ...prev };
        for (const c of cases) {
          if (!next[c.id]) {
            next[c.id] = {
              eligibility: c.eligibility === "PENDING_SCREENING" ? "INDICATED" : c.eligibility,
              category: c.suspectedCategory,
              notes: c.reviewerNotes ?? "",
            };
          }
        }
        return next;
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleHitlSubmit = async (caseId: string) => {
    const draft = hitlDrafts[caseId];
    if (!draft) return;
    setBusyId(caseId);
    setFeedback(null);
    try {
      const res = await fetch("/api/hitl", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          triageCaseId: caseId,
          eligibility: draft.eligibility,
          suspectedCategory: draft.category,
          reviewerNotes:
            draft.notes.trim() || "تم تدقيق الحالة واعتماد التصنيف من قبل المُقيّم المختص (HITL).",
        }),
      });
      if (!res.ok) throw new Error("فشل حفظ قرار المُقيّم");
      setFeedback("تم حفظ قرار المُقيّم المختص وتوثيقه في سجل الوكيل (HITL_REVIEW).");
      await loadAll();
    } finally {
      setBusyId(null);
    }
  };

  const handleVerifyStudent = async (studentId: string, status: "VERIFIED" | "REJECTED") => {
    setBusyId(studentId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/students/${studentId}/verify`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error("فشل تحديث حالة التوثيق");
      setFeedback(
        status === "VERIFIED"
          ? "تم توثيق هوية الطالب بنجاح وتفعيله في محرك المطابقة الذكي."
          : "تم رفض طلب توثيق الطالب."
      );
      await loadAll();
    } finally {
      setBusyId(null);
    }
  };

  const maxCategoryCount = Math.max(
    1,
    ...(stats?.categoryDistribution.map((c) => c.count) ?? [1])
  );

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header */}
      <div className="border-b border-slate-900 pb-4 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold tracking-wider uppercase text-[#0D6E6E] mb-1">
            عمادة الكلية • المُقيّم السريري (HITL — Human-in-the-Loop) • توثيق الهويات
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0F172A]">
            لوحة إدارة الكلية والمُقيّم المختص
          </h1>
        </div>

        <button
          type="button"
          onClick={() => void loadAll()}
          className="px-3.5 py-2 text-xs font-bold bg-white border border-slate-900 hover:bg-[#0F172A] hover:text-white flex items-center gap-1.5 rounded-none self-start md:self-auto"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>تحديث فوري</span>
        </button>
      </div>

      {/* Swiss Editorial Tabs */}
      <div className="flex flex-wrap border-b border-slate-900">
        <button
          type="button"
          onClick={() => setActiveTab("analytics")}
          className={`px-5 py-3 text-xs sm:text-sm font-bold flex items-center gap-2 border-t border-l border-r border-slate-900 -mb-px rounded-none ${
            activeTab === "analytics"
              ? "bg-[#0F172A] text-white"
              : "bg-white text-slate-700 hover:bg-slate-50"
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          <span>إحصائيات الكلية</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("hitl")}
          className={`px-5 py-3 text-xs sm:text-sm font-bold flex items-center gap-2 border-t border-l border-slate-900 -mb-px rounded-none ${
            activeTab === "hitl"
              ? "bg-[#0F172A] text-white"
              : "bg-white text-slate-700 hover:bg-slate-50"
          }`}
        >
          <ClipboardCheck className="w-4 h-4" />
          <span>مُقيّم الفرز المختص (HITL)</span>
          <span className="px-1.5 py-0.5 text-[10px] bg-[#B45309] text-white tabular-nums">
            {stats?.kpis.hitlQueueCount ?? 0}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("verify")}
          className={`px-5 py-3 text-xs sm:text-sm font-bold flex items-center gap-2 border-t border-l border-slate-900 -mb-px rounded-none ${
            activeTab === "verify"
              ? "bg-[#0F172A] text-white"
              : "bg-white text-slate-700 hover:bg-slate-50"
          }`}
        >
          <ShieldCheck className="w-4 h-4" />
          <span>توثيق هويات الطلبة</span>
          <span className="px-1.5 py-0.5 text-[10px] bg-[#0D6E6E] text-white tabular-nums">
            {stats?.kpis.pendingStudents ?? 0} قيد التدقيق
          </span>
        </button>
      </div>

      {feedback && (
        <div className="p-3.5 bg-[#0D6E6E]/10 border border-[#0D6E6E] text-xs font-bold text-[#0F172A]">
          {feedback}
        </div>
      )}

      {loading && !stats ? (
        <div className="bg-white border border-slate-300 p-10 text-center text-sm text-slate-500">
          جارٍ تحميل لوحة الكلية...
        </div>
      ) : (
        <>
          {/* TAB 1: DEAN ANALYTICS + SHIFT POOLING & SMART OVERBOOKING */}
          {activeTab === "analytics" && stats && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-900 p-4">
                  <div className="text-xs text-slate-500 font-semibold">إجمالي الحالات المفروزة</div>
                  <div className="text-3xl font-extrabold text-[#0F172A] mt-2 tabular-nums">
                    {stats.kpis.totalCases}
                  </div>
                  <div className="text-[11px] text-[#0D6E6E] font-semibold mt-1 tabular-nums">
                    {formatAppointmentsAr(stats.kpis.activeAppointments)} نشطة • {stats.kpis.waitingWaitlistCount} بقائمة الانتظار
                  </div>
                </div>

                <div className="bg-white border border-slate-900 p-4">
                  <div className="text-xs text-slate-500 font-semibold">الطلبة الموثّقون بالمنظومة</div>
                  <div className="text-3xl font-extrabold text-[#0D6E6E] mt-2 tabular-nums">
                    {stats.kpis.verifiedStudents}
                  </div>
                  <div className="text-[11px] text-[#B45309] font-semibold mt-1 tabular-nums">
                    {formatStudentsAr(stats.kpis.pendingStudents)} بانتظار توثيق الهوية
                  </div>
                </div>

                <div className="bg-white border border-slate-900 p-4">
                  <div className="text-xs text-slate-500 font-semibold">نسبة إنقاذ الكراسي (Auto-Backfill)</div>
                  <div className="text-3xl font-extrabold text-[#0F172A] mt-2 tabular-nums">
                    {stats.kpis.autoBackfillRecoveryRate}%
                  </div>
                  <div className="text-[11px] text-slate-600 mt-1 tabular-nums">
                    تمت ترقية {formatPatientsAr(stats.kpis.promotedWaitlistCount)} من قائمة الانتظار
                  </div>
                </div>

                <div className="bg-white border border-slate-900 p-4">
                  <div className="text-xs text-slate-500 font-semibold">طابور المُقيّم المختص (HITL)</div>
                  <div className="text-3xl font-extrabold text-[#B45309] mt-2 tabular-nums">
                    {stats.kpis.hitlQueueCount}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-1">
                    حالات طب فم / صور غامضة بانتظار المراجعة
                  </div>
                </div>
              </div>

              {/* Shift Pooling & Smart Overbooking Card */}
              {stats.shiftPoolMetrics && (
                <div className="bg-white border-2 border-slate-900">
                  <div className="px-4 py-3 bg-[#0F172A] text-white flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-bold">
                      <Layers className="w-4 h-4 text-teal-400" />
                      <span>تجميع الشفتات والحجز الاحتياطي الذكي (Shift Pooling & Smart Overbooking)</span>
                    </div>
                    <div className="flex flex-wrap gap-3 text-[11px] font-mono tabular-nums">
                      <span>No-Show Baseline: {stats.shiftPoolMetrics.overallNoShowRatePct}%</span>
                      <span className="text-teal-300 font-bold">
                        Campus Standby Pool: {stats.shiftPoolMetrics.totalCampusStandbyPool}
                      </span>
                      <span className="text-amber-300 font-bold">
                        Projected No-Show Absorption: {stats.shiftPoolMetrics.projectedAbsorptionRatePct}%
                      </span>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-right">
                      <thead className="bg-slate-100 border-b border-slate-300 text-slate-700">
                        <tr>
                          <th className="p-3 font-bold">الكلية</th>
                          <th className="p-3 font-bold">اليوم الثابت</th>
                          <th className="p-3 font-bold">كراسي الشفت</th>
                          <th className="p-3 font-bold">هامش الاحتياط الموصى به</th>
                          <th className="p-3 font-bold">احتياط داخل الحرم</th>
                          <th className="p-3 font-bold">إشغال الكراسي المتوقع</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 tabular-nums">
                        {stats.shiftPoolMetrics.pools.slice(0, 6).map((p) => (
                          <tr key={`${p.clinicId}-${p.dayOfWeek}`}>
                            <td className="p-3 font-semibold">{p.clinicNameAr}</td>
                            <td className="p-3 font-bold">{p.dayLabelAr}</td>
                            <td className="p-3 font-bold">{formatChairsAr(p.totalStudentChairs)}</td>
                            <td className="p-3 text-[#0D6E6E] font-extrabold">
                              +{p.recommendedOverbookingBuffer} فحص سريع
                            </td>
                            <td className="p-3 font-semibold">{p.campusStandbyAvailable} جاهز (5–10 د)</td>
                            <td className="p-3">
                              <span className="px-2 py-0.5 bg-[#0D6E6E]/10 text-[#0D6E6E] border border-[#0D6E6E] font-bold">
                                {p.projectedUtilizationPct}%
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Category Distribution + Recent Logs */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-6 bg-white border border-slate-900">
                  <div className="px-4 py-3 bg-[#0F172A] text-white text-sm font-bold">
                    توزيع الحالات حسب العيادات التعليمية الـ 11
                  </div>
                  <div className="p-4 space-y-3">
                    {stats.categoryDistribution.map((item) => {
                      const widthPct = Math.max(
                        8,
                        Math.round((item.count / maxCategoryCount) * 100)
                      );
                      return (
                        <div key={item.category} className="space-y-1">
                          <div className="flex justify-between text-xs font-semibold">
                            <span>{item.labelAr}</span>
                            <span className="tabular-nums font-bold">{item.count}</span>
                          </div>
                          <div className="w-full h-3 bg-slate-100 border border-slate-300">
                            <div
                              className="h-full bg-[#0D6E6E]"
                              style={{ width: `${widthPct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="lg:col-span-6 bg-white border border-slate-900">
                  <div className="px-4 py-3 bg-[#0F172A] text-white text-sm font-bold flex items-center justify-between">
                    <span>آخر قرارات الوكيل الذكي</span>
                    <Activity className="w-4 h-4" />
                  </div>
                  <div className="divide-y divide-slate-200 max-h-[380px] overflow-y-auto">
                    {stats.recentLogs.map((log) => (
                      <div key={log.id} className="p-3 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-1.5 py-0.5 font-mono text-[10px] font-bold bg-slate-900 text-white">
                            {log.stepType}
                          </span>
                          <span className="text-[10px] text-slate-500 font-mono tabular-nums">
                            {log.latencyMs ? `${log.latencyMs}ms • ` : ""}
                            {new Date(log.createdAt).toLocaleTimeString("ar-IQ")}
                          </span>
                        </div>
                        <p className="text-slate-800 leading-relaxed">{log.summaryAr}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: HITL DENTAL GRADUATE REVIEWER */}
          {activeTab === "hitl" && (
            <div className="space-y-4">
              {hitlCases.length === 0 ? (
                <div className="bg-white border border-slate-300 p-8 text-center text-sm text-slate-500">
                  لا توجد حالات حالياً في طابور المُقيّم المختص (HITL).
                </div>
              ) : (
                hitlCases.map((c) => {
                  const draft = hitlDrafts[c.id] ?? {
                    eligibility: "INDICATED",
                    category: c.suspectedCategory,
                    notes: "",
                  };
                  return (
                    <div
                      key={c.id}
                      className={`bg-white border-2 p-4 space-y-3 ${
                        c.needsHitlReview ? "border-[#B45309]" : "border-slate-300"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-extrabold text-base text-[#0F172A]">
                            {c.patient.fullName}
                          </span>
                          <span className="text-xs text-slate-600 tabular-nums">
                            ({c.patient.age} سنة — {c.patient.districtAr} — {c.patient.phone})
                          </span>
                          <span
                            className={`px-2 py-0.5 text-[11px] font-bold border ${
                              c.needsHitlReview
                                ? "bg-[#B45309] text-white border-[#B45309]"
                                : "bg-[#0D6E6E]/10 text-[#0D6E6E] border-[#0D6E6E]"
                            }`}
                          >
                            {c.needsHitlReview ? "بانتظار مراجعة HITL" : "تمت المراجعة"}
                          </span>
                        </div>
                        <span className="text-xs font-semibold text-slate-600">
                          الحالة الحالية: {ELIGIBILITY_AR[c.eligibility] ?? c.eligibility}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
                        <div className="lg:col-span-6 space-y-2">
                          <div className="p-3 bg-[#F8F9FA] border border-slate-200">
                            <div className="font-bold text-slate-900 mb-1">الملخص السريري:</div>
                            <p className="text-slate-700 leading-relaxed">
                              {c.clinicalSummaryAr || c.rawComplaint}
                            </p>
                          </div>
                          {c.aiVisionSummary && (
                            <div className="p-3 bg-[#0D6E6E]/5 border border-[#0D6E6E]/30">
                              <div className="font-bold text-[#0D6E6E] mb-1">
                                ملاحظة الوكيل الأولية (غير تشخيصية):
                              </div>
                              <p className="text-slate-800 leading-relaxed">{c.aiVisionSummary}</p>
                            </div>
                          )}
                          {(c.imageBase64 || c.xrayBase64) && (
                            <div className="flex gap-2">
                              {c.imageBase64 && (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={c.imageBase64}
                                  alt="صورة سريرية"
                                  className="h-28 border border-slate-900 object-cover"
                                />
                              )}
                              {c.xrayBase64 && (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={c.xrayBase64}
                                  alt="أشعة سنية"
                                  className="h-28 border border-slate-900 object-cover"
                                />
                              )}
                            </div>
                          )}
                        </div>

                        <div className="lg:col-span-6 space-y-2.5 border border-slate-200 p-3 bg-white">
                          <div className="font-bold text-sm text-[#0F172A]">
                            قرار المُقيّم المختص (HITL — خريج/مشرف طب أسنان)
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                              <label className="block font-bold mb-1">الصلاحية السريرية:</label>
                              <select
                                value={draft.eligibility}
                                onChange={(e) =>
                                  setHitlDrafts((prev) => ({
                                    ...prev,
                                    [c.id]: { ...draft, eligibility: e.target.value },
                                  }))
                                }
                                className="w-full p-2 border border-slate-900 bg-white rounded-none"
                              >
                                <option value="INDICATED">مطابقة ومعتمدة (INDICATED)</option>
                                <option value="NON_INDICATED">غير مطابقة (NON_INDICATED)</option>
                                <option value="PENDING_SCREENING">إبقاء للفحص السريري</option>
                              </select>
                            </div>

                            <div>
                              <label className="block font-bold mb-1">تعديل العيادة المستهدفة:</label>
                              <select
                                value={draft.category}
                                onChange={(e) =>
                                  setHitlDrafts((prev) => ({
                                    ...prev,
                                    [c.id]: { ...draft, category: e.target.value },
                                  }))
                                }
                                className="w-full p-2 border border-slate-900 bg-white rounded-none"
                              >
                                {ACTIVE_CATEGORY_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <div>
                            <label className="block font-bold mb-1">الملاحظات السريرية:</label>
                            <textarea
                              rows={2}
                              value={draft.notes}
                              onChange={(e) =>
                                setHitlDrafts((prev) => ({
                                  ...prev,
                                  [c.id]: { ...draft, notes: e.target.value },
                                }))
                              }
                              placeholder="اكتب التوجيه السريري للطالب أو المشرف..."
                              className="w-full p-2 border border-slate-300 rounded-none"
                            />
                          </div>

                          <button
                            type="button"
                            disabled={busyId === c.id}
                            onClick={() => void handleHitlSubmit(c.id)}
                            className="px-4 py-2 bg-[#0D6E6E] hover:bg-[#095454] text-white font-bold border border-slate-900 flex items-center gap-1.5 rounded-none disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>اعتماد وحفظ قرار HITL</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* TAB 3: STUDENT ID VERIFICATION (WITH ID CARD THUMBNAIL) */}
          {activeTab === "verify" && (
            <div className="bg-white border border-slate-900 overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="bg-[#0F172A] text-white">
                  <tr>
                    <th className="p-3 font-bold">اسم الطالب</th>
                    <th className="p-3 font-bold">الهوية الجامعية</th>
                    <th className="p-3 font-bold">صورة الهوية</th>
                    <th className="p-3 font-bold">الكلية</th>
                    <th className="p-3 font-bold">المرحلة</th>
                    <th className="p-3 font-bold">الحالة</th>
                    <th className="p-3 font-bold">إجراء التوثيق</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {students.map((s) => (
                    <tr
                      key={s.id}
                      className={s.verificationStatus === "PENDING" ? "bg-[#B45309]/5" : ""}
                    >
                      <td className="p-3 font-bold text-[#0F172A]">{s.fullName}</td>
                      <td className="p-3 font-mono tabular-nums">{s.universityIdNo}</td>
                      <td className="p-3">
                        {s.idCardImageUrl ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={s.idCardImageUrl}
                            alt={`هوية ${s.fullName}`}
                            className="h-12 w-20 object-cover border border-slate-900"
                          />
                        ) : (
                          <span className="text-[11px] text-slate-400">موثّق مسبقاً</span>
                        )}
                      </td>
                      <td className="p-3">{s.clinic.nameAr}</td>
                      <td className="p-3">
                        {s.year === "YEAR_5" ? "الخامسة" : "الرابعة"} ({s.groupName})
                      </td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 font-bold border ${
                            s.verificationStatus === "VERIFIED"
                              ? "bg-[#0D6E6E] text-white border-[#0D6E6E]"
                              : s.verificationStatus === "PENDING"
                              ? "bg-[#B45309] text-white border-[#B45309]"
                              : "bg-[#B91C1C] text-white border-[#B91C1C]"
                          }`}
                        >
                          {s.verificationStatus}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          {s.verificationStatus !== "VERIFIED" && (
                            <button
                              type="button"
                              disabled={busyId === s.id}
                              onClick={() => void handleVerifyStudent(s.id, "VERIFIED")}
                              className="px-2.5 py-1.5 bg-[#0D6E6E] hover:bg-[#095454] text-white font-bold border border-slate-900 flex items-center gap-1 rounded-none"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>توثيق</span>
                            </button>
                          )}
                          {s.verificationStatus !== "REJECTED" && (
                            <button
                              type="button"
                              disabled={busyId === s.id}
                              onClick={() => void handleVerifyStudent(s.id, "REJECTED")}
                              className="px-2.5 py-1.5 bg-white hover:bg-[#B91C1C] hover:text-white text-[#B91C1C] font-bold border border-[#B91C1C] flex items-center gap-1 rounded-none"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>رفض</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="p-3 bg-[#F8F9FA] border-t border-slate-200 text-[11px] text-slate-600">
                لا يُدرج أي طالب في محرك المطابقة الحتمي (<code>findMatchingStudents</code>) إلا بعد اعتماد هويته الجامعية بحالة <strong>VERIFIED</strong>. ({Object.keys(CATEGORY_LABELS_AR).length} فئة سريرية مُدارة).
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
