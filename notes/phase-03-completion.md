# Phase 03 implementation status — live acceptance blocked

**Not complete.** Implementation and tests exist, but a real seeded exercise, playback, submission,
persisted regrade and live RLS acceptance have not been verified. Earlier probes found Supabase DNS
`ENOTFOUND` and Docker Desktop's Linux engine unavailable. This gate reports fetch failures, not an
independent DNS diagnosis. No hosted schema change, reset or provisioning was attempted.

## Final review fixwave — 2026-11-05

Seed preflight now refuses answer/transcript or scoring configuration changes when an item has
historical answers, before any unpublish, database write or object write. Same keys remain a no-op
and items without history remain editable. This is an operator-side preflight, not a transaction or
concurrency lock; concurrent submission or seeding remains a limitation. The upload selector now
uses exercise IDs, and the foreign-answer RLS, cleanup and directory-index fixtures were strengthened.
No migration or dependency was added. The new persisted regrade and same-slug browser regressions
are authored but remain unverified against live services.

Fresh Node 22.23.3 / pnpm 12.6.0 gate: lint, typecheck and build passed; unit tests passed
17 files / 238 tests; focused seed and boundary tests passed 2 files / 30 tests. Ungated E2E
passed 2 and skipped 30; its global teardown reported a media cleanup fetch failure and stopped
before account cleanup. Integration discovery passed with all 58 tests skipped. No enabled live
suite was retried against the previously blocked environment. Phase 03 remains incomplete and the
pending migration and cleanup instructions below remain in force.

## Files changed in Phase 03

Compared with Phase 02 base `e9b93f2` through implementation `c8628b9` (A = added, M = modified):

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
A	tests/e2e/dictation.spec.ts
```

This status task additionally changes `README.md`, `docs/data-model.md`,
`docs/superpowers/specs/2026-10-12-phase-03-dictation-engine-design.md`,
`notes/future-work.md`, and creates this report. No dependencies were added.

## Migrations

- `20261011184948_exercise_provenance_and_slug_uniqueness.sql`: provenance and widened
  `(skill_id, slug, exercise_type)` uniqueness. Task 1 previously reported local replay and hosted
  push; this gate did not reverify either environment.
- `20261105015422_protect_graded_attempt_answers.sql`: inherited RLS hole fix preventing owners
  modifying graded answers or adding answers to submitted attempts. **Not applied or live-tested**;
  earlier owner-write policies could invalidate saved grades. Apply via CLI only on an authorized
  reachable target; test as authenticated, not service role for assertions.

## Full gate — 2026-11-05

From the repository root with `export PATH="/c/Users/admin/AppData/Local/Temp/opencode/node-v22.23.3-win-x64:$PATH"`;
`node -v` printed `v22.23.3`, `pnpm -v` printed `12.6.0`. Complete untruncated output is retained
in ignored `.superpowers/sdd/2026-10-12-phase-03-dictation-engine/task-13-*.log`.

| Exact command | Exit | Result |
|---|---:|---|
| `pnpm lint` | 0 | ESLint clean |
| `pnpm typecheck` | 0 | Next typegen and TypeScript passed |
| `pnpm test` | 0 | 17 files, 236 tests passed; integration excluded |
| `pnpm build` | 0 | Next 16.3.6 build, 11 static pages generated |
| `RUN_INTEGRATION=1 pnpm test:integration` | 1 | 6 suites failed setup, 57 tests skipped; fetch failures, no live assertions |
| `E2E_DICTATION=1 pnpm test:e2e` | 1 | 1 failed setup, 8 did not run, 20 skipped, 2 smoke passed; no dictation browser assertions |
| `pnpm test:e2e:cleanup:all` | 1 | media cleanup fetch failed; stopped before account sweep; debris status unknown |
| `grep -rlo "R2_SECRET_ACCESS_KEY\|R2_ACCESS_KEY_ID\|R2_ACCOUNT_ID\|sb_secret_" .next/static/` | 1 | no matching filenames; expected no-match exit, not a secret-value scan |

Playwright global teardown also reported media cleanup fetch failure and stopped before deleting
accounts. An interrupted remote request could have created debris. Do not delete accounts manually
before cleanup succeeds. The ungated `pnpm test:e2e` previously reported 2 passed and 28 skipped;
it is not evidence for dictation. Task 12 previously discovered 31 tests (9 dictation).

## Seed and operational limits

The tracked original/owned content uses stable key
`courses/b1-preliminary/LISTENING/listening-dictation-001/audio/6f1c9a30-5b2e-4d18-9a47-3e8c1b7d2042.wav`.
Task 5's local Windows synthesis produced 8567 ms and segments 0–2954, 2954–5728 and
5728–8567 ms; timings and transcript hashes are generated, not hardcoded source timing. It
reported `pnpm seed:content` twice blocked at the first database lookup, so remote existence,
idempotence and actual audio remain unverified. Seed refuses obsolete item positions rather than
risk cascading away history; concurrent R2/database writes are not transactionally serialized.
Windows System.Speech has no documented cross-platform alternative.

The three writes are not transactional. Failure after answer insertion can leave an unsubmitted
attempt with owner-readable post-grading feedback even if the final attempt update fails. No
transcript is returned by the action on that failure, but partial feedback is not inert or secret.
Abandoned-attempt TTL, discovery, double submits and enrollment-gated playback remain future work.

Punctuation normalization removes Unicode category P only, not symbols. LCS awards full precision
matched expected-word ratio; extras appear in the diff but do not lower score or `isCorrect`. These
are intentional limitations, not positional scoring or precision rounding. Player retry, renewal,
stop, unmount and overlap E2E cases were authored but not exercised. The unmount test uses internal
`window.next.router` in the installed Next browser build, including production, and is
version-sensitive; Flight response simulation and bounded observations are also unverified.
Upload option identity now uses the exercise ID, including for same-slug types; the live browser
regression remains unverified. Catalog tie order is unstable; other minor test gaps are retained in
`notes/future-work.md`.

## Deviations from design §7 and phase scope

**7.1 Apostrophes:** the older scoring draft simultaneously preserves apostrophes and requires
`don't` equivalent to `dont`. The approved normative-table resolution strips all Unicode punctuation,
including apostrophes, when configured; symbols remain. Tests exercise this, but live flow does not.

**7.2 Alignment:** deterministic LCS replaces the draft's ambiguous LCS-or-simple-diff choice;
full binary64 precision is persisted, with stable item order for reproducibility. Extras do not
change exactness under the approved formula, even though earlier prose implied otherwise.

**7.3 Error delivery:** the page uses not-found; the server action returns an inline error to retain
student input instead of navigating away. Auth and visibility are still enforced server-side.

**7.4 Direct R2 seed:** the operator script writes R2 directly because the Phase 02 upload action
requires a browser. It validates a stable tracked key and generated timing/hash binding and derives
WAV duration locally; it reconciles content and can replace its own changed audio. It is a trusted
operator path, not the browser MIME/size pipeline. Real reconciliation is not verified.

**7.5 Provenance:** columns were added despite silence in the phase brief. `permission_status`
defaults to `unknown` rather than silently asserting rights; Phase 04 enforcement remains pending.

**7.6 Guards:** zero items, missing keys and omitted answers are handled explicitly to prevent
invalid means and selective grading. Additional size/matrix bounds protect grading. Empty exercise
loading also fails closed. Unit tests do not substitute for real database verification.

**7.7 Feature location:** implementation lives under `src/features/exercises/dictation`, rather
than Phase 02's media library, following the phase's component boundary.

**Identity prerequisite and RLS:** widening uniqueness required changing Phase 02's
`resolveUploadTarget`, upload action/catalog and UI to include exercise type; without it same-slug
types make `maybeSingle` ambiguous. The inherited answer-write RLS fix adds a second migration and
integration tests, but remains unapplied. Both are necessary prerequisites, not unrelated redesigns.
The seed uses deterministic segment IDs and generated timing files, not random keys/authored timings.
Client-safe component and server-action imports are allowed by the boundary test rather than an
unworkable types-only rule. Inline result rather than a separate result page follows approved UX.

## Remaining gate

Restore authorized reachable Supabase and R2 access and Docker as needed; check migration status,
apply the pending migration via `supabase db push` only to the intended authorized target, rerun the
full enabled integration suite and E2E, seed twice and verify database/R2 no-op and actual playback,
then run safe `pnpm test:e2e:cleanup:all`. Resolve failures and rerun the entire Node 22 gate before
marking Phase 03 complete. Do not assume a successful local-only run proves hosted RLS.
