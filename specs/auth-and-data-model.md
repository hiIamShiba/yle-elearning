# Spec — Authentication and Data Model (Phase 01)

Status: **finalized** — design approved, implementation not started.
Scope source of truth: `phases/phase-01-auth-database.md`, `docs/data-model.md`, `docs/security.md`.

## 0. Decisions locked in design

Recorded so the reasoning survives past this session.

| Decision | Choice | Rationale |
|---|---|---|
| Profile creation | `AFTER INSERT` trigger on `auth.users` | Guarantees the invariant regardless of which path creates the user (app, dashboard, SQL, future tool). A server-side upsert fails open: any bypass yields an auth user with no profile, and the role check returns null much later. |
| Role checks in RLS | Plain `exists (select 1 from public.profiles where id = auth.uid() and role in (...))` subqueries — **no `security definer` helper** | See §3.1. The helper existed only to serve one deferred policy. |
| RLS test target | Local stack to iterate, hosted project to sign off | Hosted is where the real project settings live (`auto_expose_new_tables` off, auto-RLS on). Local must match or a policy can pass locally and fail hosted. |
| Role assignment | Manual promotion only | No self-service path. Prevents privilege escalation and keeps the phase small. |
| Migration layout | 4 files grouped by dependency layer | Keeps each `db push` a coherent, reviewable, revertible unit. Twelve single-table files would not. |

## 1. Identity and roles

- Supabase Auth with cookie-based SSR (`@supabase/ssr`).
- Roles on `profiles.role`: `student` | `teacher` | `admin` (text + CHECK, per data rules).
- A profile row is created for every new auth user by a `SECURITY DEFINER` trigger on `auth.users`, defaulting `role = 'student'`.
- Authentication ≠ authorization: every protected action verifies identity **and** role/ownership server-side; RLS is the database boundary.

### 1.1 Role changes are manual, and RLS alone cannot enforce that

A row-level policy of `using (id = auth.uid()) with check (id = auth.uid())` would let a
student `PATCH` their own `role` to `admin`. RLS restricts *rows*, never *columns*.

Both layers are required:

```sql
-- rows: you may only touch your own profile
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- columns: and only these
revoke update on public.profiles from authenticated;
grant  update (display_name) on public.profiles to authenticated;
```

Promotion is done by an operator running SQL or the service role. Teacher and admin
profile management arrives in Phase 04.

## 2. Tables (DDL checklist)

Four migrations, in dependency order:

```text
<ts>_identity.sql    profiles + handle_new_user() + set_updated_at()
<ts>_catalog.sql     courses, skills, course_skills
<ts>_exercises.sql   exercises, exercise_items, answer_keys, media_assets, media_segments
<ts>_learning.sql    enrollments, attempts, attempt_answers
```

Table list, unchanged from `docs/data-model.md`:

1. `profiles` (FK → `auth.users.id`)
2. `courses`
3. `skills`
4. `course_skills`
5. `exercises`
6. `exercise_items`
7. `answer_keys`
8. `media_assets`
9. `media_segments` (CHECK `end_ms > start_ms`)
10. `enrollments` (UNIQUE user+course)
11. `attempts`
12. `attempt_answers` (UNIQUE attempt+item)

Rules: UUID PKs, explicit FKs, UTC `TIMESTAMPTZ`, enums only for stable closed sets (role uses CHECK), JSONB only for type-specific config. Every migration enables RLS on its tables and grants explicitly (see `AGENTS.md` §6).

### 2.1 `updated_at` is maintained by trigger

`set_updated_at()` before-update trigger on `profiles`, `courses`, `exercises`, `answer_keys`. App code cannot forget it on an unreviewed path.

## 3. RLS policy matrix

Legend: R = select, I = insert, U = update, D = delete. ✅ allowed, ❌ denied (no policy = deny by default when RLS on). ⛔ deferred out of Phase 01.

| Table | anon | student (own) | student (other) | teacher | admin |
|---|---|---|---|---|---|
| profiles | ❌ R | ✅ R own, U `display_name` only | ❌ | ⛔ Phase 04 | ⛔ Phase 04 |
| courses (published) | ✅ R published | ✅ R published | ✅ R published | ✅ content U | ✅ full |
| courses (unpublished) | ❌ | ❌ | ❌ | ✅ if authorized | ✅ full |
| skills | ✅ R | ✅ R | ✅ R | ✅ R | ✅ full |
| course_skills | ✅ R via published course | ✅ R | ✅ R | ✅ R | ✅ full |
| exercises (published) | ✅ R published | ✅ R published | ❌ | ✅ content CRUD | ✅ full |
| exercise_items | follows exercise visibility | follows | ❌ | ✅ if authorized | ✅ full |
| answer_keys | ❌ | ❌ **never** | ❌ | ✅ content they manage | ✅ full |
| media_assets | ❌ direct (URLs via server) | ❌ direct | ❌ | ✅ if authorized | ✅ full |
| media_segments | via server only | via server only | ❌ | ✅ if authorized | ✅ full |
| enrollments | ❌ | ✅ own R/I | ❌ | ✅ course scope R | ✅ full |
| attempts | ❌ | ✅ own R/I/U | ❌ | ⛔ Phase 04 | ✅ full |
| attempt_answers | ❌ | ✅ own via attempt | ❌ | ⛔ Phase 04 | ✅ full |

### 3.1 Why there is no `security definer` helper

The original draft called for `public.current_user_role()`. On analysis it was unnecessary.

Recursion is caused by exactly one shape — a policy on `profiles` that reads *other* rows of `profiles`:

```sql
-- infinite recursion: the policy references the table it governs
using (id = auth.uid() or role in ('teacher','admin'))
```

Every other role check is safe without a helper, because it only ever matches the caller's own row, which their own `profiles` policy already permits:

```sql
-- safe on courses, exercises, and every other table
exists (select 1 from public.profiles where id = auth.uid() and role in ('teacher','admin'))
```

Since the only policy needing the helper is "teacher/admin may read all profiles", and that
belongs to Phase 04 content management, the helper is dropped. Phase 01 therefore ships
**zero `security definer` objects**, removing the `search_path`-hijacking attack surface
entirely rather than hardening it.

If Phase 04 reintroduces the need, the correct construction is a function in a
non-exposed schema, not `public`:

```sql
create schema if not exists private;
revoke all on schema private from public;
grant  usage on schema private to authenticated;

create function private.current_user_role() returns text
  language sql stable security definer
  set search_path = '' as $$
  select role from public.profiles where id = auth.uid() $$;

revoke execute on function private.current_user_role() from public;
grant  execute on function private.current_user_role() to authenticated;
```

`set search_path = ''` is the load-bearing part. The `revoke`/`grant` pair is least-privilege
hygiene, not an exploit fix: without it `anon` can call the function, but `auth.uid()` is null
for an anon caller, so it discloses nothing it could not already read.

### 3.2 Phase-01 verification list

From `phases/phase-01-auth-database.md`:

- anon cannot read unpublished protected content;
- students cannot read `answer_keys`;
- students read/write only their own attempts;
- teachers/admins perform intended content operations;
- one student cannot read another student's attempts.

Plus, from §1.1: a student cannot escalate their own `role` by updating their profile.

## 4. Session and server API

- Browser: `src/lib/supabase/client.ts`.
- Server: `src/lib/supabase/server.ts` reading auth cookies (Next.js `cookies()`).
- `src/proxy.ts` refreshes session cookies. Next.js 16 renamed Middleware to Proxy; `middleware.ts` is deprecated. Proxy performs optimistic refresh only and is never the authorization boundary.
- Helpers (server-only):
  - `getUser()` → Supabase user or null
  - `getProfile()` → profile row with role
  - `requireAuth()` / `requireRole('teacher' | 'admin')` → redirect or throw
  - ownership checks use the session user id, never a client-supplied `user_id`.
- Auth routes: `/login`, `/signup`, `/logout` as Server Actions over `getSupabaseServerClient()`.

## 5. Seed data

- 6 skills: LISTENING, READING, WRITING, SPEAKING, VOCABULARY, GRAMMAR.
- Course `b1-preliminary` (`is_published = false` until content exists).
- One test user per role, created by `scripts/seed.ts` with the service role. Credentials are
  dev-only and documented, never committed to production.
- Role promotion is operator-run SQL or service-role script. No self-service path, no
  env-var allowlist.

## 6. Tests

### 6.1 Integration

- Location: `src/**/__tests__/**/*.integration.test.ts` — inside the documented tree, excluded
  from `pnpm test` so the unit run stays green under CI placeholder credentials.
- Run with `pnpm test:integration`, once against the local stack for iteration and once
  against the hosted project before the phase is signed off.
- Parity requirement: `auto_expose_new_tables = false` in `supabase/config.toml`, matching
  the hosted project setting.
- Fixtures are created with the service role; every assertion runs through `anon` or
  `authenticated`. Asserting with `service_role` proves nothing, because it bypasses RLS.
- Each run uses a unique suffix and a teardown step so the hosted project stays clean.
- Practical subset from §3.2.

### 6.2 E2E

Sign-in persists across refresh; protected page accessible; unauthenticated redirected;
student blocked from a teacher-only route.

## 7. Non-goals (Phase 01)

No R2 upload, no Dictation UI, no progress dashboard, no password-reset/email flows beyond
Supabase defaults. Additionally deferred:

- Teacher/admin reading or editing other users' profiles → Phase 04.
- Teacher reading student `attempts` → Phase 05 (progress aggregation).
- `SECURITY DEFINER` role helper → Phase 04, and only if §3.1's reasoning no longer holds.
