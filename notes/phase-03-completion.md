# Phase 03 completion - 2026-11-08

**Complete against the intended hosted target**, at implementation HEAD `b36facacde83accaf0d4478ae8801923a785d6a2`. A real seeded exercise, R2 playback, submission, persisted grading and regrading, and authenticated RLS were exercised. The local database is a separate target: migration `20261105015422` remained pending there when last checked; local migration completion is not claimed.

Earlier 2026-11-05 attempts were blocked by service fetch failures, and a later live browser run failed three dictation assertions. Those are historical failures, not passing evidence. Subsequent fixes scoped alert locators to items and reconciled a native audio error occurring before hydration via the player callback ref. A further auth test fix restricted the optional seeded-teacher skip to that test, allowing both provisioned role checks to run. The final controller gate supersedes the blocked status and earlier incomplete 29-pass/3-skip run.

## Files changed in Phase 03

Compared with Phase 02 base `e9b93f2` through implementation `b36faca` (A = added, M = modified):

```text
M	.env.example
A	content/b1-preliminary/listening-dictation-001.json
M	docs/data-model.md
M	package.json
A	scripts/__tests__/seed-content.test.ts
A	scripts/__tests__/seed-workflow.test.ts
A	scripts/make-dictation-audio.ps1
A	scripts/seed-content.ts
A	src/app/(protected)/learn/exercises/[exerciseId]/page.tsx
M	src/app/(teacher)/teacher/audio/upload-form.tsx
A	src/features/exercises/dictation/DictationExercise.tsx
A	src/features/exercises/dictation/DictationItem.tsx
A	src/features/exercises/dictation/DictationPlayer.tsx
A	src/features/exercises/dictation/DiffView.tsx
A	src/features/exercises/dictation/__tests__/actions.test.ts
A	src/features/exercises/dictation/__tests__/answer-write-rls.integration.test.ts
A	src/features/exercises/dictation/__tests__/boundary.test.ts
A	src/features/exercises/dictation/__tests__/dictation-rls.integration.test.ts
A	src/features/exercises/dictation/__tests__/loader.test.ts
A	src/features/exercises/dictation/__tests__/normalization.test.ts
A	src/features/exercises/dictation/__tests__/regrade.integration.test.ts
A	src/features/exercises/dictation/__tests__/scoring.test.ts
A	src/features/exercises/dictation/actions.ts
A	src/features/exercises/dictation/loader.ts
A	src/features/exercises/dictation/normalization.ts
A	src/features/exercises/dictation/scoring.ts
A	src/features/exercises/dictation/types.ts
A	src/lib/exercises/__tests__/schema.integration.test.ts
M	src/lib/media/__tests__/actions.test.ts
M	src/lib/media/__tests__/upload-selection.test.ts
M	src/lib/media/actions.ts
M	src/lib/media/register.ts
M	src/lib/media/upload-selection.ts
M	src/lib/supabase/database.types.ts
A	supabase/migrations/20261011184948_exercise_provenance_and_slug_uniqueness.sql
A	supabase/migrations/20261105015422_protect_graded_attempt_answers.sql
M	tests/e2e/auth.spec.ts
A	tests/e2e/dictation.spec.ts
M	tests/e2e/media.spec.ts
```

Other phase documentation changes: `README.md`, `docs/data-model.md`,
`docs/superpowers/specs/2026-10-12-phase-03-dictation-engine-design.md`,
`notes/future-work.md`, and this report. No dependencies were added.

## Migrations

- `20261011184948_exercise_provenance_and_slug_uniqueness.sql` adds provenance and `(skill_id, slug, exercise_type)` uniqueness.
- `20261105015422_protect_graded_attempt_answers.sql` protects graded answers and submitted attempts. Following linked schema inspection and dry run, the controller applied it to the intended hosted target with `supabase db push --linked --skip-vault --yes`; linked history showed all 11 migrations applied. The local target remained pending at last observation. No new migration was added during acceptance.

## Controller full gate - 2026-11-08

From the repository root, Node `v22.23.3` and pnpm `12.6.0`; controller used the configured intended hosted Supabase and R2 services. The following are recorded controller results, not a fresh service rerun for this documentation update.

| Command | Exit | Result |
|---|---:|---|
| `pnpm lint` | 0 | ESLint passed |
| `pnpm typecheck` | 0 | Next type generation and TypeScript passed |
| `pnpm test` | 0 | 17 files, 238 unit tests passed |
| `pnpm build` | 0 | Production build passed |
| `RUN_INTEGRATION=1 pnpm test:integration` | 0 | 6 files, 58 hosted integration tests passed, including authenticated RLS and persisted regrade |
| `E2E_AUTH=1 E2E_MEDIA=1 E2E_DICTATION=1 pnpm test:e2e` | 0 | 32 discovered: 31 passed, 1 optional skip; all 9 dictation tests and both provisioned student/teacher role checks passed; media upload, playback and same-slug selector passed |
| `pnpm test:e2e:cleanup:all` | 0 | Rerun found zero matching test users and removed zero owned objects, rows or catalog entries |
| `pnpm seed:content` | 0 | Same exercise, 3 items, 0 changes |
| `grep -rlo -E 'R2_SECRET_ACCESS_KEY\|R2_ACCESS_KEY_ID\|R2_ACCOUNT_ID\|sb_secret_' .next/static/` | 1 | Expected no matching filenames; marker-only scan, not a secret-value audit |
| `git diff --check` | 0 | No whitespace errors at controller gate |

The one skipped E2E is `role gate` / `admits the seeded teacher account`: the required pair `E2E_TEACHER_EMAIL` and `E2E_TEACHER_PASSWORD` was not configured. It is an optional seeded-account check, not a core acceptance failure; independently provisioned student and teacher role cases passed.

Initial successful seed reported 13 changes; the next and controller rerun reported zero. A read-only check showed three items, keys and segments, references intact, an owned published exercise and ready asset. Global teardown cleaned media before removing six prefixed users. The later cleanup rerun found no remaining matching users or owned test resources; this is not a claim of zero total assets. One unattributed asset is the tracked original/owned seed and was intentionally preserved. The cleanup warning incorrectly describes it as unreachable solely because its creator is null. Node also emitted `MODULE_TYPELESS_PACKAGE_JSON` warnings; neither warning was broadly suppressed or fixed.

## Operational limits

The seed refuses obsolete item removal and changes to answers/scoring with history; preflight is not a transaction or concurrency lock, and concurrent seeding/submission or R2/database writes are not serialized. Three grading writes are also not atomic: failure after answer insertion can leave an unsubmitted attempt with owner-readable post-grading feedback even if the final update fails. Double submit may create multiple attempts. Regrade fixture partial-seed cleanup remains a minor test follow-up.

Playback is not enrollment-gated, direct URL is required for discovery, and abandoned attempts are not reaped. Windows System.Speech is required to regenerate seed audio. Punctuation normalization removes Unicode category P, not symbols; LCS uses full precision and extra words do not reduce score or `isCorrect`. The player unmount test depends on internal `window.next.router`; Flight response simulation and bounded timing observations are version-sensitive rather than proofs of every timing. See `notes/future-work.md` for these and other open work.

## Deviations from design §7 and phase scope

**7.1 Apostrophes:** the older scoring draft simultaneously preserves apostrophes and requires
`don't` equivalent to `dont`. The approved normative-table resolution strips all Unicode punctuation,
including apostrophes, when configured; symbols remain. Unit tests exercise this rule.

**7.2 Alignment:** deterministic LCS replaces the draft's ambiguous LCS-or-simple-diff choice;
full binary64 precision is persisted, with stable item order for reproducibility. Extras do not
change exactness under the approved formula, even though earlier prose implied otherwise.

**7.3 Error delivery:** the page uses not-found; the server action returns an inline error to retain
student input instead of navigating away. Auth and visibility are still enforced server-side.

**7.4 Direct R2 seed:** the operator script writes R2 directly because the Phase 02 upload action
requires a browser. It validates a stable tracked key and generated timing/hash binding and derives
WAV duration locally; it reconciles content and can replace its own changed audio. It is a trusted
operator path, not the browser MIME/size pipeline. Live seeding and subsequent no-op reconciliation were verified.

**7.5 Provenance:** columns were added despite silence in the phase brief. `permission_status`
defaults to `unknown` rather than silently asserting rights; Phase 04 enforcement remains pending.

**7.6 Guards:** zero items, missing keys and omitted answers are handled explicitly to prevent
invalid means and selective grading. Additional size/matrix bounds protect grading. Empty exercise
loading also fails closed. Database-backed integration tests also ran against the hosted target.

**7.7 Feature location:** implementation lives under `src/features/exercises/dictation`, rather
than Phase 02's media library, following the phase's component boundary.

**Identity prerequisite and RLS:** widening uniqueness required changing Phase 02's
`resolveUploadTarget`, upload action/catalog and UI to include exercise type; without it same-slug
types make `maybeSingle` ambiguous. The inherited answer-write RLS fix adds a second migration and
integration tests, and was applied and verified on the hosted target. Both are necessary prerequisites, not unrelated redesigns.
The seed uses deterministic segment IDs and generated timing files, not random keys/authored timings.
Client-safe component and server-action imports are allowed by the boundary test rather than an
unworkable types-only rule. Inline result rather than a separate result page follows approved UX.
