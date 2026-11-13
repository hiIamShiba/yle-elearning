# Phase 06 classroom implementation and launch status

The classroom implementation is deployed at [yle-elearning.vercel.app](https://yle-elearning.vercel.app).

## Delivered

- Teacher-owned groups, provisioned-email membership, published Dictation assignments, a results roster including students awaiting submission, and latest submitted percentages.
- Dashboard assignment entry points, saved result links and explicit retry links that create a new attempt even when answers are identical.
- Atomic grading persistence with a private receipt, concurrency serialization, payload conflict rejection and snapshot validation. A lost response can be retried without duplicating an attempt.
- Assigned item and transcript protection. Unpublishing retires a lesson while preserving historical results.
- Anonymous, unrelated-student and second-teacher isolation. A teacher demotion revokes classroom management.
- Safe disposable-classroom cleanup before media, exercises and accounts.
- Node 22 deployment declaration, deployment exclusions, operational instructions and classroom rehearsals.

## Files

New application files are the classroom actions, forms and queries in `src/features/classroom/`, teacher group and assignment routes, the student assignment route, the Dictation retry link and submission receipt helper. Changes also cover dashboard, history, exercise route, teacher workspace, learning components/loader, dictation action/player and Supabase types.

New tests cover classroom actions, receipt safety, classroom RLS, RPC execution denial, cleanup ordering and the four/ten-student browser rehearsal. Existing dictation action, boundary and regrade tests were updated.

Operational changes include `scripts/cleanup-classrooms.ts`, its media-cleanup integration, `.vercelignore`, `.gitignore`, `.env.example`, `package.json`, README, current implementation-plan status, the classroom pilot plan, manual testing guide and deployment guide.

## Migrations

Applied locally and to the linked hosted Supabase project with the Supabase CLI.

- `20261111180000_classroom.sql` creates groups, memberships, assignments, attempt linkage and scoped roster functions.
- `20261111184407_atomic_dictation_submission.sql` creates private receipts, transactional submission functions and assigned-content protection.

## Verification

Commands run include `supabase migration up --local`, `supabase db push --dry-run`, `supabase db push`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `RUN_INTEGRATION=1 pnpm test:integration`, and the live-service `pnpm test:e2e --workers=1` suites. The classroom spec also ran separately with four and ten learners.

Vitest initially encountered a sandbox temporary-directory path error. Pointing TEMP and TMP at ignored `.tmp/` resolved it. A boundary test initially rejected the new browser receipt storage. The final helper stores only a UUID and SHA-256 digest, has focused regression coverage and a narrow allowance in that boundary test.

- Node 22.23.0 and pnpm 12.6.0.
- Lint and typecheck passed.
- Unit tests passed, 282 tests. The unit count increased from the previous 273.
- Local database integration suite passed, 71 tests.
- Hosted database integration suite passed, 71 tests. Two additional anonymous/authenticated RPC execution tests passed separately, for 73 integration tests total.
- Four students and one teacher passed the live browser rehearsal in 55.5 seconds.
- Ten students and one teacher passed the concurrent rehearsal in 55.7 seconds. Repeated playback, expiring URL renewal, concurrent submissions, duplicate resend, deliberate retakes, history and per-student teacher results passed.
- Browser fixtures were removed in foreign-key order. The pre-existing creator-less seed recording is preserved.
- Full live-service Playwright gate passed with auth, media, Dictation and classroom enabled, 37 passed and one optional seeded-account test skipped because its dedicated credentials were unset. The run took 3.1 minutes.
- Production build passed with Node 22, compiling the new group and assignment routes. The dev server was stopped before building to avoid concurrent writes to generated output.
- `git diff --check` passed.

## Decisions and launch gaps

The linked B1 Preliminary course was published. Its original owned three-segment Dictation is available. The legacy `manual-test-published` exercise with unknown permission was returned to draft.

All rehearsal users were disposable, as requested. The real roster will be selected later. Submitted means graded and saved. No started status is inferred from a local text draft. Teacher results refresh on page reload.

Production deployment was authorized and performed on 14 November 2026. Vercel project `hiiamshibas-projects/yle-elearning` uses Node 22 and pnpm 12.6.0. Seven required environment values were configured, with browser-safe values stored as configuration and the remaining values stored as secrets. The remote production build completed successfully in 46 seconds.

Supabase site URL and auth redirect allowlist now include the production domains. A scoped configuration push changed only those two properties. R2 CORS now permits GET, PUT and HEAD from localhost and the two production aliases. Signed partial audio responses returned HTTP 206 with the correct production allow-origin header.

The first deployed classroom rehearsal passed with one teacher and four students in 2.4 minutes. Runtime-log inspection returned zero error records during that rehearsal.

The production ten-student rehearsal also passed in 2.2 minutes, including concurrent playback and submission, repeated-request deduplication, deliberate retakes and saved results. These are end-to-end rehearsal times including account sign-in and teacher setup. Per-query database timings and aggregate bandwidth consumption were not exported by this run.

The full deployed suite ran with auth, media, Dictation and classroom enabled. It passed 36 tests and skipped one optional credential-dependent test. One synthetic cancellation test timed out at Playwright's response-completion wait. Its test harness now buffers the real successful action response and uses a bounded browser receipt check, preserving the assertion that Stop prevents late playback. The corrected test passed twice on production, in 11.2 and 8.8 seconds. The complete suite was not rerun after that test-only correction. Lint and typecheck passed again. Application code and the deployed build were unchanged by this correction.

Production teacher creation, real audio upload and attachment, validation, publication and student playback all passed. Vercel runtime error queries returned zero records during verification. R2's public development URL is disabled and no public bucket domains are configured.

Deployment commands included `pnpm dlx vercel link`, protected `vercel env add` inputs, `vercel deploy --prod`, `vercel inspect`, scoped `supabase config diff/push`, and `wrangler r2 bucket cors list/set`. Rehearsal users, uploads and classroom rows were cleaned up.

The Supabase backup listing returned no available backups and PITR disabled. Manual exports and original audio retention are required for operational recovery. The rollback target and command are recorded in the deployment guide. A first deployment has no older production release to restore.

GitHub repository integration failed with the current Vercel account's access. CLI deployments work. Automatic deployments from repository pushes remain pending repository integration.

The publication/assignment model remains based on the existing skill-owned exercises. Groups and assignments add the classroom scope. A second exercise type remains Phase 07 work.

## Release preparation

On 14 November 2026, the final checkout passed lint, typecheck, 282 unit tests and the production build on Node 22.23.0. The complete local browser gate was rerun with auth, media, Dictation and classroom enabled after the cancellation test correction. It passed 37 tests in 3.4 minutes, with one optional seeded-account test skipped. Disposable fixtures were cleaned up successfully.

Implementation files were normalized to LF and checked for trailing whitespace and credential patterns. The changes were grouped into commits for agent configuration, database/grading, classroom UI/tests, fixture cleanup and deployment documentation. The unrelated untracked `logo.jpg` was preserved locally.
