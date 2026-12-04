import "dotenv/config";
import assert from "node:assert/strict";
import { prisma } from "../src/lib/db";
import { ClinicalCategory, ToothRegion, AgentStepType } from "../src/generated/prisma/client";
import { evaluateClinicalRouting } from "../src/lib/engine/clinicalRules";
import { checkEmergencyRedFlags } from "../src/lib/engine/safety";
import { findMatchingStudents } from "../src/lib/engine/matching";
import { triggerAutoBackfill } from "../src/lib/engine/backfill";
import { seedDemoDatabase } from "../prisma/seed";

async function runVerification() {
  console.log("=== DentaMatch Wave 2 Deterministic Clinical Engine Verification ===");

  // Ensure clean seeded state first
  await seedDemoDatabase(prisma);

  // 1. Emergency Red-Flag Abort
  const emergency = checkEmergencyRedFlags(
    "وجهي وخدي مورم كلش لحد عيني وعندي سخونة عالية وما أكدر أبلع زين"
  );
  assert.equal(emergency.isEmergency, true, "Assertion 1 FAILED: Emergency red flag must trigger");
  assert.ok(emergency.matchedFlags.length >= 2, "Assertion 1 FAILED: Expected multiple red flags matched");
  console.log("✔ [1/7] Emergency Red-Flag Abort PASSED:", emergency.matchedFlags);

  // 2. Ortho Exclusion
  const ortho = evaluateClinicalRouting({
    category: ClinicalCategory.Y5_ORTHO_EXCLUDED,
    age: 20,
  });
  assert.equal(ortho.allowed, false, "Assertion 2 FAILED: Orthodontics must be excluded");
  assert.equal(ortho.isLikelyNonIndicated, true, "Assertion 2 FAILED: Ortho must be non-indicated");
  console.log("✔ [2/7] Ortho Exclusion PASSED");

  // 3. Posterior Root Canal -> isLikelyNonIndicated = true
  const posteriorEndo = evaluateClinicalRouting({
    category: ClinicalCategory.Y5_OPERATIVE_ENDO,
    toothRegion: ToothRegion.POSTERIOR,
    wantsRootCanal: true,
    age: 28,
  });
  assert.equal(posteriorEndo.allowed, false, "Assertion 3 FAILED: Posterior endo must warn & block");
  assert.equal(
    posteriorEndo.isLikelyNonIndicated,
    true,
    "Assertion 3 FAILED: Posterior root canal must set isLikelyNonIndicated=true"
  );
  console.log("✔ [3/7] Posterior Root Canal Non-Indicated Warning PASSED");

  // 4. Pediatric Extraction -> Y5_PREVENTION (NEVER Y5_PEDO)
  const pedoExt = evaluateClinicalRouting({
    category: ClinicalCategory.Y5_PEDO,
    age: 8,
    isChild: true,
    wantsChildExtraction: true,
  });
  assert.equal(
    pedoExt.resolvedCategory,
    ClinicalCategory.Y5_PREVENTION,
    "Assertion 4 FAILED: Pediatric extraction MUST route to Y5_PREVENTION"
  );
  assert.equal(pedoExt.allowed, true, "Assertion 4 FAILED: Pediatric extraction must be allowed");
  console.log("✔ [4/7] Pediatric Extraction -> Y5_PREVENTION PASSED");

  // 5. Prevention Age < 25 Check
  const prevTooOld = evaluateClinicalRouting({
    category: ClinicalCategory.Y5_PREVENTION,
    age: 29,
    isChild: false,
    clinicPreventionMaxAge: 25,
  });
  assert.equal(prevTooOld.allowed, false, "Assertion 5 FAILED: Adult age >= 25 must be blocked for Y5_PREVENTION");

  const prevValid = evaluateClinicalRouting({
    category: ClinicalCategory.Y5_PREVENTION,
    age: 21,
    isChild: false,
    clinicPreventionMaxAge: 25,
  });
  assert.equal(prevValid.allowed, true, "Assertion 5 FAILED: Adult age < 25 must be allowed for Y5_PREVENTION");
  console.log("✔ [5/7] Prevention Age < 25 Enforcement PASSED");

  // 6. findMatchingStudents Fixed-Shift Scoring
  const matches = await findMatchingStudents({
    category: ClinicalCategory.Y5_OPERATIVE_ENDO,
    patientDistrictAr: "الكرادة",
    patientAge: 24,
    limit: 3,
  });
  assert.ok(matches.length > 0, "Assertion 6 FAILED: Expected at least 1 verified Y5_OPERATIVE_ENDO match");
  assert.ok(matches[0].totalScore > 50, "Assertion 6 FAILED: Score must be meaningfully calculated");
  assert.ok(matches[0].dayLabelAr.length > 0 && matches[0].startTime.includes(":"), "Assertion 6 FAILED: Fixed shift metadata required");
  console.log(
    `✔ [6/7] findMatchingStudents Fixed-Shift Scoring PASSED (Top: ${matches[0].studentName}, ${matches[0].totalScore}/100, ${matches[0].dayLabelAr} ${matches[0].startTime}-${matches[0].endTime})`
  );

  // 7. triggerAutoBackfill Reliability Penalty + #1 Waitlist Promotion + AgentLog Creation
  const backfill = await triggerAutoBackfill({
    appointmentId: "appt-demo-primary-endo",
    cancelledBy: "PATIENT",
    reason: "اعتذار اختبار تلقائي Wave 2",
    sessionId: "verify-engine",
  });
  assert.equal(backfill.promoted, true, "Assertion 7 FAILED: Auto-backfill must promote #1 waitlist entry");
  assert.equal(backfill.reliabilityDelta, -15, "Assertion 7 FAILED: Patient cancel must deduct -15 reliability");
  assert.equal(backfill.previousPatientNewReliability, 70, "Assertion 7 FAILED: 85 - 15 should equal 70");
  assert.equal(
    backfill.promotedAppointment?.patientName,
    "سعاد عبد الله العراقي",
    "Assertion 7 FAILED: Highest priority waitlist patient (#1) must be promoted"
  );

  const backfillLog = await prisma.agentLog.findFirst({
    where: { sessionId: "verify-engine", stepType: AgentStepType.AUTO_BACKFILL },
  });
  assert.ok(backfillLog, "Assertion 7 FAILED: AUTO_BACKFILL AgentLog must be created");
  console.log(
    `✔ [7/7] triggerAutoBackfill PASSED (Promoted: ${backfill.promotedAppointment?.patientName} in ${backfill.latencyMs}ms, Reliability: 85 -> ${backfill.previousPatientNewReliability})`
  );

  // Restore clean seeded demo state
  const restored = await seedDemoDatabase(prisma);
  console.log("✔ Clean demo state restored:", restored);
  console.log("=== ALL 7 DETERMINISTIC ENGINE ASSERTIONS PASSED ===");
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
