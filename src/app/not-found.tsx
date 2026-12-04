import Link from "next/link";
import { ArrowRight } from "lucide-react";

export default function NotFoundPage() {
  return (
    <div className="max-w-xl mx-auto px-4 py-20">
      <div className="bg-white border-2 border-slate-900 p-8 space-y-4 rounded-none">
        <div className="font-mono text-xs font-bold text-[#0D6E6E]">ERROR 404</div>
        <h1 className="text-2xl font-extrabold text-[#0F172A]">
          الصفحة المطلوبة غير موجودة
        </h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          تحقق من الرابط أو عد إلى بوابة المريض أو مركز قيادة الوكيل الحي في منظومة DentaMatch.
        </p>
        <div className="flex flex-wrap gap-2 pt-2">
          <Link
            href="/"
            className="px-4 py-2 bg-[#0D6E6E] text-white text-xs font-bold border border-slate-900 inline-flex items-center gap-1.5 rounded-none"
          >
            <ArrowRight className="w-4 h-4" />
            <span>بوابة المريض</span>
          </Link>
          <Link
            href="/demo"
            className="px-4 py-2 bg-white text-[#0F172A] text-xs font-bold border border-slate-900 rounded-none"
          >
            مركز العرض الحي
          </Link>
        </div>
      </div>
    </div>
  );
}
