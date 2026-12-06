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
- [x] **Stage 5 — Strict Verification Gate:** `npx tsc --noEmit` (0 errors), `npm run build` (0 errors), `verify-engine.ts` (**12/12 PASS**), `verify-live-agent.ts` (**6/6 PASS on 100% live Gemini `gemini-flash-latest` / `gemini-3.7-flash` — ZERO fallback**), live browser E2E across `/`, `/student`, `/admin`, `/demo` (**0 console/page/hydration/HTTP errors**, DB restored clean).
