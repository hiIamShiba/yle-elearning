# Session Report — Phase 01 Auth + Database (Complete)

> **Superseded.** This file originally reported Phase 00 and was kept as the resume file
> while Phase 01 was implemented. Both phases are now done. For current state read
> `notes/phase-01-completion.md`, `specs/auth-and-data-model.md`, and
> `notes/future-work.md`. Sections 1–11 below describe the **Phase 00** session and are
> retained for history only.
>
> **Next phase: Phase 02 — R2 Audio** (`phases/phase-02-r2-audio.md`).

Date: 2026-09-24 (Phase 00 report; Phase 01 completed 2026-10-03)  
Repo: https://github.com/hiIamShiba/yle-elearning (private)  
Branch: `main`  
CI: GitHub Actions `CI` — lint → typecheck → unit → build

Use this file to resume in a new session. Next phase: **Phase 02 — R2 Audio**.

---

## 1. What this session accomplished

1. Wrote the implementation plan to `docs/implementation-plan.md`.
2. Created five specs under `specs/` (phases 00–03).
3. Initialized git, private GitHub repo, pushed baseline + Phase 00 code.
4. Implemented Phase 00 end-to-end and verified all acceptance criteria.
5. Wrote `notes/phase-00-completion.md` and `notes/future-work.md`.

## 2. Verification of pushed repository (re-checked at session end)

| Check | Result |
|---|---|
| `git status` | clean; `main` == `origin/main` |
| `git diff origin/main` | empty |
| Tracked secrets (`.env.local`, keys) | **none** — only `.env.example` with placeholders |
| CI on push | **success** (53s) |
| Visibility | PRIVATE; default branch `main` |
| Local acceptance (`lint`/`typecheck`/`test`/`build`/`test:e2e`) | all pass |

Commits:

- `01282a4` docs: baseline — plan, specs, architecture, phase docs
- `fe5ea37` feat(phase-00): foundation — Next.js app, env/supabase/r2 scaffolding, tests, CI

## 3. Read first in the next session (AGENTS.md order)

1. `AGENTS.md`
2. `docs/architecture.md`
3. `docs/data-model.md`
4. `docs/security.md`
5. `docs/content-spec.md`
6. `phases/phase-01-auth-database.md` ← **active phase**
7. `docs/implementation-plan.md` §3 (Phase 01 detail)
8. `specs/auth-and-data-model.md` ← **finalize this spec at Phase 01 start**
9. Existing code under `src/`

Do not implement Phase 02+ until Phase 01 acceptance is met.

## 4. Current architecture snapshot

```text
Stack: Next.js 16.3.6 (App Router, Turbopack) · React 19 · TS strict · Tailwind v4 · shadcn/ui (base-nova, CSS ejected)
Deps (runtime): @supabase/supabase-js, @supabase/ssr, @aws-sdk/client-s3, @aws-sdk/s3-request-presigner, zod
Deps (ui peers): @base-ui/react, class-variance-authority, cn, tw-animate-css
Dev: vitest 5, @playwright/test, eslint 9, typescript 5
PM: pnpm 12 · Node 22 · Windows (win32)

src/
  app/layout.tsx              # root layout + metadata
  app/(public)/page.tsx       # home
  app/globals.css             # tailwind + shadcn ejected theme
  components/ui/{button,card}.tsx
  lib/env.ts                  # Zod env: getPublicEnv / getServerEnv
  lib/supabase/client.ts      # browser SSR client factory
  lib/supabase/server.ts      # cookie server client factory
  lib/r2/client.ts            # server-only S3 client (unused until Phase 02)
  lib/utils.ts                # cn re-export
  types/common.ts             # Role = student|teacher|admin
supabase/migrations/.gitkeep  # empty until Phase 01
scripts/seed.ts               # stub until Phase 01
tests/e2e/smoke.spec.ts
.github/workflows/ci.yml
```

npm scripts: `dev`, `build`, `start`, `lint`, `typecheck` (`next typegen && tsc --noEmit`), `test`, `test:watch`, `test:e2e`.

## 5. Environment variables

Committed: `.env.example` (placeholders only).  
Local (gitignored): `.env.local` — copy of example.

```text
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
SUPABASE_SERVICE_ROLE_KEY        # server only
R2_ACCOUNT_ID                    # server only
R2_ACCESS_KEY_ID                 # server only
R2_SECRET_ACCESS_KEY             # server only
R2_BUCKET_NAME                   # server only
```

Rules: only `NEXT_PUBLIC_*` in client code; `getServerEnv()` throws in browser; secrets never logged.

## 6. Tests status

| Suite | Command | Status |
|---|---|---|
| Unit (Vitest) | `pnpm test` | 2 passed (`src/lib/__tests__/env.test.ts`) |
| E2E (Playwright) | `pnpm test:e2e` | 1 passed (home smoke) |
| CI | GitHub Actions | success |

Playwright Chromium installed locally. CI does **not** run E2E yet (Phase 06).

## 7. Specs created (status)

| Spec | Status | Action at phase start |
|---|---|---|
| `specs/foundation-conventions.md` | active | follow as-is |
| `specs/auth-and-data-model.md` | **draft** | finalize RLS matrix + DDL against live Supabase |
| `specs/r2-audio-access.md` | draft | finalize TTLs/limits in Phase 02 |
| `specs/dictation-scoring.md` | draft | confirm edge-case table in Phase 03 |
| `specs/dictation-exercise-flow.md` | draft | confirm payload names in Phase 03 |

## 8. Next phase: Phase 01 — Auth + Database

Source of truth: `phases/phase-01-auth-database.md`. **This phase is complete** — see
`notes/phase-01-completion.md`. The outline below is the original plan, retained for history.

### Prerequisites — all complete as of 2026-10-02

1. Supabase free project **created**: `hbnnihfhhrouwtuicvfs`.
2. `.env.local` populated with `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
3. Supabase CLI 2.119.0 installed (via `pnpm add -g`); `supabase init` and `supabase link` done.
4. Environment decided: **both** — local stack to iterate, hosted to sign off. Only the hosted leg has actually been exercised so far; `supabase start` still needs Docker Desktop running.

The Phase 01 design was **finalized in `specs/auth-and-data-model.md`** (§0 records the locked
decisions) before implementation.

### Work outline (as planned)

1. Finalize `specs/auth-and-data-model.md` (RLS matrix → testable policies).
2. Migrations for 12 tables per `docs/data-model.md` (profiles → … → attempt_answers).
3. Enable RLS + policies; verify phase-01 minimum (no answer_keys for students; attempt isolation; anon denied unpublished).
4. Auth UI: sign-in / sign-out; session refresh in `src/proxy.ts`; profile created by an `auth.users` trigger. Public registration is closed, so there is no sign-up form — see `docs/architecture.md` §4.
5. Server helpers: `getUser`, `getProfile`, `requireAuth`, `requireRole` — never trust client `user_id`.
6. Seed: 6 skills, course `b1-preliminary`, dev test users via `pnpm seed`.
7. Tests: RLS integration + Playwright E2E (sign-in, protected page, redirect, role gate).
8. Completion note: `notes/phase-01-completion.md`.

### Acceptance (from phase doc)

- auth persists across refresh
- server resolves current user securely; profile role available
- all core tables via migrations; RLS enabled
- student cannot retrieve answer keys
- all existing tests still pass (`pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm test:e2e`)

### Non-goals

No R2 upload, no Dictation UI, no progress dashboard.

## 9. Known limitations / follow-ups (from `notes/future-work.md`)

- No real Supabase / R2 accounts yet (create before Phases 01–02).
- shadcn CSS ejected — future `shadcn add` needs `pnpm dlx shadcn`.
- Playwright not in CI yet.
- Sample dictation audio source undecided (Phase 03).
- Only original content (`permissionStatus: "owned"`) — no Cambridge material without rights.

## 10. Commands cheat sheet

```bash
pnpm install
pnpm dev          # http://localhost:3000
pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm test:e2e

git pull
git status
gh run list --repo hiIamShiba/yle-elearning
```

## 11. Decision log (this session)

- Detailed plan through Phase 03; Phases 04–07 roadmap only.
- Specs for phases 00–03 in `specs/`.
- Git: local init + private GitHub remote + CI.
- Neither Supabase nor R2 account existed at planning time.
- `typecheck` includes `next typegen` (generated `LayoutProps`).
- `shadcn eject` used so the CLI package is not a runtime dependency.
- Whole-exercise dictation submit (not per-item) — proposed in flow spec, confirm at Phase 03.
