# Implementation Plan — English E-learning Platform (PET Dictation)

Status: **Phase 06 — Classroom pilot and deployment delivered**. Phases 00–05 are complete. Phase 07 remains planned. The current delivery plan is in `docs/dictation-classroom-pilot.md`.

Goal: a working PET (B1 Preliminary) dictation exercise by the end of Phase 03, built on the reusable domain hierarchy `Course -> Skill -> Exercise -> Exercise Item -> Attempt -> Answer`.

Per `AGENTS.md` phase discipline, only the current phase is implemented at any time. Phases 01–03 below are sequenced detail, not parallel work.

## 1. Specs (`specs/`)

| Spec file | Covers | Why it exists beyond phase docs |
|---|---|---|
| `specs/foundation-conventions.md` | Phase 00: folder layout, npm scripts, env rules, test layout, CI jobs | Turns the phase checklist into durable conventions |
| `specs/auth-and-data-model.md` | Phase 01: DDL, RLS policy matrix, session flow, auth helpers, seed | RLS matrix is highest-risk; needs a testable policy table |
| `specs/r2-audio-access.md` | Phase 02: object-key builder, presigned PUT/GET contracts, MIME/size, CORS, expiry | Security-critical contracts locked before code |
| `specs/dictation-scoring.md` | Phase 03: normalization pipeline, word-accuracy algorithm, diff, edge cases, test table | Pure logic — spec doubles as unit-test oracle |
| `specs/dictation-exercise-flow.md` | Phase 03: routes, components, server-action payloads/results, errors, E2E scenarios | Defines student UX + server contract without answer-key leakage |

Specs are written just ahead of their phase. Phase docs in `phases/` remain the source of truth for scope and non-goals.

## 2. Phase 00 — Foundation (execute now)

### Steps

1. Git bootstrap: `git init`, `.gitignore`, baseline commit of docs; private GitHub repo; push.
2. Scaffold Next.js: App Router, TypeScript strict, Tailwind, ESLint, `src/` dir, `@/*` alias, pnpm.
3. Dependencies (phase-listed only): `@supabase/supabase-js`, `@supabase/ssr`, `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`, `zod`, `vitest`, `@playwright/test`.
4. Scripts: `dev`, `build`, `lint`, `typecheck` (`tsc --noEmit`), `test` (Vitest), `test:e2e` (Playwright).
5. shadcn/ui base: init + minimal primitives only (button, card).
6. Env conventions: `.env.example` with the 7 placeholders from the phase doc (current Supabase naming: `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`); `src/lib/env.ts` Zod schema; server-only vars never `NEXT_PUBLIC_`; build passes with placeholder values.
7. Supabase scaffolding: `src/lib/supabase/client.ts` (browser), `src/lib/supabase/server.ts` (cookie SSR); create-only, unused by UI.
8. R2 scaffolding: `src/lib/r2/client.ts` server-only S3 client; not wired to any route.
9. Routes/layout: root `layout.tsx` + metadata; `src/app/(public)/page.tsx` home; no auth/learning UI.
10. Placeholders: `src/types/common.ts`, `supabase/migrations/.gitkeep`, `scripts/` seed stub.
11. Tests: Vitest config + example unit test; Playwright config + smoke test loading `/`.
12. CI: `.github/workflows/ci.yml` — install → lint → typecheck → unit test → build.
13. Verify acceptance commands; write `notes/phase-00-completion.md`; future concerns → `notes/future-work.md`.

### Acceptance

- `pnpm dev`, `pnpm build`, `pnpm lint`, `pnpm typecheck` succeed.
- Playwright smoke test loads the home page.
- No secret referenced by a client component.
- Only `.env.example` committed; no real credentials.

## 3. Phase 01 — Auth + Database (after Phase 00) — **complete**

**Prereq:** create Supabase project; put real URL/publishable key in local `.env.local`.

See `notes/phase-01-completion.md` for what was built and `specs/auth-and-data-model.md`
for the finalized design. Summary of the delivered scope:

- Migrations for all 12 tables per `docs/data-model.md` (UUID PKs, FKs, checks, UTC timestamps),
  grouped into four files by dependency layer.
- RLS enabled on every table with an explicit policy matrix; verified by 19 integration
  tests run against the live project as `anon` and `authenticated`.
- Auth: sign-in/sign-out, session refresh in `src/proxy.ts`, profile created by an
  `auth.users` trigger, roles granted by operator promotion only. Public registration is
  closed — see `docs/architecture.md` §4.
- Server helpers: `getUser`, `getProfile`, `requireAuth`, `requireRole`; none accept a
  user id, so identity is never caller-supplied.
- Seed: skill rows, `b1-preliminary` course, dev test users via `pnpm seed`.
- Tests: RLS integration suite + Playwright E2E (sign-in, session persistence, sign-out,
  protected route redirect, role gate).

## 4. Phase 02 — R2 Audio (after Phase 01)

**Prereq:** Cloudflare account, private R2 bucket, CORS for dev/prod origins; real R2 env vars server-side.

- Write `specs/r2-audio-access.md`, then:
- Object-key builder: `courses/{courseSlug}/{skillCode}/{exerciseSlug}/{assetType}/{uuid}.{ext}`.
- Presigned PUT (role check, MIME/size/Content-Type validation, short expiry) and presigned GET (access check, short expiry) route handlers.
- Post-upload `media_assets` registration; segment CRUD as needed.
- Tests: unauthorized URL denied, bad MIME rejected, no R2 credentials in client bundle.

## 5. Phase 03 — Dictation Engine (after Phase 02)

- Write `specs/dictation-scoring.md` and `specs/dictation-exercise-flow.md`; TDD pure logic:
  - `normalization.ts`: Unicode → trim → collapse whitespace → case fold → strip punctuation (per config) → split words.
  - `scoring.ts`: `wordAccuracy = correct / expected`; diff `{correct, missing, extra, substituted}`; unit-test table from the phase doc.
- Loader: exercise + items + segments + presigned audio URL — never answer keys to the client.
- UI: `features/exercises/dictation/` — `DictationExercise`, `DictationPlayer`, `DictationItem`.
- Submission: Server Action → server-side grade → persist `attempts`/`attempt_answers` → return score, diff, canonical transcript.
- E2E: login → open exercise → play/skip → answer → submit → score → attempt exists.
- Seed ≥1 original sample dictation (`permissionStatus: "owned"`). Open item: sample MP3 source decided at phase start.

## 6. Roadmap (not in scope now)

Phase 04 content management → 05 progress dashboard → 06 deploy (Vercel/Supabase/R2, ~$0) → 07 exercise registry + second exercise type.

## 7. Execution discipline

- One phase at a time; acceptance = phase doc + `pnpm lint/typecheck/test/build` + phase tests.
- Completion note per `docs/agent-workflow.md`; deviations recorded there.
- PET stays data (`b1-preliminary` course), never in entity or route names.
