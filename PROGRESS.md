# PROGRESS.md — DentaMatch Delivery Tracker (AIA IRAQI 2027)

> **Rule:** Mark a wave `[x]` ONLY after all deliverables are implemented and its verification gate exits with code `0`.

---

## Phase 0 — Initialization & Living Blueprint Setup
- [x] Initialize Next.js 16.5 App Router TypeScript (`strict: true`) + Tailwind CSS 4.3 + ESLint project
- [x] Install core dependencies (`prisma`, `@prisma/client`, `@google/genai`, `lucide-react`, `zod`, `dotenv`)
- [x] Create Living Blueprint anchor files (`AGENT_RULES.md`, `PROJECT_MAP.md`, `PROGRESS.md`)
- [x] Verify clean zero-error `npm run build`

## Wave 1 — Neon PostgreSQL Upgrade, Clinical Schema & Realistic Iraqi Seed Data
- [x] Install `pg`, `@types/pg`, `@prisma/adapter-pg`, `tsx` and remove SQLite leftovers
- [x] Define full PostgreSQL `prisma/schema.prisma` (9 Enums, 10 Models) & update `package.json` scripts
- [x] Implement Prisma 7 singleton (`src/lib/db.ts`) and idempotent Iraqi seed (`prisma/seed.ts`)
- [x] Pass Wave 1 Gate (`npx prisma generate && npx prisma db push && npm run db:seed && npm run build`)

## Wave 2 — Deterministic Clinical Engine (`src/lib/engine/*` — Zero LLM Calls)
- [x] Implement `clinicalRules.ts`, `safety.ts`, `logger.ts`, `matching.ts`, `booking.ts`, `backfill.ts`, `override.ts`
- [x] Create and run 7-rule automated assertion suite (`scripts/verify-engine.ts`)
- [x] Pass Wave 2 Gate (`npx tsx scripts/verify-engine.ts && npm run build`)

## Wave 3 — Hybrid Gemini Agent (Smart Router + Tools) & All Next.js 16 API Routes
- [x] Implement `gemini.ts`, `prompts.ts`, `tools.ts`, `orchestrator.ts`
- [x] Implement all 11 API route handlers with `force-dynamic`, `await context.params`, and Zod validation
- [x] Pass Wave 3 Gate (`npm run build` + API smoke tests for stats, students, emergency chat & Iraqi triage chat)

## Wave 4 — Swiss Editorial RTL UI (Patient Portal, Student Dashboard & Admin/HITL)
- [x] Implement Arabic RTL `layout.tsx`, `globals.css`, `Navbar.tsx`, `BookingTicketCard.tsx`, `HybridPatientChat.tsx`
- [x] Build Patient Portal (`/`), Student Dashboard (`/student`), and Admin/HITL Console (`/admin`)
- [x] Pass Wave 4 Gate (`npm run build` + browser verification of `/`, `/student`, `/admin`)

## Wave 5 — Live Split-Screen Mission Control (`/demo`) & Vercel Production Hardening
- [x] Build `LiveAgentTrace.tsx` and 3-column Mission Control (`/demo`) with 6 Judge Traps & 1-click Auto-Backfill
- [x] Add Arabic RTL `error.tsx`, `not-found.tsx`, and bilingual `README.md`
- [x] Pass Final Release Gate (`npx tsc --noEmit`, `npm run build`, live `/demo` E2E browser verification) — **Production MVP Complete**
