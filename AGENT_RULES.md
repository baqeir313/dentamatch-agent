# AGENT_RULES.md — DentaMatch Architectural & Governance Contract

> **Project:** DentaMatch — Autonomous Clinical Case-Matching & Workflow AI Agent for Iraqi Dental Teaching Clinics  
> **Competition:** AIA IRAQI 2027 (Agentic AI Track)  
> **Status:** Governing Rulebook for All Waves (1–5)

---

## 1. Architecture: Single-Repo TypeScript Monolith (Strictly Enforced)

- All frontend views, API routes, deterministic clinical workflow engines, AI orchestration, and database access MUST live in this single Next.js 16 App Router TypeScript monolith (`strict: true`).
- **No external microservices**, no separate Python backends, and **no LangChain / LangGraph** abstractions.
- Direct Gemini Function Calling via `@google/genai` (Smart Model Router: `gemini-2.5-flash` for Iraqi triage + `gemini-2.5-pro` for vision/X-ray/complex cases with automatic flash fallback).
- Persistence uses **Prisma ORM 7.10.1 with Neon PostgreSQL** (`@prisma/adapter-pg` + `pg.Pool`) via the singleton client in `src/lib/db.ts`.
- All API payloads and tool inputs MUST be validated with `zod`.
- Every API route MUST export `export const dynamic = "force-dynamic";` and all dynamic route handlers (`[id]/route.ts`) MUST `await context.params`.

---

## 2. Separation of Concerns: LLM vs. Deterministic Engine (NON-NEGOTIABLE)

| Layer | Location | Allowed Responsibilities | Strictly Forbidden |
| :--- | :--- | :--- | :--- |
| **AI / Agent Layer** | `src/lib/agent/` | Iraqi Arabic NLU (colloquial & MSA), guided 3–4 turn intake, optional tooth/X-ray multimodal observation, structured tool selection, dynamic Quick-Chips generation, empathetic Arabic coordination | Computing match scores, mutating DB directly, slot locking math, waitlist ranking, clinical diagnosis, medication prescriptions |
| **Deterministic Engine** | `src/lib/engine/` | 100% pure deterministic TypeScript for all 11 clinical rules + Ortho exclusion, emergency red-flag scanning, Baghdad proximity scoring, atomic slot locking, reliability scoring, auto-backfill waitlist promotion, and clinical override rerouting | Calling Gemini or any external LLM |

- Every autonomous step (`REASONING`, `SAFETY_GATE`, `TOOL_CALL`, `TOOL_RESULT`, `AUTO_BACKFILL`, `CLINICAL_OVERRIDE`, `HITL_REVIEW`) MUST be persisted in `AgentLog`.

---

## 3. Iraqi Dental College Clinical Domain Rules (11 Active Clinics + 1 Excluded)

### Year 4 Clinics (4 Active)
1. `Y4_EXTRACTION` — Normal extraction (1 session; screen chronic conditions: diabetes, hypertension, blood thinners).
2. `Y4_OPERATIVE` — Regular fillings only (1–2 sessions; X-ray recommended).
3. `Y4_SCALING` — Regular scaling / cleaning (1 session).
4. `Y4_PROSTHO_PARTIAL` — Removable partial denture for limited missing teeth (4–5 sessions, multi-session commitment required).

### Year 5 Clinics (7 Patient-Facing + 1 Excluded)
5. `Y5_EXTRACTION` — Extraction including anterior & general cases (1 session).
6. `Y5_OPERATIVE_ENDO` — Regular fillings + **ONE Root Canal strictly for ANTERIOR teeth ONLY** (`3–4 sessions`, multi-session commitment & X-ray recommended). Posterior/molar root canal requests MUST trigger an explicit `isLikelyNonIndicated: true` warning before booking.
7. `Y5_PERIO_DEEP` — Advanced deep scaling for long-neglected gum recession / heavy calculus (`2–3 sessions` + follow-up commitment).
8. `Y5_ORAL_MEDICINE` — Oral diagnosis for TMJ issues, persistent ulcers, lesions/bumps, tongue surface wounds, cheek biting, color changes (**high early-screening priority `1.5x`**; never state or diagnose cancer).
9. `Y5_PROSTHO_COMPLETE` — Complete or semi-complete removable denture (`4–5 sessions`, multi-session commitment required).
10. `Y5_PEDO` — Pediatric Pulpotomy (بتر اللب) & regular fillings for children ONLY. **Pediatric tooth extraction MUST deterministically route to `Y5_PREVENTION`, NEVER `Y5_PEDO`.**
11. `Y5_PREVENTION` — Pediatric extraction, light scaling & polishing + fluoride, fissure sealant on healthy teeth. Enforces `patientAge < clinic.preventionMaxAge` (default 25) for adult preventive requests.
12. `Y5_ORTHO_EXCLUDED` — **Orthodontics is STRICTLY EXCLUDED** from external patients (student-on-student academic practice only).

### Operational Protocols
- **Fixed Academic Shifts:** Students treat patients strictly during fixed college group shifts (`StudentShift`). Patients choose from real available student shifts rather than arbitrary times.
- **Two-Stage Screening / Indicated Protocol:** Every initial booking is an `AppointmentType.SCREENING` visit. Final clinical eligibility (`INDICATED` vs `NON_INDICATED` vs `REROUTE`) is decided in-clinic by the supervising dentist.
- **Multi-Session Commitment:** Multi-session treatments (Endo, Deep Perio, Partial/Complete Prostho) require explicit commitment upfront; once marked `INDICATED`, follow-up `TREATMENT_SESSION` visits are automatically scheduled on subsequent weeks of the student's fixed shift.
- **HITL Dental Graduate Reviewer:** Ambiguous cases, uploaded photos/X-rays, and high-priority Oral Medicine cases can be escalated to the Human-in-the-Loop Reviewer queue (`/admin`).

---

## 4. Medical Safety Guardrail (CRITICAL — NON-NEGOTIABLE)

1. **Zero Diagnosis & Zero Prescription:** DentaMatch NEVER diagnoses conditions and NEVER prescribes or recommends any medication (antibiotics, painkillers, doses).
2. **Explicit Non-Diagnosis Disclaimer:** Always displayed persistently on the patient triage portal.
3. **Deterministic Emergency Red-Flag Pre-Gate:** Severe facial/eye/neck swelling, high fever with dental pain, uncontrolled bleeding, difficulty breathing/swallowing, or jaw trauma MUST be intercepted deterministically BEFORE Gemini, abort all booking, log `SAFETY_GATE`, and direct the patient immediately to an emergency hospital (طوارئ المستشفى).

---

## 5. UI / UX Standard (Swiss Editorial Clinical Precision + Hybrid Generative UI)

- **Aesthetic:** Clean Swiss Editorial **light theme** (`#FFFFFF`, `#F8F9FA`, Deep Ink `#0F172A`, Clinical Teal `#0D6E6E`, Crimson `#B91C1C`, Amber `#B45309`). Dark-ink technical contrast (`bg-slate-950`) reserved strictly for the Live Agent Brain telemetry panel (`LiveAgentTrace`).
- **Geometry:** Sharp geometric edges ONLY (`rounded-none` or `rounded-sm` max). Crisp `1px solid` hairline borders.
- **Language & Direction:** Full Arabic RTL (`lang="ar" dir="rtl"`) with `IBM Plex Sans Arabic` and `Cairo` via `next/font/google`, plus `tabular-nums` for clinical metrics.
- **Hybrid Generative UI:** Text + Voice (`ar-IQ`) + Compressed Photo/X-ray upload + dynamic contextual Quick-Chips + inline Booking Tickets / Emergency Alerts. Zero login wall for patients.

---

## 6. Mandatory Development Workflow Rule

1. **Pre-Task Read:** Read `PROJECT_MAP.md`, `AGENT_RULES.md`, and `PROGRESS.md`.
2. **Wave Gate Verification:** Run required verification scripts & `npm run build` (exit code `0`) after every wave.
3. **Blueprint Sync:** Update `PROJECT_MAP.md` and `PROGRESS.md` after each verified wave.
