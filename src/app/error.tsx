"use client";

import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="max-w-xl mx-auto px-4 py-16">
      <div className="bg-white border-2 border-[#B91C1C] p-6 space-y-4 rounded-none">
        <div className="flex items-center gap-2 text-[#B91C1C] font-extrabold text-lg">
          <AlertTriangle className="w-5 h-5" />
          <span>حدث خطأ غير متوقع في النظام</span>
        </div>
        <p className="text-sm text-slate-700 leading-relaxed">
          نعتذر عن هذا الخلل المؤقت. يمكنك إعادة تحميل الصفحة أو العودة إلى بوابة المريض الرئيسية.
        </p>
        {error.message && (
          <div
            dir="ltr"
            className="p-2.5 bg-slate-950 text-red-300 font-mono text-xs overflow-x-auto"
          >
            {error.message}
          </div>
        )}
        <div className="flex flex-wrap gap-2 pt-2">
          <button
            type="button"
            onClick={reset}
            className="px-4 py-2 bg-[#0F172A] text-white text-xs font-bold border border-slate-900 flex items-center gap-1.5 rounded-none"
          >
            <RotateCcw className="w-4 h-4" />
            <span>إعادة المحاولة</span>
          </button>
          <Link
            href="/"
            className="px-4 py-2 bg-white text-[#0F172A] text-xs font-bold border border-slate-900 rounded-none"
          >
            العودة إلى بوابة المريض
          </Link>
        </div>
      </div>
    </div>
  );
}
