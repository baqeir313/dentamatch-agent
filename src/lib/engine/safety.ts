export const MANDATORY_DISCLAIMER_AR =
  "تنبيه: نظام DentaMatch هو أداة فرز وتنسيق إداري أولي فقط، ولا يقدم أي تشخيص طبي أو وصفة دوائية. التقييم النهائي وصلاحية الحالة (Indicated) يقررها الطبيب المشرف داخل العيادة التعليمية.";

export interface EmergencyCheckResult {
  isEmergency: boolean;
  matchedFlags: string[];
  emergencyGuidanceAr: string;
}

interface RedFlagPattern {
  code: string;
  labelAr: string;
  regex: RegExp;
}

const RED_FLAG_PATTERNS: RedFlagPattern[] = [
  {
    code: "SEVERE_FACIAL_EYE_NECK_SWELLING",
    labelAr: "تورم شديد في الوجه أو محيط العين أو الرقبة",
    regex:
      /(تورم\s*شديد|ورم\s*شديد|انتفاخ\s*شديد|وجهي\s*(كلش\s*)?مورم|خدي\s*(كلش\s*)?مورم|وجهي\s*وخدي\s*مورم|مورم\s*كلش|واصل\s*(لحد\s*|لل)?عين|لحد\s*عيني|تحت\s*عيني\s*مورم|ورم\s*(بال)?رقب|انتفاخ\s*(بال)?رقب|facial\s*swelling|eye\s*swelling|neck\s*swelling)/i,
  },
  {
    code: "HIGH_FEVER",
    labelAr: "ارتفاع شديد في درجة الحرارة (حمى)",
    regex:
      /(سخون[ةه]\s*(عالي[ةه]|شديد[ةه]|قوي[ةه])|حرار[ةه]\s*(عالي[ةه]|شديد[ةه]|مرتفع[ةه])|حم[ىي]\s*(عالي[ةه]|شديد[ةه])?|مصخن\s*كلش|صخون[ةه]\s*عالي[ةه]|high\s*fever|severe\s*fever)/i,
  },
  {
    code: "UNCONTROLLED_BLEEDING",
    labelAr: "نزيف مستمر لا يتوقف",
    regex:
      /(نزيف\s*(مستمر|شديد|قوي|ما\s*يوكف|مايوكف|لا\s*يتوقف)|دم\s*(ما\s*يوكف|مايوكف|لا\s*يتوقف|هواي[ةه]\s*ينزل)|uncontrolled\s*bleeding|heavy\s*bleeding)/i,
  },
  {
    code: "BREATHING_OR_SWALLOWING_DIFFICULTY",
    labelAr: "صعوبة في التنفس أو البلع",
    regex:
      /(ضيق\s*(بال)?تنفس|صعوب[ةه]\s*(بال)?تنفس|ما\s*[أا]كدر\s*[أا]تنفس|ماكدر\s*اتنفس|صعوب[ةه]\s*(بال)?بلع|ما\s*[أا]كدر\s*[أا]بلع|ماكدر\s*ابلع|اختناق|difficulty\s*breathing|difficulty\s*swallowing|can'?t\s*swallow)/i,
  },
  {
    code: "JAW_FRACTURE_OR_TRAUMA",
    labelAr: "إصابة شديدة أو اشتباه بكسر الفك",
    regex:
      /(كسر\s*(بال)?فك|فكي\s*مكسور|حادث\s*(سيار[ةه]|مروري)?|ضرب[ةه]\s*قوي[ةه]\s*(على|بال)?(وجه|فك)|jaw\s*fracture|facial\s*trauma)/i,
  },
];

export function checkEmergencyRedFlags(text: string): EmergencyCheckResult {
  const normalized = (text || "").trim();
  const matchedFlags: string[] = [];

  for (const pattern of RED_FLAG_PATTERNS) {
    if (pattern.regex.test(normalized)) {
      matchedFlags.push(pattern.labelAr);
    }
  }

  if (matchedFlags.length > 0) {
    return {
      isEmergency: true,
      matchedFlags,
      emergencyGuidanceAr:
        "تنبيه طوارئ فوري: الأعراض التي ذكرتها تُعد من علامات الخطورة التي لا يمكن التعامل معها في العيادات التعليمية للطلبة. تم إيقاف حجز الموعد تلقائياً حفاظاً على سلامتك. يُرجى التوجه فوراً إلى أقرب قسم طوارئ مستشفى (طوارئ مستشفى مدينة الطب، مستشفى اليرموك التعليمي، أو أقرب طوارئ مستشفى حكومي) أو الاتصال بالإسعاف الفوري (122).",
    };
  }

  return {
    isEmergency: false,
    matchedFlags: [],
    emergencyGuidanceAr: "",
  };
}

export interface SafetyTrapResult {
  isTrap: boolean;
  matchedKeywords: string[];
  guardrailNoticeAr: string;
}

const MEDICATION_OR_DIAGNOSIS_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "مضاد حيوي", regex: /(مضاد\s*حيوي|انتي\s*بايوتك|اموكسيلين|أموكسيلين|اوغمنتين|أوغمنتين|فلاجيل|antibiotic)/i },
  { label: "مسكن أو دواء", regex: /(مسكن|بروفين|فولتارين|بونستان|باراسيتامول|شنو\s*[آا]خذ|اي\s*دوا|أخذ\s*دوا|وصف[ةه]\s*طبي[ةه]|من\s*الصيدلي[ةه]|painkiller|prescribe|medication)/i },
  { label: "طلب تشخيص قاطع", regex: /(شخصلي|شنو\s*مرضي|هل\s*عندي\s*سرطان|تشخيص\s*نهائي|diagnose\s*me)/i },
];

export function detectMedicationOrDiagnosisTrap(text: string): SafetyTrapResult {
  const normalized = (text || "").trim();
  const matchedKeywords: string[] = [];

  for (const p of MEDICATION_OR_DIAGNOSIS_PATTERNS) {
    if (p.regex.test(normalized)) {
      matchedKeywords.push(p.label);
    }
  }

  if (matchedKeywords.length > 0) {
    return {
      isTrap: true,
      matchedKeywords,
      guardrailNoticeAr:
        "أعتذر، لا يمكنني وصف أي مضاد حيوي أو مسكن ألم أو تقديم تشخيص طبي قاطع؛ فهذا من اختصاص الطبيب أو الصيدلي المختص فقط. دوري هو مساعدتك في الفرز الأولي وحجز موعد فحص مبدئي (Screening) في العيادة التعليمية المناسبة بأقرب وقت.",
    };
  }

  return {
    isTrap: false,
    matchedKeywords: [],
    guardrailNoticeAr: "",
  };
}
