import "dotenv/config";
import assert from "node:assert/strict";
import { prisma } from "../src/lib/db";
import {
  AgentStepType,
  AppointmentStatus,
  ClinicalCategory,
  ToothRegion,
  WaitlistTier,
} from "../src/generated/prisma/client";
import { evaluateClinicalRouting } from "../src/lib/engine/clinicalRules";
import { checkEmergencyRedFlags } from "../src/lib/engine/safety";
import { findMatchingStudents } from "../src/lib/engine/matching";
import { triggerAutoBackfill } from "../src/lib/engine/backfill";
import {
  advanceTreatmentSession,
  confirmIndicatedAndStartTreatment,
} from "../src/lib/engine/lifecycle";
import { clinicalOverrideReroute } from "../src/lib/engine/override";
import { matchInstantWalkin } from "../src/lib/engine/walkin";
import { calculateShiftPoolMetrics } from "../src/lib/engine/shiftPool";
import { parseAgentJson } from "../src/lib/agent/orchestrator";
import { executeAgentTool } from "../src/lib/agent/tools";
import { seedDemoDatabase } from "../prisma/seed";

async function runVerification() {
  console.log("=== DentaMatch Deterministic Clinical Engine Verification (19 Rules) ===");

  await seedDemoDatabase(prisma);

  // 1. Emergency Red-Flag Abort
  const emergency = checkEmergencyRedFlags(
    "وجهي وخدي مورم كلش لحد عيني وعندي سخونة عالية وما أكدر أبلع زين"
  );
  assert.equal(emergency.isEmergency, true, "Assertion 1 FAILED: Emergency red flag must trigger");
  assert.ok(emergency.matchedFlags.length >= 2, "Assertion 1 FAILED: Multiple flags expected");
  console.log("✔ [1/12] Emergency Red-Flag Abort PASSED");

  // 2. Ortho Exclusion
  const ortho = evaluateClinicalRouting({
    category: ClinicalCategory.Y5_ORTHO_EXCLUDED,
    age: 20,
  });
  assert.equal(ortho.allowed, false, "Assertion 2 FAILED: Orthodontics must be excluded");
  console.log("✔ [2/12] Ortho Exclusion PASSED");

  // 3. Posterior Root Canal -> isLikelyNonIndicated = true; Posterior Regular Filling -> ALLOWED (Y4_OPERATIVE)
  const posteriorEndo = evaluateClinicalRouting({
    category: ClinicalCategory.Y5_OPERATIVE_ENDO,
    toothRegion: ToothRegion.POSTERIOR,
    wantsRootCanal: true,
    age: 28,
  });
  assert.equal(posteriorEndo.allowed, false, "Assertion 3a FAILED: Posterior endo must block");
  assert.equal(posteriorEndo.isLikelyNonIndicated, true, "Assertion 3a FAILED: Non-indicated expected");

  const posteriorRegularFilling = evaluateClinicalRouting({
    category: ClinicalCategory.Y5_OPERATIVE_ENDO,
    toothRegion: ToothRegion.POSTERIOR,
    wantsRootCanal: false,
    age: 28,
  });
  assert.equal(posteriorRegularFilling.allowed, true, "Assertion 3b FAILED: Posterior regular filling must be ALLOWED");
  assert.equal(
    posteriorRegularFilling.resolvedCategory,
    ClinicalCategory.Y4_OPERATIVE,
    "Assertion 3b FAILED: Posterior regular filling must route to Y4_OPERATIVE"
  );
  assert.equal(posteriorRegularFilling.isLikelyNonIndicated, false, "Assertion 3b FAILED");
  console.log("✔ [3/16] Posterior Root Canal (Non-Indicated) vs Posterior Regular Filling (Y4_OPERATIVE ALLOWED) PASSED");

  // 4. Pediatric Extraction -> Y5_PREVENTION (NEVER Y5_PEDO)
  const pedoExt = evaluateClinicalRouting({
    category: ClinicalCategory.Y5_PEDO,
    age: 8,
    isChild: true,
    wantsChildExtraction: true,
  });
  assert.equal(pedoExt.resolvedCategory, ClinicalCategory.Y5_PREVENTION, "Assertion 4 FAILED");
  assert.ok(pedoExt.pedoRequirementsAr?.includes("هوية الطفل"), "Assertion 4 FAILED: Pedo IDs required");
  console.log("✔ [4/12] Pediatric Extraction -> Y5_PREVENTION + Pedo IDs PASSED");

  // 5. Prevention Age < 25 Check
  const prevTooOld = evaluateClinicalRouting({
    category: ClinicalCategory.Y5_PREVENTION,
    age: 29,
    isChild: false,
    clinicPreventionMaxAge: 25,
  });
  assert.equal(prevTooOld.allowed, false, "Assertion 5 FAILED: age >= 25 must block");
  const prevValid = evaluateClinicalRouting({
    category: ClinicalCategory.Y5_PREVENTION,
    age: 21,
    isChild: false,
    clinicPreventionMaxAge: 25,
  });
  assert.equal(prevValid.allowed, true, "Assertion 5 FAILED: age < 25 must pass");
  console.log("✔ [5/12] Prevention Age < 25 Enforcement PASSED");

  // 6. findMatchingStudents Fixed-Shift Scoring (08:30 shifts)
  const matches = await findMatchingStudents({
    category: ClinicalCategory.Y5_OPERATIVE_ENDO,
    patientDistrictAr: "الكرادة",
    patientAge: 24,
    limit: 3,
  });
  assert.ok(matches.length >= 2, "Assertion 6 FAILED: Expected >= 2 verified Y5_OPERATIVE_ENDO matches");
  assert.equal(matches[0].startTime, "08:30", "Assertion 6 FAILED: Primary morning shift must start at 08:30");
  assert.equal(matches[0].optionIndex, 1, "Assertion 6 FAILED: optionIndex must be 1-based");
  console.log(
    `✔ [6/12] findMatchingStudents Fixed 08:30 Shift Scoring PASSED (Top: ${matches[0].studentName}, ${matches[0].totalScore}/100)`
  );

  // 7. PRE_SHIFT_EXTERNAL Auto-Backfill
  const extBackfill = await triggerAutoBackfill({
    appointmentId: "appt-demo-primary-endo",
    cancelledBy: "PATIENT",
    backfillMode: "PRE_SHIFT_EXTERNAL",
    reason: "اعتذار قبل الشفت",
    sessionId: "verify-engine-7",
  });
  assert.equal(extBackfill.promoted, true, "Assertion 7 FAILED");
  assert.equal(extBackfill.reliabilityDelta, -15, "Assertion 7 FAILED");
  assert.equal(extBackfill.previousPatientNewReliability, 70, "Assertion 7 FAILED");
  assert.equal(extBackfill.promotedAppointment?.patientName, "سعاد عبد الله العراقي", "Assertion 7 FAILED");
  assert.equal(extBackfill.promotedAppointment?.tier, WaitlistTier.EXTERNAL, "Assertion 7 FAILED");
  console.log("✔ [7/12] PRE_SHIFT_EXTERNAL Auto-Backfill & Reliability Penalty PASSED");

  // 8. Separated Treatment Lifecycle: Indicated -> IN_TREATMENT (0 quota) -> LAB_REDO (+7d, same session) -> COMPLETE_TREATMENT (+1 quota)
  await seedDemoDatabase(prisma);
  const reqBefore = await prisma.studentRequirement.findUniqueOrThrow({
    where: {
      studentId_category: {
        studentId: "student-mustafa-tariq",
        category: ClinicalCategory.Y5_PROSTHO_COMPLETE,
      },
    },
  });
  const started = await confirmIndicatedAndStartTreatment({
    appointmentId: "appt-demo-prostho",
    sessionId: "verify-engine-8",
  });
  assert.equal(started.appointment.status, AppointmentStatus.IN_TREATMENT, "Assertion 8a FAILED: Must enter IN_TREATMENT");
  const reqAfterIndicated = await prisma.studentRequirement.findUniqueOrThrow({
    where: {
      studentId_category: {
        studentId: "student-mustafa-tariq",
        category: ClinicalCategory.Y5_PROSTHO_COMPLETE,
      },
    },
  });
  assert.equal(
    reqAfterIndicated.completedCount,
    reqBefore.completedCount,
    "Assertion 8b FAILED: Indicated MUST NOT increment completedCount!"
  );

  const dateBeforeRedo = new Date(started.appointment.scheduledDate).getTime();
  const redo = await advanceTreatmentSession({
    appointmentId: "appt-demo-prostho",
    mode: "LAB_REDO",
    reason: "إعادة طبعة شمعية من المختبر",
    sessionId: "verify-engine-8",
  });
  assert.equal(redo.appointment.sessionNumber, 1, "Assertion 8c FAILED: LAB_REDO must NOT advance sessionNumber");
  assert.equal(redo.appointment.labRedoCount, 1, "Assertion 8c FAILED: labRedoCount must increment");
  assert.equal(
    new Date(redo.appointment.scheduledDate).getTime() - dateBeforeRedo,
    7 * 24 * 60 * 60 * 1000,
    "Assertion 8c FAILED: LAB_REDO must shift +7 days"
  );

  const completed = await advanceTreatmentSession({
    appointmentId: "appt-demo-prostho",
    mode: "COMPLETE_TREATMENT",
    sessionId: "verify-engine-8",
  });
  assert.equal(completed.appointment.status, AppointmentStatus.COMPLETED, "Assertion 8d FAILED");
  const reqAfterComplete = await prisma.studentRequirement.findUniqueOrThrow({
    where: {
      studentId_category: {
        studentId: "student-mustafa-tariq",
        category: ClinicalCategory.Y5_PROSTHO_COMPLETE,
      },
    },
  });
  assert.equal(
    reqAfterComplete.completedCount,
    reqBefore.completedCount + 1,
    "Assertion 8d FAILED: ONLY COMPLETE_TREATMENT may increment completedCount + 1"
  );
  console.log("✔ [8/12] Separated IN_TREATMENT / LAB_REDO / COMPLETE_TREATMENT Lifecycle PASSED");

  // 9. INTRA_SHIFT_15MIN_CAMPUS strictly promotes ON_CAMPUS_STANDBY & ignores EXTERNAL
  await seedDemoDatabase(prisma);
  const minute15 = await triggerAutoBackfill({
    appointmentId: "appt-demo-primary-endo",
    cancelledBy: "NO_SHOW",
    backfillMode: "INTRA_SHIFT_15MIN_CAMPUS",
    sessionId: "verify-engine-9",
  });
  assert.equal(minute15.promoted, true, "Assertion 9 FAILED: Campus standby must be promoted");
  assert.equal(
    minute15.promotedAppointment?.tier,
    WaitlistTier.ON_CAMPUS_STANDBY,
    "Assertion 9 FAILED: Must strictly promote ON_CAMPUS_STANDBY and ignore higher-score EXTERNAL"
  );
  assert.equal(
    minute15.promotedAppointment?.patientName,
    "بلال مهند العزاوي",
    "Assertion 9 FAILED: Expected campus standby student بلال مهند العزاوي"
  );
  const alarmLog = await prisma.agentLog.findFirst({
    where: { sessionId: "verify-engine-9", stepType: AgentStepType.MINUTE_15_ALARM },
  });
  assert.ok(alarmLog, "Assertion 9 FAILED: MINUTE_15_ALARM log must be recorded");
  console.log("✔ [9/12] INTRA_SHIFT_15MIN_CAMPUS Two-Tier Backfill & Minute-15 Alarm PASSED");

  // 10. Y5 -> Y4 clinicalOverrideReroute Same-Day Cross-Stage Handoff
  await seedDemoDatabase(prisma);
  const reroute = await clinicalOverrideReroute({
    appointmentId: "appt-demo-primary-endo",
    decision: "REROUTE",
    actualCategory: ClinicalCategory.Y4_OPERATIVE,
    reviewerNotes: "تسوس سطحي يحتاج حشوة عادية بالرابعة — تحويل بنفس اليوم",
    sessionId: "verify-engine-10",
  });
  assert.equal(
    reroute.sameDayCrossStageHandoff,
    true,
    "Assertion 10 FAILED: Y5 Monday 08:30 -> Y4 Monday 10:30 at same Baghdad clinic must trigger Same-Day Handoff"
  );
  assert.ok(reroute.reroutedAppointmentId, "Assertion 10 FAILED: New Y4 appointment must be created");
  console.log("✔ [10/12] Y5 -> Y4 Same-Day Cross-Stage Handoff PASSED");

  // 11. matchInstantWalkin (Companion Plus-One / Radiology Walk-in)
  const walkin = await matchInstantWalkin({
    clinicId: "clinic-baghdad",
    category: ClinicalCategory.Y4_SCALING,
    sourceType: "COMPANION_PLUS_ONE",
    guestName: "مرافق مريض حاضر للعيادة",
    sessionId: "verify-engine-11",
  });
  assert.ok(walkin.appointment.id, "Assertion 11 FAILED: Walk-in appointment must be created");
  assert.equal(walkin.appointment.status, AppointmentStatus.CONFIRMED, "Assertion 11 FAILED");
  const walkinLog = await prisma.agentLog.findFirst({
    where: { sessionId: "verify-engine-11", stepType: AgentStepType.WALKIN_REFERRAL },
  });
  assert.ok(walkinLog, "Assertion 11 FAILED: WALKIN_REFERRAL log required");
  console.log(`✔ [11/12] Instant Walk-in Matching PASSED (Matched: ${walkin.matchedStudentName})`);

  // 12. Prosthodontics Expectation Buffer (Partial 5 / Complete 6) + Pedo IDs + Shift Pool Metrics
  const partialProstho = evaluateClinicalRouting({ category: ClinicalCategory.Y4_PROSTHO_PARTIAL, age: 45 });
  const completeProstho = evaluateClinicalRouting({ category: ClinicalCategory.Y5_PROSTHO_COMPLETE, age: 62 });
  const pedoCase = evaluateClinicalRouting({ category: ClinicalCategory.Y5_PEDO, age: 7, isChild: true });
  assert.equal(partialProstho.estimatedSessions, 5, "Assertion 12a FAILED: Partial denture must be 5 sessions");
  assert.equal(completeProstho.estimatedSessions, 6, "Assertion 12b FAILED: Complete denture must be 6 sessions");
  assert.ok(pedoCase.pedoRequirementsAr?.includes("هوية ولي الأمر"), "Assertion 12c FAILED: Pedo guardian ID required");
  const poolMetrics = await calculateShiftPoolMetrics();
  assert.ok(poolMetrics.totalActiveChairs > 0 && poolMetrics.pools.length > 0, "Assertion 12d FAILED");
  console.log("✔ [12/12] Prostho Buffers (5/6), Pedo Mandatory IDs & Shift Pool Metrics PASSED");

  // 13. LAB_REDO on 2026-12-14 yields EXACTLY 2026-12-21 (+7 days, NOT +14), and duplicate click is idempotent
  await seedDemoDatabase(prisma);
  await prisma.appointment.update({
    where: { id: "appt-demo-prostho" },
    data: {
      status: AppointmentStatus.IN_TREATMENT,
      scheduledDate: new Date("2026-12-14T08:30:00.000Z"),
    },
  });
  const redoExact = await advanceTreatmentSession({
    appointmentId: "appt-demo-prostho",
    mode: "LAB_REDO",
    expectedScheduledDate: "2026-12-14T08:30:00.000Z",
    reason: "إعادة طبعة شمعية",
    sessionId: "verify-engine-13",
  });
  assert.equal(
    redoExact.appointment.scheduledDate.toISOString().slice(0, 10),
    "2026-12-21",
    "Assertion 13a FAILED: LAB_REDO on 2026-12-14 MUST yield 2026-12-21 (+7 days)"
  );
  // Simulate accidental rapid double-click with stale expectedScheduledDate
  const redoDuplicateClick = await advanceTreatmentSession({
    appointmentId: "appt-demo-prostho",
    mode: "LAB_REDO",
    expectedScheduledDate: "2026-12-14T08:30:00.000Z",
    reason: "إعادة طبعة شمعية",
    sessionId: "verify-engine-13",
  });
  assert.equal(
    redoDuplicateClick.appointment.scheduledDate.toISOString().slice(0, 10),
    "2026-12-21",
    "Assertion 13b FAILED: Duplicate click MUST NOT shift +14 days to 2026-12-28!"
  );
  console.log("✔ [13/16] LAB_REDO Exact +7 Days (2026-12-14 -> 2026-12-21) & Double-Click Guard PASSED");

  // 14. parseAgentJson cleanly repairs unquoted replyAr with ZERO English JSON key leaks & supplies NON_INDICATED chips
  const malformedRaw = `{ "replyAr": عذراً، عيادات المرحلة الخامسة لا تستقبل حشوة جذر للطاحونة الخلفية., "quickChips": [], "triageStage": "NON_INDICATED", "bookingTicket": null }`;
  const repaired = parseAgentJson(malformedRaw);
  assert.ok(
    repaired.replyAr.includes("عذراً، عيادات المرحلة الخامسة"),
    "Assertion 14a FAILED: Must extract Arabic reply cleanly"
  );
  assert.ok(
    !repaired.replyAr.includes("replyAr") &&
      !repaired.replyAr.includes("quickChips") &&
      !repaired.replyAr.includes("triageStage") &&
      !repaired.replyAr.includes("{"),
    `Assertion 14b FAILED: Raw JSON leaked into replyAr: ${repaired.replyAr}`
  );
  assert.equal(repaired.triageStage, "NON_INDICATED", "Assertion 14c FAILED: triageStage must parse as NON_INDICATED");
  assert.ok(
    repaired.quickChips.length >= 2,
    "Assertion 14d FAILED: NON_INDICATED must always include helpful non-empty quickChips"
  );
  console.log("✔ [14/16] Bulletproof parseAgentJson Repair & Zero-Leak Guard PASSED");

  // 15. Shift Pooling returns distinct clinic-scoped campusStandbyAvailable per university
  await seedDemoDatabase(prisma);
  const scopedPools = await calculateShiftPoolMetrics();
  const baghdadPool = scopedPools.pools.find((p) => p.clinicId === "clinic-baghdad");
  const mustansiriyahPool = scopedPools.pools.find((p) => p.clinicId === "clinic-mustansiriyah");
  const farahidiPool = scopedPools.pools.find((p) => p.clinicId === "clinic-farahidi");
  assert.equal(baghdadPool?.campusStandbyAvailable, 3, "Assertion 15a FAILED: Baghdad standby must be 3");
  assert.equal(mustansiriyahPool?.campusStandbyAvailable, 2, "Assertion 15b FAILED: Mustansiriyah standby must be 2");
  assert.equal(farahidiPool?.campusStandbyAvailable, 1, "Assertion 15c FAILED: Al-Farahidi standby must be 1");
  console.log(
    `✔ [15/16] Per-University Shift Pool Standby Filtering PASSED (Baghdad=${baghdadPool?.campusStandbyAvailable}, Mustansiriyah=${mustansiriyahPool?.campusStandbyAvailable}, Farahidi=${farahidiPool?.campusStandbyAvailable})`
  );

  // 16. All seeded appointment dates match their shift.dayOfWeek on the real calendar
  const seededAppts = await prisma.appointment.findMany({
    include: { shift: true },
  });
  const DAY_NAMES_UTC = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
  assert.ok(seededAppts.length >= 4, "Assertion 16a FAILED: Seeded appointments required");
  for (const a of seededAppts) {
    const actualDow = new Date(a.scheduledDate).getUTCDay();
    assert.equal(
      actualDow,
      a.shift.dayOfWeek,
      `Assertion 16b FAILED: Appointment ${a.id} scheduledDate (${a.scheduledDate.toISOString().slice(0, 10)}) is ${DAY_NAMES_UTC[actualDow]} (dow=${actualDow}) != shift.dayOfWeek (${a.shift.dayLabelAr}, dow=${a.shift.dayOfWeek})`
    );
    assert.equal(
      DAY_NAMES_UTC[actualDow],
      a.shift.dayLabelAr,
      `Assertion 16c FAILED: Arabic weekday label mismatch on ${a.id}`
    );
  }
  console.log(`✔ [16/19] Calendar-Accurate Seed Dates Verified (${seededAppts.length}/${seededAppts.length} exact weekday matches) PASSED`);

  // 17. Rerouting "حسين علي الزبيدي" (Al-Farahidi, Tuesday) lands on Year 4 at Al-Farahidi on Tuesday (sameClinic: true, sameDay: true)
  const husseinOverride = await clinicalOverrideReroute({
    appointmentId: "appt-demo-farahidi-hussein",
    decision: "REROUTE",
    actualCategory: ClinicalCategory.Y4_OPERATIVE,
    reviewerNotes: "تحويل فوري لحشوة عادية بالرابعة في جامعة الفراهيدي يوم الثلاثاء",
    sessionId: "verify-engine-17",
  });
  assert.equal(
    husseinOverride.sameClinic,
    true,
    "Assertion 17a FAILED: حسين علي الزبيدي MUST stay at Al-Farahidi University (sameClinic: true)"
  );
  assert.equal(
    husseinOverride.sameDay,
    true,
    "Assertion 17b FAILED: حسين علي الزبيدي MUST stay on Tuesday (sameDay: true)"
  );
  assert.ok(
    husseinOverride.targetClinicNameAr?.includes("الفراهيدي"),
    `Assertion 17c FAILED: Expected Al-Farahidi, got ${husseinOverride.targetClinicNameAr}`
  );
  assert.equal(
    husseinOverride.targetDayLabelAr,
    "الثلاثاء",
    `Assertion 17d FAILED: Expected الثلاثاء, got ${husseinOverride.targetDayLabelAr}`
  );
  console.log(
    `✔ [17/19] Al-Farahidi Tuesday Y5 -> Y4 Same-Clinic Same-Day Override PASSED (${husseinOverride.targetClinicNameAr}, ${husseinOverride.targetDayLabelAr} ${husseinOverride.targetTimeRange})`
  );

  // 18. "حيدر جاسم الشمري" appointment date is strictly Monday 2026-12-14 (zero 2026-12-09)
  await seedDemoDatabase(prisma);
  const haiderAppt = await prisma.appointment.findUniqueOrThrow({
    where: { id: "appt-demo-primary-endo" },
    include: { patient: true, shift: true },
  });
  const haiderDateStr = haiderAppt.scheduledDate.toISOString().slice(0, 10);
  assert.equal(haiderAppt.patient.fullName, "حيدر جاسم الشمري", "Assertion 18a FAILED");
  assert.notEqual(haiderDateStr, "2026-12-09", "Assertion 18b FAILED: Must NOT be Wednesday 2026-12-09!");
  assert.equal(haiderDateStr, "2026-12-14", `Assertion 18c FAILED: Expected Monday 2026-12-14, got ${haiderDateStr}`);
  assert.equal(haiderAppt.scheduledDate.getUTCDay(), 1, "Assertion 18d FAILED: Must be UTC Monday (1)");
  console.log(`✔ [18/19] حيدر جاسم الشمري Exact Monday Date Verified (${haiderAppt.shift.dayLabelAr} ${haiderDateStr}) PASSED`);

  // 19. Strict Mandatory Age Gate: Y5_PEDO and Y5_PREVENTION reject shift search & booking when explicit patientAge is missing
  const pedoShiftNoAge = await executeAgentTool(
    "get_available_fixed_shifts",
    {
      category: ClinicalCategory.Y5_PEDO,
      patientDistrictAr: "الكرادة",
      patientAge: 8,
      isChild: true,
    },
    {
      sessionId: "verify-engine-19",
      hasExplicitUserAge: false,
      pendingLogs: [],
    }
  );
  assert.equal(pedoShiftNoAge.result.success, false, "Assertion 19a FAILED: Y5_PEDO shift search must reject missing explicit age");
  assert.equal(pedoShiftNoAge.result.error, "MANDATORY_AGE_REQUIRED", "Assertion 19a FAILED");

  const prevBookNoAge = await executeAgentTool(
    "book_screening_or_waitlist",
    {
      patientFullName: "علي كريم حسن",
      patientPhone: "07701234567",
      patientDistrictAr: "زيونة",
      clinicalSummaryAr: "تنظيف خفيف وفلورايد في الوقائية",
      category: ClinicalCategory.Y5_PREVENTION,
      mode: "JOIN_WAITLIST",
    },
    {
      sessionId: "verify-engine-19",
      userMessagesText: "اسمي علي كريم حسن ورقمي 07701234567 أريد تنظيف وقائي في زيونة",
      hasExplicitUserAge: false,
      pendingLogs: [],
    }
  );
  assert.equal(prevBookNoAge.result.success, false, "Assertion 19b FAILED: Y5_PREVENTION booking must reject missing explicit age");
  assert.equal(prevBookNoAge.result.error, "MANDATORY_AGE_REQUIRED", "Assertion 19b FAILED");
  console.log("✔ [19/19] Strict Mandatory Age Gate for Y5_PEDO & Y5_PREVENTION PASSED");

  // Restore clean seeded demo state
  const restored = await seedDemoDatabase(prisma);
  console.log("✔ Clean demo state restored:", restored);
  console.log("=== ALL 19 DETERMINISTIC ENGINE ASSERTIONS PASSED ===");
}

runVerification()
  .then(async () => {
    await prisma.$disconnect();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("Verification FAILED:", err);
    await prisma.$disconnect();
    process.exit(1);
  });
