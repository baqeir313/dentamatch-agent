import "dotenv/config";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  PrismaClient,
  AcademicYear,
  ClinicalCategory,
  ToothRegion,
  VerificationStatus,
  ClinicalEligibility,
  AppointmentType,
  AppointmentStatus,
  WaitlistStatus,
  WaitlistTier,
  AgentStepType,
} from "../src/generated/prisma/client";

function getSeedPrisma(): { prisma: PrismaClient; pool: Pool } {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required to seed DentaMatch.");
  }
  const pool = new Pool({
    connectionString,
    max: 5,
    connectionTimeoutMillis: 20_000,
    keepAlive: true,
  });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });
  return { prisma, pool };
}

function getNextDateForDayOfWeek(dayOfWeek: number, weeksAhead = 0): Date {
  const now = new Date();
  const base = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 8, 30, 0, 0)
  );
  const currentDay = base.getUTCDay();
  let diff = (dayOfWeek - currentDay + 7) % 7;
  if (diff === 0) diff = 7;
  diff += weeksAhead * 7;
  base.setUTCDate(base.getUTCDate() + diff);
  return base;
}

export async function seedDemoDatabase(externalPrisma?: PrismaClient) {
  const ownsConnection = !externalPrisma;
  const conn = externalPrisma ? { prisma: externalPrisma, pool: null } : getSeedPrisma();
  const db = conn.prisma;

  try {
    // 1. Clean slate in strict FK order (fast parallel where independent)
    await db.agentLog.deleteMany();
    await db.chatSession.deleteMany();
    await db.waitlistEntry.deleteMany();
    await db.appointment.deleteMany();
    await db.triageCase.deleteMany();
    await db.patient.deleteMany();
    await db.studentRequirement.deleteMany();
    await db.studentShift.deleteMany();
    await db.dentalStudent.deleteMany();
    await db.clinic.deleteMany();

    // 2. Bulk Insert 3 Baghdad Dental Teaching Clinics
    await db.clinic.createMany({
      data: [
        {
          id: "clinic-baghdad",
          nameAr: "عيادات كلية طب الأسنان — جامعة بغداد",
          nameEn: "College of Dentistry — University of Baghdad",
          universityAr: "جامعة بغداد",
          governorateAr: "بغداد",
          districtAr: "باب المعظم",
          addressAr: "بغداد — باب المعظم، المجمع الطبي، بناية العيادات التعليمية",
          preventionMaxAge: 25,
          isFreeForPatients: true,
        },
        {
          id: "clinic-mustansiriyah",
          nameAr: "عيادات كلية طب الأسنان — الجامعة المستنصرية",
          nameEn: "College of Dentistry — Mustansiriyah University",
          universityAr: "الجامعة المستنصرية",
          governorateAr: "بغداد",
          districtAr: "القادسية",
          addressAr: "بغداد — القادسية، قرب مستشفى اليرموك التعليمي",
          preventionMaxAge: 25,
          isFreeForPatients: true,
        },
        {
          id: "clinic-farahidi",
          nameAr: "عيادات كلية طب الأسنان — جامعة الفراهيدي",
          nameEn: "College of Dentistry — Al-Farahidi University",
          universityAr: "جامعة الفراهيدي",
          governorateAr: "بغداد",
          districtAr: "الجادرية",
          addressAr: "بغداد — الجادرية، طريق المطار، المجمع التعليمي الطبي",
          preventionMaxAge: 22,
          isFreeForPatients: true,
        },
      ],
    });

    // 3. Bulk Insert 12 Realistic Iraqi Dental Students (10 VERIFIED, 2 PENDING)
    await db.dentalStudent.createMany({
      data: [
        {
          id: "student-ali-hassan",
          fullName: "علي حسن الكعبي",
          phone: "07712340001",
          universityIdNo: "UOB-DENT-5-101",
          year: AcademicYear.YEAR_5,
          groupName: "Group A — المرحلة الخامسة",
          verificationStatus: VerificationStatus.VERIFIED,
          showPhoneToConfirmedPatients: false,
          clinicId: "clinic-baghdad",
        },
        {
          id: "student-noor-alhuda",
          fullName: "نور الهدى كريم العبيدي",
          phone: "07712340002",
          universityIdNo: "UOB-DENT-5-102",
          year: AcademicYear.YEAR_5,
          groupName: "Group B — المرحلة الخامسة",
          verificationStatus: VerificationStatus.VERIFIED,
          clinicId: "clinic-baghdad",
        },
        {
          id: "student-zahraa-mahdi",
          fullName: "زهراء مهدي الدليمي",
          phone: "07712340003",
          universityIdNo: "UOB-DENT-5-103",
          year: AcademicYear.YEAR_5,
          groupName: "Group C — المرحلة الخامسة",
          verificationStatus: VerificationStatus.VERIFIED,
          clinicId: "clinic-baghdad",
        },
        {
          id: "student-mustafa-tariq",
          fullName: "مصطفى طارق الجبوري",
          phone: "07712340004",
          universityIdNo: "MU-DENT-5-201",
          year: AcademicYear.YEAR_5,
          groupName: "Group A — المرحلة الخامسة",
          verificationStatus: VerificationStatus.VERIFIED,
          clinicId: "clinic-mustansiriyah",
        },
        {
          id: "student-sara-saad",
          fullName: "سارة سعد العزاوي",
          phone: "07712340005",
          universityIdNo: "MU-DENT-5-202",
          year: AcademicYear.YEAR_5,
          groupName: "Group B — المرحلة الخامسة",
          verificationStatus: VerificationStatus.VERIFIED,
          clinicId: "clinic-mustansiriyah",
        },
        {
          id: "student-hassan-falah",
          fullName: "حسن فلاح الموسوي",
          phone: "07712340006",
          universityIdNo: "FU-DENT-5-301",
          year: AcademicYear.YEAR_5,
          groupName: "Group A — المرحلة الخامسة",
          verificationStatus: VerificationStatus.VERIFIED,
          clinicId: "clinic-farahidi",
        },
        {
          id: "student-ahmed-adel",
          fullName: "أحمد عادل الخفاجي",
          phone: "07712340007",
          universityIdNo: "UOB-DENT-4-110",
          year: AcademicYear.YEAR_4,
          groupName: "Group A — المرحلة الرابعة",
          verificationStatus: VerificationStatus.VERIFIED,
          clinicId: "clinic-baghdad",
        },
        {
          id: "student-maryam-qasim",
          fullName: "مريم قاسم الربيعي",
          phone: "07712340008",
          universityIdNo: "UOB-DENT-4-111",
          year: AcademicYear.YEAR_4,
          groupName: "Group B — المرحلة الرابعة",
          verificationStatus: VerificationStatus.VERIFIED,
          clinicId: "clinic-baghdad",
        },
        {
          id: "student-zaid-nabeel",
          fullName: "زيد نبيل التميمي",
          phone: "07712340009",
          universityIdNo: "MU-DENT-4-210",
          year: AcademicYear.YEAR_4,
          groupName: "Group C — المرحلة الرابعة",
          verificationStatus: VerificationStatus.VERIFIED,
          clinicId: "clinic-mustansiriyah",
        },
        {
          id: "student-fatima-alaa",
          fullName: "فاطمة علاء الساعدي",
          phone: "07712340010",
          universityIdNo: "FU-DENT-5-302",
          year: AcademicYear.YEAR_5,
          groupName: "Group B — المرحلة الخامسة",
          verificationStatus: VerificationStatus.VERIFIED,
          clinicId: "clinic-farahidi",
        },
        {
          id: "student-yasser-farahidi",
          fullName: "ياسر كريم العاني",
          phone: "07712340013",
          universityIdNo: "FU-DENT-4-310",
          year: AcademicYear.YEAR_4,
          groupName: "Group A — المرحلة الرابعة",
          verificationStatus: VerificationStatus.VERIFIED,
          clinicId: "clinic-farahidi",
        },
        {
          id: "student-omar-walid",
          fullName: "عمر وليد المشهداني",
          phone: "07712340011",
          universityIdNo: "UOB-DENT-4-119",
          year: AcademicYear.YEAR_4,
          groupName: "Group D — المرحلة الرابعة",
          verificationStatus: VerificationStatus.PENDING,
          clinicId: "clinic-baghdad",
        },
        {
          id: "student-shahad-majid",
          fullName: "شهد ماجد العاني",
          phone: "07712340012",
          universityIdNo: "MU-DENT-5-218",
          year: AcademicYear.YEAR_5,
          groupName: "Group C — المرحلة الخامسة",
          verificationStatus: VerificationStatus.PENDING,
          clinicId: "clinic-mustansiriyah",
        },
      ],
    });

    // 4. Bulk Insert Fixed 08:30 Morning Shifts + Same-Day Y4 10:30 Cross-Stage Handoff Shifts
    const shiftRecords = [
      { id: "shift-ali-endo", studentId: "student-ali-hassan", category: ClinicalCategory.Y5_OPERATIVE_ENDO, dayOfWeek: 1, dayLabelAr: "الإثنين", startTime: "08:30", endTime: "11:00", maxPatientsPerShift: 2 },
      { id: "shift-ali-ext", studentId: "student-ali-hassan", category: ClinicalCategory.Y5_EXTRACTION, dayOfWeek: 3, dayLabelAr: "الأربعاء", startTime: "08:30", endTime: "11:00", maxPatientsPerShift: 2 },
      { id: "shift-noor-oralmed", studentId: "student-noor-alhuda", category: ClinicalCategory.Y5_ORAL_MEDICINE, dayOfWeek: 2, dayLabelAr: "الثلاثاء", startTime: "08:30", endTime: "11:00", maxPatientsPerShift: 3 },
      { id: "shift-noor-perio", studentId: "student-noor-alhuda", category: ClinicalCategory.Y5_PERIO_DEEP, dayOfWeek: 4, dayLabelAr: "الخميس", startTime: "08:30", endTime: "11:00", maxPatientsPerShift: 2 },
      { id: "shift-zahraa-pedo", studentId: "student-zahraa-mahdi", category: ClinicalCategory.Y5_PEDO, dayOfWeek: 0, dayLabelAr: "الأحد", startTime: "08:30", endTime: "11:00", maxPatientsPerShift: 2 },
      { id: "shift-zahraa-prev", studentId: "student-zahraa-mahdi", category: ClinicalCategory.Y5_PREVENTION, dayOfWeek: 2, dayLabelAr: "الثلاثاء", startTime: "08:30", endTime: "11:00", maxPatientsPerShift: 3 },
      { id: "shift-mustafa-prostho", studentId: "student-mustafa-tariq", category: ClinicalCategory.Y5_PROSTHO_COMPLETE, dayOfWeek: 1, dayLabelAr: "الإثنين", startTime: "08:30", endTime: "11:00", maxPatientsPerShift: 2 },
      { id: "shift-mustafa-endo", studentId: "student-mustafa-tariq", category: ClinicalCategory.Y5_OPERATIVE_ENDO, dayOfWeek: 3, dayLabelAr: "الأربعاء", startTime: "08:30", endTime: "11:00", maxPatientsPerShift: 2 },
      { id: "shift-sara-perio", studentId: "student-sara-saad", category: ClinicalCategory.Y5_PERIO_DEEP, dayOfWeek: 0, dayLabelAr: "الأحد", startTime: "08:30", endTime: "11:00", maxPatientsPerShift: 2 },
      { id: "shift-sara-prev", studentId: "student-sara-saad", category: ClinicalCategory.Y5_PREVENTION, dayOfWeek: 4, dayLabelAr: "الخميس", startTime: "08:30", endTime: "11:00", maxPatientsPerShift: 3 },
      { id: "shift-hassan-ext", studentId: "student-hassan-falah", category: ClinicalCategory.Y5_EXTRACTION, dayOfWeek: 2, dayLabelAr: "الثلاثاء", startTime: "08:30", endTime: "11:00", maxPatientsPerShift: 3 },
      { id: "shift-hassan-oralmed", studentId: "student-hassan-falah", category: ClinicalCategory.Y5_ORAL_MEDICINE, dayOfWeek: 3, dayLabelAr: "الأربعاء", startTime: "08:30", endTime: "11:00", maxPatientsPerShift: 2 },
      { id: "shift-ahmed-op", studentId: "student-ahmed-adel", category: ClinicalCategory.Y4_OPERATIVE, dayOfWeek: 1, dayLabelAr: "الإثنين", startTime: "10:30", endTime: "13:00", maxPatientsPerShift: 3 },
      { id: "shift-ahmed-ext", studentId: "student-ahmed-adel", category: ClinicalCategory.Y4_EXTRACTION, dayOfWeek: 3, dayLabelAr: "الأربعاء", startTime: "10:30", endTime: "13:00", maxPatientsPerShift: 3 },
      { id: "shift-maryam-scale", studentId: "student-maryam-qasim", category: ClinicalCategory.Y4_SCALING, dayOfWeek: 0, dayLabelAr: "الأحد", startTime: "08:30", endTime: "11:00", maxPatientsPerShift: 3 },
      { id: "shift-maryam-partial", studentId: "student-maryam-qasim", category: ClinicalCategory.Y4_PROSTHO_PARTIAL, dayOfWeek: 2, dayLabelAr: "الثلاثاء", startTime: "10:30", endTime: "13:00", maxPatientsPerShift: 2 },
      { id: "shift-zaid-op", studentId: "student-zaid-nabeel", category: ClinicalCategory.Y4_OPERATIVE, dayOfWeek: 1, dayLabelAr: "الإثنين", startTime: "10:30", endTime: "13:00", maxPatientsPerShift: 3 },
      { id: "shift-zaid-scale", studentId: "student-zaid-nabeel", category: ClinicalCategory.Y4_SCALING, dayOfWeek: 4, dayLabelAr: "الخميس", startTime: "10:30", endTime: "13:00", maxPatientsPerShift: 3 },
      { id: "shift-fatima-endo", studentId: "student-fatima-alaa", category: ClinicalCategory.Y5_OPERATIVE_ENDO, dayOfWeek: 2, dayLabelAr: "الثلاثاء", startTime: "08:30", endTime: "11:00", maxPatientsPerShift: 2 },
      { id: "shift-fatima-pedo", studentId: "student-fatima-alaa", category: ClinicalCategory.Y5_PEDO, dayOfWeek: 4, dayLabelAr: "الخميس", startTime: "08:30", endTime: "11:00", maxPatientsPerShift: 2 },
      { id: "shift-yasser-op-tue", studentId: "student-yasser-farahidi", category: ClinicalCategory.Y4_OPERATIVE, dayOfWeek: 2, dayLabelAr: "الثلاثاء", startTime: "10:30", endTime: "13:00", maxPatientsPerShift: 3 },
      { id: "shift-yasser-scale-tue", studentId: "student-yasser-farahidi", category: ClinicalCategory.Y4_SCALING, dayOfWeek: 2, dayLabelAr: "الثلاثاء", startTime: "10:30", endTime: "13:00", maxPatientsPerShift: 3 },
      { id: "shift-yasser-ext-tue", studentId: "student-yasser-farahidi", category: ClinicalCategory.Y4_EXTRACTION, dayOfWeek: 2, dayLabelAr: "الثلاثاء", startTime: "10:30", endTime: "13:00", maxPatientsPerShift: 3 },
      { id: "shift-omar-ext", studentId: "student-omar-walid", category: ClinicalCategory.Y4_EXTRACTION, dayOfWeek: 0, dayLabelAr: "الأحد", startTime: "08:30", endTime: "11:00", maxPatientsPerShift: 2 },
      { id: "shift-shahad-prostho", studentId: "student-shahad-majid", category: ClinicalCategory.Y5_PROSTHO_COMPLETE, dayOfWeek: 3, dayLabelAr: "الأربعاء", startTime: "08:30", endTime: "11:00", maxPatientsPerShift: 2 },
    ];
    await db.studentShift.createMany({ data: shiftRecords });
    const shiftDayMap = new Map(shiftRecords.map((s) => [s.id, s.dayOfWeek]));

    // 5. Bulk Insert Graduation Requirements
    await db.studentRequirement.createMany({
      data: [
        { studentId: "student-ali-hassan", category: ClinicalCategory.Y5_OPERATIVE_ENDO, requiredCount: 6, completedCount: 2 },
        { studentId: "student-ali-hassan", category: ClinicalCategory.Y5_EXTRACTION, requiredCount: 8, completedCount: 5 },
        { studentId: "student-noor-alhuda", category: ClinicalCategory.Y5_ORAL_MEDICINE, requiredCount: 5, completedCount: 1 },
        { studentId: "student-noor-alhuda", category: ClinicalCategory.Y5_PERIO_DEEP, requiredCount: 6, completedCount: 2 },
        { studentId: "student-zahraa-mahdi", category: ClinicalCategory.Y5_PEDO, requiredCount: 6, completedCount: 3 },
        { studentId: "student-zahraa-mahdi", category: ClinicalCategory.Y5_PREVENTION, requiredCount: 8, completedCount: 2 },
        { studentId: "student-mustafa-tariq", category: ClinicalCategory.Y5_PROSTHO_COMPLETE, requiredCount: 4, completedCount: 1 },
        { studentId: "student-mustafa-tariq", category: ClinicalCategory.Y5_OPERATIVE_ENDO, requiredCount: 6, completedCount: 4 },
        { studentId: "student-sara-saad", category: ClinicalCategory.Y5_PERIO_DEEP, requiredCount: 6, completedCount: 1 },
        { studentId: "student-sara-saad", category: ClinicalCategory.Y5_PREVENTION, requiredCount: 7, completedCount: 3 },
        { studentId: "student-hassan-falah", category: ClinicalCategory.Y5_EXTRACTION, requiredCount: 10, completedCount: 4 },
        { studentId: "student-hassan-falah", category: ClinicalCategory.Y5_ORAL_MEDICINE, requiredCount: 5, completedCount: 2 },
        { studentId: "student-ahmed-adel", category: ClinicalCategory.Y4_OPERATIVE, requiredCount: 10, completedCount: 3 },
        { studentId: "student-ahmed-adel", category: ClinicalCategory.Y4_EXTRACTION, requiredCount: 8, completedCount: 2 },
        { studentId: "student-maryam-qasim", category: ClinicalCategory.Y4_SCALING, requiredCount: 10, completedCount: 4 },
        { studentId: "student-maryam-qasim", category: ClinicalCategory.Y4_PROSTHO_PARTIAL, requiredCount: 4, completedCount: 1 },
        { studentId: "student-zaid-nabeel", category: ClinicalCategory.Y4_OPERATIVE, requiredCount: 10, completedCount: 5 },
        { studentId: "student-zaid-nabeel", category: ClinicalCategory.Y4_SCALING, requiredCount: 10, completedCount: 3 },
        { studentId: "student-fatima-alaa", category: ClinicalCategory.Y5_OPERATIVE_ENDO, requiredCount: 6, completedCount: 1 },
        { studentId: "student-fatima-alaa", category: ClinicalCategory.Y5_PEDO, requiredCount: 6, completedCount: 2 },
        { studentId: "student-yasser-farahidi", category: ClinicalCategory.Y4_OPERATIVE, requiredCount: 10, completedCount: 2 },
        { studentId: "student-yasser-farahidi", category: ClinicalCategory.Y4_SCALING, requiredCount: 10, completedCount: 3 },
        { studentId: "student-yasser-farahidi", category: ClinicalCategory.Y4_EXTRACTION, requiredCount: 8, completedCount: 2 },
        { studentId: "student-omar-walid", category: ClinicalCategory.Y4_EXTRACTION, requiredCount: 8, completedCount: 0 },
        { studentId: "student-shahad-majid", category: ClinicalCategory.Y5_PROSTHO_COMPLETE, requiredCount: 4, completedCount: 0 },
      ],
    });

    // 6. Bulk Insert 13 Realistic Iraqi Patients (7 External + 6 Clinic-Scoped On-Campus Standby — ZERO university staff)
    // Campus Standby Distribution: Baghdad (باب المعظم) = 3, Mustansiriyah (القادسية) = 2, Al-Farahidi (الجادرية) = 1
    await db.patient.createMany({
      data: [
        { id: "patient-haider", fullName: "حيدر جاسم الشمري", phone: "07801112201", age: 29, districtAr: "باب المعظم", chronicConditions: "[]", reliabilityScore: 85, completedVisits: 1, cancelledCount: 1, noShowCount: 0, isMultiClinic: true, additionalNeedsAr: "يحتاج أيضاً تنظيف لثة بالمرحلة الرابعة" },
        { id: "patient-suad", fullName: "سعاد عبد الله العراقي", phone: "07801112202", age: 34, districtAr: "الكرادة", chronicConditions: "[]", reliabilityScore: 100, completedVisits: 3, cancelledCount: 0, noShowCount: 0 },
        { id: "patient-karim", fullName: "كريم سلمان السامرائي", phone: "07801112203", age: 26, districtAr: "الأعظمية", chronicConditions: '["hypertension"]', reliabilityScore: 75, completedVisits: 1, cancelledCount: 1, noShowCount: 0 },
        { id: "patient-layla", fullName: "ليلى محمد البدري", phone: "07801112204", age: 58, districtAr: "المنصور", chronicConditions: '["diabetes"]', reliabilityScore: 95, completedVisits: 2, cancelledCount: 0, noShowCount: 0 },
        { id: "patient-yousif", fullName: "يوسف علاء الكناني", phone: "07801112205", age: 41, districtAr: "زيونة", chronicConditions: "[]", reliabilityScore: 60, completedVisits: 0, cancelledCount: 2, noShowCount: 1 },
        { id: "patient-nadia", fullName: "نادية حسين الوائلي", phone: "07801112206", age: 31, districtAr: "9 نيسان", chronicConditions: "[]", reliabilityScore: 100, completedVisits: 2, cancelledCount: 0, noShowCount: 0 },
        { id: "patient-zainab-oralmed", fullName: "زينب فاضل الجبوري", phone: "07801112207", age: 36, districtAr: "باب المعظم", chronicConditions: "[]", reliabilityScore: 96, completedVisits: 2, cancelledCount: 0, noShowCount: 0 },
        // Baghdad On-Campus Standby (3)
        { id: "patient-campus-bilal", fullName: "بلال مهند العزاوي", phone: "07705551101", age: 21, districtAr: "باب المعظم", chronicConditions: "[]", reliabilityScore: 98, completedVisits: 2, cancelledCount: 0, noShowCount: 0 },
        { id: "patient-campus-tabarak", fullName: "تبارك رسول الحسيني", phone: "07705551102", age: 20, districtAr: "باب المعظم", chronicConditions: "[]", reliabilityScore: 95, completedVisits: 1, cancelledCount: 0, noShowCount: 0 },
        { id: "patient-campus-saif", fullName: "سيف علاء الجنابي", phone: "07705551104", age: 22, districtAr: "باب المعظم", chronicConditions: "[]", reliabilityScore: 94, completedVisits: 1, cancelledCount: 0, noShowCount: 0 },
        // Mustansiriyah On-Campus Standby (2)
        { id: "patient-campus-ammar", fullName: "عمار صلاح السعدي", phone: "07705551103", age: 27, districtAr: "القادسية", chronicConditions: "[]", reliabilityScore: 92, completedVisits: 1, cancelledCount: 0, noShowCount: 0 },
        { id: "patient-campus-raghad", fullName: "رغد حيدر الكاظمي", phone: "07705551105", age: 21, districtAr: "القادسية", chronicConditions: "[]", reliabilityScore: 95, completedVisits: 1, cancelledCount: 0, noShowCount: 0 },
        // Al-Farahidi Patient (Tuesday Y5 Extraction appointment -> Y4 Tuesday same-clinic override demo)
        { id: "patient-campus-hussein", fullName: "حسين علي الزبيدي", phone: "07705551106", age: 22, districtAr: "الجادرية", chronicConditions: "[]", reliabilityScore: 93, completedVisits: 1, cancelledCount: 0, noShowCount: 0 },
        // Al-Farahidi On-Campus Standby (1)
        { id: "patient-campus-murtadha", fullName: "مرتضى حيدر العبودي", phone: "07705551107", age: 21, districtAr: "الجادرية", chronicConditions: "[]", reliabilityScore: 94, completedVisits: 1, cancelledCount: 0, noShowCount: 0 },
      ],
    });

    // 7. Bulk Insert Triage Cases (clean clinicalSummaryAr — ZERO phone numbers)
    await db.triageCase.createMany({
      data: [
        { id: "case-demo-primary-endo", patientId: "patient-haider", rawComplaint: "ألم ليلي في سن أمامي علوي مع كسر جزئي.", clinicalSummaryAr: "ألم ليلي وحساسية للحار والبارد في سن أمامي علوي — مرشح لفحص حشوة الجذر الأمامي (3–4 جلسات).", suspectedCategory: ClinicalCategory.Y5_OPERATIVE_ENDO, toothRegion: ToothRegion.ANTERIOR, hasMultipleAffectedTeeth: true, aiVisionSummary: "تسوس عميق بالسن الأمامي العلوي — يُرجح حاجته لتقييم حشوة جذر أمامي.", eligibility: ClinicalEligibility.PENDING_SCREENING, estimatedSessions: 4, multiSessionCommitted: true },
        { id: "case-demo-prostho", patientId: "patient-layla", rawComplaint: "فقدان كامل للأسنان العلوية والسفلية لعمل طقم كامل.", clinicalSummaryAr: "فقدان كامل للأسنان العلوية والسفلية — مرشحة لطقم كامل متحرك (6 جلسات أسبوعية؛ سكري مضبوط).", suspectedCategory: ClinicalCategory.Y5_PROSTHO_COMPLETE, toothRegion: ToothRegion.FULL_ARCH, eligibility: ClinicalEligibility.PENDING_SCREENING, estimatedSessions: 6, multiSessionCommitted: true },
        { id: "case-demo-y4-operative", patientId: "patient-nadia", rawComplaint: "تسوس بسيط بسن جانبي بدون ألم قوي.", clinicalSummaryAr: "تسوس متوسط بسن خلفي بدون ألم ليلي — مرشحة لحشوة اعتيادية (المرحلة الرابعة).", suspectedCategory: ClinicalCategory.Y4_OPERATIVE, toothRegion: ToothRegion.POSTERIOR, eligibility: ClinicalEligibility.PENDING_SCREENING, estimatedSessions: 1, multiSessionCommitted: true },
        { id: "case-demo-escalation-ext", patientId: "patient-karim", rawComplaint: "سن أمامي متهالك غير قابل للحشوة.", clinicalSummaryAr: "سن أمامي متهالك يتطلب تقييم قلع في المرحلة الخامسة (ارتفاع ضغط مضبوط).", suspectedCategory: ClinicalCategory.Y5_EXTRACTION, toothRegion: ToothRegion.ANTERIOR, eligibility: ClinicalEligibility.PENDING_SCREENING, estimatedSessions: 1, multiSessionCommitted: true },
        { id: "case-waitlist-endo-1", patientId: "patient-suad", rawComplaint: "سن أمامي علوي بيه تسوس عميق ووجع متقطع.", clinicalSummaryAr: "تسوس عميق بسن أمامي علوي مع ألم متقطع — أشعة جاهزة والتزام بـ 4 جلسات.", suspectedCategory: ClinicalCategory.Y5_OPERATIVE_ENDO, toothRegion: ToothRegion.ANTERIOR, aiVisionSummary: "مرشحة بقوة لعيادة المعالجة وحشوة الجذر الأمامي.", eligibility: ClinicalEligibility.PENDING_SCREENING, estimatedSessions: 4, multiSessionCommitted: true },
        { id: "case-waitlist-endo-2", patientId: "patient-karim", rawComplaint: "كسر قديم في سن أمامي مع ألم.", clinicalSummaryAr: "كسر قديم في سن أمامي مع ألم — مرشح لتقييم حشوة جذر أمامي.", suspectedCategory: ClinicalCategory.Y5_OPERATIVE_ENDO, toothRegion: ToothRegion.ANTERIOR, eligibility: ClinicalEligibility.PENDING_SCREENING, estimatedSessions: 3, multiSessionCommitted: true },
        { id: "case-waitlist-perio", patientId: "patient-yousif", rawComplaint: "تكلسات كثيرة وتراجع باللثة.", clinicalSummaryAr: "تكلسات شديدة وتراجع لثة مزمن — مرشح لتنظيف عميق متعدد الجلسات.", suspectedCategory: ClinicalCategory.Y5_PERIO_DEEP, toothRegion: ToothRegion.FULL_ARCH, eligibility: ClinicalEligibility.PENDING_SCREENING, estimatedSessions: 3, multiSessionCommitted: true },
        { id: "case-waitlist-oralmed-ext", patientId: "patient-zainab-oralmed", rawComplaint: "تقرح متكرر بباطن الخد مع ألم خفيف بمفصل الفك.", clinicalSummaryAr: "تقرح فموي متكرر وألم مفصل الفك (TMJ) — مرشحة للفحص المبدئي في عيادة طب الفم.", suspectedCategory: ClinicalCategory.Y5_ORAL_MEDICINE, toothRegion: ToothRegion.ORAL_MUCOSA, eligibility: ClinicalEligibility.PENDING_SCREENING, estimatedSessions: 1, multiSessionCommitted: true },
        { id: "case-campus-standby-endo", patientId: "patient-campus-bilal", rawComplaint: "ألم بسن أمامي علوي — طالب كلية الصيدلة داخل المجمع الطبي.", clinicalSummaryAr: "ألم بسن أمامي علوي — احتياط داخل المجمع الجامعي (وصول خلال 5 دقائق).", suspectedCategory: ClinicalCategory.Y5_OPERATIVE_ENDO, toothRegion: ToothRegion.ANTERIOR, eligibility: ClinicalEligibility.PENDING_SCREENING, estimatedSessions: 4, multiSessionCommitted: true },
        { id: "case-campus-standby-op", patientId: "patient-campus-tabarak", rawComplaint: "تسوس بسيط بسن جانبي — طالبة كلية الطب داخل المجمع الطبي.", clinicalSummaryAr: "تسوس بسيط بسن جانبي — احتياط داخل المجمع الطبي (وصول خلال 5 دقائق).", suspectedCategory: ClinicalCategory.Y4_OPERATIVE, toothRegion: ToothRegion.POSTERIOR, eligibility: ClinicalEligibility.PENDING_SCREENING, estimatedSessions: 1, multiSessionCommitted: true },
        { id: "case-campus-standby-oralmed", patientId: "patient-campus-saif", rawComplaint: "ألم وطقطقة بمفصل الفك (TMJ) — طالب كلية التمريض داخل المجمع الطبي.", clinicalSummaryAr: "ألم بمفصل الفك (TMJ) — احتياط داخل المجمع الطبي جامعة بغداد (وصول 6 دقائق).", suspectedCategory: ClinicalCategory.Y5_ORAL_MEDICINE, toothRegion: ToothRegion.ORAL_MUCOSA, eligibility: ClinicalEligibility.PENDING_SCREENING, estimatedSessions: 1, multiSessionCommitted: true },
        { id: "case-campus-standby-perio", patientId: "patient-campus-ammar", rawComplaint: "تكلسات لثوية متقدمة — مقيم محيط الجامعة المستنصرية.", clinicalSummaryAr: "تكلسات لثوية متقدمة — مقيم بمحيط الجامعة المستنصرية (وصول خلال 8 دقائق).", suspectedCategory: ClinicalCategory.Y5_PERIO_DEEP, toothRegion: ToothRegion.FULL_ARCH, eligibility: ClinicalEligibility.PENDING_SCREENING, estimatedSessions: 3, multiSessionCommitted: true },
        { id: "case-campus-standby-prostho", patientId: "patient-campus-raghad", rawComplaint: "فحص مبدئي لحالة تعويض أسنان — طالبة كلية الطب المستنصرية.", clinicalSummaryAr: "احتياط داخل حرم الجامعة المستنصرية — القادسية (وصول 5 دقائق).", suspectedCategory: ClinicalCategory.Y5_PROSTHO_COMPLETE, toothRegion: ToothRegion.FULL_ARCH, eligibility: ClinicalEligibility.PENDING_SCREENING, estimatedSessions: 6, multiSessionCommitted: true },
        { id: "case-demo-farahidi-hussein", patientId: "patient-campus-hussein", rawComplaint: "سن متهالك يحتاج تقييم قلع في جامعة الفراهيدي.", clinicalSummaryAr: "سن متهالك — موعد فحص مبدئي يوم الثلاثاء في جامعة الفراهيدي (قابل لإعادة التوجيه للمرحلة الرابعة بنفس الكلية واليوم).", suspectedCategory: ClinicalCategory.Y5_EXTRACTION, toothRegion: ToothRegion.POSTERIOR, eligibility: ClinicalEligibility.PENDING_SCREENING, estimatedSessions: 1, multiSessionCommitted: true },
        { id: "case-campus-standby-ext", patientId: "patient-campus-murtadha", rawComplaint: "سن متهالك يحتاج تقييم قلع — طالب كلية الهندسة جامعة الفراهيدي.", clinicalSummaryAr: "احتياط داخل حرم جامعة الفراهيدي — الجادرية (وصول 5 دقائق).", suspectedCategory: ClinicalCategory.Y5_EXTRACTION, toothRegion: ToothRegion.POSTERIOR, eligibility: ClinicalEligibility.PENDING_SCREENING, estimatedSessions: 1, multiSessionCommitted: true },
        { id: "case-hitl-ambiguous-endo", patientId: "patient-karim", rawComplaint: "تسوس عميق قريب من العصب بسن أمامي علوي.", clinicalSummaryAr: "تسوس عميق بسن أمامي علوي — يحتاج تدقيق HITL للتمييز بين حشوة عادية وحشوة جذر.", suspectedCategory: ClinicalCategory.Y5_OPERATIVE_ENDO, toothRegion: ToothRegion.ANTERIOR, aiVisionSummary: "تسوس عميق على الحد القاطع؛ يُنصح بمراجعة المُقيّم المختص (HITL).", eligibility: ClinicalEligibility.PENDING_SCREENING, needsHitlReview: true, estimatedSessions: 3, multiSessionCommitted: true },
        { id: "case-hitl-oral-med", patientId: "patient-yousif", rawComplaint: "تقرح أبيض على جانب اللسان مستمر لأكثر من 3 أسابيع.", clinicalSummaryAr: "تقرح مخاطي مستمر على جانب اللسان لأكثر من 3 أسابيع — أولوية فحص مبكر بعيادة طب الفم.", suspectedCategory: ClinicalCategory.Y5_ORAL_MEDICINE, toothRegion: ToothRegion.ORAL_MUCOSA, aiVisionSummary: "تقرح مخاطي مستمر — أولوية فحص مبكر في عيادة طب الفم دون إصدار أي تشخيص.", eligibility: ClinicalEligibility.PENDING_SCREENING, needsHitlReview: true, estimatedSessions: 1, multiSessionCommitted: true },
      ],
    });

    // 8. Bulk Insert 4 Active SCHEDULED Screening Appointments — dynamically bound to exact shift.dayOfWeek!
    const dateForShift = (shiftId: string) => {
      const dow = shiftDayMap.get(shiftId);
      if (typeof dow !== "number") throw new Error(`Unknown shiftId in seed: ${shiftId}`);
      return getNextDateForDayOfWeek(dow);
    };
    const now = new Date();

    await db.appointment.createMany({
      data: [
        { id: "appt-demo-primary-endo", triageCaseId: "case-demo-primary-endo", patientId: "patient-haider", studentId: "student-ali-hassan", shiftId: "shift-ali-endo", appointmentType: AppointmentType.SCREENING, sessionNumber: 1, totalPlannedSessions: 4, scheduledDate: dateForShift("shift-ali-endo"), status: AppointmentStatus.SCHEDULED, notifiedAt: now, humanEscalationRequired: false },
        { id: "appt-demo-escalation", triageCaseId: "case-demo-escalation-ext", patientId: "patient-karim", studentId: "student-ali-hassan", shiftId: "shift-ali-ext", appointmentType: AppointmentType.SCREENING, sessionNumber: 1, totalPlannedSessions: 1, scheduledDate: dateForShift("shift-ali-ext"), status: AppointmentStatus.SCHEDULED, notifiedAt: new Date(Date.now() - 3 * 60 * 60 * 1000), humanEscalationRequired: true },
        { id: "appt-demo-prostho", triageCaseId: "case-demo-prostho", patientId: "patient-layla", studentId: "student-mustafa-tariq", shiftId: "shift-mustafa-prostho", appointmentType: AppointmentType.SCREENING, sessionNumber: 1, totalPlannedSessions: 6, scheduledDate: dateForShift("shift-mustafa-prostho"), status: AppointmentStatus.SCHEDULED, notifiedAt: now, humanEscalationRequired: true },
        { id: "appt-demo-y4-op", triageCaseId: "case-demo-y4-operative", patientId: "patient-nadia", studentId: "student-ahmed-adel", shiftId: "shift-ahmed-op", appointmentType: AppointmentType.SCREENING, sessionNumber: 1, totalPlannedSessions: 1, scheduledDate: dateForShift("shift-ahmed-op"), status: AppointmentStatus.SCHEDULED, notifiedAt: now },
        { id: "appt-demo-farahidi-hussein", triageCaseId: "case-demo-farahidi-hussein", patientId: "patient-campus-hussein", studentId: "student-hassan-falah", shiftId: "shift-hassan-ext", appointmentType: AppointmentType.SCREENING, sessionNumber: 1, totalPlannedSessions: 1, scheduledDate: dateForShift("shift-hassan-ext"), status: AppointmentStatus.SCHEDULED, notifiedAt: now },
      ],
    });

    // 9. Bulk Insert Two-Tier Waitlist (4 EXTERNAL incl. Y5_ORAL_MEDICINE + 6 Clinic-Scoped ON_CAMPUS_STANDBY)
    await db.waitlistEntry.createMany({
      data: [
        { id: "waitlist-endo-rank-1", triageCaseId: "case-waitlist-endo-1", patientId: "patient-suad", targetCategory: ClinicalCategory.Y5_OPERATIVE_ENDO, preferredDistrictAr: "الكرادة", priorityScore: 96.5, tier: WaitlistTier.EXTERNAL, campusRoleLabelAr: null, status: WaitlistStatus.WAITING },
        { id: "waitlist-campus-endo-1", triageCaseId: "case-campus-standby-endo", patientId: "patient-campus-bilal", targetCategory: ClinicalCategory.Y5_OPERATIVE_ENDO, preferredDistrictAr: "باب المعظم", priorityScore: 94.0, tier: WaitlistTier.ON_CAMPUS_STANDBY, campusRoleLabelAr: "طالب كلية الصيدلة — جامعة بغداد (وصول 5 دقائق)", status: WaitlistStatus.WAITING },
        { id: "waitlist-oralmed-rank-1", triageCaseId: "case-waitlist-oralmed-ext", patientId: "patient-zainab-oralmed", targetCategory: ClinicalCategory.Y5_ORAL_MEDICINE, preferredDistrictAr: "باب المعظم", priorityScore: 93.0, tier: WaitlistTier.EXTERNAL, campusRoleLabelAr: null, status: WaitlistStatus.WAITING },
        { id: "waitlist-campus-oralmed-1", triageCaseId: "case-campus-standby-oralmed", patientId: "patient-campus-saif", targetCategory: ClinicalCategory.Y5_ORAL_MEDICINE, preferredDistrictAr: "باب المعظم", priorityScore: 92.0, tier: WaitlistTier.ON_CAMPUS_STANDBY, campusRoleLabelAr: "طالب كلية التمريض — جامعة بغداد (وصول 6 دقائق)", status: WaitlistStatus.WAITING },
        { id: "waitlist-campus-op-1", triageCaseId: "case-campus-standby-op", patientId: "patient-campus-tabarak", targetCategory: ClinicalCategory.Y4_OPERATIVE, preferredDistrictAr: "باب المعظم", priorityScore: 91.5, tier: WaitlistTier.ON_CAMPUS_STANDBY, campusRoleLabelAr: "طالبة كلية الطب — جامعة بغداد (وصول 5 دقائق)", status: WaitlistStatus.WAITING },
        { id: "waitlist-campus-prostho-1", triageCaseId: "case-campus-standby-prostho", patientId: "patient-campus-raghad", targetCategory: ClinicalCategory.Y5_PROSTHO_COMPLETE, preferredDistrictAr: "القادسية", priorityScore: 89.5, tier: WaitlistTier.ON_CAMPUS_STANDBY, campusRoleLabelAr: "طالبة كلية الطب — الجامعة المستنصرية (وصول 5 دقائق)", status: WaitlistStatus.WAITING },
        { id: "waitlist-campus-perio-1", triageCaseId: "case-campus-standby-perio", patientId: "patient-campus-ammar", targetCategory: ClinicalCategory.Y5_PERIO_DEEP, preferredDistrictAr: "القادسية", priorityScore: 88.0, tier: WaitlistTier.ON_CAMPUS_STANDBY, campusRoleLabelAr: "مقيم محيط الجامعة المستنصرية — القادسية (وصول 8 دقائق)", status: WaitlistStatus.WAITING },
        { id: "waitlist-campus-ext-1", triageCaseId: "case-campus-standby-ext", patientId: "patient-campus-murtadha", targetCategory: ClinicalCategory.Y5_EXTRACTION, preferredDistrictAr: "الجادرية", priorityScore: 87.0, tier: WaitlistTier.ON_CAMPUS_STANDBY, campusRoleLabelAr: "طالب كلية الهندسة — جامعة الفراهيدي (وصول 5 دقائق)", status: WaitlistStatus.WAITING },
        { id: "waitlist-endo-rank-2", triageCaseId: "case-waitlist-endo-2", patientId: "patient-karim", targetCategory: ClinicalCategory.Y5_OPERATIVE_ENDO, preferredDistrictAr: "الأعظمية", priorityScore: 78.0, tier: WaitlistTier.EXTERNAL, campusRoleLabelAr: null, status: WaitlistStatus.WAITING },
        { id: "waitlist-perio-rank-1", triageCaseId: "case-waitlist-perio", patientId: "patient-yousif", targetCategory: ClinicalCategory.Y5_PERIO_DEEP, preferredDistrictAr: "زيونة", priorityScore: 68.5, tier: WaitlistTier.EXTERNAL, campusRoleLabelAr: null, status: WaitlistStatus.WAITING },
      ],
    });

    // 10. Bulk Insert 4 Initial AgentLog Telemetry Entries
    await db.agentLog.createMany({
      data: [
        { sessionId: "seed-boot", triageCaseId: "case-demo-primary-endo", stepType: AgentStepType.SAFETY_GATE, toolName: "checkEmergencyRedFlags", summaryAr: "اجتياز فحص الطوارئ بنجاح لحالة حيدر جاسم الشمري — لا توجد علامات خطورة تستوجب الطوارئ.", payloadJson: JSON.stringify({ isEmergency: false, matchedFlags: [] }), latencyMs: 11 },
        { sessionId: "seed-boot", triageCaseId: "case-demo-primary-endo", stepType: AgentStepType.TOOL_RESULT, toolName: "findMatchingStudents", summaryAr: "تمت مطابقة الحالة (حشوة جذر أمامي — شفت 08:30 صباحاً) مع الطالب علي حسن الكعبي بدرجة 94/100 في جامعة بغداد.", payloadJson: JSON.stringify({ studentId: "student-ali-hassan", appointmentId: "appt-demo-primary-endo", score: 94, shiftStart: "08:30" }), latencyMs: 36 },
        { sessionId: "seed-boot", triageCaseId: "case-campus-standby-endo", stepType: AgentStepType.TOOL_RESULT, toolName: "enqueuePatientToWaitlist", summaryAr: "تفعيل طبقتي الانتظار الذكي: 4 مراجعين خارجيين + 6 مراجعين احتياط داخل الحرم (بغداد: 3، المستنصرية: 2، الفراهيدي: 1) لإنذار الدقيقة 15.", payloadJson: JSON.stringify({ externalTop: "waitlist-endo-rank-1", campusStandbyTop: "waitlist-campus-endo-1", campusByUniversity: { baghdad: 3, mustansiriyah: 2, farahidi: 1 }, cutoffMinutes: 30 }), latencyMs: 18 },
        { sessionId: "seed-boot", triageCaseId: "case-hitl-oral-med", stepType: AgentStepType.HITL_REVIEW, toolName: "escalate_to_hitl_reviewer", summaryAr: "إحالة حالة تقرح اللسان المستمر (طب الفم) وحالة التسوس العميق إلى طابور المُقيّم المختص (HITL).", payloadJson: JSON.stringify({ queuedCases: ["case-hitl-ambiguous-endo", "case-hitl-oral-med"] }), latencyMs: 16 },
      ],
    });

    return {
      clinics: 3,
      students: 13,
      patients: 14,
      appointments: 5,
      waitlistEntries: 10,
      campusStandbyEntries: 6,
      hitlCases: 2,
      agentLogs: 4,
    };
  } finally {
    if (ownsConnection && conn.pool) {
      await db.$disconnect();
      await conn.pool.end();
    }
  }
}

const isDirectRun =
  typeof process !== "undefined" &&
  process.argv[1] &&
  (process.argv[1].endsWith("seed.ts") || process.argv[1].endsWith("seed.js"));

if (isDirectRun) {
  seedDemoDatabase()
    .then((counts) => {
      console.log("DentaMatch Neon DB seeded cleanly (Fast Batch Seed):", counts);
      process.exit(0);
    })
    .catch((err) => {
      console.error("Failed to seed DentaMatch DB:", err);
      process.exit(1);
    });
}
