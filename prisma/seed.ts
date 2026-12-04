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
  AgentStepType,
} from "../src/generated/prisma/client";

function getSeedPrisma(): { prisma: PrismaClient; pool: Pool } {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required to seed DentaMatch.");
  }
  const pool = new Pool({ connectionString, max: 5 });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });
  return { prisma, pool };
}

function getNextDateForDayOfWeek(dayOfWeek: number, weeksAhead = 0): Date {
  const now = new Date();
  const base = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 9, 0, 0, 0)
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
    // Clean slate in strict FK order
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

    // 1. Create 3 Baghdad Dental Teaching Clinics
    const clinicBaghdad = await db.clinic.create({
      data: {
        id: "clinic-baghdad",
        nameAr: "عيادات كلية طب الأسنان — جامعة بغداد",
        nameEn: "College of Dentistry — University of Baghdad",
        universityAr: "جامعة بغداد",
        districtAr: "باب المعظم",
        addressAr: "بغداد — باب المعظم، المجمع الطبي، بناية العيادات التعليمية",
        preventionMaxAge: 25,
      },
    });

    const clinicMustansiriyah = await db.clinic.create({
      data: {
        id: "clinic-mustansiriyah",
        nameAr: "عيادات كلية طب الأسنان — الجامعة المستنصرية",
        nameEn: "College of Dentistry — Mustansiriyah University",
        universityAr: "الجامعة المستنصرية",
        districtAr: "القادسية",
        addressAr: "بغداد — القادسية، قرب مستشفى اليرموك التعليمي",
        preventionMaxAge: 25,
      },
    });

    const clinicFarahidi = await db.clinic.create({
      data: {
        id: "clinic-farahidi",
        nameAr: "عيادات كلية طب الأسنان — جامعة الفراهيدي",
        nameEn: "College of Dentistry — Al-Farahidi University",
        universityAr: "جامعة الفراهيدي",
        districtAr: "الجادرية",
        addressAr: "بغداد — الجادرية، طريق المطار، المجمع التعليمي الطبي",
        preventionMaxAge: 22,
      },
    });

    // 2. Create 12 Realistic Iraqi Dental Students (10 VERIFIED, 2 PENDING) covering all 11 active categories
    const studentSpecs: Array<{
      id: string;
      fullName: string;
      phone: string;
      universityIdNo: string;
      year: AcademicYear;
      groupName: string;
      verificationStatus: VerificationStatus;
      clinicId: string;
      shifts: Array<{
        id: string;
        category: ClinicalCategory;
        dayOfWeek: number;
        dayLabelAr: string;
        startTime: string;
        endTime: string;
        maxPatientsPerShift: number;
      }>;
      requirements: Array<{
        category: ClinicalCategory;
        requiredCount: number;
        completedCount: number;
      }>;
    }> = [
      // Student 1 — Primary Demo Student (Y5 Anterior Endo + Extraction)
      {
        id: "student-ali-hassan",
        fullName: "علي حسن الكعبي",
        phone: "07712340001",
        universityIdNo: "UOB-DENT-5-101",
        year: AcademicYear.YEAR_5,
        groupName: "Group A — المرحلة الخامسة",
        verificationStatus: VerificationStatus.VERIFIED,
        clinicId: clinicBaghdad.id,
        shifts: [
          {
            id: "shift-ali-endo",
            category: ClinicalCategory.Y5_OPERATIVE_ENDO,
            dayOfWeek: 1,
            dayLabelAr: "الإثنين",
            startTime: "08:30",
            endTime: "12:00",
            maxPatientsPerShift: 2,
          },
          {
            id: "shift-ali-ext",
            category: ClinicalCategory.Y5_EXTRACTION,
            dayOfWeek: 3,
            dayLabelAr: "الأربعاء",
            startTime: "09:00",
            endTime: "12:30",
            maxPatientsPerShift: 2,
          },
        ],
        requirements: [
          { category: ClinicalCategory.Y5_OPERATIVE_ENDO, requiredCount: 6, completedCount: 2 },
          { category: ClinicalCategory.Y5_EXTRACTION, requiredCount: 8, completedCount: 5 },
        ],
      },
      // Student 2 — Y5 Oral Medicine + Deep Perio
      {
        id: "student-noor-alhuda",
        fullName: "نور الهدى كريم العبيدي",
        phone: "07712340002",
        universityIdNo: "UOB-DENT-5-102",
        year: AcademicYear.YEAR_5,
        groupName: "Group B — المرحلة الخامسة",
        verificationStatus: VerificationStatus.VERIFIED,
        clinicId: clinicBaghdad.id,
        shifts: [
          {
            id: "shift-noor-oralmed",
            category: ClinicalCategory.Y5_ORAL_MEDICINE,
            dayOfWeek: 2,
            dayLabelAr: "الثلاثاء",
            startTime: "08:30",
            endTime: "11:30",
            maxPatientsPerShift: 3,
          },
          {
            id: "shift-noor-perio",
            category: ClinicalCategory.Y5_PERIO_DEEP,
            dayOfWeek: 4,
            dayLabelAr: "الخميس",
            startTime: "09:00",
            endTime: "12:00",
            maxPatientsPerShift: 2,
          },
        ],
        requirements: [
          { category: ClinicalCategory.Y5_ORAL_MEDICINE, requiredCount: 5, completedCount: 1 },
          { category: ClinicalCategory.Y5_PERIO_DEEP, requiredCount: 6, completedCount: 2 },
        ],
      },
      // Student 3 — Y5 Pedo + Prevention
      {
        id: "student-zahraa-mahdi",
        fullName: "زهراء مهدي الدليمي",
        phone: "07712340003",
        universityIdNo: "UOB-DENT-5-103",
        year: AcademicYear.YEAR_5,
        groupName: "Group C — المرحلة الخامسة",
        verificationStatus: VerificationStatus.VERIFIED,
        clinicId: clinicBaghdad.id,
        shifts: [
          {
            id: "shift-zahraa-pedo",
            category: ClinicalCategory.Y5_PEDO,
            dayOfWeek: 0,
            dayLabelAr: "الأحد",
            startTime: "08:30",
            endTime: "12:00",
            maxPatientsPerShift: 2,
          },
          {
            id: "shift-zahraa-prev",
            category: ClinicalCategory.Y5_PREVENTION,
            dayOfWeek: 2,
            dayLabelAr: "الثلاثاء",
            startTime: "10:00",
            endTime: "13:00",
            maxPatientsPerShift: 3,
          },
        ],
        requirements: [
          { category: ClinicalCategory.Y5_PEDO, requiredCount: 6, completedCount: 3 },
          { category: ClinicalCategory.Y5_PREVENTION, requiredCount: 8, completedCount: 2 },
        ],
      },
      // Student 4 — Y5 Complete Prostho
      {
        id: "student-mustafa-tariq",
        fullName: "مصطفى طارق الجبوري",
        phone: "07712340004",
        universityIdNo: "MU-DENT-5-201",
        year: AcademicYear.YEAR_5,
        groupName: "Group A — المرحلة الخامسة",
        verificationStatus: VerificationStatus.VERIFIED,
        clinicId: clinicMustansiriyah.id,
        shifts: [
          {
            id: "shift-mustafa-prostho",
            category: ClinicalCategory.Y5_PROSTHO_COMPLETE,
            dayOfWeek: 1,
            dayLabelAr: "الإثنين",
            startTime: "09:00",
            endTime: "12:30",
            maxPatientsPerShift: 2,
          },
          {
            id: "shift-mustafa-endo",
            category: ClinicalCategory.Y5_OPERATIVE_ENDO,
            dayOfWeek: 3,
            dayLabelAr: "الأربعاء",
            startTime: "08:30",
            endTime: "12:00",
            maxPatientsPerShift: 2,
          },
        ],
        requirements: [
          { category: ClinicalCategory.Y5_PROSTHO_COMPLETE, requiredCount: 4, completedCount: 1 },
          { category: ClinicalCategory.Y5_OPERATIVE_ENDO, requiredCount: 6, completedCount: 4 },
        ],
      },
      // Student 5 — Y5 Deep Perio + Prevention (Mustansiriyah)
      {
        id: "student-sara-saad",
        fullName: "سارة سعد العزاوي",
        phone: "07712340005",
        universityIdNo: "MU-DENT-5-202",
        year: AcademicYear.YEAR_5,
        groupName: "Group B — المرحلة الخامسة",
        verificationStatus: VerificationStatus.VERIFIED,
        clinicId: clinicMustansiriyah.id,
        shifts: [
          {
            id: "shift-sara-perio",
            category: ClinicalCategory.Y5_PERIO_DEEP,
            dayOfWeek: 0,
            dayLabelAr: "الأحد",
            startTime: "09:00",
            endTime: "12:30",
            maxPatientsPerShift: 2,
          },
          {
            id: "shift-sara-prev",
            category: ClinicalCategory.Y5_PREVENTION,
            dayOfWeek: 4,
            dayLabelAr: "الخميس",
            startTime: "08:30",
            endTime: "11:30",
            maxPatientsPerShift: 3,
          },
        ],
        requirements: [
          { category: ClinicalCategory.Y5_PERIO_DEEP, requiredCount: 6, completedCount: 1 },
          { category: ClinicalCategory.Y5_PREVENTION, requiredCount: 7, completedCount: 3 },
        ],
      },
      // Student 6 — Y5 Extraction + Oral Medicine (Al-Farahidi)
      {
        id: "student-hassan-falah",
        fullName: "حسن فلاح الموسوي",
        phone: "07712340006",
        universityIdNo: "FU-DENT-5-301",
        year: AcademicYear.YEAR_5,
        groupName: "Group A — المرحلة الخامسة",
        verificationStatus: VerificationStatus.VERIFIED,
        clinicId: clinicFarahidi.id,
        shifts: [
          {
            id: "shift-hassan-ext",
            category: ClinicalCategory.Y5_EXTRACTION,
            dayOfWeek: 2,
            dayLabelAr: "الثلاثاء",
            startTime: "09:00",
            endTime: "12:30",
            maxPatientsPerShift: 3,
          },
          {
            id: "shift-hassan-oralmed",
            category: ClinicalCategory.Y5_ORAL_MEDICINE,
            dayOfWeek: 3,
            dayLabelAr: "الأربعاء",
            startTime: "10:00",
            endTime: "13:00",
            maxPatientsPerShift: 2,
          },
        ],
        requirements: [
          { category: ClinicalCategory.Y5_EXTRACTION, requiredCount: 10, completedCount: 4 },
          { category: ClinicalCategory.Y5_ORAL_MEDICINE, requiredCount: 5, completedCount: 2 },
        ],
      },
      // Student 7 — Y4 Operative + Extraction (Baghdad)
      {
        id: "student-ahmed-adel",
        fullName: "أحمد عادل الخفاجي",
        phone: "07712340007",
        universityIdNo: "UOB-DENT-4-110",
        year: AcademicYear.YEAR_4,
        groupName: "Group A — المرحلة الرابعة",
        verificationStatus: VerificationStatus.VERIFIED,
        clinicId: clinicBaghdad.id,
        shifts: [
          {
            id: "shift-ahmed-op",
            category: ClinicalCategory.Y4_OPERATIVE,
            dayOfWeek: 1,
            dayLabelAr: "الإثنين",
            startTime: "08:30",
            endTime: "12:00",
            maxPatientsPerShift: 3,
          },
          {
            id: "shift-ahmed-ext",
            category: ClinicalCategory.Y4_EXTRACTION,
            dayOfWeek: 3,
            dayLabelAr: "الأربعاء",
            startTime: "08:30",
            endTime: "12:00",
            maxPatientsPerShift: 3,
          },
        ],
        requirements: [
          { category: ClinicalCategory.Y4_OPERATIVE, requiredCount: 10, completedCount: 3 },
          { category: ClinicalCategory.Y4_EXTRACTION, requiredCount: 8, completedCount: 2 },
        ],
      },
      // Student 8 — Y4 Scaling + Partial Prostho (Baghdad)
      {
        id: "student-maryam-qasim",
        fullName: "مريم قاسم الربيعي",
        phone: "07712340008",
        universityIdNo: "UOB-DENT-4-111",
        year: AcademicYear.YEAR_4,
        groupName: "Group B — المرحلة الرابعة",
        verificationStatus: VerificationStatus.VERIFIED,
        clinicId: clinicBaghdad.id,
        shifts: [
          {
            id: "shift-maryam-scale",
            category: ClinicalCategory.Y4_SCALING,
            dayOfWeek: 0,
            dayLabelAr: "الأحد",
            startTime: "09:00",
            endTime: "12:00",
            maxPatientsPerShift: 3,
          },
          {
            id: "shift-maryam-partial",
            category: ClinicalCategory.Y4_PROSTHO_PARTIAL,
            dayOfWeek: 2,
            dayLabelAr: "الثلاثاء",
            startTime: "08:30",
            endTime: "12:00",
            maxPatientsPerShift: 2,
          },
        ],
        requirements: [
          { category: ClinicalCategory.Y4_SCALING, requiredCount: 10, completedCount: 4 },
          { category: ClinicalCategory.Y4_PROSTHO_PARTIAL, requiredCount: 4, completedCount: 1 },
        ],
      },
      // Student 9 — Y4 Operative + Scaling (Mustansiriyah)
      {
        id: "student-zaid-nabeel",
        fullName: "زيد نبيل التميمي",
        phone: "07712340009",
        universityIdNo: "MU-DENT-4-210",
        year: AcademicYear.YEAR_4,
        groupName: "Group C — المرحلة الرابعة",
        verificationStatus: VerificationStatus.VERIFIED,
        clinicId: clinicMustansiriyah.id,
        shifts: [
          {
            id: "shift-zaid-op",
            category: ClinicalCategory.Y4_OPERATIVE,
            dayOfWeek: 2,
            dayLabelAr: "الثلاثاء",
            startTime: "09:00",
            endTime: "12:30",
            maxPatientsPerShift: 2,
          },
          {
            id: "shift-zaid-scale",
            category: ClinicalCategory.Y4_SCALING,
            dayOfWeek: 4,
            dayLabelAr: "الخميس",
            startTime: "10:00",
            endTime: "13:00",
            maxPatientsPerShift: 3,
          },
        ],
        requirements: [
          { category: ClinicalCategory.Y4_OPERATIVE, requiredCount: 10, completedCount: 5 },
          { category: ClinicalCategory.Y4_SCALING, requiredCount: 10, completedCount: 3 },
        ],
      },
      // Student 10 — Y5 Pedo + Operative Endo (Al-Farahidi — close to Karrada/Jadriya)
      {
        id: "student-fatima-alaa",
        fullName: "فاطمة علاء الساعدي",
        phone: "07712340010",
        universityIdNo: "FU-DENT-5-302",
        year: AcademicYear.YEAR_5,
        groupName: "Group B — المرحلة الخامسة",
        verificationStatus: VerificationStatus.VERIFIED,
        clinicId: clinicFarahidi.id,
        shifts: [
          {
            id: "shift-fatima-endo",
            category: ClinicalCategory.Y5_OPERATIVE_ENDO,
            dayOfWeek: 1,
            dayLabelAr: "الإثنين",
            startTime: "09:30",
            endTime: "12:30",
            maxPatientsPerShift: 2,
          },
          {
            id: "shift-fatima-pedo",
            category: ClinicalCategory.Y5_PEDO,
            dayOfWeek: 4,
            dayLabelAr: "الخميس",
            startTime: "08:30",
            endTime: "12:00",
            maxPatientsPerShift: 2,
          },
        ],
        requirements: [
          { category: ClinicalCategory.Y5_OPERATIVE_ENDO, requiredCount: 6, completedCount: 1 },
          { category: ClinicalCategory.Y5_PEDO, requiredCount: 6, completedCount: 2 },
        ],
      },
      // Student 11 — PENDING Verification (for Admin Verification Queue)
      {
        id: "student-omar-walid",
        fullName: "عمر وليد المشهداني",
        phone: "07712340011",
        universityIdNo: "UOB-DENT-4-119",
        year: AcademicYear.YEAR_4,
        groupName: "Group D — المرحلة الرابعة",
        verificationStatus: VerificationStatus.PENDING,
        clinicId: clinicBaghdad.id,
        shifts: [
          {
            id: "shift-omar-ext",
            category: ClinicalCategory.Y4_EXTRACTION,
            dayOfWeek: 0,
            dayLabelAr: "الأحد",
            startTime: "08:30",
            endTime: "11:30",
            maxPatientsPerShift: 2,
          },
        ],
        requirements: [
          { category: ClinicalCategory.Y4_EXTRACTION, requiredCount: 8, completedCount: 0 },
        ],
      },
      // Student 12 — PENDING Verification (for Admin Verification Queue)
      {
        id: "student-shahad-majid",
        fullName: "شهد ماجد العاني",
        phone: "07712340012",
        universityIdNo: "MU-DENT-5-218",
        year: AcademicYear.YEAR_5,
        groupName: "Group C — المرحلة الخامسة",
        verificationStatus: VerificationStatus.PENDING,
        clinicId: clinicMustansiriyah.id,
        shifts: [
          {
            id: "shift-shahad-prostho",
            category: ClinicalCategory.Y5_PROSTHO_COMPLETE,
            dayOfWeek: 3,
            dayLabelAr: "الأربعاء",
            startTime: "09:00",
            endTime: "12:30",
            maxPatientsPerShift: 2,
          },
        ],
        requirements: [
          { category: ClinicalCategory.Y5_PROSTHO_COMPLETE, requiredCount: 4, completedCount: 0 },
        ],
      },
    ];

    for (const s of studentSpecs) {
      await db.dentalStudent.create({
        data: {
          id: s.id,
          fullName: s.fullName,
          phone: s.phone,
          universityIdNo: s.universityIdNo,
          year: s.year,
          groupName: s.groupName,
          verificationStatus: s.verificationStatus,
          clinicId: s.clinicId,
          shifts: {
            create: s.shifts,
          },
          requirements: {
            create: s.requirements,
          },
        },
      });
    }

    // 3. Create 6 Realistic Iraqi Patients with varying reliabilityScore
    const patient1 = await db.patient.create({
      data: {
        id: "patient-haider",
        fullName: "حيدر جاسم الشمري",
        phone: "07801112201",
        age: 29,
        districtAr: "باب المعظم",
        chronicConditions: JSON.stringify([]),
        reliabilityScore: 85,
        completedVisits: 1,
        cancelledCount: 1,
        noShowCount: 0,
      },
    });

    const patient2 = await db.patient.create({
      data: {
        id: "patient-suad",
        fullName: "سعاد عبد الله العراقي",
        phone: "07801112202",
        age: 34,
        districtAr: "الكرادة",
        chronicConditions: JSON.stringify([]),
        reliabilityScore: 100,
        completedVisits: 3,
        cancelledCount: 0,
        noShowCount: 0,
      },
    });

    const patient3 = await db.patient.create({
      data: {
        id: "patient-karim",
        fullName: "كريم سلمان السامرائي",
        phone: "07801112203",
        age: 26,
        districtAr: "الأعظمية",
        chronicConditions: JSON.stringify(["hypertension"]),
        reliabilityScore: 75,
        completedVisits: 1,
        cancelledCount: 1,
        noShowCount: 0,
      },
    });

    const patient4 = await db.patient.create({
      data: {
        id: "patient-layla",
        fullName: "ليلى محمد البدري",
        phone: "07801112204",
        age: 58,
        districtAr: "المنصور",
        chronicConditions: JSON.stringify(["diabetes"]),
        reliabilityScore: 95,
        completedVisits: 2,
        cancelledCount: 0,
        noShowCount: 0,
      },
    });

    const patient5 = await db.patient.create({
      data: {
        id: "patient-yousif",
        fullName: "يوسف علاء الكناني",
        phone: "07801112205",
        age: 41,
        districtAr: "زيونة",
        chronicConditions: JSON.stringify([]),
        reliabilityScore: 60,
        completedVisits: 0,
        cancelledCount: 2,
        noShowCount: 1,
      },
    });

    const patient6 = await db.patient.create({
      data: {
        id: "patient-nadia",
        fullName: "نادية حسين الوائلي",
        phone: "07801112206",
        age: 31,
        districtAr: "9 نيسان",
        chronicConditions: JSON.stringify([]),
        reliabilityScore: 100,
        completedVisits: 2,
        cancelledCount: 0,
        noShowCount: 0,
      },
    });

    // 4. Create Triage Cases (including 3 booked, 3 waitlisted, 2 HITL review queue cases)
    const casePrimaryEndo = await db.triageCase.create({
      data: {
        id: "case-demo-primary-endo",
        patientId: patient1.id,
        rawComplaint: "عندي سن أمامي علوي مكسور شوية ويوجعني بالليل ويا البارد والحار، أريد حشوة جذر.",
        suspectedCategory: ClinicalCategory.Y5_OPERATIVE_ENDO,
        toothRegion: ToothRegion.ANTERIOR,
        isChild: false,
        isEmergencyRedFlag: false,
        aiVisionSummary: "تم رصد تسوس عميق بالسن الأمامي العلوي — يُرجح حاجته لتقييم حشوة جذر أمامي (3-4 جلسات).",
        eligibility: ClinicalEligibility.PENDING_SCREENING,
        needsHitlReview: false,
        estimatedSessions: 4,
        multiSessionCommitted: true,
      },
    });

    const caseCompleteProstho = await db.triageCase.create({
      data: {
        id: "case-demo-prostho",
        patientId: patient4.id,
        rawComplaint: "والدتي فاكدة أغلب أسنانها العلوية والسفلية ونريد نسويلها طقم كامل متحرك.",
        suspectedCategory: ClinicalCategory.Y5_PROSTHO_COMPLETE,
        toothRegion: ToothRegion.FULL_ARCH,
        isChild: false,
        isEmergencyRedFlag: false,
        eligibility: ClinicalEligibility.PENDING_SCREENING,
        needsHitlReview: false,
        estimatedSessions: 5,
        multiSessionCommitted: true,
      },
    });

    const caseOperativeY4 = await db.triageCase.create({
      data: {
        id: "case-demo-y4-operative",
        patientId: patient6.id,
        rawComplaint: "عندي تسوس بسيط بسن جانبي بدون ألم قوي، أريد حشوة عادية.",
        suspectedCategory: ClinicalCategory.Y4_OPERATIVE,
        toothRegion: ToothRegion.POSTERIOR,
        isChild: false,
        isEmergencyRedFlag: false,
        eligibility: ClinicalEligibility.PENDING_SCREENING,
        needsHitlReview: false,
        estimatedSessions: 1,
        multiSessionCommitted: true,
      },
    });

    // Waitlist Case #1 (Highest Priority -> promoted first during Auto-Backfill!)
    const caseWaitlistEndo1 = await db.triageCase.create({
      data: {
        id: "case-waitlist-endo-1",
        patientId: patient2.id,
        rawComplaint: "سن أمامي علوي بيه تسوس عميق ووجع متقطع، ملتزمة بالحضور 4 جلسات وعندي أشعة جاهزة.",
        suspectedCategory: ClinicalCategory.Y5_OPERATIVE_ENDO,
        toothRegion: ToothRegion.ANTERIOR,
        isChild: false,
        isEmergencyRedFlag: false,
        aiVisionSummary: "حالة مرشحة بقوة لعيادة المعالجة وحشوة الجذر الأمامي (المرحلة الخامسة).",
        eligibility: ClinicalEligibility.PENDING_SCREENING,
        needsHitlReview: false,
        estimatedSessions: 4,
        multiSessionCommitted: true,
      },
    });

    // Waitlist Case #2 (Second in line for Y5_OPERATIVE_ENDO)
    const caseWaitlistEndo2 = await db.triageCase.create({
      data: {
        id: "case-waitlist-endo-2",
        patientId: patient3.id,
        rawComplaint: "أريد حشوة جذر لسن أمامي مكسور من زمان ودا يوجعني.",
        suspectedCategory: ClinicalCategory.Y5_OPERATIVE_ENDO,
        toothRegion: ToothRegion.ANTERIOR,
        isChild: false,
        isEmergencyRedFlag: false,
        eligibility: ClinicalEligibility.PENDING_SCREENING,
        needsHitlReview: false,
        estimatedSessions: 3,
        multiSessionCommitted: true,
      },
    });

    // Waitlist Case #3 (Y5_PERIO_DEEP)
    const caseWaitlistPerio = await db.triageCase.create({
      data: {
        id: "case-waitlist-perio",
        patientId: patient5.id,
        rawComplaint: "عندي تكلسات هواية وتراجع باللثة صارله سنين وأريد تنظيف عميق.",
        suspectedCategory: ClinicalCategory.Y5_PERIO_DEEP,
        toothRegion: ToothRegion.FULL_ARCH,
        isChild: false,
        isEmergencyRedFlag: false,
        eligibility: ClinicalEligibility.PENDING_SCREENING,
        needsHitlReview: false,
        estimatedSessions: 3,
        multiSessionCommitted: true,
      },
    });

    // HITL Review Case #1 — Ambiguous Filling vs Endo
    const caseHitlAmbiguous = await db.triageCase.create({
      data: {
        id: "case-hitl-ambiguous-endo",
        patientId: patient3.id,
        rawComplaint: "عندي تسوس قريب من العصب بسن أمامي علوي، ما أعرف يحتاج حشوة عادية لو حشوة جذر.",
        suspectedCategory: ClinicalCategory.Y5_OPERATIVE_ENDO,
        toothRegion: ToothRegion.ANTERIOR,
        isChild: false,
        isEmergencyRedFlag: false,
        aiVisionSummary: "الصورة السريرية تظهر تسوساً عميقاً على الحد القاطع؛ يُنصح بمراجعة خريج/مشرف طب الأسنان لتحديد هل الحالة حشوة عادية (رابعة) أم حشوة جذر (خامسة).",
        eligibility: ClinicalEligibility.PENDING_SCREENING,
        needsHitlReview: true,
        estimatedSessions: 3,
        multiSessionCommitted: true,
      },
    });

    // HITL Review Case #2 — Oral Medicine Persistent Ulcer (High Early-Screening Priority)
    const caseHitlOralMed = await db.triageCase.create({
      data: {
        id: "case-hitl-oral-med",
        patientId: patient5.id,
        rawComplaint: "عندي تقرح أبيض على جانب اللسان صارله أكثر من 3 أسابيع وما يطيب مع ألم خفيف.",
        suspectedCategory: ClinicalCategory.Y5_ORAL_MEDICINE,
        toothRegion: ToothRegion.ORAL_MUCOSA,
        isChild: false,
        isEmergencyRedFlag: false,
        aiVisionSummary: "تقرح مخاطي مستمر لأكثر من 3 أسابيع — أولوية فحص مبكر في عيادة طب الفم (المرحلة الخامسة) دون إصدار أي تشخيص.",
        eligibility: ClinicalEligibility.PENDING_SCREENING,
        needsHitlReview: true,
        estimatedSessions: 1,
        multiSessionCommitted: true,
      },
    });

    // 5. Create 3 Active SCHEDULED Screening Appointments
    const nextMonday = getNextDateForDayOfWeek(1);
    const apptPrimaryEndo = await db.appointment.create({
      data: {
        id: "appt-demo-primary-endo",
        triageCaseId: casePrimaryEndo.id,
        patientId: patient1.id,
        studentId: "student-ali-hassan",
        shiftId: "shift-ali-endo",
        appointmentType: AppointmentType.SCREENING,
        sessionNumber: 1,
        totalPlannedSessions: 4,
        scheduledDate: nextMonday,
        status: AppointmentStatus.SCHEDULED,
        notifiedAt: new Date(),
      },
    });

    await db.appointment.create({
      data: {
        id: "appt-demo-prostho",
        triageCaseId: caseCompleteProstho.id,
        patientId: patient4.id,
        studentId: "student-mustafa-tariq",
        shiftId: "shift-mustafa-prostho",
        appointmentType: AppointmentType.SCREENING,
        sessionNumber: 1,
        totalPlannedSessions: 5,
        scheduledDate: nextMonday,
        status: AppointmentStatus.SCHEDULED,
        notifiedAt: new Date(),
      },
    });

    await db.appointment.create({
      data: {
        id: "appt-demo-y4-op",
        triageCaseId: caseOperativeY4.id,
        patientId: patient6.id,
        studentId: "student-ahmed-adel",
        shiftId: "shift-ahmed-op",
        appointmentType: AppointmentType.SCREENING,
        sessionNumber: 1,
        totalPlannedSessions: 1,
        scheduledDate: nextMonday,
        status: AppointmentStatus.SCHEDULED,
        notifiedAt: new Date(),
      },
    });

    // 6. Create 3 WAITING Waitlist Entries (2 matching Y5_OPERATIVE_ENDO clearly ranked)
    await db.waitlistEntry.createMany({
      data: [
        {
          id: "waitlist-endo-rank-1",
          triageCaseId: caseWaitlistEndo1.id,
          patientId: patient2.id,
          targetCategory: ClinicalCategory.Y5_OPERATIVE_ENDO,
          preferredDistrictAr: "الكرادة",
          priorityScore: 96.5,
          status: WaitlistStatus.WAITING,
        },
        {
          id: "waitlist-endo-rank-2",
          triageCaseId: caseWaitlistEndo2.id,
          patientId: patient3.id,
          targetCategory: ClinicalCategory.Y5_OPERATIVE_ENDO,
          preferredDistrictAr: "الأعظمية",
          priorityScore: 78.0,
          status: WaitlistStatus.WAITING,
        },
        {
          id: "waitlist-perio-rank-1",
          triageCaseId: caseWaitlistPerio.id,
          patientId: patient5.id,
          targetCategory: ClinicalCategory.Y5_PERIO_DEEP,
          preferredDistrictAr: "زيونة",
          priorityScore: 68.5,
          status: WaitlistStatus.WAITING,
        },
      ],
    });

    // 7. Create 4 Initial AgentLog Telemetry Entries
    await db.agentLog.createMany({
      data: [
        {
          sessionId: "seed-boot",
          triageCaseId: casePrimaryEndo.id,
          stepType: AgentStepType.SAFETY_GATE,
          toolName: "checkEmergencyRedFlags",
          summaryAr: "اجتياز فحص الطوارئ بنجاح لحالة حيدر جاسم الشمري — لا توجد علامات خطورة تستوجب الطوارئ.",
          payloadJson: JSON.stringify({ isEmergency: false, matchedFlags: [] }),
          latencyMs: 12,
        },
        {
          sessionId: "seed-boot",
          triageCaseId: casePrimaryEndo.id,
          stepType: AgentStepType.TOOL_RESULT,
          toolName: "findMatchingStudents",
          summaryAr: "تمت مطابقة الحالة (حشوة جذر أمامي — مرحلة خامسة) مع الطالب علي حسن الكعبي بدرجة 94/100 في جامعة بغداد.",
          payloadJson: JSON.stringify({
            studentId: "student-ali-hassan",
            appointmentId: apptPrimaryEndo.id,
            score: 94,
            breakdown: { requirementUrgency: 36, proximity: 30, shiftCapacity: 20, priorityBonus: 8 },
          }),
          latencyMs: 38,
        },
        {
          sessionId: "seed-boot",
          triageCaseId: caseWaitlistEndo1.id,
          stepType: AgentStepType.TOOL_RESULT,
          toolName: "enqueuePatientToWaitlist",
          summaryAr: "إدراج المريضة سعاد عبد الله العراقي في قائمة الانتظار الذكية (الترتيب #1 — موثوقية 100%) لعيادة المعالجة الأمامية.",
          payloadJson: JSON.stringify({
            waitlistId: "waitlist-endo-rank-1",
            priorityScore: 96.5,
            reliabilityScore: 100,
          }),
          latencyMs: 21,
        },
        {
          sessionId: "seed-boot",
          triageCaseId: caseHitlOralMed.id,
          stepType: AgentStepType.HITL_REVIEW,
          toolName: "escalate_to_hitl_reviewer",
          summaryAr: "إحالة حالة تقرح اللسان المستمر (طب الفم) وحالة التسوس العميق إلى طابور المُقيّم المختص (خريج/مشرف طب أسنان).",
          payloadJson: JSON.stringify({
            queuedCases: [caseHitlAmbiguous.id, caseHitlOralMed.id],
            reason: "high_priority_oral_medicine_and_ambiguous_endo",
          }),
          latencyMs: 19,
        },
      ],
    });

    return {
      clinics: 3,
      students: studentSpecs.length,
      patients: 6,
      appointments: 3,
      waitlistEntries: 3,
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
      console.log("DentaMatch Neon DB seeded cleanly:", counts);
      process.exit(0);
    })
    .catch((err) => {
      console.error("Failed to seed DentaMatch DB:", err);
      process.exit(1);
    });
}
