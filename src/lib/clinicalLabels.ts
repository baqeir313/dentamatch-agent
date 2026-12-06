export const CATEGORY_LABELS_AR: Record<string, string> = {
  Y4_EXTRACTION: "قلع عادي — المرحلة الرابعة",
  Y4_OPERATIVE: "حشوات عادية — المرحلة الرابعة",
  Y4_SCALING: "تنظيف لثة عادي — المرحلة الرابعة",
  Y4_PROSTHO_PARTIAL: "طقم جزئي متحرك — المرحلة الرابعة",
  Y5_EXTRACTION: "جراحة وقلع — المرحلة الخامسة",
  Y5_OPERATIVE_ENDO: "معالجة وحشوة جذر أمامي — المرحلة الخامسة",
  Y5_PERIO_DEEP: "تنظيف لثة عميق متقدم — المرحلة الخامسة",
  Y5_ORAL_MEDICINE: "طب الفم والتشخيص — المرحلة الخامسة",
  Y5_PROSTHO_COMPLETE: "طقم كامل متحرك — المرحلة الخامسة",
  Y5_PEDO: "طب أسنان الأطفال (بتر لب/حشوة) — الخامسة",
  Y5_PREVENTION: "طب الأسنان الوقائي / قلع أطفال — الخامسة",
  Y5_ORTHO_EXCLUDED: "تقويم الأسنان (مستثنى للمراجعين)",
};

export const ACTIVE_CATEGORY_OPTIONS: Array<{ value: string; label: string; year: "YEAR_4" | "YEAR_5" }> = [
  { value: "Y4_EXTRACTION", label: CATEGORY_LABELS_AR.Y4_EXTRACTION, year: "YEAR_4" },
  { value: "Y4_OPERATIVE", label: CATEGORY_LABELS_AR.Y4_OPERATIVE, year: "YEAR_4" },
  { value: "Y4_SCALING", label: CATEGORY_LABELS_AR.Y4_SCALING, year: "YEAR_4" },
  { value: "Y4_PROSTHO_PARTIAL", label: CATEGORY_LABELS_AR.Y4_PROSTHO_PARTIAL, year: "YEAR_4" },
  { value: "Y5_EXTRACTION", label: CATEGORY_LABELS_AR.Y5_EXTRACTION, year: "YEAR_5" },
  { value: "Y5_OPERATIVE_ENDO", label: CATEGORY_LABELS_AR.Y5_OPERATIVE_ENDO, year: "YEAR_5" },
  { value: "Y5_PERIO_DEEP", label: CATEGORY_LABELS_AR.Y5_PERIO_DEEP, year: "YEAR_5" },
  { value: "Y5_ORAL_MEDICINE", label: CATEGORY_LABELS_AR.Y5_ORAL_MEDICINE, year: "YEAR_5" },
  { value: "Y5_PROSTHO_COMPLETE", label: CATEGORY_LABELS_AR.Y5_PROSTHO_COMPLETE, year: "YEAR_5" },
  { value: "Y5_PEDO", label: CATEGORY_LABELS_AR.Y5_PEDO, year: "YEAR_5" },
  { value: "Y5_PREVENTION", label: CATEGORY_LABELS_AR.Y5_PREVENTION, year: "YEAR_5" },
];

export const APPOINTMENT_STATUS_AR: Record<string, string> = {
  SCHEDULED: "مجدول (فحص مبدئي)",
  CONFIRMED: "مؤكّد",
  IN_TREATMENT: "قيد العلاج (متعدد الجلسات)",
  COMPLETED: "مكتمل (+1 تخرج)",
  CANCELLED_BY_PATIENT: "ملغى من المريض",
  CANCELLED_BY_STUDENT: "محرّر من العيادة",
  NO_SHOW: "تغيّب (No-Show)",
  REROUTED: "معاد توجيهه",
};

export const ELIGIBILITY_AR: Record<string, string> = {
  PENDING_SCREENING: "بانتظار الفحص المبدئي",
  INDICATED: "مطابقة ومعتمدة (Indicated)",
  NON_INDICATED: "غير مطابقة (Non-Indicated)",
  EMERGENCY_REFERRED: "محوّلة للطوارئ",
};

export const WAITLIST_TIER_AR: Record<string, string> = {
  EXTERNAL: "قائمة خارجية (قبل الشفت)",
  ON_CAMPUS_STANDBY: "احتياط داخل الحرم (5–10 د)",
};

export const DAYS_AR: Array<{ dayOfWeek: number; label: string }> = [
  { dayOfWeek: 0, label: "الأحد" },
  { dayOfWeek: 1, label: "الإثنين" },
  { dayOfWeek: 2, label: "الثلاثاء" },
  { dayOfWeek: 3, label: "الأربعاء" },
  { dayOfWeek: 4, label: "الخميس" },
];

export const CLIENT_DISCLAIMER_AR =
  "تنبيه: نظام DentaMatch هو أداة فرز وتنسيق إداري أولي فقط، ولا يقدم أي تشخيص طبي أو وصفة دوائية. التقييم النهائي وصلاحية الحالة (Indicated) يقررها الطبيب المشرف داخل العيادة التعليمية.";

export const BAGHDAD_FREE_POLICY_AR =
  "العلاج مجاني 100% في كليات بغداد دون أي رسوم خفية (الوصولات والأشعة والمختبر على الكلية/الطالب).";

export const DEFAULT_GATE_PROTOCOL_AR =
  "انتظر عند بوابة التفتيش ولا تدخل وحدك حتى ينزل الطالب لتسجيل اسمك الكامل بدفتر الأمنية. يُغلق استقبال الحالات بعد 30 دقيقة من بدء الشفت، يُرجى الحضور قبل الموعد بـ 10 دقائق.";
