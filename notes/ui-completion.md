# Usable learning and teaching UI

Delivered the phase-04 content workflow and phase-05 learning/progress workflow together because the requested self-testing journey needs both ends: teachers prepare and publish a lesson, then students find it, practice, and review their saved results.

## Files created or changed

- Shared workspace: `src/components/app-shell.tsx`, `app-nav.tsx`; protected and teacher `layout.tsx`, `loading.tsx`, and `error.tsx`; global `not-found.tsx` and `globals.css`.
- Public entry: login page and about page, plus dictation result/retry UI in `DictationExercise.tsx`.
- Learning: dashboard, course/skill pages, history/detail pages, `src/features/learning/`, unit tests, and `tests/e2e/learning.spec.ts`.
- Teaching: teacher library, course/skill forms, exercise editor/preview, JSON import, `src/features/content/`, tests, and `tests/e2e/content.spec.ts`.
- Media authorization/finalization: `src/lib/media/actions.ts`, `register.ts`, their tests and fixtures, audio catalog page, and media E2E fixtures.
- Database types, existing integration fixtures, cleanup script, CLI import/validation scripts and tests, package scripts, smoke tests, lint/temp ignores, README, manual guide, and phase completion reports.
- Existing user changes to `AGENTS.md` and `.opencode/` were left in place.

## Database migrations

Both migrations are applied to the linked Supabase project and confirmed in remote history:

- `20261108211441_content_owner_authorization.sql`: teacher-owned drafts, private answer keys, privileged publication, protected creator columns.
- `20261108211839_serialize_dictation_publication.sql`: service-only snapshot publication and draft-content locking to reject stale validation and concurrent published edits.

## Verification

Checks ran with pnpm 12.6.0 and official Node 22.23.0. A temporary executable and test caches are in ignored `.tmp/`; no dependency or lockfile change was needed.

- `pnpm lint`: passed.
- `pnpm typecheck`: passed, including `next typegen`.
- `pnpm test`: 273 passed in 21 files (baseline 238 tests).
- `RUN_INTEGRATION=1 pnpm test:integration`: 64 passed in 7 files, against real anonymous/authenticated sessions; includes owner boundaries and publication concurrency.
- CLI read-only validation against existing registered content passed; malformed timings were rejected. Seven CLI unit tests verify role/ownership, draft-only import, and duplicate safety.
- Responsive dashboard screenshots were visually inspected at desktop and 390px width; the mobile check also asserts no horizontal document overflow.
- Supabase security advisor: no errors; only the already documented leaked-password-screening warning remains.
- `pnpm build`: passed on Node 22.23.0 with all 22 application routes compiled.
- `E2E_AUTH=1 E2E_MEDIA=1 E2E_DICTATION=1 PLAYWRIGHT_BASE_URL=http://localhost:3000 pnpm test:e2e --workers=1`: 36 passed, 1 optional seeded-account test skipped (its dedicated credentials were not configured). Provisioned teacher login, full browser create/attach/publish/student access, playback and renewal failures, grading/persistence, ownership, responsive navigation, and history all passed. Test data cleanup completed.
- `git diff --check`: passed. No dependency or lockfile changes.

The first browser runs caught an exact-label selector mismatch and an unscoped alert selector matching Next's route announcer; both tests were corrected and the full final run passed. Earlier integration fixtures were updated to prepare content as drafts under the new ownership/publication guards. No failed check remains outstanding.

## Limits and choices

- Local implementation only; no deployment was requested or performed.
- Accounts still require provisioning, consistent with closed public registration. Sign in with an existing account.
- Exercises belong to skills in the existing schema, so courses sharing a skill share that skill's exercises.
- Import creates a reviewable draft referencing an existing registered recording; publishing remains an explicit browser action.
- Teacher preview plays signed audio in the protected editor. Interactive student grading preview is available after publication. No automatic transcripts or waveform editor were added.
- Prior attempts remain saved; a transcript with submitted answers cannot be changed through the editor. New grading content requires a new exercise.
- One pre-existing creator-less seed recording remains intentionally intact. Disposable fixtures left during an interrupted verification run were identified by their exact test keys and removed in object-before-metadata order.

See `docs/manual-testing.md`, `notes/phase-04-completion.md`, and `notes/phase-05-completion.md` for the user journeys and per-phase details.
