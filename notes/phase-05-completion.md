# Phase 05 — Student learning and progress

## Delivered

- Student dashboard with completed exercises, submitted attempts, average accuracy, a next-practice action, courses, and recent activity.
- Published course catalog, course skill pages, and published dictation exercise lists with not-started, in-progress, completed, and best-score states.
- Complete saved attempt history, individual results with saved responses and word feedback, and an obvious retry link.
- Progress derives from attempts; no mutable progress table or field was added.
- Session-scoped data loading uses five parallel queries and pages through PostgREST's row limit. No per-course or per-exercise queries are performed by the main dashboard.
- Identity is required server-side, attempts are explicitly scoped to that identity, and all reads use the session client and existing RLS. Student browsing explicitly filters published content. No answer keys or privileged client are used.

## Files

- Changed `src/app/(protected)/dashboard/page.tsx`.
- Added `src/features/learning/loader.ts`, `progress.ts`, `components.tsx`, and progress unit tests.
- Added `/learn`, `/learn/courses/[courseSlug]`, `/learn/courses/[courseSlug]/[skillCode]`, `/history`, and `/history/[attemptId]` page modules.
- Added `tests/e2e/learning.spec.ts`.
- Added `docs/manual-testing.md` for the browser testing path.

## Database migrations

None. The existing relational model and RLS support these read-only views.

## Validation

- `pnpm typecheck` passed after generating all route types.
- Scoped ESLint on learning features, pages, and the E2E file passed.
- `pnpm test -- src/features/learning/__tests__/progress.test.ts`: 3 passed. Covers repeat attempts, best scores, zero scores, incomplete attempts, score normalization, and empty progress.
- With `E2E_AUTH=1` and `PLAYWRIGHT_BASE_URL=http://localhost:3000`, `pnpm test:e2e tests/e2e/learning.spec.ts --workers=1`: 2 passed against the configured Supabase project. Covers published-only browsing, best score, reload persistence, all attempts, detail/retry, and denial of another student's results.
- Final repository-wide gate passed on Node 22.23.0 and pnpm 12.6.0: lint, typecheck, 273 unit tests, production build, 64 database integration tests, and 36 live browser tests (1 optional seeded-account test skipped). Desktop/mobile dashboards were visually inspected; the mobile browser test verifies no horizontal overflow. See `notes/ui-completion.md` for the complete report.

## Limitations and deviations

- The existing domain attaches exercises to skills, not directly to courses. Courses assigned the same skill therefore share that skill's exercise catalog. No new content-assignment model was introduced.
- Aggregate accuracy is the arithmetic mean of graded attempt percentages. Retrying an exercise contributes another attempt to that average, while completed exercises are counted once and best score uses the maximum.
- Dates are explicitly labeled UTC. History remains available when an exercise is unpublished, using a generic title if the session can no longer read its metadata.
- Saved detail feedback comes from the owner's stored attempt answers, never from live answer keys. The original transcript is not reconstructed from current content.
- No phase-05 specification deviations beyond the documented interpretation of aggregate accuracy.
