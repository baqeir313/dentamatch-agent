import type { Metadata } from "next";
import { Cairo, IBM_Plex_Sans_Arabic } from "next/font/google";
import "./globals.css";
import { Navbar } from "@/components/Navbar";

const ibmArabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-ibm-arabic",
});

const cairo = Cairo({
  subsets: ["arabic", "latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-cairo",
});

export const metadata: Metadata = {
  title: "DentaMatch — الوكيل الذكي للعيادات التعليمية لطب الأسنان في العراق",
  description:
    "نظام ذكاء اصطناعي مستقل للفرز الأولي ومطابقة الحالات السريرية مع طلبة كليات طب الأسنان العراقية (AIA IRAQI 2027).",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="ar"
      dir="rtl"
      className={`${ibmArabic.variable} ${cairo.variable} h-full`}
    >
      <body className="min-h-full flex flex-col bg-[#F8F9FA] text-[#0F172A] antialiased selection:bg-[#0D6E6E]/15 selection:text-[#0F172A]">
        <Navbar />
        <main className="flex-1">{children}</main>
      </body>
    </html>
  );
}
