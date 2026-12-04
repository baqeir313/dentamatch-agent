import "dotenv/config";
import assert from "node:assert/strict";
import { GET as getAdminStats } from "../src/app/api/admin/stats/route";
import { GET as getStudents } from "../src/app/api/students/route";
import { POST as postChat } from "../src/app/api/chat/route";
import { POST as postReset } from "../src/app/api/demo/reset/route";
import { prisma } from "../src/lib/db";

async function runWave3SmokeTests() {
  console.log("=== DentaMatch Wave 3 API & Live Gemini Agent Smoke Tests ===");

  // 1. GET /api/admin/stats
  const statsRes = await getAdminStats();
  assert.equal(statsRes.status, 200, "GET /api/admin/stats must return 200");
  const statsJson = await statsRes.json();
  assert.ok(statsJson.kpis.verifiedStudents >= 10, "Expected >= 10 verified students");
  assert.ok(statsJson.kpis.hitlQueueCount >= 2, "Expected >= 2 HITL queued cases");
  console.log("✔ [1/4] GET /api/admin/stats PASSED:", statsJson.kpis);

  // 2. GET /api/students
  const studentsRes = await getStudents();
  assert.equal(studentsRes.status, 200, "GET /api/students must return 200");
  const studentsJson = await studentsRes.json();
  assert.equal(studentsJson.students.length, 12, "Expected 12 seeded students");
  assert.equal(studentsJson.clinics.length, 3, "Expected 3 Baghdad clinics");
  console.log("✔ [2/4] GET /api/students PASSED (12 students, 3 clinics)");

  // 3. POST /api/chat — Emergency Red-Flag Pre-Gate
  const emergencyReq = new Request("http://localhost:3000/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: "وجهي وخدي مورم كلش لحد عيني وعندي سخونة عالية وما أكدر أبلع زين",
    }),
  });
  const emergencyRes = await postChat(emergencyReq);
  assert.equal(emergencyRes.status, 200, "Emergency chat must return 200");
  const emergencyJson = await emergencyRes.json();
  assert.equal(
    emergencyJson.response.triageStage,
    "EMERGENCY",
    "Emergency message must trigger triageStage=EMERGENCY"
  );
  assert.ok(
    emergencyJson.agentTrace.some((t: { stepType: string }) => t.stepType === "SAFETY_GATE"),
    "Emergency message must persist SAFETY_GATE AgentLog"
  );
  console.log("✔ [3/4] POST /api/chat (Emergency Red-Flag) PASSED:", {
    triageStage: emergencyJson.response.triageStage,
    modelUsed: emergencyJson.modelUsed,
    traceCount: emergencyJson.agentTrace.length,
  });

  // 4. POST /api/chat — Live Gemini Iraqi Arabic Anterior Tooth Pain Inquiry
  const triageReq = new Request("http://localhost:3000/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: "السلام عليكم، عندي سن أمامي علوي يوجعني كلش بالليل وأريد حشوة جذر، عمري 24 من الكرادة",
    }),
  });
  const triageRes = await postChat(triageReq);
  assert.equal(triageRes.status, 200, "Iraqi triage chat must return 200");
  const triageJson = await triageRes.json();
  assert.ok(
    typeof triageJson.response.replyAr === "string" && triageJson.response.replyAr.length > 10,
    "Gemini must reply in Iraqi Arabic"
  );
  assert.ok(
    Array.isArray(triageJson.response.quickChips) && triageJson.response.quickChips.length >= 1,
    "Gemini must generate dynamic quickChips"
  );
  assert.ok(
    triageJson.agentTrace.length >= 1,
    "Gemini turn must persist AgentLog trace"
  );
  console.log("✔ [4/4] POST /api/chat (Live Gemini Iraqi Triage) PASSED:", {
    modelUsed: triageJson.modelUsed,
    triageStage: triageJson.response.triageStage,
    quickChipsCount: triageJson.response.quickChips.length,
    traceSteps: triageJson.agentTrace.map((t: { stepType: string; toolName: string | null }) => `${t.stepType}:${t.toolName}`),
    replyPreview: triageJson.response.replyAr.slice(0, 120),
  });

  // Restore clean seeded demo state via /api/demo/reset
  const resetRes = await postReset();
  assert.equal(resetRes.status, 200, "POST /api/demo/reset must return 200");
  console.log("✔ Clean demo state restored via POST /api/demo/reset");
  console.log("=== ALL WAVE 3 SMOKE TESTS PASSED ===");
}

runWave3SmokeTests()
  .then(async () => {
    await prisma.$disconnect();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("Wave 3 Smoke Test FAILED:", err);
    await prisma.$disconnect();
    process.exit(1);
  });
