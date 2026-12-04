import Link from "next/link";
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  ShieldAlert,
} from "lucide-react";
import { HybridPatientChat } from "@/components/HybridPatientChat";

export default function PatientPortalPage() {
  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6">
      {/* Editorial Top Header */}
      <div className="border-b border-slate-900 pb-4 mb-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold tracking-wider uppercase text-[#0D6E6E] mb-1">
            بوابة المراجعين — بدون تسجيل دخول
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0F172A] tracking-tight">
            الفرز الأولي وحجز العيادات التعليمية لطب الأسنان
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            نظام ذكي يربط مراجعي بغداد مباشرة بشفتات طلبة المرحلتين الرابعة والخامسة الموثّقين في جامعة بغداد، الجامعة المستنصرية، وجامعة الفراهيدي.
          </p>
        </div>
        <Link
          href="/demo"
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold bg-[#0F172A] text-white hover:bg-[#0D6E6E] border border-slate-900 transition-colors rounded-none shrink-0"
        >
          <span>عرض مركز قيادة الوكيل الحي (لجنة التحكيم)</span>
          <ArrowLeft className="w-4 h-4" />
        </Link>
      </div>

      {/* Main 2-Column Swiss Editorial Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Primary Patient Chat (8 cols) */}
        <section className="lg:col-span-8">
          <HybridPatientChat />
        </section>

        {/* Editorial Guide Sidebar (4 cols) */}
        <aside className="lg:col-span-4 space-y-5">
          {/* 3-Step Teaching Clinic Journey */}
          <div className="bg-white border border-slate-900 rounded-none">
            <div className="px-4 py-3 border-b border-slate-900 bg-[#0F172A] text-white flex items-center justify-between">
              <h2 className="text-sm font-bold">رحلة المراجع في العيادة التعليمية</h2>
              <span className="text-[11px] font-mono">3 STEPS</span>
            </div>
            <div className="divide-y divide-slate-200 text-xs">
              <div className="p-4 flex gap-3">
                <div className="w-7 h-7 bg-[#0D6E6E] text-white font-bold flex items-center justify-center shrink-0 tabular-nums">
                  1
                </div>
                <div>
                  <div className="font-bold text-sm text-[#0F172A] flex items-center gap-1.5">
                    <ClipboardCheck className="w-4 h-4 text-[#0D6E6E]" />
                    <span>فرز أولي ذكي باللهجة العراقية</span>
                  </div>
                  <p className="text-slate-600 mt-1 leading-relaxed">
                    اشرح شكواك بالكتابة أو الصوت أو صورة سن/أشعة؛ يتحقق الوكيل أولاً من عدم وجود طوارئ ثم يحدد العيادة المطابقة من بين 11 عيادة تعليمية.
                  </p>
                </div>
              </div>

              <div className="p-4 flex gap-3">
                <div className="w-7 h-7 bg-[#0D6E6E] text-white font-bold flex items-center justify-center shrink-0 tabular-nums">
                  2
                </div>
                <div>
                  <div className="font-bold text-sm text-[#0F172A] flex items-center gap-1.5">
                    <CalendarClock className="w-4 h-4 text-[#0D6E6E]" />
                    <span>فحص مبدئي على وقت الطالب الثابت</span>
                  </div>
                  <p className="text-slate-600 mt-1 leading-relaxed">
                    مواعيد طلبة كليات طب الأسنان ثابتة أسبوعياً حسب جدول الكروب الأكاديمي. تختار الشفت الأقرب لمنطقتك في بغداد وتستلم تذكرة فحص مبدئي (Screening).
                  </p>
                </div>
              </div>

              <div className="p-4 flex gap-3">
                <div className="w-7 h-7 bg-[#0D6E6E] text-white font-bold flex items-center justify-center shrink-0 tabular-nums">
                  3
                </div>
                <div>
                  <div className="font-bold text-sm text-[#0F172A] flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-[#0D6E6E]" />
                    <span>تقييم Indicated وجدولة الجلسات</span>
                  </div>
                  <p className="text-slate-600 mt-1 leading-relaxed">
                    يفحصك الطبيب المشرف في الكلية لتأكيد الصلاحية (Indicated). للحالات متعددة الجلسات (حشوة جذر أمامي، أطقم، لثة عميقة) تُجدول بقية الجلسات تلقائياً.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Iraqi Dental College Clinical Scope Summary */}
          <div className="bg-white border border-slate-300 rounded-none p-4 text-xs space-y-2.5">
            <h3 className="font-bold text-sm text-[#0F172A] border-b border-slate-200 pb-2">
              ضوابط القبول المعتمدة في الكليات المشاركة
            </h3>
            <ul className="space-y-1.5 text-slate-700 leading-relaxed list-disc list-inside">
              <li>
                <strong>حشوات الجذر (المرحلة الخامسة):</strong> للأسنان الأمامية فقط (3–4 جلسات)؛ الطواحن الخلفية غير مطابقة غالباً.
              </li>
              <li>
                <strong>أسنان الأطفال:</strong> بتر اللب والحشوات في عيادة الأطفال، أما <strong>قلع أسنان الأطفال</strong> فيُحوّل لعيادة الطب الوقائي.
              </li>
              <li>
                <strong>طب الفم والتقرحات المستمرة:</strong> أولوية فحص مبكر عالية مع مراجعة المُقيّم المختص.
              </li>
              <li>
                <strong>تقويم الأسنان:</strong> مستثنى من استقبال المراجعين الخارجيين (للتدريب الأكاديمي بين الطلبة فقط).
              </li>
            </ul>
          </div>

          {/* Emergency Red-Flag Notice */}
          <div className="bg-[#B91C1C]/5 border-2 border-[#B91C1C] rounded-none p-4 text-xs">
            <div className="flex items-center gap-2 font-bold text-[#B91C1C] text-sm mb-1.5">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>حالات الطوارئ الفورية (122)</span>
            </div>
            <p className="text-slate-800 leading-relaxed">
              في حال وجود تورم شديد بالوجه أو حول العين/الرقبة، حرارة عالية، نزيف لا يتوقف، أو صعوبة في التنفس والبلع، لا تنتظر موعد العيادة التعليمية وتوجه فوراً إلى طوارئ أقرب مستشفى.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
