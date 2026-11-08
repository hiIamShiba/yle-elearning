# Phase 04 — Content management implementation

## Delivered

- Teacher/admin workspace with owned exercise library, draft/published status, course and skill management, and clear entry points to the existing audio workspace.
- Browser dictation draft creation and editing, item ordering/prompts/private transcripts, original-content provenance and permission controls.
- Audio preview on the protected editor; published lessons link to the student renderer.
- Publication checks permission, contiguous positions, transcript/scoring validity, grading limits, ready assets, segment bounds, and recording existence in R2. Drafts cannot be edited while published. Existing grading configuration is preserved on prompt edits; transcripts with saved answers cannot be changed.
- Canonical JSON validation and create-only draft import. Duplicate imports fail safely without replacing content. Imports require an existing course/skill assignment and a registered ready recording owned by the teacher (or an admin).
- Operator commands `pnpm content:validate path/to/file.json` and `pnpm content:import path/to/file.json --actor UUID`. The explicit actor must be an existing teacher/admin. Both run the shared preflight; import creates a draft requiring browser publication. The native loader resolves only the application's fixed `@/` alias; no dependency added.

## Files

- `src/features/content/{schemas,queries,actions,forms,import-dictation,import-form}.ts(x)` and tests.
- `src/app/(teacher)/teacher/page.tsx`, `courses/page.tsx`, `exercises/new/page.tsx`, `exercises/[exerciseId]/page.tsx`, `import/page.tsx`.
- `scripts/content-cli.ts`, `scripts/content-loader.mjs`, CLI tests, and package scripts.
- `tests/e2e/content.spec.ts`; updated the original auth RLS fixture to declare its creating teacher.
- Manual testing instructions in `docs/manual-testing.md`.

## Database

`20261108211441_content_owner_authorization.sql` was applied to the linked project. It restricts draft exercise/item/key writes to the creating teacher or admin, restricts private answer-key reads to owner/admin, and prevents authenticated direct writes to publication or reassignment of creator IDs. The server publication action retains privileged access because R2 checks cannot run in RLS.

`20261108211839_serialize_dictation_publication.sql` was applied to the linked project. Service-only snapshot RPCs compare the database content validated before R2 checks under a parent row lock before publishing. Item and answer-key triggers take the same lock and reject edits while published, including privileged writes. Concurrent draft edits invalidate the snapshot; writes queued behind publication are refused. Snapshot functions are denied to anonymous and authenticated callers. Ready audio finalization is idempotent and preserves the first measured duration; its pending-to-ready update is conditional to prevent concurrent finalizers from overwriting it.

## Verification to date

- `pnpm typecheck`: passed after the teacher UI, preview, and forms were added.
- Scoped ESLint on teacher/content pages and new content E2E: passed.
- `pnpm test -- src/features/content`: 17 tests passed (includes action role boundaries, scoring-settings preservation, schema and publish validation).
- `RUN_INTEGRATION=1 pnpm test:integration -- src/features/content/__tests__/ownership.integration.test.ts`: 3 tests passed against real authenticated sessions after the ownership migration was applied. Assertions cover cross-owner writes, private keys, publication grants, and creator reassignment.
- CLI: seven unit tests, Node 22.23 syntax/type execution, real read-only preflight, and malformed-input rejection passed.
- Publication/media review: five live integration files and 41 tests passed, including stale snapshot rejection, concurrent publication versus incomplete item insertion, public/authenticated RPC denial, published item/key mutation refusal, media boundaries, and existing dictation/regrading regressions. Existing fixtures now prepare children while drafts and publish only after preparation.
- Final complete gate passed on Node 22.23.0 and pnpm 12.6.0: lint, typecheck, 273 unit tests, production build, 64 database integration tests, and 36 live browser tests (1 optional seeded-account test skipped). The browser run includes create → missing-audio validation → attach → publish → student access. See `notes/ui-completion.md` for commands and the full report.

## Limitations and intentional choices

- Publication and import are separate: imports always create a reviewable draft and never auto-publish.
- Course/skill membership follows the existing model: exercises belong to skills and appear in every course with that skill. No new course-exercise join or unrelated model redesign was introduced.
- Item deletion and automatic transcript generation are not included. Existing attempts remain referentially intact; grading-key edits after saved answers require a new exercise.
- Teacher preview uses signed audio and the protected editor's transcripts; interactive student grading preview is available after publication.
- The JSON importer references already registered audio. It does not accept arbitrary storage keys for signing or upload objects itself.
