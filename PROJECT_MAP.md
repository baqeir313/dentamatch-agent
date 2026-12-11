# PROJECT_MAP.md — DentaMatch Living Architecture Map

> **Project:** DentaMatch — Autonomous Clinical Case-Matching & No-Show Absorption AI Agent for Iraqi Dental Teaching Clinics (AIA IRAQI 2027)  
> **Stack:** Next.js 16.5 App Router (TypeScript strict) • Tailwind CSS 4.3 (RTL) • Prisma 7.10.1 (Neon PostgreSQL + `@prisma/adapter-pg` w/ `keepAlive`) • `@google/genai` 3.7.0 • `lucide-react` • `zod`

---

## 1. Repository Structure

```text
dentamatch-agent/
├── AGENT_RULES.md                        # Governance, field-reality clinical ops, safety & privacy rules
├── PROJECT_MAP.md                        # Living architecture map & implementation status (this file)
├── PROGRESS.md                           # Phase 0 + Waves 1–5 + Field-Reality Upgrade (Stages 0–5) tracker
├── README.md                             # Bilingual project overview & Vercel deployment guide
├── prisma7.config.ts                     # Prisma 7 CLI datasource & migrations config
├── vercel.json                           # Vercel region pinning (["fra1"], aligned with Neon eu-central-1)
├── prisma/
│   ├── schema.prisma                     # Neon PostgreSQL schema (11 Enums, 10 Models)
│   └── seed.ts                           # Fast batch createMany Iraqi dental clinics demo seeder
├── scripts/
│   ├── verify-engine.ts                  # 12-rule deterministic clinical engine test suite
│   ├── verify-wave3.ts                   # Core API route smoke test suite
│   └── verify-live-agent.ts              # 6-assertion live agent, Option #2, image & session isolation suite
└── src/
    ├── lib/
    │   ├── db.ts                         # Prisma 7 singleton (@prisma/adapter-pg + pg.Pool w/ keepAlive)
    │   ├── clinicalLabels.ts             # Client-safe Arabic labels, policies & constants
    │   ├── arabicPlural.ts               # Pure Arabic grammatical pluralization helpers (patients/visitors/students/chairs/sessions)
    │   ├── engine/                       # PURE DETERMINISTIC TYPESCRIPT ENGINE (ZERO LLM CALLS)
    │   │   ├── clinicalRules.ts          # 11 clinics + Ortho exclusion + Prostho 5/6 + Pedo IDs + 48h window
    │   │   ├── safety.ts                 # Deterministic emergency red-flag & NO RX medication guardrails
    │   │   ├── logger.ts                 # Batched AgentLog helper (in-memory pendingLogs + createMany flush)
    │   │   ├── matching.ts               # Baghdad proximity + 08:30 fixed shifts + same-day handoff matcher
    │   │   ├── booking.ts                # Atomic slot locking + Multi-Clinic detection + two-tier waitlist
    │   │   ├── backfill.ts               # Two-Tier Auto-Backfill (PRE_SHIFT_EXTERNAL & INTRA_SHIFT_15MIN_CAMPUS)
    │   │   ├── lifecycle.ts              # Separated IN_TREATMENT / NEXT_SESSION / LAB_REDO / COMPLETE_TREATMENT
    │   │   ├── override.ts               # Indicated -> IN_TREATMENT, Non-Indicated, Same-Day Y5->Y4 Reroute
    │   │   ├── walkin.ts                 # Instant Companion Plus-One & Radiology Walk-in colleague matcher
    │   │   └── shiftPool.ts              # Shift Pooling & Smart Overbooking no-show absorption calculator
    │   └── agent/                        # DIRECT GEMINI FUNCTION-CALLING LAYER (@google/genai 3.7.0)
    │       ├── gemini.ts                 # Low-latency Smart Router (ThinkingLevel.MINIMAL + 5-min 429/503 circuit breaker): gemini-3.5-flash-lite -> gemini-flash-lite-latest -> gemini-3.1-flash-lite -> gemini-3.5/3.6-flash
    │       ├── prompts.ts                # Iraqi Arabic triage prompt + parallel/anti-redundant tool rules + Ticket schema
    │       ├── tools.ts                  # 5 Zod tools + anti-hallucination name guard + stripPhoneNumbers + Option #2 binding
    │       └── orchestrator.ts           # Safety pre-gate + parallel tools + after() batch telemetry + post-booking short-circuit + HITL media persistence
    ├── components/
    │   ├── Navbar.tsx                    # Persistent Swiss Editorial RTL top navigation
    │   ├── BookingTicketCard.tsx         # 100% Free badge + Gate Protocol + Pedo IDs + Gate Arrival & Patient Cancel
    │   ├── HybridPatientChat.tsx         # Text + ar-IQ Voice + working Photo/X-Ray upload + Hard Reset button
    │   └── LiveAgentTrace.tsx            # Dark-ink Agent Brain stream (all 11 AgentStepType badges)
    └── app/
        ├── layout.tsx, globals.css, error.tsx, not-found.tsx
        ├── page.tsx                      # Zero-login Patient Portal
        ├── student/page.tsx              # Demo-Mode Student Dashboard (Screening vs Active Treatment + Walk-in + Privacy)
        ├── admin/page.tsx                # Dean Analytics + Shift Pooling + HITL Reviewer + ID Card Thumbnails
        ├── demo/page.tsx                 # Live 3-Column Mission Control (6 Judge Traps + Pre-Shift & Minute-15 Backfill)
        └── api/                          # 17 force-dynamic Next.js 16 Route Handlers
            ├── health/route.ts           # Lightweight DB SELECT 1 pre-warm & health endpoint (fra1)
            ├── chat/route.ts
            ├── students/route.ts
            ├── students/[id]/verify/route.ts
            ├── students/[id]/privacy/route.ts
            ├── appointments/route.ts
            ├── appointments/[id]/cancel/route.ts
            ├── appointments/[id]/override/route.ts
            ├── appointments/[id]/gate-arrival/route.ts
            ├── appointments/[id]/session/route.ts
            ├── walkin/route.ts
            ├── hitl/route.ts
            ├── admin/stats/route.ts
            ├── agent-logs/route.ts
            └── demo/
                ├── reset/route.ts
                ├── simulate-cancel/route.ts
                └── simulate-minute15/route.ts
```

---

## [CURRENTLY IMPLEMENTED]

- [x] **Phase 0 & Waves 1–5:** Core Next.js 16.5 + Prisma 7.10.1 Neon PostgreSQL + Swiss Editorial RTL MVP
- [x] **Stage 0 (Forensics):** Diagnosed all 7 QA root causes (`400 API_KEY_INVALID` on 50-char `.env` key, photo-only disabled send button, hardcoded `candidates[0]`, session/complaint concatenation, corrupted name regex, premature `Indicated` quota increment, uncompressed ID upload / hidden thumbnail)
- [x] **Stage 1 (Schema & Fast Batch Seed):** Upgraded Neon PostgreSQL to 11 Enums / 10 Models, 08:30 fixed shifts, Same-Day `Y5 → Y4` 10:30 shifts, Two-Tier `EXTERNAL` + `ON_CAMPUS_STANDBY` waitlist, fast `createMany` seed, PG pool `keepAlive`
- [x] **Stage 2 (Deterministic Engine):** 12/12 assertions passed (`verify-engine.ts`) — Prostho 5/6 buffers, Pedo ID gate, separated `IN_TREATMENT`/`LAB_REDO`/`COMPLETE_TREATMENT`, Minute-15 Campus Backfill, Same-Day `Y5 → Y4` Handoff, Instant Walk-in, Multi-Clinic detection, Shift Pooling
- [x] **Stage 3 (Agent, Vision, Privacy & 16 APIs):** Fixed photo-only/multimodal chat, Option #2 exact shift binding, real full-name validator, phone stripping from `clinicalSummaryAr`, `resetSession` isolation, `LLM_ERROR` telemetry, plus 5 new API routes
- [x] **Stage 4 (Functional UI Wiring):** Updated `BookingTicketCard` (Gate Arrival + Patient Cancel + Free/Gate/Pedo banners), `HybridPatientChat` (working Photo/X-Ray + Hard Reset), `/student` (`Demo Mode` badge, privacy toggle, Walk-in modal, Screening vs Active Treatment tabs, `Lab Redo`, `AI-First → Human` Call/WhatsApp), `/admin` (`HITL`, Shift Pooling table, ID card thumbnails), `/demo` (Pre-Shift + Minute-15 Campus Backfill buttons)
- [x] **Stage 5 (Verification Gate):** `tsc --noEmit` (0 errors), `npm run build` (0 errors, 0 warnings), `verify-engine.ts` (12/12 PASS), `verify-live-agent.ts` (**6/6 PASS on 100% live `gemini-3.5-flash-lite` — ZERO fallback, 28.7s full suite**), live browser E2E across all 4 routes (0 console/page/hydration/HTTP errors)
- [x] **Low-Latency Optimization:** Cut single LLM call `59,548 ms -> 790–1,216 ms` (`ThinkingLevel.MINIMAL` + 5-min circuit breaker), batched `after()` telemetry, parallel `Promise.all` tools, lean Prisma `select`, `fra1` region pinning (`vercel.json`), `/api/health` pre-warm (`84 ms` warm DB ping), and progressive Arabic chat loading UX (avg live `/api/chat` turn: **`3,525 ms`**)
- [x] **Pre-UI-Overhaul Precision Bugfix Pass (11 + 6 Fixes):** 3-layer `parseAgentJson()` repair, exact shift-time truthfulness, Posterior Regular Filling (`Y4_OPERATIVE`) vs Posterior Endo (`NON_INDICATED`), Iraqi prefix validation (`077/078/079/075`), same-session verified phone/name reuse, strict mandatory age gate for `Y5_PEDO`/`Y5_PREVENTION`, idempotent `LAB_REDO` (+7d exact), truthful cancel backfill + Oral Medicine waitlist, Al-Farahidi Tuesday `Y5->Y4` same-clinic/same-day override + green/amber banner, clinic-scoped campus standby pooling (3/2/1), calendar-accurate seed dates (`حيدر` = Monday `2026-12-14`), RTL `dir="ltr"` time ranges, active-first student appointment sorting, pure JSX `**Bold**` chat rendering, `[...]` placeholder chip fill-not-send, accurate Trap #2 & Arabic pluralization (`verify-engine.ts` **19/19 PASS**, `verify-live-agent.ts` **6/6 PASS**)
