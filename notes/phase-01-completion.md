# Phase 01 — Completion Note

Status: **complete.** All acceptance criteria verified against both the hosted project and
a local stack.

Date: 2026-10-02
Project: Supabase `hbnnihfhhrouwtuicvfs` (hosted), linked via Supabase CLI 2.119.0
Spec: `specs/auth-and-data-model.md`

## 1. Files created

Migrations:

- `supabase/migrations/20261002150000_identity.sql` — `profiles`, `handle_new_user()`, `set_updated_at()`
- `supabase/migrations/20261002160000_catalog.sql` — `courses`, `skills`, `course_skills`
- `supabase/migrations/20261002170000_exercises.sql` — `media_assets`, `media_segments`, `exercises`, `exercise_items`, `answer_keys`
- `supabase/migrations/20261002180000_learning.sql` — `enrollments`, `attempts`, `attempt_answers`

Application:

- `src/proxy.ts` — Next 16 Proxy, session refresh
- `src/lib/supabase/database.types.ts` — generated (18KB, 12 tables)
- `src/lib/supabase/admin.ts` — service-role client, service role key only
- `src/lib/auth/{get-user,get-profile,require-auth,require-role,schemas,actions}.ts`
- `src/app/(auth)/login/`, `src/app/(auth)/signup/` — pages + form components
- `src/app/(protected)/dashboard/`, `src/app/(teacher)/teacher/`, `src/app/forbidden/`
- `src/components/ui/{input,label}.tsx` — via `pnpm dlx shadcn`
- `scripts/seed.ts`, `scripts/cleanup-e2e-users.ts`
- `vitest.integration.config.mts`

Tests:

- `src/lib/auth/__tests__/auth-helpers.test.ts` (13)
- `src/lib/auth/__tests__/schemas.test.ts` (10)
- `src/lib/supabase/__tests__/admin-boundary.test.ts` (3)
- `src/lib/auth/__tests__/rls.integration.test.ts` (19, live database)
- `tests/e2e/auth.spec.ts` (10, gated behind `E2E_AUTH=1`)

Changed: `AGENTS.md`, `docs/security.md`, `specs/auth-and-data-model.md`,
`specs/foundation-conventions.md`, `notes/future-work.md`, `session_report/SESSION_REPORT.md`,
`package.json`, `vitest.config.mts`, `src/lib/supabase/{client,server}.ts`, `src/app/(public)/page.tsx`

## 2. Migrations added

Four, grouped by dependency layer rather than one per table, so each `db push` is a
coherent reviewable unit. All 12 tables verified `rls_enabled = true`.

A fifth migration, `20261003100000_revoke_rls_auto_enable`, revokes EXECUTE on
`public.rls_auto_enable()` — a `SECURITY DEFINER` function that the project's automatic-RLS
setting had installed in the exposed `public` schema. Turning that setting off does not
remove the function, so it stayed callable by `anon`. It is revoked rather than dropped so
Supabase can still recreate it if the setting is restored. The statement is guarded because a
local stack never has that function and `REVOKE` has no `IF EXISTS` form.

A local `supabase start` replays every migration from scratch, which is what proves the
migrations are portable rather than only valid against hosted.

## 3. Security model, as verified against the live database

Privilege escalation is blocked in layers, because RLS restricts rows and never columns:

| Control | Verified |
|---|---|
| `profiles` INSERT not granted to `authenticated` | trigger inserts as `SECURITY DEFINER` |
| `profiles` UPDATE granted on `display_name` only | `role` unreachable |
| `attempts.score` / `max_score` / `submitted_at` UPDATE | denied |
| `attempt_answers.is_correct` / `score` / `feedback` UPDATE and INSERT | denied |
| `anon` SELECT on `profiles`, `answer_keys`, `attempts`, `media_*` | no grant — refused outright |
| `anon` SELECT on `courses`, `skills`, `exercises` | granted, RLS filters to published |

`answer_keys` returns **zero rows** to a student rather than an error, because
`authenticated` holds the SELECT grant (staff are authenticated) and RLS filters the rows.
The integration test asserts empty, not denied.

## 4. Commands run

```text
pnpm install · pnpm lint · pnpm typecheck · pnpm test · pnpm build · pnpm test:e2e
supabase init · supabase link · supabase gen types typescript --linked
supabase db push --dry-run · pnpm test:integration · pnpm seed · pnpm test:e2e:cleanup
```

## 5. Tests and results

| Suite | Command | Result |
|---|---|---|
| Unit | `pnpm test` | **29 passed** (4 files) |
| RLS integration | `pnpm test:integration` | **19 passed** against hosted |
| E2E | `E2E_AUTH=1 pnpm test:e2e` | **16 passed** (2 smoke + 14 auth) |
| lint / typecheck / build | | all clean |

RLS integration was run against **both** targets:

| Target | Result | Time |
|---|---|---|
| Hosted `hbnnihfhhrouwtuicvfs` | 19 passed | ~15s |
| Local `127.0.0.1:54321` | 19 passed | 1.6s |

Parity checked directly, not inferred: identical 12 tables, `relrowsecurity` set on all of
them, and identical `anon` grants — denied on `profiles`, `answer_keys`, `attempts`,
`attempt_answers`, `enrollments`, `media_assets`, `media_segments`; granted on `courses`,
`skills`, `exercises`, `exercise_items`, `course_skills`.

## 6. Registration is closed

The project has `disable_signup = true` and `mailer_autoconfirm = true`, verified by
reading `/auth/v1/settings` and by confirming the public endpoint refuses:

```text
POST /auth/v1/signup → 422 {"error_code":"signup_disabled"}
```

Accounts are provisioned with the service role, by `pnpm seed` today and by teacher tooling
in Phase 04. Consequences:

- `/signup` renders a notice directing users to their teacher. No form.
- The login page and home page offer no signup link.
- `/` redirects to `/login`, which is the default landing page. Platform background moved
  to `/about` rather than being deleted.
- E2E auth tests provision throwaway users with the service role instead of signing up
  through the UI, mirroring how real accounts are created. `pnpm test:e2e:cleanup` removes
  them.

**Leaving registration open would have been the real risk**, not the missing confirmation
email. The publishable key is public by design, so anyone could have called the signup
endpoint directly regardless of the UI. `disable_signup` is a server-side control; hiding
the page is not.

## 7. Known limitations

- **MCP `apply_migration` corrupts migration versions.** It ignores the version prefix and
  stamps its own, which breaks `supabase db push`. Use `supabase db push`; use MCP to read.
  History was realigned manually once.
- **E2E is not in CI.** CI runs lint → typecheck → unit → build; the E2E job is Phase 06.
  The 16 passing tests are locally verified only.
- **Leaked-password protection is off** — gated to the Pro plan, and this project is on
  Free, so the toggle refuses to save. The only remaining security advisor warning.
- **Free-tier email quota is exhausted.** Irrelevant while signup is closed; it would block
  any password reset flow. Re-enable confirmation before shipping that.
- `enrollments.status` is plain text with no CHECK; values are still settling.
- **Card titles needed `role="heading" aria-level={1}`.** shadcn's CardTitle renders a
  `<div>`, so no page had an accessible heading. `<h1><CardTitle/></h1>` is not valid
  (h1 accepts phrasing content only), hence ARIA rather than a wrapper.
- Test fixtures use the service role to write and clean up. The unit suite asserts no
  Client Component can import the admin client.

## 7. Deviations from the phase specification

- **Migration layout** is 4 files, not 12 — grouped by dependency layer.
- **No `SECURITY DEFINER` role helper.** Originally planned as `public.current_user_role()`.
  Re-analysed: recursion only arises from a `profiles` policy reading other `profiles`
  rows, and every other role check is safe as an `exists (select 1 from profiles where id =
  auth.uid() and role in (...))` subquery. The only policy needing it is "teacher may read
  all profiles", which belongs to Phase 04. Phase 01 ships zero definer objects instead of
  hardening one. Construction recorded in `specs/auth-and-data-model.md` §3.1 for Phase 04.
- **"Teacher reads all profiles" and "teacher reads student attempts" deferred** to Phase
  04 and 05 respectively.
- **`profiles.created_by` / `exercises.created_by` are nullable** with `ON DELETE SET NULL`
  rather than a hard FK, so removing an account does not delete a course's audio.
- **Exercises created media tables first**, since `exercise_items.media_segment_id`
  references `media_segments`.
- **`getServerEnv()` split.** A service-role-only accessor was added
  (`getSupabaseAdminClient`) because bundling the R2 credentials with the service role key
  meant seeding and admin work could not run before Phase 02.
- **Password policy: minimum length 8, no composition rules, no rotation.** Composition rules
  were considered and rejected — NIST SP 800-63B (2023) removed them because they push users
  toward predictable patterns. Length is enforced twice, by Supabase Auth and by the Zod
  schema, so the two layers agree. Leaked-password screening is Pro-only and could not be
  enabled on the Free plan. Verified that the admin API enforces the minimum as well, so
  tightening the policy later would break `scripts/seed.ts` and the E2E suite rather than
  just the sign-up path. See `docs/security.md`.

## 8. Follow-up

1. Rotate `SUPABASE_SERVICE_ROLE_KEY` — the current value appeared in a chat transcript.
   It bypasses RLS entirely.
2. Commit; push; confirm CI green.
3. Phase 04: teacher-facing account creation, which replaces the manual `pnpm seed` path.
4. Re-enable email confirmation before deploying password reset.
5. Revisit leaked-password screening if the project moves off the Free plan.
