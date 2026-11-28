# Role Workspaces & Course Authorization Completion

Implementation summary for `docs/role-workspaces/specification.md` and `docs/role-workspaces/implementation.md`.

## Delivered

- **Course-scoped content & enrollment authorization:**
  - Exercises (`exercises.course_id`) and class groups (`classroom_groups.course_id`) are now non-null and course-scoped, with uniqueness enforced on `(course_id, skill_id, slug, exercise_type)` via `exercises_course_skill_slug_type_key`.
  - Course access helper (`src/lib/auth/course-access.ts`), student enrollments (`enrollments`), and teacher course assignments (`teacher_courses`) enforce course-level access across Student, Teacher, and Admin workspaces, RLS policies, media playback signing, and teacher actions.
- **Role-based navigation & dedicated workspaces:**
  - Student home (`/dashboard`), Teacher workspace (`/teacher`), and Admin workspace (`/admin`, `/admin/courses`) with strict role gating and server-side/RLS enforcement.
  - Self-registration disabled on `/signup` ("Accounts are created by an administrator").
  - Teacher group management (`/teacher/groups`), teacher results & attempt inspection (`/teacher/results`, `/teacher/results/[attemptId]`), teacher reports inbox (`/teacher/reports`, `/teacher/reports/[reportId]`), and staff exercise preview (`/teacher/exercises/[exerciseId]/preview`).
- **Completion tracking & delayed answer key release:**
  - Completion status and server-side answer key release gating via `isAttemptCompleted` and database RLS/RPC guarantees so transcripts/answers are not exposed to students prior to completion.
- **Content seeding & backfill tooling:**
  - Updated `scripts/seed.ts`, `scripts/seed-content.ts`, and `scripts/seed-b1-preliminary.ts` to populate `course_id` and assign `teacher_courses`.
  - Added `scripts/backfill-role-workspaces.ts` (with dry-run and idempotent execution modes) to inventory and backfill course mappings, enrollments, teacher assignments, and legacy completion states.

## Migrations

Applied cleanly to both the local Supabase stack (full reset) and the linked hosted Supabase project (`supabase db push`):

1. `supabase/migrations/20261128100000_role_workspaces_foundation.sql` — adds course-scoping columns, `enrollments`/`teacher_courses` structure, and supporting tables/columns.
2. `supabase/migrations/20261128110000_course_authorization_rls.sql` — replaces open/global policies with course-aware RLS for students, teachers, and admins across catalog, media, and learning tables.
3. `supabase/migrations/20261128120000_completion_and_answer_release.sql` — adds completion tracking and gated answer-release enforcement.
4. `supabase/migrations/20261128130000_classroom_course_scope_and_results.sql` — scopes classroom groups to courses and adds teacher results access.
5. `supabase/migrations/20261128140000_role_workspaces_cutover.sql` — enforces `NOT NULL` on `exercises.course_id` and `classroom_groups.course_id`, and replaces partial indexes with `exercises_course_skill_slug_type_key` on `(course_id, skill_id, slug, exercise_type)`.

## Hosted Backfill Inventory & Recovery Notes

Post-push dry-run verification on hosted Supabase (`node --import ./scripts/content-loader.mjs --env-file-if-exists=.env.local scripts/backfill-role-workspaces.ts --dry-run`):

- `courses`: 1
- `exercisesTotal`: 37 (`exercisesAlreadyMapped`: 37, `exercisesAmbiguous`: 0, `exercisesUnmapped`: 0)
- `groupsTotal`: 0
- `studentsTotal`: 1 (`studentsMissingEnrollment`: 0)
- `teachersTotal`: 1 (`teachersMissingCourseAssignment`: 0)
- `attemptsTotal`: 3 (`attemptsQualifyingLegacy`: 1, `attemptsPartialLegacy`: 2)

If any new exercises or groups fail cutover constraints in another environment, inspect ambiguous/unmapped rows with `--dry-run` before running the live backfill, then re-apply `20261128140000_role_workspaces_cutover.sql`. Note that rollback of `20261128140000` requires restoring nullable `course_id` columns and pre-cutover partial unique indexes only if unmapped legacy rows are intentionally reintroduced.

## Major Code & Test Areas

- **Auth & domain helpers:** `src/lib/auth/course-access.ts`, `src/lib/supabase/database.types.ts` (regenerated via `supabase gen types typescript --local`).
- **Workspace UI & routes:**
  - `src/components/app-nav.tsx`, `src/app/(auth)/signup/page.tsx`, `src/app/(protected)/dashboard/page.tsx`
  - `src/app/(teacher)/teacher/page.tsx`, `src/app/(teacher)/teacher/results/page.tsx`, `src/app/(teacher)/teacher/results/[attemptId]/page.tsx`, `src/app/(teacher)/teacher/exercises/[exerciseId]/page.tsx`, `src/app/(teacher)/teacher/exercises/[exerciseId]/preview/page.tsx`, `src/app/(teacher)/teacher/reports/page.tsx`, `src/app/(teacher)/teacher/reports/[reportId]/page.tsx`
  - `src/app/(admin)/admin/courses/page.tsx`
  - `src/features/preview/loader.ts`, `src/features/preview/StaffPreviewWorkspace.tsx`
  - `src/features/admin/`, `src/features/reports/`, `src/features/classroom/`, `src/features/exercises/` (`dispatch-runner.tsx`, `dictation/actions.ts`, `structured/actions.ts`, `vocab/actions.ts`, `test-runner/`)
- **Tests added & updated:**
  - Unit tests: `course-access.test.ts`, `workspace-home.test.ts`, `backfill-role-workspaces.test.ts`, plus updates across dictation, content, media, and content-cli specs (38 files, 334 tests).
  - Integration tests: `src/lib/auth/__tests__/role-workspaces-rls.integration.test.ts` (5 tests), `src/features/exercises/__tests__/answer-release.integration.test.ts` (5 tests), plus updated fixtures across existing RLS, classroom, media, submission RPC, and timed-test specs (13 files, 85 tests).
  - E2E tests: `tests/e2e/role-workspaces.spec.ts` and updated auth, role-workspace, classroom, content, learning, timed-test, and skill-runner specs.
