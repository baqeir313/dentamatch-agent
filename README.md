# DentaMatch — الوكيل الذكي للعيادات التعليمية لطب الأسنان في العراق

> **AIA IRAQI 2027 — Agentic AI Track**  
> Autonomous Clinical Case-Matching, Triage & Chair-Recovery Workflow Agent for Iraqi Dental Teaching Clinics (University of Baghdad, Mustansiriyah University, Al-Farahidi University).

---

## Overview / نظرة عامة

**DentaMatch** connects Baghdad dental patients directly to verified Year 4 & Year 5 dental students' **fixed academic clinic shifts** (`StudentShift`), eliminating wasted patient visits, empty student chairs, and stalled graduation quotas.

يربط نظام **DentaMatch** مراجعي بغداد مباشرةً بشفتات طلبة المرحلتين الرابعة والخامسة الموثّقين في كليات طب الأسنان العراقية، مع حراسة طبية صارمة، ومحرك مطابقة حتمي، وتعويض تلقائي فوري للكراسي عند إلغاء المواعيد.

---

## Architecture — Strict Separation of Concerns

Single-repo **Next.js 16.5 (App Router) + TypeScript Strict + Tailwind CSS 4.3 (RTL) + Prisma 7.10.1 (Neon PostgreSQL) + Direct `@google/genai` Function Calling** (zero LangChain/LangGraph):

- **`src/lib/engine/` (100% Pure Deterministic TypeScript — ZERO LLM Calls):**
  - `clinicalRules.ts`: Encodes all **11 active Iraqi dental teaching clinics + Orthodontics exclusion**.
  - `safety.ts`: Deterministic pre-gate scanner for emergency red flags and medication/diagnosis traps.
  - `matching.ts`: Baghdad district proximity matrix (`0..30`), graduation quota urgency (`0..40`), fixed-shift open capacity (`0..20`), and clinical priority bonus (`0..10`).
  - `booking.ts`: Atomic transactional `SCREENING` slot locking + reliability-ranked waitlist enrollment.
  - `backfill.ts`: Atomic cancellation/no-show reliability penalty (`-15` / `-25`) + instant `#1` waitlist promotion onto the exact freed student chair.
  - `override.ts`: Two-stage clinical workflow (`INDICATED` with automatic multi-session follow-up scheduling, `NON_INDICATED` + auto-backfill, or `REROUTE` preferring same clinic + auto-backfill).
- **`src/lib/agent/` (Direct `@google/genai` Smart Router):**
  - Routes standard Iraqi Arabic triage to `gemini-2.5-flash` and multimodal tooth/X-ray/complex cases to `gemini-2.5-pro` (with automatic `gemini-2.5-flash` fallback + deterministic clinical coordinator safety net).
  - Bridges 5 Zod-validated tools directly to `src/lib/engine/*` and logs every step (`REASONING`, `SAFETY_GATE`, `TOOL_CALL`, `TOOL_RESULT`, `AUTO_BACKFILL`, `CLINICAL_OVERRIDE`, `HITL_REVIEW`) into `AgentLog`.

---

## 11 Active Iraqi Teaching Clinics + 1 Excluded

| Stage | Clinic Category | Key Deterministic Clinical Rule |
| :--- | :--- | :--- |
| Year 4 | `Y4_EXTRACTION` | Standard extraction (1 session; chronic conditions screen) |
| Year 4 | `Y4_OPERATIVE` | Regular fillings only (1–2 sessions; X-ray recommended) |
| Year 4 | `Y4_SCALING` | Regular scaling/cleaning (1 session) |
| Year 4 | `Y4_PROSTHO_PARTIAL` | Removable partial denture (4–5 sessions, commitment required) |
| Year 5 | `Y5_EXTRACTION` | Extraction including anterior & general cases (1 session) |
| Year 5 | `Y5_OPERATIVE_ENDO` | **Anterior tooth root canal ONLY** (3–4 sessions); posterior/molar root canal triggers explicit `Non-Indicated` warning before booking |
| Year 5 | `Y5_PERIO_DEEP` | Deep scaling for advanced calculus/recession (2–3 sessions) |
| Year 5 | `Y5_ORAL_MEDICINE` | TMJ, persistent ulcers, lesions (`1.5x` early-screening priority + HITL escalation; never states cancer) |
| Year 5 | `Y5_PROSTHO_COMPLETE` | Complete removable denture (4–5 sessions, commitment required) |
| Year 5 | `Y5_PEDO` | Pediatric Pulpotomy & fillings ONLY (**child extraction deterministically routes to `Y5_PREVENTION`**) |
| Year 5 | `Y5_PREVENTION` | Pediatric extractions + light scaling/fluoride/sealant (`age < clinic.preventionMaxAge`, default 25) |
| Year 5 | `Y5_ORTHO_EXCLUDED` | **Strictly excluded** from external patients (student-on-student training only) |

---

## Ethical & Medical Safety Guardrails

1. **Zero Diagnosis & Zero Prescriptions:** Never diagnoses medical conditions or prescribes/names antibiotics or painkillers.
2. **Deterministic Emergency Pre-Gate:** Severe facial/eye/neck swelling, high fever, uncontrolled bleeding, difficulty breathing/swallowing, or jaw trauma immediately abort booking *before* the LLM and direct patients to the nearest ER (`122`).
3. **Two-Stage Screening Protocol:** Every initial booking is a `SCREENING` visit; final clinical eligibility (`INDICATED`) is decided in-clinic by the supervising dentist, supported by the HITL Dental Graduate Reviewer queue (`/admin`).

---

## Portals & Routes

- `/` — **Zero-Login Patient Triage Portal** (Text + `ar-IQ` Voice + client-compressed Photo/X-Ray + dynamic Quick-Chips)
- `/student` — **Dental Student Dashboard** (Graduation Quotas, Fixed Shifts, `Indicated` / `Clinical Override` / `Cancel & Auto-Backfill`, New Student Registration)
- `/admin` — **College Dean Analytics, HITL Dental Graduate Reviewer & Student ID Verification**
- `/demo` — **Live 3-Column Split-Screen Mission Control** (6 one-click Judge Traps, dark-ink Live Agent Brain trace, one-click Auto-Backfill & Demo Reset)

---

## Local Setup & Vercel Deployment

### 1. Environment Variables (`.env` locally & Vercel Project Settings)
```env
DATABASE_URL="postgresql://user:pass@host/db?sslmode=require"
GEMINI_API_KEY="your_gemini_api_key_here"
```

### 2. Local Commands
```bash
npm install
npx prisma db push
npm run db:seed
npm run dev
```

### 3. Verification Scripts
```bash
npx tsx scripts/verify-engine.ts   # 7-rule deterministic engine test suite
npx tsx scripts/verify-wave3.ts    # API & agent smoke tests
npx tsc --noEmit
npm run build
```

### 4. Deploy to Vercel
1. Push repository to GitHub (`git push`).
2. Import repository in Vercel and configure `DATABASE_URL` (Neon PostgreSQL) and `GEMINI_API_KEY`.
3. `package.json` includes `"postinstall": "prisma generate"` and `"build": "prisma generate && next build"`, and all 11 API routes export `dynamic = "force-dynamic"` for zero stale caching on Vercel.
