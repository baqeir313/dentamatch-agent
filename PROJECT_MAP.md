# PROJECT_MAP.md — DentaMatch Living Architecture Map

> **Project:** DentaMatch — Autonomous Clinical Case-Matching & Workflow AI Agent for Iraqi Dental Teaching Clinics (AIA IRAQI 2027)  
> **Stack:** Next.js 16.5 App Router (TypeScript strict) • Tailwind CSS 4.3 (RTL) • Prisma 7.10.1 (Neon PostgreSQL + `@prisma/adapter-pg`) • `@google/genai` 3.7.0 • `lucide-react` • `zod`

---

## 1. Repository Structure

```text
dentamatch-agent/
├── AGENT_RULES.md                        # Governance, 11 clinical rules + Ortho exclusion, safety & UI rules
├── PROJECT_MAP.md                        # Living architecture map & implementation status (this file)
├── PROGRESS.md                           # Wave 0–5 milestone tracker
├── .env.example                          # PostgreSQL DATABASE_URL + GEMINI_API_KEY template
├── prisma7.config.ts                     # Prisma 7 CLI datasource & migrations config
├── prisma/
│   ├── schema.prisma                     # Neon PostgreSQL schema (9 Enums, 10 Models)
│   └── seed.ts                           # Idempotent Baghdad dental clinics demo seeder
├── scripts/
│   └── verify-engine.ts                  # Automated 7-rule deterministic clinical engine test suite
└── src/
    ├── lib/
    │   ├── db.ts                         # Prisma 7 singleton (@prisma/adapter-pg + pg.Pool)
    │   ├── engine/                       # PURE DETERMINISTIC TYPESCRIPT ENGINE (ZERO LLM CALLS)
    │   │   ├── clinicalRules.ts          # 11 Iraqi dental clinics + Ortho exclusion + routing rules
    │   │   ├── safety.ts                 # Deterministic emergency red-flag & medication/diagnosis guards
    │   │   ├── logger.ts                 # Structured AgentLog persistence helper
    │   │   ├── matching.ts               # Baghdad proximity matrix + fixed-shift scoring engine
    │   │   ├── booking.ts                # Atomic screening booking & reliability-ranked waitlist
    │   │   ├── backfill.ts               # Atomic cancellation penalty & automatic waitlist promotion
    │   │   └── override.ts               # Two-stage Screening -> Indicated / Non-Indicated / Reroute
    │   └── agent/                        # DIRECT GEMINI FUNCTION-CALLING LAYER (@google/genai)
    │       ├── gemini.ts                 # Smart Model Router (2.5-flash + 2.5-pro w/ fallback)
    │       ├── prompts.ts                # Iraqi Arabic intake prompt + strict JSON + Quick-Chips spec
    │       ├── tools.ts                  # 5 Zod-validated Gemini tool declarations & dispatchers
    │       └── orchestrator.ts           # Deterministic safety pre-gate + multi-turn tool loop
    ├── components/
    │   ├── Navbar.tsx                    # Persistent Swiss Editorial RTL top navigation
    │   ├── BookingTicketCard.tsx         # Sharp clinical appointment / waitlist confirmation card
    │   ├── HybridPatientChat.tsx         # Text + ar-IQ Voice + compressed Photo/X-Ray + Quick-Chips
    │   └── LiveAgentTrace.tsx            # Dark-ink real-time Agent Brain telemetry stream
    └── app/
        ├── layout.tsx                    # Root RTL Arabic layout (IBM Plex Sans Arabic & Cairo)
        ├── globals.css                   # Tailwind CSS v4 Swiss Editorial clinical tokens
        ├── error.tsx                     # Arabic RTL runtime error boundary
        ├── not-found.tsx                 # Arabic RTL 404 page
        ├── page.tsx                      # Zero-login Patient Triage Portal
        ├── student/page.tsx              # Dental Student Dashboard (Quotas, Shifts, Overrides, Cancel)
        ├── admin/page.tsx                # Dean Analytics + HITL Dental Reviewer + ID Verification
        ├── demo/page.tsx                 # Live 3-Column Split-Screen Mission Control
        └── api/
            ├── chat/route.ts             # POST — Hybrid patient triage agent
            ├── students/route.ts         # GET/POST — Student roster & registration
            ├── students/[id]/verify/route.ts      # PATCH — Verify/reject student university ID
            ├── appointments/route.ts              # GET — Scheduled appointments + ranked waitlist
            ├── appointments/[id]/cancel/route.ts  # POST — Cancel + atomic auto-backfill
            ├── appointments/[id]/override/route.ts # POST — Indicated / Non-Indicated / Reroute
            ├── hitl/route.ts             # GET/POST — HITL Dental Graduate Reviewer queue
            ├── admin/stats/route.ts      # GET — Live KPIs & category distribution
            ├── agent-logs/route.ts       # GET — Latest 50 AgentLog telemetry records
            └── demo/
                ├── reset/route.ts        # POST — Deterministic Neon DB demo reset
                └── simulate-cancel/route.ts # POST — One-click cancellation auto-backfill trigger
```

---

## 2. Database Models (`prisma/schema.prisma` — Neon PostgreSQL)

1. **`Clinic`** — 3 Baghdad teaching clinics with `preventionMaxAge` policy.
2. **`DentalStudent`** — Year 4 / Year 5 students with university ID verification status (`PENDING`/`VERIFIED`/`REJECTED`).
3. **`StudentShift`** — Fixed non-negotiable academic clinic shifts per category, weekday, and capacity.
4. **`StudentRequirement`** — Per-category graduation quota progress (`completedCount / requiredCount`).
5. **`Patient`** — Iraqi patient demographics, chronic conditions, and `reliabilityScore` (`10..100`).
6. **`TriageCase`** — Raw complaint, suspected category, `toothRegion`, photo/X-ray base64, `aiVisionSummary`, `eligibility`, `needsHitlReview`, and multi-session commitment.
7. **`Appointment`** — Two-stage `SCREENING` / `TREATMENT_SESSION` slot tied to fixed shift.
8. **`WaitlistEntry`** — Ranked standby queue (`priorityScore`) with promoted appointment linkage.
9. **`AgentLog`** — Immutable audit trail of all 7 `AgentStepType` events + `latencyMs`.
10. **`ChatSession`** — Persistent multi-turn conversation & collected triage state.

---

## [CURRENTLY IMPLEMENTED]

### Phase 0 — Foundation & Blueprint
- [x] Next.js 16.5 App Router + TypeScript (`strict: true`) + Tailwind CSS 4.3 + ESLint scaffold
- [x] Core dependencies installed (`prisma`, `@prisma/client`, `@google/genai`, `lucide-react`, `zod`, `dotenv`)
- [x] Living Blueprint anchor files (`AGENT_RULES.md`, `PROJECT_MAP.md`, `PROGRESS.md`)

### Wave 1 — Neon PostgreSQL, Clinical Schema & Iraqi Seed Data
- [x] PostgreSQL driver & adapter installed (`pg`, `@types/pg`, `@prisma/adapter-pg`, `tsx`)
- [x] `prisma/schema.prisma` (9 Enums, 10 Models) pushed to Neon PostgreSQL
- [x] `src/lib/db.ts` (Prisma 7.10.1 singleton with `@prisma/adapter-pg`)
- [x] `prisma/seed.ts` (3 Baghdad clinics, 12 students, 6 patients, 3 appointments, 3 waitlist entries, 2 HITL cases, 4 logs)
- [x] `package.json` scripts (`db:push`, `db:seed`, `postinstall`, `build`) & `.env.example`

### Wave 2 — Deterministic Clinical Engine (`src/lib/engine/*`)
- [x] `src/lib/engine/clinicalRules.ts`
- [x] `src/lib/engine/safety.ts`
- [x] `src/lib/engine/logger.ts`
- [x] `src/lib/engine/matching.ts`
- [x] `src/lib/engine/booking.ts`
- [x] `src/lib/engine/backfill.ts`
- [x] `src/lib/engine/override.ts`
- [x] `scripts/verify-engine.ts` (all 7 assertions passed)

### Wave 3 — Hybrid Gemini Agent & Next.js 16 API Routes
- [x] `src/lib/agent/gemini.ts`, `prompts.ts`, `tools.ts`, `orchestrator.ts`
- [x] All 11 API route handlers under `src/app/api/` (all `force-dynamic`, `await context.params`, Zod validated)
- [x] `scripts/verify-wave3.ts` (all 4 API & agent smoke tests passed)

### Wave 4 — Swiss Editorial RTL UI (Patient, Student, Admin/HITL)
- [x] `src/app/layout.tsx`, `src/app/globals.css`, `src/lib/clinicalLabels.ts`, `Navbar.tsx`, `BookingTicketCard.tsx`, `HybridPatientChat.tsx`
- [x] `src/app/page.tsx`, `src/app/student/page.tsx`, `src/app/admin/page.tsx` (browser-verified RTL, zero errors)

### Wave 5 — Live Split-Screen Mission Control (`/demo`) & Production Hardening
- [x] `src/components/LiveAgentTrace.tsx`, `src/app/demo/page.tsx` (6 Judge Traps + 1-click Auto-Backfill + Demo Reset)
- [x] `src/app/error.tsx`, `src/app/not-found.tsx`, `README.md`
- [x] Final verification (`npx tsc --noEmit`, `npm run build`, live `/demo` E2E browser checks — Production MVP Complete)
