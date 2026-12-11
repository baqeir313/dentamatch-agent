import { prisma } from "@/lib/db";
import {
  AcademicYear,
  AppointmentStatus,
  ClinicalCategory,
  VerificationStatus,
} from "@/generated/prisma/client";
import { CLINICAL_CATEGORY_RULES } from "@/lib/engine/clinicalRules";

const BAGHDAD_PROXIMITY_MATRIX: Record<string, Record<string, number>> = {
  "باب المعظم": {
    "باب المعظم": 30,
    "الأعظمية": 26,
    "الرصافة": 26,
    "الكاظمية": 24,
    "الكرادة": 21,
    "زيونة": 20,
    "المنصور": 20,
    "القادسية": 19,
    "9 نيسان": 18,
    "الجادرية": 17,
    "مدينة الصدر": 18,
    "الشعلة": 15,
    "الدورة": 14,
  },
  "القادسية": {
    "القادسية": 30,
    "المنصور": 28,
    "الجادرية": 24,
    "الكرادة": 22,
    "باب المعظم": 20,
    "الدورة": 21,
    "الكاظمية": 19,
    "الأعظمية": 17,
    "الشعلة": 17,
    "زيونة": 15,
    "9 نيسان": 14,
    "مدينة الصدر": 12,
  },
  "الجادرية": {
    "الجادرية": 30,
    "الكرادة": 28,
    "الدورة": 24,
    "القادسية": 24,
    "المنصور": 22,
    "زيونة": 21,
    "9 نيسان": 20,
    "باب المعظم": 18,
    "الأعظمية": 16,
    "الكاظمية": 14,
    "مدينة الصدر": 13,
    "الشعلة": 12,
  },
};

export function normalizeBaghdadDistrict(raw: string): string {
  const s = (raw || "").trim();
  const known = [
    "باب المعظم",
    "الأعظمية",
    "الكرادة",
    "الجادرية",
    "المنصور",
    "القادسية",
    "زيونة",
    "9 نيسان",
    "الكاظمية",
    "الدورة",
    "الشعلة",
    "مدينة الصدر",
  ];
  for (const d of known) {
    if (s.includes(d) || d.includes(s)) {
      return d;
    }
  }
  if (s.includes("اعظمية")) return "الأعظمية";
  if (s.includes("كرادة") || s.includes("كراده")) return "الكرادة";
  if (s.includes("جادرية") || s.includes("جادريه")) return "الجادرية";
  if (s.includes("منصور")) return "المنصور";
  if (s.includes("قادسية") || s.includes("قادسيه")) return "القادسية";
  if (s.includes("زيونه")) return "زيونة";
  if (s.includes("نيسان")) return "9 نيسان";
  if (s.includes("كاظمية") || s.includes("كاظميه")) return "الكاظمية";
  if (s.includes("دورة") || s.includes("دوره")) return "الدورة";
  if (s.includes("شعلة") || s.includes("شعله")) return "الشعلة";
  if (s.includes("صدر")) return "مدينة الصدر";
  if (s.includes("معظم")) return "باب المعظم";
  return s;
}

export function getDistrictProximityScore(
  clinicDistrictAr: string,
  patientDistrictAr: string
): number {
  const clinicKey = normalizeBaghdadDistrict(clinicDistrictAr);
  const patientKey = normalizeBaghdadDistrict(patientDistrictAr);
  const clinicRow = BAGHDAD_PROXIMITY_MATRIX[clinicKey];
  if (!clinicRow) return 15;
  return clinicRow[patientKey] ?? 15;
}

export function getNextOccurrenceOfWeekday(
  dayOfWeek: number,
  weeksAhead = 0,
  allowToday = false
): Date {
  const now = new Date();
  const base = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 8, 30, 0, 0)
  );
  const currentDay = base.getUTCDay();
  let diff = (dayOfWeek - currentDay + 7) % 7;
  if (diff === 0 && !allowToday) diff = 7;
  diff += weeksAhead * 7;
  base.setUTCDate(base.getUTCDate() + diff);
  return base;
}

export function isSameUtcDate(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  );
}

export interface ScoreBreakdown {
  requirementUrgency: number; // 0..40
  geographicProximity: number; // 0..30
  shiftCapacity: number; // 0..20
  clinicalPriorityBonus: number; // 0..10
  shortWindowBonus?: number;
  sameClinicTieBreaker?: number;
}

export interface MatchedStudentCandidate {
  optionIndex?: number;
  studentId: string;
  studentName: string;
  showPhoneToConfirmedPatients: boolean;
  year: AcademicYear;
  groupName: string;
  clinicId: string;
  clinicNameAr: string;
  clinicDistrictAr: string;
  clinicAddressAr: string;
  feePolicyAr: string;
  gateProtocolAr: string;
  shiftId: string;
  category: ClinicalCategory;
  categoryLabelAr: string;
  dayOfWeek: number;
  dayLabelAr: string;
  startTime: string;
  endTime: string;
  nextAvailableDate: Date;
  nextAvailableDateIso: string;
  daysUntilShift: number;
  within48Hours: boolean;
  openSlotsOnDate: number;
  maxPatientsPerShift: number;
  requiredCount: number;
  completedCount: number;
  remainingQuota: number;
  isFallbackCategory: boolean;
  totalScore: number;
  scoreBreakdown: ScoreBreakdown;
}

export interface FindMatchingStudentsInput {
  category: ClinicalCategory;
  patientDistrictAr: string;
  patientAge?: number | null;
  isChild?: boolean;
  limit?: number;
  preferredClinicId?: string | null;
  excludeStudentId?: string | null;
  exactClinicId?: string | null;
  exactDayOfWeek?: number | null;
  minStartTime?: string | null;
  targetExactDate?: Date | null;
}

function getFallbackCategories(category: ClinicalCategory): ClinicalCategory[] {
  switch (category) {
    case ClinicalCategory.Y4_EXTRACTION:
      return [ClinicalCategory.Y5_EXTRACTION];
    case ClinicalCategory.Y5_EXTRACTION:
      return [ClinicalCategory.Y4_EXTRACTION];
    case ClinicalCategory.Y4_OPERATIVE:
      return [ClinicalCategory.Y5_OPERATIVE_ENDO];
    default:
      return [];
  }
}

export async function findMatchingStudents(
  input: FindMatchingStudentsInput
): Promise<MatchedStudentCandidate[]> {
  if (input.category === ClinicalCategory.Y5_ORTHO_EXCLUDED) {
    return [];
  }

  const limit = input.limit ?? 3;
  const isChild =
    Boolean(input.isChild) ||
    (typeof input.patientAge === "number" && input.patientAge <= 12);
  const nowMs = Date.now();

  async function queryForCategories(
    categories: ClinicalCategory[],
    isFallback: boolean
  ): Promise<MatchedStudentCandidate[]> {
    const shifts = await prisma.studentShift.findMany({
      where: {
        category: { in: categories },
        isActive: true,
        ...(typeof input.exactDayOfWeek === "number"
          ? { dayOfWeek: input.exactDayOfWeek }
          : {}),
        student: {
          verificationStatus: VerificationStatus.VERIFIED,
          ...(input.excludeStudentId ? { id: { not: input.excludeStudentId } } : {}),
          ...(input.exactClinicId ? { clinicId: input.exactClinicId } : {}),
        },
      },
      select: {
        id: true,
        category: true,
        dayOfWeek: true,
        dayLabelAr: true,
        startTime: true,
        endTime: true,
        maxPatientsPerShift: true,
        student: {
          select: {
            id: true,
            fullName: true,
            showPhoneToConfirmedPatients: true,
            year: true,
            groupName: true,
            clinic: {
              select: {
                id: true,
                nameAr: true,
                districtAr: true,
                addressAr: true,
                feePolicyAr: true,
                gateProtocolAr: true,
                preventionMaxAge: true,
              },
            },
            requirements: {
              select: {
                category: true,
                requiredCount: true,
                completedCount: true,
              },
            },
          },
        },
        appointments: {
          where: {
            status: {
              in: [
                AppointmentStatus.SCHEDULED,
                AppointmentStatus.CONFIRMED,
                AppointmentStatus.IN_TREATMENT,
              ],
            },
          },
          select: {
            scheduledDate: true,
          },
        },
      },
    });

    const candidates: MatchedStudentCandidate[] = [];

    for (const shift of shifts) {
      if (input.minStartTime && shift.startTime <= input.minStartTime) {
        continue;
      }

      const clinic = shift.student.clinic;

      // Enforce per-clinic prevention max age for non-child Y5_PREVENTION
      if (
        shift.category === ClinicalCategory.Y5_PREVENTION &&
        !isChild &&
        typeof input.patientAge === "number" &&
        input.patientAge >= clinic.preventionMaxAge
      ) {
        continue;
      }

      let chosenDate: Date | null = null;
      let bookedCountOnDate = 0;
      let weeksAheadChosen = 0;

      if (input.targetExactDate) {
        const count = shift.appointments.filter((a) =>
          isSameUtcDate(new Date(a.scheduledDate), input.targetExactDate!)
        ).length;
        if (count < shift.maxPatientsPerShift) {
          chosenDate = new Date(input.targetExactDate);
          bookedCountOnDate = count;
        }
      } else {
        for (const weeksAhead of [0, 1]) {
          const candidateDate = getNextOccurrenceOfWeekday(shift.dayOfWeek, weeksAhead);
          const count = shift.appointments.filter((a) =>
            isSameUtcDate(new Date(a.scheduledDate), candidateDate)
          ).length;
          if (count < shift.maxPatientsPerShift) {
            chosenDate = candidateDate;
            bookedCountOnDate = count;
            weeksAheadChosen = weeksAhead;
            break;
          }
        }
      }

      if (!chosenDate) {
        continue;
      }

      const openSlotsOnDate = shift.maxPatientsPerShift - bookedCountOnDate;
      const req = shift.student.requirements.find((r) => r.category === shift.category);
      const requiredCount = req?.requiredCount ?? 5;
      const completedCount = req?.completedCount ?? 0;
      const remainingQuota = Math.max(0, requiredCount - completedCount);

      // 1. Requirement Urgency (0..40 pts)
      const urgencyRatio =
        requiredCount > 0 ? Math.min(1, remainingQuota / requiredCount) : 0.5;
      const requirementUrgency = Math.round(
        remainingQuota > 0 ? 15 + urgencyRatio * 25 : 8
      );

      // 2. Geographic Proximity (0..30 pts)
      const geographicProximity = getDistrictProximityScore(
        clinic.districtAr,
        input.patientDistrictAr
      );

      // 3. Fixed Shift Capacity (0..20 pts)
      const openRatio = openSlotsOnDate / Math.max(1, shift.maxPatientsPerShift);
      const shiftCapacity = Math.round(
        (weeksAheadChosen === 0 ? 12 : 6) + openRatio * 8
      );

      // 4. Clinical Priority Bonus (0..10 pts)
      const rule = CLINICAL_CATEGORY_RULES[shift.category];
      const clinicalPriorityBonus = Math.min(
        10,
        Math.round((rule.priorityWeight - 0.8) * 14)
      );

      // Short Booking Window Bonus (24–48h preference for simple 1-session cases)
      const daysUntilShift = Math.max(
        0,
        Math.round((chosenDate.getTime() - nowMs) / (24 * 60 * 60 * 1000))
      );
      const within48Hours = daysUntilShift <= 2;
      const shortWindowBonus =
        rule.prefersShortBookingWindow && within48Hours ? 6 : 0;

      const sameClinicTieBreaker =
        input.preferredClinicId && clinic.id === input.preferredClinicId ? 8 : 0;

      const rawTotal =
        requirementUrgency +
        geographicProximity +
        shiftCapacity +
        clinicalPriorityBonus +
        shortWindowBonus -
        (isFallback ? 6 : 0);

      const totalScore = Math.max(0, Math.min(100, rawTotal));

      candidates.push({
        studentId: shift.student.id,
        studentName: shift.student.fullName,
        showPhoneToConfirmedPatients: shift.student.showPhoneToConfirmedPatients,
        year: shift.student.year,
        groupName: shift.student.groupName,
        clinicId: clinic.id,
        clinicNameAr: clinic.nameAr,
        clinicDistrictAr: clinic.districtAr,
        clinicAddressAr: clinic.addressAr,
        feePolicyAr: clinic.feePolicyAr,
        gateProtocolAr: clinic.gateProtocolAr,
        shiftId: shift.id,
        category: shift.category,
        categoryLabelAr: rule.labelAr,
        dayOfWeek: shift.dayOfWeek,
        dayLabelAr: shift.dayLabelAr,
        startTime: shift.startTime,
        endTime: shift.endTime,
        nextAvailableDate: chosenDate,
        nextAvailableDateIso: chosenDate.toISOString(),
        daysUntilShift,
        within48Hours,
        openSlotsOnDate,
        maxPatientsPerShift: shift.maxPatientsPerShift,
        requiredCount,
        completedCount,
        remainingQuota,
        isFallbackCategory: isFallback,
        totalScore,
        scoreBreakdown: {
          requirementUrgency,
          geographicProximity,
          shiftCapacity,
          clinicalPriorityBonus,
          ...(shortWindowBonus > 0 ? { shortWindowBonus } : {}),
          ...(sameClinicTieBreaker > 0 ? { sameClinicTieBreaker } : {}),
        },
      });
    }

    candidates.sort((a, b) => {
      const aSort =
        a.totalScore +
        (a.scoreBreakdown.sameClinicTieBreaker ?? 0) +
        (a.scoreBreakdown.shortWindowBonus ?? 0);
      const bSort =
        b.totalScore +
        (b.scoreBreakdown.sameClinicTieBreaker ?? 0) +
        (b.scoreBreakdown.shortWindowBonus ?? 0);
      if (bSort !== aSort) return bSort - aSort;
      return b.remainingQuota - a.remainingQuota;
    });

    return candidates;
  }

  let results = await queryForCategories([input.category], false);
  if (results.length === 0 && !input.exactDayOfWeek) {
    const fallbacks = getFallbackCategories(input.category);
    if (fallbacks.length > 0) {
      results = await queryForCategories(fallbacks, true);
    }
  }

  return results.slice(0, limit).map((c, idx) => ({
    ...c,
    optionIndex: idx + 1,
  }));
}
