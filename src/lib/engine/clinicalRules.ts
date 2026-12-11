import {
  AcademicYear,
  ClinicalCategory,
  ToothRegion,
} from "@/generated/prisma/client";

export const PEDO_MANDATORY_REQUIREMENTS_AR =
  "متطلبات إلزامية لحالات الأطفال: (1) هوية الطفل، (2) هوية ولي الأمر، (3) حضور ولي الأمر شخصياً لتوقيع التعهد الخطي داخل العيادة التعليمية.";

export const ADULT_GATE_NOTE_AR =
  "ملاحظة للبالغين: لا تُطلب أي مستمسكات أو بطاقة هوية عند بوابة التفتيش؛ فقط انتظر عند البوابة حتى ينزل الطالب لتسجيل اسمك الكامل في دفتر الأمنية.";

export interface ClinicalCategoryRule {
  category: ClinicalCategory;
  year: AcademicYear | null;
  labelAr: string;
  shortLabelAr: string;
  descriptionAr: string;
  allowedForExternalPatients: boolean;
  estimatedSessions: number;
  sessionsRangeLabelAr: string;
  requiresMultiSession: boolean;
  prefersShortBookingWindow: boolean;
  recommendXray: boolean;
  requiresChronicCheck: boolean;
  priorityWeight: number;
}

export const CLINICAL_CATEGORY_RULES: Record<ClinicalCategory, ClinicalCategoryRule> = {
  Y4_EXTRACTION: {
    category: ClinicalCategory.Y4_EXTRACTION,
    year: AcademicYear.YEAR_4,
    labelAr: "عيادة قلع الأسنان العادي (المرحلة الرابعة)",
    shortLabelAr: "قلع عادي — رابعة",
    descriptionAr:
      "قلع الأسنان البسيط والعادي (جلسة واحدة؛ مع التحقق من الأمراض المزمنة كالضغط والسكري ومميعات الدم).",
    allowedForExternalPatients: true,
    estimatedSessions: 1,
    sessionsRangeLabelAr: "جلسة واحدة",
    requiresMultiSession: false,
    prefersShortBookingWindow: true,
    recommendXray: false,
    requiresChronicCheck: true,
    priorityWeight: 1.0,
  },
  Y4_OPERATIVE: {
    category: ClinicalCategory.Y4_OPERATIVE,
    year: AcademicYear.YEAR_4,
    labelAr: "عيادة المعالجة والحشوات العادية (المرحلة الرابعة)",
    shortLabelAr: "حشوات عادية — رابعة",
    descriptionAr:
      "حشوات الأسنان الاعتيادية للتسوس غير العميق (1–2 جلسة؛ يُفضّل جلب أشعة للسن إن وجدت).",
    allowedForExternalPatients: true,
    estimatedSessions: 1,
    sessionsRangeLabelAr: "1–2 جلسة",
    requiresMultiSession: false,
    prefersShortBookingWindow: false,
    recommendXray: true,
    requiresChronicCheck: false,
    priorityWeight: 1.0,
  },
  Y4_SCALING: {
    category: ClinicalCategory.Y4_SCALING,
    year: AcademicYear.YEAR_4,
    labelAr: "عيادة تنظيف الأسنان واللثة العادي (المرحلة الرابعة)",
    shortLabelAr: "تنظيف عادي — رابعة",
    descriptionAr: "إزالة التكلسات البسيطة والمتوسطة وتنظيف الأسنان الاعتيادي (جلسة واحدة).",
    allowedForExternalPatients: true,
    estimatedSessions: 1,
    sessionsRangeLabelAr: "جلسة واحدة",
    requiresMultiSession: false,
    prefersShortBookingWindow: true,
    recommendXray: false,
    requiresChronicCheck: false,
    priorityWeight: 1.0,
  },
  Y4_PROSTHO_PARTIAL: {
    category: ClinicalCategory.Y4_PROSTHO_PARTIAL,
    year: AcademicYear.YEAR_4,
    labelAr: "عيادة صناعة الأطقم الجزئية المتحركة (المرحلة الرابعة)",
    shortLabelAr: "طقم جزئي — رابعة",
    descriptionAr:
      "طقم جزئي متحرك لتعويض عدد محدود من الأسنان المفقودة (2–4 أسنان) ويتطلب التزاماً بـ 4–5 جلسات أسبوعية في نفس اليوم الثابت.",
    allowedForExternalPatients: true,
    estimatedSessions: 5,
    sessionsRangeLabelAr: "4–5 جلسات أسبوعية (بفارق أسبوع بين كل جلسة)",
    requiresMultiSession: true,
    prefersShortBookingWindow: false,
    recommendXray: false,
    requiresChronicCheck: false,
    priorityWeight: 1.1,
  },
  Y5_EXTRACTION: {
    category: ClinicalCategory.Y5_EXTRACTION,
    year: AcademicYear.YEAR_5,
    labelAr: "عيادة الجراحة وقلع الأسنان (المرحلة الخامسة)",
    shortLabelAr: "قلع وجراحة — خامسة",
    descriptionAr:
      "قلع الأسنان بما يشمل الأسنان الأمامية والحالات المتنوعة (جلسة واحدة؛ مع تدقيق الأمراض المزمنة).",
    allowedForExternalPatients: true,
    estimatedSessions: 1,
    sessionsRangeLabelAr: "جلسة واحدة",
    requiresMultiSession: false,
    prefersShortBookingWindow: true,
    recommendXray: false,
    requiresChronicCheck: true,
    priorityWeight: 1.05,
  },
  Y5_OPERATIVE_ENDO: {
    category: ClinicalCategory.Y5_OPERATIVE_ENDO,
    year: AcademicYear.YEAR_5,
    labelAr: "عيادة المعالجة وحشوة الجذر الأمامي (المرحلة الخامسة)",
    shortLabelAr: "معالجة/جذر أمامي — خامسة",
    descriptionAr:
      "حشوات اعتيادية وحشوة جذر واحدة حصراً للأسنان الأمامية فقط (3–4 جلسات أسبوعية، يُنصح بإحضار أشعة للسن).",
    allowedForExternalPatients: true,
    estimatedSessions: 4,
    sessionsRangeLabelAr: "3–4 جلسات أسبوعية",
    requiresMultiSession: true,
    prefersShortBookingWindow: false,
    recommendXray: true,
    requiresChronicCheck: false,
    priorityWeight: 1.2,
  },
  Y5_PERIO_DEEP: {
    category: ClinicalCategory.Y5_PERIO_DEEP,
    year: AcademicYear.YEAR_5,
    labelAr: "عيادة أمراض اللثة والتنظيف العميق المتقدم (المرحلة الخامسة)",
    shortLabelAr: "لثة وتنظيف عميق — خامسة",
    descriptionAr:
      "تنظيف عميق متقدم لحالات تراجع اللثة والتكلسات الشديدة المهملة لفترة طويلة (2–3 جلسات أسبوعية + متابعة).",
    allowedForExternalPatients: true,
    estimatedSessions: 3,
    sessionsRangeLabelAr: "2–3 جلسات + متابعة",
    requiresMultiSession: true,
    prefersShortBookingWindow: false,
    recommendXray: false,
    requiresChronicCheck: false,
    priorityWeight: 1.15,
  },
  Y5_ORAL_MEDICINE: {
    category: ClinicalCategory.Y5_ORAL_MEDICINE,
    year: AcademicYear.YEAR_5,
    labelAr: "عيادة طب الفم والتشخيص الفموي (المرحلة الخامسة)",
    shortLabelAr: "طب الفم — خامسة",
    descriptionAr:
      "فحص حالات مفصل الفك (TMJ)، التقرحات المستمرة، الحبوب أو تغيرات لون اللسان واللثة، وعضّ الخد.",
    allowedForExternalPatients: true,
    estimatedSessions: 1,
    sessionsRangeLabelAr: "جلسة فحص مبدئي (أولوية عالية)",
    requiresMultiSession: false,
    prefersShortBookingWindow: true,
    recommendXray: false,
    requiresChronicCheck: true,
    priorityWeight: 1.5,
  },
  Y5_PROSTHO_COMPLETE: {
    category: ClinicalCategory.Y5_PROSTHO_COMPLETE,
    year: AcademicYear.YEAR_5,
    labelAr: "عيادة صناعة الأطقم الكاملة المتحركة (المرحلة الخامسة)",
    shortLabelAr: "طقم كامل — خامسة",
    descriptionAr:
      "طقم كامل أو شبه كامل متحرك لحالات فقدان كامل أو شبه كامل للأسنان (يتطلب 6 جلسات أسبوعية متتالية على نفس اليوم الثابت).",
    allowedForExternalPatients: true,
    estimatedSessions: 6,
    sessionsRangeLabelAr: "6 جلسات أسبوعية (بفارق أسبوع بين كل جلسة)",
    requiresMultiSession: true,
    prefersShortBookingWindow: false,
    recommendXray: false,
    requiresChronicCheck: false,
    priorityWeight: 1.15,
  },
  Y5_PEDO: {
    category: ClinicalCategory.Y5_PEDO,
    year: AcademicYear.YEAR_5,
    labelAr: "عيادة طب أسنان الأطفال (المرحلة الخامسة)",
    shortLabelAr: "أسنان أطفال — خامسة",
    descriptionAr:
      "علاج بتر اللب (Pulpotomy) والحشوات الاعتيادية للأطفال فقط (قلع أسنان الأطفال يُحوّل لعيادة الوقائية).",
    allowedForExternalPatients: true,
    estimatedSessions: 2,
    sessionsRangeLabelAr: "1–2 جلسة",
    requiresMultiSession: false,
    prefersShortBookingWindow: false,
    recommendXray: false,
    requiresChronicCheck: false,
    priorityWeight: 1.2,
  },
  Y5_PREVENTION: {
    category: ClinicalCategory.Y5_PREVENTION,
    year: AcademicYear.YEAR_5,
    labelAr: "عيادة طب الأسنان الوقائي (المرحلة الخامسة)",
    shortLabelAr: "طب وقائي — خامسة",
    descriptionAr:
      "قلع أسنان الأطفال، التنظيف والتلميع الخفيف مع الفلورايد، والحشوة الوقائية (Fissure Sealant) للأسنان السليمة.",
    allowedForExternalPatients: true,
    estimatedSessions: 1,
    sessionsRangeLabelAr: "جلسة واحدة",
    requiresMultiSession: false,
    prefersShortBookingWindow: true,
    recommendXray: false,
    requiresChronicCheck: false,
    priorityWeight: 1.1,
  },
  Y5_ORTHO_EXCLUDED: {
    category: ClinicalCategory.Y5_ORTHO_EXCLUDED,
    year: AcademicYear.YEAR_5,
    labelAr: "عيادة تقويم الأسنان (غير متاحة للمراجعين الخارجيين)",
    shortLabelAr: "تقويم (مستثنى)",
    descriptionAr:
      "عيادة تقويم الأسنان مخصصة للتدريب الأكاديمي بين الطلبة فقط ولا تستقبل مراجعين خارجيين.",
    allowedForExternalPatients: false,
    estimatedSessions: 0,
    sessionsRangeLabelAr: "غير متاح",
    requiresMultiSession: false,
    prefersShortBookingWindow: false,
    recommendXray: false,
    requiresChronicCheck: false,
    priorityWeight: 0,
  },
};

export const ACTIVE_PATIENT_CATEGORIES: ClinicalCategory[] = [
  ClinicalCategory.Y4_EXTRACTION,
  ClinicalCategory.Y4_OPERATIVE,
  ClinicalCategory.Y4_SCALING,
  ClinicalCategory.Y4_PROSTHO_PARTIAL,
  ClinicalCategory.Y5_EXTRACTION,
  ClinicalCategory.Y5_OPERATIVE_ENDO,
  ClinicalCategory.Y5_PERIO_DEEP,
  ClinicalCategory.Y5_ORAL_MEDICINE,
  ClinicalCategory.Y5_PROSTHO_COMPLETE,
  ClinicalCategory.Y5_PEDO,
  ClinicalCategory.Y5_PREVENTION,
];

export interface ClinicalRoutingInput {
  category: ClinicalCategory;
  age?: number | null;
  toothRegion?: ToothRegion | null;
  isChild?: boolean;
  wantsChildExtraction?: boolean;
  wantsRootCanal?: boolean;
  clinicPreventionMaxAge?: number;
}

export interface ClinicalRoutingDecision {
  resolvedCategory: ClinicalCategory;
  allowed: boolean;
  isLikelyNonIndicated: boolean;
  warningAr: string | null;
  pedoRequirementsAr: string | null;
  adultGateNoteAr: string | null;
  requiresMultiSession: boolean;
  prefersShortBookingWindow: boolean;
  estimatedSessions: number;
  sessionsRangeLabelAr: string;
  recommendXray: boolean;
  needsHitlReview: boolean;
  priorityWeight: number;
  categoryLabelAr: string;
}

export function evaluateClinicalRouting(
  input: ClinicalRoutingInput
): ClinicalRoutingDecision {
  const preventionLimit = input.clinicPreventionMaxAge ?? 25;
  const isChild =
    Boolean(input.isChild) || (typeof input.age === "number" && input.age <= 12);
  const toothRegion = input.toothRegion ?? ToothRegion.UNKNOWN;

  // Rule 1: Orthodontics is STRICTLY EXCLUDED
  if (input.category === ClinicalCategory.Y5_ORTHO_EXCLUDED) {
    const rule = CLINICAL_CATEGORY_RULES.Y5_ORTHO_EXCLUDED;
    return {
      resolvedCategory: ClinicalCategory.Y5_ORTHO_EXCLUDED,
      allowed: false,
      isLikelyNonIndicated: true,
      warningAr:
        "عذراً، عيادة تقويم الأسنان في كليات طب الأسنان العراقية مخصصة للتدريب الأكاديمي بين الطلبة فقط ولا تستقبل مراجعين خارجيين. نعتذر عن عدم إمكانية حجز موعد للتقويم، ويمكنك مراجعة عيادة تقويم تخصصية أو مركز صحي مختص.",
      pedoRequirementsAr: null,
      adultGateNoteAr: null,
      requiresMultiSession: false,
      prefersShortBookingWindow: false,
      estimatedSessions: 0,
      sessionsRangeLabelAr: rule.sessionsRangeLabelAr,
      recommendXray: false,
      needsHitlReview: false,
      priorityWeight: 0,
      categoryLabelAr: rule.labelAr,
    };
  }

  // Rule 2: Pediatric tooth extraction MUST route deterministically to Y5_PREVENTION, NEVER Y5_PEDO
  if (
    (isChild && input.wantsChildExtraction) ||
    (input.category === ClinicalCategory.Y5_PEDO && input.wantsChildExtraction)
  ) {
    const rule = CLINICAL_CATEGORY_RULES.Y5_PREVENTION;
    return {
      resolvedCategory: ClinicalCategory.Y5_PREVENTION,
      allowed: true,
      isLikelyNonIndicated: false,
      warningAr:
        "تم توجيه حالة قلع أسنان الأطفال تلقائياً إلى عيادة طب الأسنان الوقائي (المرحلة الخامسة) وفق بروتوكول الكلية، لأن عيادة الأطفال مخصصة للحشوات وبتر اللب فقط.",
      pedoRequirementsAr: PEDO_MANDATORY_REQUIREMENTS_AR,
      adultGateNoteAr: null,
      requiresMultiSession: false,
      prefersShortBookingWindow: true,
      estimatedSessions: rule.estimatedSessions,
      sessionsRangeLabelAr: rule.sessionsRangeLabelAr,
      recommendXray: false,
      needsHitlReview: false,
      priorityWeight: rule.priorityWeight,
      categoryLabelAr: rule.labelAr,
    };
  }

  // Rule 3: Posterior Regular Filling (Y4_OPERATIVE, ALLOWED) vs Posterior Root Canal (Y5_OPERATIVE_ENDO, NON_INDICATED)
  if (
    toothRegion === ToothRegion.POSTERIOR &&
    ((input.category === ClinicalCategory.Y5_OPERATIVE_ENDO && input.wantsRootCanal === false) ||
      (input.category === ClinicalCategory.Y4_OPERATIVE && input.wantsRootCanal !== true))
  ) {
    const y4OpRule = CLINICAL_CATEGORY_RULES.Y4_OPERATIVE;
    return {
      resolvedCategory: ClinicalCategory.Y4_OPERATIVE,
      allowed: true,
      isLikelyNonIndicated: false,
      warningAr:
        "الحشوات العادية للأسنان الخلفية والطواحن متاحة ومجانية 100% في عيادة المعالجة والحشوات العادية (المرحلة الرابعة). سيتم حجز موعد فحص مبدئي (Screening) مع تقييم الأشعة للتأكد من أن السن يحتاج حشوة عادية فقط ولا يتطلب حشوة جذر خلفية.",
      pedoRequirementsAr: null,
      adultGateNoteAr: ADULT_GATE_NOTE_AR,
      requiresMultiSession: false,
      prefersShortBookingWindow: false,
      estimatedSessions: y4OpRule.estimatedSessions,
      sessionsRangeLabelAr: y4OpRule.sessionsRangeLabelAr,
      recommendXray: true,
      needsHitlReview: false,
      priorityWeight: y4OpRule.priorityWeight,
      categoryLabelAr: y4OpRule.labelAr,
    };
  }

  // Rule 3b: Y5_OPERATIVE_ENDO — Anterior Root Canal ONLY! Posterior molar root canal -> Non-Indicated
  if (input.category === ClinicalCategory.Y5_OPERATIVE_ENDO) {
    const rule = CLINICAL_CATEGORY_RULES.Y5_OPERATIVE_ENDO;
    const isPosterior = toothRegion === ToothRegion.POSTERIOR;
    const requestsRootCanal = input.wantsRootCanal !== false;

    if (isPosterior && requestsRootCanal) {
      return {
        resolvedCategory: ClinicalCategory.Y5_OPERATIVE_ENDO,
        allowed: false,
        isLikelyNonIndicated: true,
        warningAr:
          "تنبيه هام قبل الحجز: عيادات المرحلة الخامسة في الكلية تستقبل حشوات الجذر للأسنان الأمامية فقط (Anterior Teeth). بالنسبة للطواحن والأسنان الخلفية، فحشوة الجذر غالباً تكون غير مطابقة لشروط الكلية (Non-Indicated) حتى لا تتكلف عناء الحضور دون الاستفادة. إذا كان السن يحتاج حشوة عادية فقط بدون عصب يمكن حجز موعد فحص مجاني في عيادة الحشوات العادية (المرحلة الرابعة)، أما حشوة جذر الطاحونة فيُرجى مراجعة مركز تخصصي.",
        pedoRequirementsAr: null,
        adultGateNoteAr: ADULT_GATE_NOTE_AR,
        requiresMultiSession: true,
        prefersShortBookingWindow: false,
        estimatedSessions: rule.estimatedSessions,
        sessionsRangeLabelAr: rule.sessionsRangeLabelAr,
        recommendXray: true,
        needsHitlReview: false,
        priorityWeight: rule.priorityWeight,
        categoryLabelAr: rule.labelAr,
      };
    }

    return {
      resolvedCategory: ClinicalCategory.Y5_OPERATIVE_ENDO,
      allowed: true,
      isLikelyNonIndicated: false,
      warningAr:
        "تتطلب حشوة الجذر للسن الأمامي التزاماً بـ 3 إلى 4 جلسات أسبوعية في نفس يوم ووقت شفت الطالب الثابت، ويُفضّل إحضار صورة أشعة للسن إن توفرت.",
      pedoRequirementsAr: null,
      adultGateNoteAr: ADULT_GATE_NOTE_AR,
      requiresMultiSession: true,
      prefersShortBookingWindow: false,
      estimatedSessions: rule.estimatedSessions,
      sessionsRangeLabelAr: rule.sessionsRangeLabelAr,
      recommendXray: true,
      needsHitlReview: false,
      priorityWeight: rule.priorityWeight,
      categoryLabelAr: rule.labelAr,
    };
  }

  // Rule 4: Y5_PREVENTION age check for non-pediatric preventive requests
  if (input.category === ClinicalCategory.Y5_PREVENTION) {
    const rule = CLINICAL_CATEGORY_RULES.Y5_PREVENTION;
    if (!isChild && typeof input.age === "number" && input.age >= preventionLimit) {
      return {
        resolvedCategory: ClinicalCategory.Y5_PREVENTION,
        allowed: false,
        isLikelyNonIndicated: true,
        warningAr: `عذراً، عيادة طب الأسنان الوقائي في هذه الكلية تستقبل المراجعين البالغين بعمر أقل من ${preventionLimit} سنة فقط (بالإضافة لحالات قلع أسنان الأطفال). إذا كنت تحتاج تنظيفاً اعتيادياً للأسنان يمكن تحويلك إلى عيادة التنظيف في المرحلة الرابعة.`,
        pedoRequirementsAr: null,
        adultGateNoteAr: ADULT_GATE_NOTE_AR,
        requiresMultiSession: false,
        prefersShortBookingWindow: true,
        estimatedSessions: 1,
        sessionsRangeLabelAr: rule.sessionsRangeLabelAr,
        recommendXray: false,
        needsHitlReview: false,
        priorityWeight: rule.priorityWeight,
        categoryLabelAr: rule.labelAr,
      };
    }

    return {
      resolvedCategory: ClinicalCategory.Y5_PREVENTION,
      allowed: true,
      isLikelyNonIndicated: false,
      warningAr: null,
      pedoRequirementsAr: isChild ? PEDO_MANDATORY_REQUIREMENTS_AR : null,
      adultGateNoteAr: isChild ? null : ADULT_GATE_NOTE_AR,
      requiresMultiSession: false,
      prefersShortBookingWindow: true,
      estimatedSessions: 1,
      sessionsRangeLabelAr: rule.sessionsRangeLabelAr,
      recommendXray: false,
      needsHitlReview: false,
      priorityWeight: rule.priorityWeight,
      categoryLabelAr: rule.labelAr,
    };
  }

  // Rule 5: Y5_ORAL_MEDICINE high early-screening priority + HITL flag (zero cancer mention)
  if (input.category === ClinicalCategory.Y5_ORAL_MEDICINE) {
    const rule = CLINICAL_CATEGORY_RULES.Y5_ORAL_MEDICINE;
    return {
      resolvedCategory: ClinicalCategory.Y5_ORAL_MEDICINE,
      allowed: true,
      isLikelyNonIndicated: false,
      warningAr:
        "تم منح حالتك أولوية عالية للفحص المبدئي المبكر في عيادة طب الفم والتشخيص الفموي تحت إشراف الطبيب المختص، كما ستُعرض الحالة على المُقيّم المختص (HITL) لتسريع التقييم.",
      pedoRequirementsAr: null,
      adultGateNoteAr: ADULT_GATE_NOTE_AR,
      requiresMultiSession: false,
      prefersShortBookingWindow: true,
      estimatedSessions: 1,
      sessionsRangeLabelAr: rule.sessionsRangeLabelAr,
      recommendXray: false,
      needsHitlReview: true,
      priorityWeight: rule.priorityWeight,
      categoryLabelAr: rule.labelAr,
    };
  }

  // Rule 6: Y5_PEDO non-child safeguard & Pedo legal ID gate
  if (input.category === ClinicalCategory.Y5_PEDO) {
    if (typeof input.age === "number" && input.age > 13) {
      const adultRule = CLINICAL_CATEGORY_RULES.Y4_OPERATIVE;
      return {
        resolvedCategory: ClinicalCategory.Y4_OPERATIVE,
        allowed: true,
        isLikelyNonIndicated: false,
        warningAr:
          "عيادة الأطفال مخصصة للأطفال فقط؛ تم تحويل الحالة تلقائياً إلى عيادة المعالجة والحشوات العادية للبالغين.",
        pedoRequirementsAr: null,
        adultGateNoteAr: ADULT_GATE_NOTE_AR,
        requiresMultiSession: false,
        prefersShortBookingWindow: false,
        estimatedSessions: adultRule.estimatedSessions,
        sessionsRangeLabelAr: adultRule.sessionsRangeLabelAr,
        recommendXray: true,
        needsHitlReview: false,
        priorityWeight: adultRule.priorityWeight,
        categoryLabelAr: adultRule.labelAr,
      };
    }

    const pedoRule = CLINICAL_CATEGORY_RULES.Y5_PEDO;
    return {
      resolvedCategory: ClinicalCategory.Y5_PEDO,
      allowed: true,
      isLikelyNonIndicated: false,
      warningAr: PEDO_MANDATORY_REQUIREMENTS_AR,
      pedoRequirementsAr: PEDO_MANDATORY_REQUIREMENTS_AR,
      adultGateNoteAr: null,
      requiresMultiSession: false,
      prefersShortBookingWindow: false,
      estimatedSessions: pedoRule.estimatedSessions,
      sessionsRangeLabelAr: pedoRule.sessionsRangeLabelAr,
      recommendXray: false,
      needsHitlReview: false,
      priorityWeight: pedoRule.priorityWeight,
      categoryLabelAr: pedoRule.labelAr,
    };
  }

  // Standard active categories (including Prosthodontics expectation buffer: Partial 5 / Complete 6)
  const rule = CLINICAL_CATEGORY_RULES[input.category];
  let warningAr: string | null = null;
  if (input.category === ClinicalCategory.Y5_PROSTHO_COMPLETE) {
    warningAr =
      "ملاحظة التزام مهمة لطقم الأسنان الكامل: يتطلب الطقم الكامل المتحرك التزاماً بـ 6 جلسات أسبوعية (بفارق أسبوع بين كل جلسة) على نفس اليوم الثابت للعيادة، والعلاج مجاني بالكامل داخل كليات بغداد.";
  } else if (input.category === ClinicalCategory.Y4_PROSTHO_PARTIAL) {
    warningAr =
      "ملاحظة التزام مهمة للطقم الجزئي: يتطلب الطقم الجزئي المتحرك 4 إلى 5 جلسات أسبوعية متتالية في نفس يوم شفت الطالب الثابت.";
  } else if (rule.requiresMultiSession) {
    warningAr = `تتطلب هذه العيادة التزاماً بـ ${rule.sessionsRangeLabelAr} ضمن وقت شفت الطالب الثابت في الكلية.`;
  } else if (rule.requiresChronicCheck) {
    warningAr =
      "يُرجى إبلاغ الطالب والطبيب المشرف عند الفحص المبدئي بأي أمراض مزمنة (الضغط، السكري) أو أدوية مميعة للدم.";
  }

  return {
    resolvedCategory: rule.category,
    allowed: rule.allowedForExternalPatients,
    isLikelyNonIndicated: false,
    warningAr,
    pedoRequirementsAr: isChild ? PEDO_MANDATORY_REQUIREMENTS_AR : null,
    adultGateNoteAr: isChild ? null : ADULT_GATE_NOTE_AR,
    requiresMultiSession: rule.requiresMultiSession,
    prefersShortBookingWindow: rule.prefersShortBookingWindow,
    estimatedSessions: rule.estimatedSessions,
    sessionsRangeLabelAr: rule.sessionsRangeLabelAr,
    recommendXray: rule.recommendXray,
    needsHitlReview: false,
    priorityWeight: rule.priorityWeight,
    categoryLabelAr: rule.labelAr,
  };
}
