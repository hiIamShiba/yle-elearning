# Spec — Authentication and Data Model (Phase 01)

Status: draft (write finalized policy matrix when Phase 01 starts).  
Scope source of truth: `phases/phase-01-auth-database.md`, `docs/data-model.md`, `docs/security.md`.

## 1. Identity and roles

- Supabase Auth with cookie-based SSR (`@supabase/ssr`).
- Roles on `profiles.role`: `student` | `teacher` | `admin` (text + CHECK, per data rules).
- Profile row created for every new auth user (trigger or server-side upsert on first session).
- Authentication ≠ authorization: every protected action verifies identity **and** role/ownership server-side; RLS is the database boundary.

## 2. Tables (DDL checklist)

Migrations create, in dependency order:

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

Rules: UUID PKs, explicit FKs, UTC `TIMESTAMPTZ`, enums only for stable closed sets (role uses CHECK per data-model), JSONB only for type-specific config.

## 3. RLS policy matrix (to finalize at phase start)

Legend: R = select, I = insert, U = update, D = delete. ✅ allowed, ❌ denied (no policy = deny by default when RLS on).

| Table | anon | student (own) | student (other) | teacher | admin |
|---|---|---|---|---|---|
| profiles | ❌ R | ✅ R/I/U own | ❌ | ✅ R (manage U role? admin only) | ✅ R/I/U |
| courses (published) | ✅ R published | ✅ R published | ✅ R published | ✅ R + content U if authorized | ✅ full |
| courses (unpublished) | ❌ | ❌ | ❌ | ✅ if authorized | ✅ full |
| skills | ✅ R | ✅ R | ✅ R | ✅ R | ✅ full |
| course_skills | ✅ R via published course | ✅ R | ✅ R | ✅ R | ✅ full |
| exercises (published) | ✅ R published | ✅ R published | ❌ other's attempts n/a | ✅ content CRUD | ✅ full |
| exercise_items | follows exercise visibility | follows | ❌ | ✅ if authorized | ✅ full |
| answer_keys | ❌ | ❌ **never** | ❌ | ✅ content they manage | ✅ full |
| media_assets | ❌ direct (URLs via server) | ❌ direct | ❌ | ✅ if authorized | ✅ full |
| media_segments | via server only | via server only | ❌ | ✅ if authorized | ✅ full |
| enrollments | ❌ | ✅ own R/I | ❌ | ✅ course scope R | ✅ full |
| attempts | ❌ | ✅ own R/I/U | ❌ | aggregate only (later) / ❌ row R | ✅ full |
| attempt_answers | ❌ | ✅ own via attempt | ❌ | ❌ (unless later needed) | ✅ full |

Phase-01 verification list (from phase doc):

- anon cannot read unpublished protected content;
- students cannot read `answer_keys`;
- students read/write only their own attempts;
- teachers/admins perform intended content operations;
- one student cannot read another student's attempts.

## 4. Session and server API

- Browser: `src/lib/supabase/client.ts`.
- Server: `src/lib/supabase/server.ts` reading auth cookies (Next.js `cookies()`).
- Middleware refreshes session cookies on protected routes.
- Helpers (server-only):
  - `getUser()` → Supabase user or null
  - `getProfile()` → profile row with role
  - `requireAuth()` / `requireRole('teacher' | 'admin')` → redirect or throw
  - ownership checks use the session user id, never a client-supplied `user_id`.

## 5. Seed data

- 6 skills: LISTENING, READING, WRITING, SPEAKING, VOCABULARY, GRAMMAR.
- Course `b1-preliminary` (published=false until content exists).
- Local-only test users for each role (documented, credentials never committed to production).

## 6. Tests

- Integration: RLS matrix rows exercised against local Supabase (practical subset: answer_keys denial, attempt isolation, unpublished read denial).
- E2E: sign-in persists; protected page accessible; unauthenticated redirected; student blocked from teacher-only route.

## 7. Non-goals (Phase 01)

No R2 upload, no Dictation UI, no progress dashboard, no password-reset/email flows beyond Supabase defaults.
