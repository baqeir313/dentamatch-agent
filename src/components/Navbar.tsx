"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  GraduationCap,
  ShieldCheck,
  Stethoscope,
} from "lucide-react";

const NAV_ITEMS = [
  { href: "/", label: "بوابة المريض", icon: Stethoscope },
  { href: "/student", label: "لوحة الطالب", icon: GraduationCap },
  { href: "/admin", label: "الكلية والمُقيّم المختص", icon: ShieldCheck },
  { href: "/demo", label: "مركز العرض الحي", icon: Activity },
];

export function Navbar() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-40 bg-white border-b border-slate-900">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
        <Link
          href="/"
          className="flex items-center gap-2.5 shrink-0 group"
        >
          <div className="w-8 h-8 bg-[#0D6E6E] text-white flex items-center justify-center border border-slate-900 rounded-none font-bold text-sm">
            DM
          </div>
          <div className="leading-tight">
            <div className="font-bold text-base tracking-tight text-[#0F172A]">
              DentaMatch
            </div>
            <div className="text-[11px] text-slate-600 hidden sm:block">
              العيادات التعليمية لطب الأسنان — بغداد
            </div>
          </div>
        </Link>

        <nav className="flex items-center gap-1 overflow-x-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-semibold border transition-colors whitespace-nowrap rounded-none ${
                  isActive
                    ? "bg-[#0F172A] text-white border-[#0F172A]"
                    : "bg-white text-slate-700 border-transparent hover:border-slate-300 hover:bg-slate-50"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="hidden lg:flex items-center gap-2 text-[11px] font-semibold text-[#0D6E6E] border border-[#0D6E6E] px-2.5 py-1 bg-[#0D6E6E]/5 rounded-none shrink-0">
          <span className="w-2 h-2 bg-[#0D6E6E] inline-block" />
          <span>AIA IRAQI 2027</span>
        </div>
      </div>
    </header>
  );
}
