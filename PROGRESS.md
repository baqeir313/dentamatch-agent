# PROGRESS.md — DentaMatch Delivery & Stabilization Tracker (AIA IRAQI 2027)

> **Rule:** Mark a stage `[x]` ONLY after all deliverables pass verification cleanly (with zero fake passes).

---

## Initial MVP Build (Phase 0 + Waves 1–5)
- [x] Phase 0 — Next.js 16.5 / React 19.3 / TypeScript 5.9 / Tailwind CSS 4.3 / Prisma 7.10.1 foundation & blueprint files
- [x] Wave 1 — Neon PostgreSQL migration & Iraqi Baghdad teaching clinics seed
- [x] Wave 2 — Core 7-rule deterministic clinical engine (`src/lib/engine/*`)
- [x] Wave 3 — Direct `@google/genai` agent layer & initial 11 API routes
- [x] Wave 4 — Swiss Editorial Arabic RTL portals (`/`, `/student`, `/admin`)
- [x] Wave 5 — Live Split-Screen Mission Control (`/demo`), error boundaries, and bilingual `README.md`

---

## Audit, Stabilization & Field-Reality Upgrade (Stages 0–5)
- [x] **Stage 0 — Codebase Forensics:** Pinpointed exact root causes for Gemini fallback (`400 API_KEY_INVALID` on 50-char `.env` key + silent catch), photo-only send block, Option #2 -> #1 bug, session bleed & `rawComplaint` phone/chat pollution, bad patient name extraction, premature `Indicated` quota increment, and ID card upload/thumbnail pipeline
- [x] **Stage 1 — Neon Schema & Field-Reality Seed:** Added `IN_TREATMENT`, `WaitlistTier` (`EXTERNAL` / `ON_CAMPUS_STANDBY`), `BackfillTier`, `MINUTE_15_ALARM`/`GATE_ARRIVAL`/`WALKIN_REFERRAL`/`LLM_ERROR`, Baghdad 100% Free & Gate Security Protocol, 08:30 fixed shifts, Same-Day `Y5 → Y4` 10:30 shifts, Human Escalation demo appointment, fast batch `createMany` seed, and PG pool `keepAlive`
- [x] **Stage 2 — Deterministic No-Show Absorption Engine:** Implemented Prostho 5/6 expectation buffers, Pedo mandatory ID gate, separated `IN_TREATMENT`/`LAB_REDO`/`COMPLETE_TREATMENT` lifecycle, Two-Tier Auto-Backfill + Minute-15 Campus Alarm, Same-Day `Y5 → Y4` Handoff, Instant Walk-in Matcher, Multi-Clinic detection, Shift Pooling metrics — **12/12 assertions passed (`scripts/verify-engine.ts`)**
- [x] **Stage 3 — Agent, Vision, Sessions, Privacy & 16 API Routes:** Fixed `gemini.ts` Smart Router, explicit `LLM_ERROR` logging, pre-booking completeness gate, `validateRealFullName`, `stripPhoneNumbers`, exact Option #2 shift binding, `resetSession` isolation, image-only + multimodal chat, and new routes (`gate-arrival`, `session`, `privacy`, `walkin`, `simulate-minute15`)
- [x] **Stage 4 — Functional UI Wiring:** Wired Gate Arrival & Patient Cancel on tickets, working Photo/X-Ray + Hard Reset in chat, Demo Mode badge + Privacy Toggle + Walk-in modal + Screening/Active Treatment tabs + `Lab Redo` + `AI-First → Human` Call/WhatsApp on `/student`, `HITL` + Shift Pooling + ID card thumbnails on `/admin`, and Pre-Shift + Minute-15 On-Campus Backfill on `/demo`
- [x] **Stage 5 — Strict Verification Gate:** `npx tsc --noEmit` (0 errors), `npm run build` (0 errors), `verify-engine.ts` (**12/12 PASS**), `verify-live-agent.ts` (**6/6 PASS on 100% live Gemini — ZERO fallback**), live browser E2E across `/`, `/student`, `/admin`, `/demo` (**0 console/page/hydration/HTTP errors**, DB restored clean).

---

## Low-Latency Optimization & Resilience Hardening
- [x] **End-to-End Latency Optimization (Measured Before -> After):**
  - **Gemini Smart Router (`src/lib/agent/gemini.ts`):** Added per-model `ThinkingConfig` (`ThinkingLevel.MINIMAL` on Gemini 3.x / `gemini-flash-lite-latest`, `LOW` on aliases with `400` auto-retry), `maxOutputTokens: 900`, `temperature: 0.2`, 5-minute in-memory `429`/`503` circuit breaker (`Map<string, number>`), and fastest verified model ordering (`gemini-3.5-flash-lite` → `gemini-flash-lite-latest` → `gemini-3.1-flash-lite` → `gemini-3.5-flash` → `gemini-3.6-flash` → `gemini-3-flash-preview`). Cut single LLM call latency from **`59,548 ms` → `790–1,216 ms` (~49x–75x faster)**.
  - **Non-Blocking Batched Telemetry, Parallel Tools & Lean DB I/O (`src/lib/engine/logger.ts`, `matching.ts`, `booking.ts`, `src/lib/agent/tools.ts`, `orchestrator.ts`):** Replaced serial hot-path `AgentLog` writes and trailing `findMany` with in-memory `pendingLogs[]` flushed in ONE batched `prisma.agentLog.createMany()` inside Next.js 16 `after()`; executed multi-tool turns concurrently via `Promise.all`; trimmed Gemini prompt history to last 8 turns + compact state; eliminated redundant `classify_and_check_safety` calls; added zero-latency post-booking short-circuit; switched Prisma queries to lean `select` (excluding `imageBase64`/`xrayBase64`/`idCardImageUrl`); hardened deterministic anti-hallucination full-name guard and automatic HITL persistence for uploaded clinical images.
  - **Region Alignment, Pre-Warm & Chat UX (`vercel.json`, `src/app/api/health/route.ts`, `src/components/HybridPatientChat.tsx`):** Pinned Vercel functions to `fra1` (matching Neon `eu-central-1`), added `GET /api/health` (`SELECT 1`, drops DB latency `720–1,238 ms` cold → `84–111 ms` warm), wired silent mount pre-warm, ref-locked optimistic 0ms user bubbles, and progressive Arabic clinical status cycling.
  - **Zero-Regression Gate:** `npx tsc --noEmit` (0 errors), `npm run build` (0 errors, 0 warnings), `verify-engine.ts` (**12/12 PASS**), `verify-live-agent.ts` (**6/6 PASS on 100% live `gemini-3.5-flash-lite`, total suite `28.7s`**). Measured live `/api/chat`: Emergency pre-gate **`790 ms`**, Iraqi intake **`2,800 ms`**, parallel shift search **`3,378 ms`**, multimodal PNG + HITL **`4,396 ms`** (avg **`3,525 ms`** vs **`59,548 ms+`** baseline).

---

## Pre-UI-Overhaul Precision Bugfix & Clinical Accuracy Pass (11 Fixes)
- [x] **All 11 QA & Medical Accuracy Fixes Verified:**
  1. 3-layer `parseAgentJson()` repair & anti-leak sanitizer (`src/lib/agent/orchestrator.ts`) with guaranteed non-empty `NON_INDICATED` chips.
  2. Exact shift time truthfulness across `prompts.ts`, `orchestrator.ts`, `tools.ts`, `clinicalRules.ts`, and `HybridPatientChat.tsx` (zero hardcoded `08:30` mismatches).
  3. Posterior Regular Filling (`Y4_OPERATIVE` ALLOWED + Screening/X-ray note) separated cleanly from Posterior Root Canal (`NON_INDICATED`).
  4. Accurate Iraqi mobile validation (`077`/`078`/`079`/`075`, 11 digits) and clean pediatric wording (`لعيادة طب أسنان الأطفال:`).
  5. Idempotent `LAB_REDO` +7 days exact UTC date math (`addExactDaysUtc` + server `expectedScheduledDate` guard + client `sessionActionLockRef` — eliminates `+14d` jump).
  6. Truthful patient-side cancel feedback (`BookingTicketCard.tsx`), explicit `promoted`/`promotedPatientName`/`messageAr` response on `/api/appointments/[id]/cancel`, and seeded `Y5_ORAL_MEDICINE` waitlist entries for live Auto-Backfill promotion.
  7. Clinic-scoped `ON_CAMPUS_STANDBY` filtering in `shiftPool.ts` (Baghdad=3, Mustansiriyah=2, Al-Farahidi=1).
  8. Calendar-accurate seeded appointment dates dynamically bound to each shift's `dayOfWeek`.
  9. Pure JSX inline Markdown `**Bold**` renderer in `HybridPatientChat.tsx` (zero `dangerouslySetInnerHTML`, zero raw asterisks).
  10. Placeholder `[...]` Quick-Chip detection filling & focusing the chat input instead of auto-submitting.
  11. Medically accurate Mission Control Trap #2 (`2) حشوة جذر لسن خلفي (Non-Indicated)`) + proper Arabic pluralization helper (`src/lib/arabicPlural.ts`) across `/student`, `/admin`, `/demo`, and `BookingTicketCard.tsx`.
- [x] **Verification Gate:** `prisma generate` + `prisma db push` + `db:seed` (exit 0), `tsc --noEmit` (0 errors), `npm run build` (0 errors, 0 warnings), `verify-engine.ts` (**16/16 PASS**), `verify-live-agent.ts` (**6/6 PASS** on live `gemini-3.5-flash-lite`), live posterior filling (`3,040 ms`, `SHIFT_SELECTION`, `10:30` exact) & posterior endo trap (`1,687 ms`, `NON_INDICATED`, 3 chips, zero JSON leak), demo DB restored cleanly.

---

## Final 6 Surgical Fixes (Pre-UI-Overhaul)
- [x] **All 6 Fixes Verified:**
  1. **Same-Session Verified Phone/Name Reuse (`orchestrator.ts`, `tools.ts`, `prompts.ts`):** Persists & hydrates `patientPhone`, `patientFullName`, `patientAge`, `patientDistrictAr` across session turns; rebooking after cancellation cleanly reuses the verified session phone & binds the newly requested shift without format errors (verified live: Tuesday book -> cancel -> Wednesday rebook in `2,904 ms` without repeating phone).
  2. **True Same-Clinic & Same-Day `Y5 -> Y4` Override (`prisma/seed.ts`, `override.ts`, `student/page.tsx`):** Added verified Year 4 Al-Farahidi student (`ياسر كريم العاني`, Tuesday `10:30–13:00` covering `Y4_OPERATIVE`/`Y4_SCALING`/`Y4_EXTRACTION`), strict 3-tier clinic/day cascade returning `{ sameClinic, sameDay, targetClinicNameAr, targetDayLabelAr, targetTimeRange }`, and conditional green/amber feedback banners in `/student`.
  3. **RTL Shift Time Direction (`BookingTicketCard.tsx`, `/student`, `/demo`):** Wrapped all shift time ranges (`08:30–11:00`, `10:30–13:00`) and ISO dates in `<span dir="ltr" className="inline-block tabular-nums">` so times never flip in Arabic RTL.
  4. **Student Dashboard Active-First Sorting (`student/page.tsx`):** Sorted `IN_TREATMENT`/`CONFIRMED`/`SCHEDULED` above `COMPLETED` and pushed inactive (`CANCELLED_*`, `NO_SHOW`, `REROUTED`) to the bottom with muted styling (`opacity-65 bg-slate-50`).
  5. **Calendar-Accurate `حيدر جاسم الشمري` Date (`prisma/seed.ts`, `/demo`):** Verified Monday `2026-12-14` strictly (zero `2026-12-09`) with explicit UTC date rendering on `/demo`.
  6. **Strict Mandatory Age Gate for `Y5_PEDO` & `Y5_PREVENTION` (`tools.ts`, `orchestrator.ts`, `prompts.ts`):** Hard-rejects shift search & booking with `MANDATORY_AGE_REQUIRED` whenever explicit user numeric age is missing.
- [x] **Verification Gate:** `prisma db push && npm run db:seed` (exit 0), `tsc --noEmit` (0 errors), `npm run build` (0 errors, 0 warnings), `verify-engine.ts` (**19/19 PASS**), `verify-live-agent.ts` (**6/6 PASS** on live Gemini, ZERO fallback), live same-session rebook test (**PASS**, `2,904 ms`), clean demo state restored via `/api/demo/reset`.
