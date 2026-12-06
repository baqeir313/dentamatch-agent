# AGENT_RULES.md — DentaMatch Architectural & Governance Contract

> **Project:** DentaMatch — Autonomous Clinical Case-Matching & No-Show Absorption AI Agent for Iraqi Dental Teaching Clinics  
> **Competition:** AIA IRAQI 2027 (Agentic AI Track)  
> **Status:** Production Field-Reality Verified (Stages 0–5)

---

## 1. Architecture: Single-Repo TypeScript Monolith (Strictly Enforced)

- Next.js 16.5 App Router + React 19.3 + TypeScript 5.9 (`strict: true`) + Tailwind CSS 4.3 (RTL) + Prisma 7.10.1 (`@prisma/adapter-pg` + `pg.Pool` w/ `keepAlive` on Neon PostgreSQL) + `@google/genai` 3.7.0.
- **No LangChain / LangGraph** and no external microservices.
- All API routes MUST export `export const dynamic = "force-dynamic";`, validate inputs with `zod`, and `await context.params` for dynamic route handlers.
- Never print or overwrite secrets in `.env`. Never implement real payment gateways (refundable 3–5k IQD deposit is Phase-2 roadmap only).

---

## 2. Separation of Concerns: LLM vs. Deterministic Engine (NON-NEGOTIABLE)

| Layer | Location | Allowed Responsibilities | Strictly Forbidden |
| :--- | :--- | :--- | :--- |
| **AI / Agent Layer** | `src/lib/agent/` | Iraqi Arabic NLU, guided multi-turn intake, multimodal tooth/X-ray non-diagnostic observation (`gemini-2.5-pro` w/ `2.5-flash` fallback), tool selection, dynamic Quick-Chips | Computing match scores, mutating DB directly, slot locking, waitlist tiering, diagnosis, medication prescription |
| **Deterministic Engine** | `src/lib/engine/` | 100% pure TypeScript for 11 clinics + Ortho exclusion, Prostho 5/6 buffers, Pedo ID gate, separated `IN_TREATMENT`/`LAB_REDO`/`COMPLETE_TREATMENT` lifecycle, Two-Tier Auto-Backfill (`PRE_SHIFT_EXTERNAL` & `INTRA_SHIFT_15MIN_CAMPUS`), Same-Day `Y5 → Y4` Handoff, Instant Walk-in Matching, Shift Pooling metrics | Calling Gemini or any external LLM |

- Every autonomous step (`REASONING`, `SAFETY_GATE`, `TOOL_CALL`, `TOOL_RESULT`, `AUTO_BACKFILL`, `MINUTE_15_ALARM`, `CLINICAL_OVERRIDE`, `HITL_REVIEW`, `GATE_ARRIVAL`, `WALKIN_REFERRAL`, `LLM_ERROR`) MUST be persisted in `AgentLog`. LLM API errors MUST be logged as `LLM_ERROR` and never silently swallowed.

---

## 3. Iraqi Field-Reality Clinical & Operations Protocols

1. **11 Active Clinics + Ortho Exclusion:** Year 4 (`Y4_EXTRACTION`, `Y4_OPERATIVE`, `Y4_SCALING`, `Y4_PROSTHO_PARTIAL`) + Year 5 (`Y5_EXTRACTION`, `Y5_OPERATIVE_ENDO` anterior-only, `Y5_PERIO_DEEP`, `Y5_ORAL_MEDICINE` 1.5x HITL priority, `Y5_PROSTHO_COMPLETE`, `Y5_PEDO` pulpotomy/fillings only, `Y5_PREVENTION` pediatric extractions + adult age < clinic limit) + `Y5_ORTHO_EXCLUDED`.
2. **Fixed 08:30 AM Academic Shifts & 30-Min Cutoff:** Primary morning shifts start at `08:30` across Sunday–Thursday; supervisors close intake 30 minutes after shift start.
3. **Two-Tier No-Show Absorption:**
   - `PRE_SHIFT_EXTERNAL` (night before / >= 2h prior): promotes ranked `#1` `EXTERNAL` waitlist patient.
   - `INTRA_SHIFT_15MIN_CAMPUS` (Minute-15 Alarm): halts external callers (Baghdad traffic) and exclusively promotes `ON_CAMPUS_STANDBY` (other-college students inside the campus complex & 10-min perimeter residents; university employees strictly excluded).
4. **Separated Multi-Session Lifecycle:** `Indicated` transitions screening to `IN_TREATMENT` WITHOUT incrementing `StudentRequirement.completedCount`. `LAB_REDO` shifts +7 days without advancing `sessionNumber`. ONLY `COMPLETE_TREATMENT` increments `completedCount + 1`.
5. **Same-Day Cross-Stage Handoff (`Y5 → Y4`):** Downgraded Year 5 cases match a same-college, same-day Year 4 shift (`10:30–13:00`) first so patients wait 30–60 minutes instead of a week.
6. **Baghdad 100% Free & Gate Security Protocol:** Explicitly reassure patients that treatment is 100% free; patients wait at the inspection gate and click "وصلت للبوابة" so the student comes down to sign the security logbook.
7. **Pedo Legal Gate & Adult Privacy:** Pediatric cases require child ID + guardian ID + guardian attendance for written consent; adult patients need no gate IDs. Phone numbers live strictly in `Patient.phone` (stripped from `clinicalSummaryAr`/`rawComplaint`), and student phones remain hidden unless `showPhoneToConfirmedPatients === true`.

---

## 4. Medical Safety Guardrail (CRITICAL)

- Zero diagnosis, zero prescriptions, persistent Arabic non-diagnosis disclaimer, and deterministic Emergency Red-Flag pre-gate (`SAFETY_GATE`) aborting booking before Gemini for severe swelling, high fever, uncontrolled bleeding, breathing/swallowing difficulty, or jaw trauma (`122`).
