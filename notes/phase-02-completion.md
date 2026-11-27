# Phase 02 — Completion Note

Status: **complete, with recorded limitations.** Every acceptance criterion is met and verified,
but this phase did not close cleanly: several properties are proven only by hand, one acceptance
criterion depends on a dashboard setting the repository cannot read, and the E2E suite — the only
thing that proves that setting — does not run in CI.

Date: 2026-10-05
Branch: `phase-02-r2-audio` (37 commits from `main` at `d4f5fb5`, including this note and the two
follow-ups that made the documented commands work as written; not pushed)
Spec: `specs/r2-audio-access.md` (final; supersedes the draft of the same name)
Plan: `docs/superpowers/plans/2026-10-04-r2-audio-pipeline.md`
Supabase project: `hbnnihfhhrouwtuicvfs` (hosted) and the local Docker stack
Bucket: `yle-elearning-audio`

## 1. Files created

Migrations:

- `supabase/migrations/20261004140644_media_upload_state.sql`
- `supabase/migrations/20261004150529_media_student_read_policies.sql`
- `supabase/migrations/20261004152129_media_student_read_policy_comments.sql`

Library — `src/lib/media/`, split so that exactly one module talks to R2 and exactly one talks to
the database (`specs/r2-audio-access.md` §3):

- `mime.ts` — MIME allowlist and MIME → extension map
- `limits.ts` — 10 MiB cap, both TTLs, single source of truth
- `object-key.ts` — `buildMediaObjectKey`, `MediaObjectKey`
- `storage.ts` — the only R2 module: `headObject`, `presignUploadUrl`, `presignDownloadUrl`, `deleteObject`
- `register.ts` — the only database module: `resolveUploadTarget`, `finalizeUpload`, `attachMediaToItem`
- `actions.ts` — four `"use server"` entry points
- `errors.ts` — teacher-facing validation copy vs the student-facing generic message
- `upload-selection.ts` — `firstUploadableSelection`, the pure default-cascade rule

Routes:

- `src/app/(teacher)/teacher/audio/{page,upload-form,attach-form,select-field}.tsx`
- `src/app/(protected)/media/play/[mediaAssetId]/page.tsx`

Tooling:

- `scripts/cleanup-media.ts` — object and row cleanup for a killed E2E run
- `local-assets/{.gitkeep,README.md}` — gitignored home for test audio
- `src/lib/media/__tests__/setup-env.ts` — loads `.env.local` for the integration suite

Tests:

| File | Tests |
|---|---|
| `src/lib/media/__tests__/actions.test.ts` | 27 |
| `src/lib/media/__tests__/object-key.test.ts` | 17 |
| `src/lib/media/__tests__/upload-selection.test.ts` | 13 |
| `src/lib/media/__tests__/mime.test.ts` | 10 |
| `src/lib/media/__tests__/r2-boundary.test.ts` | 7 |
| `src/lib/media/__tests__/media-rls.integration.test.ts` | 16 (live database) |
| `tests/e2e/media.spec.ts` | 5 (`E2E_MEDIA=1`-gated) |

Documentation:

- `specs/r2-audio-access.md` — rewritten from draft to final
- `docs/superpowers/plans/2026-10-04-r2-audio-pipeline.md` — the 10-task plan
- `notes/phase-02-completion.md` — this file

## 2. Files changed

- `README.md` — phase table
- `notes/future-work.md` — three items added, none removed
- `docs/data-model.md`, `docs/security.md` — media access and the bucket policy
- `.env.example` — `E2E_MEDIA`, `E2E_EMAIL_PREFIX`, `E2E_SAMPLE_AUDIO`, the cleanup-ordering rule;
  `R2_BUCKET_NAME` corrected to the bucket that exists (§6.4)
- `playwright.config.ts` — loads `.env.local` for the test process, so `E2E_MEDIA=1 pnpm test:e2e`
  works as written (§6.1)
- `.gitignore` — `local-assets/*`
- `package.json` — `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`, `@playwright/test`, `test:e2e:cleanup:media`; `node --env-file-if-exists=.env.local` added to `seed`, `test:e2e:cleanup` and `test:e2e:cleanup:media` (§6.1)
- `scripts/cleanup-e2e-users.ts` — shares the prefix guard
- `src/app/(teacher)/teacher/page.tsx`, `src/app/globals.css` — link to the new page; shadcn ejected CSS
- `src/lib/auth/__tests__/rls.integration.test.ts` — one vacuous test removed, four added (see §4)
- `src/lib/supabase/database.types.ts` — regenerated
- `vitest.integration.config.mts` — the media RLS suite
- 13 tracked text files gained a missing trailing newline (commit `c56fc10`)

## 3. Migrations added

Four, applied to local and hosted with `supabase db push`, never through MCP (Phase 01 established
that `apply_migration` corrupts version prefixes).

1. **`20261004140644_media_upload_state.sql`.** `object_key` → `NOT NULL`; `upload_state text NOT NULL
   DEFAULT 'pending' CHECK (upload_state IN ('pending','ready'))`; and
   `media_assets_object_key_safe`, refusing empty, absolute, trailing-slash, double-slash,
   backslash, `..`-segment and over-512-character keys. Constraints are wrapped in `DO` blocks
   because Postgres has no `ADD CONSTRAINT IF NOT EXISTS`. RLS policies and grants deliberately
   unchanged.

2. **`20261004150529_media_student_read_policies.sql`.** `media_assets_select_published` and
   `media_segments_select_published`, plus `revoke select` on both media tables from `authenticated`
   and regrants of `select (id, mime_type, duration_ms, size_bytes, created_at)` on `media_assets`
   and `select (id, media_asset_id)` on `media_segments`.

   The `media_segments` regrant is **not optional**, which was a defect in the plan rather than in the
   code: a policy expression is evaluated with the caller's privileges, so revoking `select` without
   regranting turns every student read into `permission denied for table media_segments` instead of
   the intended empty result. The plan and `specs/r2-audio-access.md` §8.1 were corrected.

3. **`20261004152129_media_student_read_policy_comments.sql`.** The live
   `comment on table public.media_assets` still described the design this migration replaces, and a
   database comment is what the Supabase dashboard shows. Migrated comments are append-only, so this
   file is the correction.

4. **`20261004221034_media_authenticated_write_revoked.sql`.** Added by the final whole-branch review.
   `revoke insert, update, delete on media_assets, media_segments from authenticated`, and the two
   `*_write_staff` policies dropped. Phase 01 granted table-level writes and gated them with
   `for all` policies, which cover `DELETE` — so a signed-in teacher could `delete()` an asset
   through PostgREST with no application code involved, cascading the segment away and stranding
   the R2 object irreversibly. The policies were dropped rather than left because a surviving
   `for all` policy turns any future partial re-grant back into a silent `DELETE` grant; the read
   policies (`*_select_staff`) are untouched, and nothing in the application writes media through a
   cookie-scoped client, so no path had to be rerouted.

All four verified as `anon` and `authenticated`. Nothing is asserted through `service_role`,
which bypasses RLS and would pass regardless of whether the policies are correct.

## 4. Acceptance criteria

| Phase-document criterion | Verified by |
|---|---|
| teacher/admin can upload an allowed file via direct-to-R2 | E2E `a teacher uploads audio and attaches it to an item` — a real presigned PUT from the browser |
| student with access can obtain a temporary playback URL | E2E `a student can play audio attached to a published exercise`; integration `sees a published asset row` |
| unauthorized student cannot obtain a protected object's URL | E2E `a student cannot play audio attached to a draft exercise` (exact generic string); 6 of the 8 media RLS tests |
| invalid MIME/size rejected | `mime.test.ts`, `actions.test.ts`, E2E `an oversize file is rejected` |
| private bucket remains private | spec §12.1 probe: unsigned GET → HTTP 400 |
| audio plays in the browser through the returned URL | E2E polls `duration > 0` **and** `error === null` from one evaluation |
| R2 credentials are server-only | `r2-boundary.test.ts` (7 tests); §5 bundle grep below |

`src/lib/auth/__tests__/rls.integration.test.ts` lost one test and gained four. The removed test,
`cannot read media assets`, passed vacuously — it asserted that a student gets nothing from a table
the suite had put no fixtures into, which reads as "students cannot read `media_assets` at all" and
is the negation of what §8.1 now builds. Leaving it would have been live misinformation for exactly
the tasks that followed. It is replaced by `src/lib/media/__tests__/media-rls.integration.test.ts`,
which writes real fixtures and asserts in both directions.

## 5. Commands run

All on portable **Node 22.23.3** (`node -v` → `v22.23.3`, `pnpm -v` → `12.6.0`). The machine's
default `node` is v24, so the PATH prepend is load-bearing.

```text
pnpm lint · pnpm typecheck · pnpm test · pnpm build
RUN_INTEGRATION=1 pnpm test:integration
E2E_MEDIA=1 pnpm test:e2e                        # clean checkout, no exported variables — see §6.1
pnpm test:e2e:cleanup:media
grep -rn "R2_SECRET_ACCESS_KEY\|R2_ACCESS_KEY_ID" .next/static/
```

Verification reads only: `ListObjectsV2`, `GetBucketCors`, PostgREST counts, `auth.admin.listUsers`.

## 6. Tests and results

| Suite | Command | Result |
|---|---|---|
| lint | `pnpm lint` | clean, no output |
| typecheck | `pnpm typecheck` | clean (`next typegen` + `tsc --noEmit`) |
| Unit | `pnpm test` | **103 passed, 9 files, 0 failed, 0 skipped** |
| Integration (hosted DB) | `RUN_INTEGRATION=1 pnpm test:integration` | **34 passed, 2 files, 0 skipped** |
| E2E | `E2E_MEDIA=1 … test:e2e` | **7 passed, 14 skipped** |
| Build | `pnpm build` | clean; 11 routes, including `ƒ /teacher/audio` and `ƒ /media/play/[mediaAssetId]` |

Unit, per file: `actions` 27 · `object-key` 17 · `upload-selection` 13 · `auth-helpers` 13 ·
`schemas` 11 · `mime` 10 · `r2-boundary` 7 · `admin-boundary` 3 · `env` 2. Phase 01 closed at 29
unit tests, so **74 of the 103 are new to this phase**, across five new files.

Integration, per file: `rls.integration` 18 + `media-rls.integration` 16 = **34**.

E2E, 21 collected: **2 smoke passed + 5 media passed, 14 skipped.** The 14 skips are
`tests/e2e/auth.spec.ts`, gated on `E2E_AUTH=1`, which is deliberately off here — Phase 01's suite,
not re-run. They are named as skipped, not counted as green. Every skip printed its reason
(`Set E2E_AUTH=1 to run auth tests against a live project`).

### 6.1 The E2E gate command needed a fix to work as written, and now does

`E2E_MEDIA=1 pnpm test:e2e` originally **failed** on a clean checkout, with a misleading error:

```text
Error: Invalid environment configuration: SUPABASE_SERVICE_ROLE_KEY. Add it to .env.local.
    at getSupabaseAdminClient (src/lib/supabase/admin.ts:36:11)
  2 failed · 14 skipped · 3 did not run · 2 passed
```

`tests/e2e/media.spec.ts` imports `getSupabaseAdminClient` and `deleteObject` into the **Playwright
test process**, and Node does not put `.env.local` into `process.env`. The Next dev server Playwright
starts *does* read it, which is why the browser half worked and the test process did not.

This is the same footgun `notes/future-work.md` records for `pnpm test:integration`, which Task 1
fixed for Vitest with `process.loadEnvFile`. Playwright never got the equivalent fix, so the gate
command documented in `.env.example` did not work as written. `playwright.config.ts` now loads
`.env.local` at config time — before any test file is imported — using Node's own
`process.loadEnvFile`, the same function and the same shape as
`src/lib/media/__tests__/setup-env.ts`: a missing file is tolerated (CI has none, and the media
suite is gated off there) and already-set variables win, because `loadEnvFile` does not override
them. No dependency was added.

With nothing exported:

```text
$ E2E_MEDIA=1 pnpm test:e2e
Running 21 tests using 10 workers
  ok 15 tests\e2e\smoke.spec.ts:9:5 › about page is reachable and describes the platform (355ms)
  ok 16 tests\e2e\smoke.spec.ts:3:5 › home page redirects to the login page (368ms)
  ok 18 tests\e2e\media.spec.ts:777:7 › the upload guard › an oversize file is rejected (3.3s)
  ok 17 tests\e2e\media.spec.ts:658:7 › a teacher uploads audio and attaches it to an item (11.6s)
  ok 19 tests\e2e\media.spec.ts:714:7 › a student can play audio attached to a published exercise (2.4s)
  ok 20 tests\e2e\media.spec.ts:753:7 › a student cannot play audio attached to a draft exercise (1.5s)
  ok 21 tests\e2e\media.spec.ts:763:7 › a student cannot reach the upload page (1.7s)
  14 skipped
  7 passed (24.2s)
```

`pnpm test:e2e:cleanup:media` then reported 0 users, 0 objects and 0 rows to remove, so the run's
`afterAll` had already cleaned up after itself.

The same footgun existed one layer out, in all three operator scripts, and is now fixed too. Each
reads `process.env` directly and each was invoked as bare `node scripts/…`, which does not read
`.env.local`, so every one of them failed with a "Copy .env.example to .env.local" error even though
the file was present and complete. The `package.json` scripts now pass
`node --env-file-if-exists=.env.local`, which needs no new dependency and no duplicated loader in
three files. This mattered more than a papercut: `test:e2e:cleanup:media` and `test:e2e:cleanup` are
the backstop for a killed media run, and the media teardown deliberately leaves rows and accounts
behind precisely so that a human can run this pair afterwards in the documented order. A backstop
that cannot start is not a backstop.

The conditional form of the flag is deliberate. `--env-file` **aborts** on a missing file — verified
on this Node 22.23.3, `node --env-file=.env.local.does-not-exist -e …` dies with
`.env.local.does-not-exist: not found` — while `--env-file-if-exists` prints
`… not found. Continuing without it.` and runs. `.github/workflows/ci.yml` invokes neither script
today (lint, typecheck, unit tests and build only), so nothing in CI regresses either way; the
conditional form is chosen so the scripts degrade into their own clear "not set" error rather than a
bare file-not-found, which keeps them usable on a machine where credentials are exported instead.

All three were then verified with nothing exported, each reporting zero removed and exiting 0 — the
media script twice, which is the idempotency check:

```text
$ pnpm test:e2e:cleanup:media
Looking for media created by "e2e-*" users (0 user(s)).
Removed 0 object(s), 0 media_assets row(s), 0 media_segments row(s), 0 exercise_items row(s), 0 exercise(s).

$ pnpm test:e2e:cleanup
Looking for users matching "e2e-*"
Nothing to clean up.

$ pnpm test:e2e:cleanup:media          # second run, idempotency
Looking for media created by "e2e-*" users (0 user(s)).
Removed 0 object(s), 0 media_assets row(s), 0 media_segments row(s), 0 exercise_items row(s), 0 exercise(s).
```

### 6.2 Bucket and database state after the gate

```text
bucket yle-elearning-audio:  0 objects
GetBucketCors:               AccessDenied
courses 1 · skills 6 · course_skills 6
exercises 0 · exercise_items 0 · media_assets 0 · media_segments 0
profiles 1 (teacher-dev@example.com) · auth users 1
enrollments 0 · attempts 0 · attempt_answers 0 · answer_keys 0
```

The bucket is at its seeded baseline of **zero objects** and the database at **1 course, 6 skills,
6 course_skills, 1 user**. The E2E suite's `afterAll` removed every object it created and every row
that named one. `GetBucketCors` still answers `AccessDenied`, exactly as recorded in the ledger's
environment facts.

### 6.3 Secret check

```text
$ grep -rn "R2_SECRET_ACCESS_KEY\|R2_ACCESS_KEY_ID" .next/static/
(no output, exit 1)

$ grep -rlo "R2_SECRET_ACCESS_KEY\|R2_ACCESS_KEY_ID\|R2_ACCOUNT_ID\|sb_secret_" .next/static/
(no output, exit 1)

$ grep -rlo "R2_" .next/static/
(no output, exit 1)          # the bundle contains no R2 identifier at all

$ git check-ignore -v .env.local
.gitignore:31:.env.*    .env.local

$ git ls-files --error-unmatch .env.local
error: pathspec '.env.local' did not match any file(s) known to git

$ git ls-files | grep -i "\.env"
.env.example
```

No R2 credential name, no `sb_secret_` value and no `R2_` token of any kind appears in the client
bundle. `.env.local` is ignored by `.gitignore:31` and untracked; `.env.example` carries
placeholders only.

### 6.4 `.env.example` named a bucket that does not exist; fixed and validated against the schema

```text
.env.example:13   R2_BUCKET_NAME=english-elearning-audio   (before)
.env.example:13   R2_BUCKET_NAME=yle-elearning-audio      (after)
.env.local        R2_BUCKET_NAME=yle-elearning-audio
```

An operator who copied `.env.example` got a bucket name the project has never used, and every R2 call
failed with `NoSuchBucket` — with a green build and no other symptom, which is exactly the failure
the file exists to prevent. A Phase 00 leftover that no task on this branch caught, because the real
`.env.local` always overrode it. Corrected here.

Because a wrong value for a whole phase suggested the file had never been checked against its
schema, every other entry was validated programmatically rather than by eye: the key names in
`src/lib/env.ts`'s `publicEnvSchema` and `serverEnvSchema` were diffed against the keys
`.env.example` assigns, in both directions, and the example's placeholder values were fed through
equivalent Zod schemas.

```text
serverEnvSchema keys not in .env.example: []
publicEnvSchema keys not in .env.example: []
.env.example keys not in either schema: []
public example parses: true
server example parses: true
```

All seven mandatory variables are present, correctly cased, and all seven example values satisfy
their schema — including `NEXT_PUBLIC_SUPABASE_URL=https://placeholder.supabase.co`, which passes
`z.string().url()`. Nothing else in the file disagreed with `src/lib/env.ts`; no other variable was
wrong, missing, or misclassified as optional. The optional variables `.env.example` documents
(`SEED_*`, `RUN_INTEGRATION`, `E2E_*`) are read directly from `process.env` by scripts and specs
rather than through `env.ts`, so the schemas say nothing about them; their names were checked
against the call sites and agree.

## 7. Controller rulings taken during the phase

This phase was executed as a 10-task plan with a per-task review loop. The rulings were made by the
controller **on the human partner's behalf** and were recorded only in the SDD ledger under
`.superpowers/sdd/`, which is gitignored (`*`) and therefore **not part of the permanent record**.
They are reproduced here so a reviewer of this branch can see what was decided and why. Each is
quoted with the cost the controller recorded at the time, because every one of them could have been
wrong.

| # | Ruling | Why / cost if wrong |
|---|---|---|
| 1 | Every subagent in this plan ran on `opencode/space-bunny-free`, overriding the skill's model ladder | The ladder's first pick failed with "Insufficient account funds". Accepted weaker reviews knowingly, because the alternative was no review at all. |
| 2 | `process.loadEnvFile` is the correct Vitest env loader; `loadEnv` from `vitest/config` does not exist in Vitest 5.0.1 | Using the brief's version would have meant adding `vite` as a dependency, which `AGENTS.md` §5 forbids. Cost: quote-stripping differs, which matters only for a quoted value — there are none. |
| 3 | **The plan was wrong, not the implementer**, on the revoke/grant pair in Task 1 | Revoking `select` on `media_segments` with no regrant breaks the very `exists()` the policy depends on. Corrected in the plan and in spec §8.1, which Tasks 5–9 read. |
| 4 | Two Task 1 test rows "asserted falsehoods" and were rewritten | `anon` holds no `select` at all, so it is *denied* rather than returning 0 rows; and a column grant is role-wide, so a teacher client cannot read `object_key`. The original rows could never have passed. |
| 5 | The plan's absolute test counts were replaced by "judge by no pre-existing test lost, not by a number" | The plan quoted "19 integration tests" and "43 unit tests"; both were arithmetic guesses, and Task 1 legitimately removed one vacuous test. Cost: none. |
| 6 | `errors.ts` is kept even though spec §3's module list does not contain it | The §3 list predates the need to separate teacher-facing copy from the student-facing generic message. Cost: one small file to move. |
| 7 | The unit label stays **"10 MB"** while spec §6 and the code comment say "10 MiB" | A teacher reads MB; the exact byte count is interpolated alongside it. Tasks 6 and 9 assert on the substring `MB`. Cost: docs and copy disagree by 4.9%. |
| 8 | Two unreachable guards in `object-key.ts` (`TRAVERSAL_SEGMENTS.has`, `value.includes("%")`) are **kept** | They are constant-true given the regex, but they are an honestly-labelled tripwire against a future loosening of the pattern — the likeliest future edit, since richer slugs are a plausible Phase 04 need. Required alongside: the `%2e%2e` tests must stop reading as coverage of the `%` branch. |
| 9 | `docs/content-spec.md` does **not** contain a dotted exercise slug; the implementer was right to refuse it | A fabricated rationale in the controller's own plan. The implementer anchored the comment to the verifiable reason instead: the builder must agree with `media_assets_object_key_safe`. Plan corrected and committed. |
| 10 | The MIME echo in `mime.ts` should be **truncated, not dropped** | The echo carries real diagnostic value there ("which type did the browser report?") that the segment message lacked. Cost: a cut-off type name on an exotic upload. |
| 11 | The 50-char truncation bound is **not exported** | Behavioural pinning is the right level; exporting a constant so a test can assert the exact boundary adds public API for no safety gain. Cost: an off-by-one at the boundary goes unnoticed. |
| 12 | Task 4's RED expectation is an unresolved `@/lib/media/storage` import, not a failing walk | The brief said the boundary test's sanity assertion would fail because `src/lib/media/` did not exist; the walk root is `src/`, which already contains client components. Non-vacuity must instead be proven with a temporary offending client component. |
| 13 | `createPlaybackUrl` collapses playback failures for **staff as well as students**, reversing an earlier ruling | `findVisibleAsset` is RLS-scoped and the `*_staff` policies admit drafts *and* pending rows, so staff only reach the failure path when the row is invisible to everyone. Spec §9 was corrected so it does not read as contradicted. Cost: a teacher sees "not available" for a genuinely vanished asset — which is the true answer. |
| 14 | Task 6's pure default-selector had to gain a test, so it was extracted out of a `"use client"` component into `src/lib/media/upload-selection.ts` | `AGENTS.md` §7 requires unit tests for pure logic and a browser run does not pin a rule. The extraction immediately found a latent defect: the empty-selection fallback read `courses[0] ?? catalog.courses[0]`, so an unknown course slug silently answered with a course no dropdown offers and the server rejects. |

Two further controller instructions were carried forward as requirements rather than rulings and
were honoured: error messages must name the `mediaAssetId` (never the URL) where it helps, and
`register.ts` must not import `storage.ts` — the second has a boundary assertion in
`r2-boundary.test.ts` so it cannot rot silently.

**Five of the nine code tasks needed at least one fix round** (Tasks 1, 3, 5, 6 and 9; Task 9 took
three). The reviews were worth their cost: a vacuous RLS test that read as a policy, an empty
exercise dropdown on the project's own seeded shape, an unfiltered object sweep in the E2E teardown
that would have deleted real teachers' recordings irreversibly, and a teardown that lost the row
naming an undeleted object were all caught by review rather than by a green gate.

## 8. Known limitations

Ordered by how much they should worry a future reader.

1. **The bucket CORS configuration cannot be read or set from this repository.** `GetBucketCors`
   answers `AccessDenied` with the current R2 token — confirmed again during this task. The rule is
   configured only in the Cloudflare dashboard (`specs/r2-audio-access.md` §10: `GET`/`PUT`/`HEAD`
   from `http://localhost:3000`, `Content-Type` in `AllowedHeaders`, `ETag` exposed). The **only**
   proof it is correct is the E2E upload's preflight. Adding the production origin at deploy time is
   verified by nothing at all.

2. **Playback is gated on "published exercise + any signed-in user", not on enrollment.** `exercises`
   has no `course_id`, so an exercise cannot be traced to a course and enrollment cannot be checked.
   Any signed-in user can play any published exercise's audio. This matches the existing RLS posture
   — published `exercises` and `exercise_items` are already readable by `anon` — but it is a real
   limitation, not a safe default. `exercises.course_id` and enrollment-gated playback are deferred
   to Phase 04 (`notes/future-work.md`).

3. **A bound `content-type` stops a mismatch, not a lie.** R2 recomputes the signature over the
   request it received and 403s a mismatched header, which spec §12.1 probed against the live bucket.
   The header is still client-supplied, so anyone holding a presigned PUT URL can send a text file or
   an arbitrary blob announced as `audio/mpeg`; `finalizeUpload` records it `ready` because the
   HEAD's content type matches what was signed, and the failure surfaces much later as a broken
   player for a student rather than a refused upload for a teacher. What holds the line today is a
   defence-in-depth stack — MIME allowlist, branded key, signature binding — not content validation.

4. **`duration > 0` proves the bytes flowed; it does not prove CORS.** The `<audio>` element carries
   no `crossorigin` attribute, so it fetches in no-CORS mode and a bucket with no CORS rule at all
   would still play. This is the deliberate consequence of not making playback depend on an unreadable
   setting. CORS is proven by the *upload*, because `Content-Type` is not a CORS-safelisted request
   header, so the PUT is preceded by a preflight the bucket must allow. The two assertions cover two
   different halves; neither covers the other. If someone later adds `crossorigin` for a legitimate
   reason, this suite starts depending on the dashboard.

5. **`pending` rows from abandoned sign attempts are never reaped.** The row is created before the
   bytes are, so every failed, expired or abandoned attempt leaves a `pending` row. They are inert —
   nothing reads one as playable — but they accumulate, and a reaper plus probably a partial index on
   `upload_state` does not exist.

6. **Zero-byte files are not rejected.** `assertUploadSizeWithinLimit(0)` is accepted, so a zero-byte
   object can be registered `ready` and then fail at playback. The brief enumerated negative,
   fractional and `NaN` sizes and was silent on zero, and the implementer correctly refused to widen
   scope unasked. Content validation belongs with content management.

7. **The E2E suite does not run in CI.** CI runs lint → typecheck → unit → build. `pnpm test:e2e`
   with neither `E2E_AUTH` nor `E2E_MEDIA` set passes while skipping all 19 gated tests, so a green CI
   says nothing about audio at all. The 7 passing tests are locally verified only. Phase 06 owns the
   E2E job.

8. **`pnpm test:e2e` could not see `.env.local`; now fixed** — §6.1. `playwright.config.ts` loads
   the file with `process.loadEnvFile` at config time, the same solution Task 1 applied to Vitest,
   and the gate command works on a clean checkout with nothing exported. The same defect in the three
   operator scripts is fixed too, via `node --env-file-if-exists=.env.local` in `package.json`.

9. **Two safety properties are proven by hand, not by an assertion that fails if they are removed.**
   Neither would be caught by a deletion of the guard:
   - the playback route's **staff-draft** branch has no in-repo test. Task 7 drove it over HTTP by
     hand (11/11 checks, including "a teacher still reaches a draft's audio"), and the E2E covers
     only the student-denied direction. The *row visibility* half is integration-tested
     (`reads a draft asset, but not its object key`); the *presigned GET for a draft* half is not.
   - the cleanup scripts' `E2E_EMAIL_PREFIX` guard was verified by invoking the scripts with nine
     bad values and observing exit codes (empty, whitespace-only, below the length floor, no trailing
     separator, separator-not-at-end → all exit 1; `e2e-` → exit 0). Nothing asserts it. The guard is
     also **duplicated** across `scripts/cleanup-media.ts` and `scripts/cleanup-e2e-users.ts` with
     cross-referencing comments and nothing that enforces they stay in step.

   A static check beside `r2-boundary.test.ts` is the obvious guard for both. Out of scope for a
   documentation task.

10. **The MP3 byte path is now covered — limitation closed after this report was written.**
    `local-assets/audio/sample.mp3` (the 3.0 MB PET MP3, previously only reachable via
    `E2E_SAMPLE_AUDIO`) was moved to the path the suite reads by default. The default E2E run now
    uploads the real MP3 rather than a synthesised WAV: 8 passed, no synthesised-fallback notice on
    stdout, bucket back to 0 objects afterwards. Verified, not assumed.

11. **Deferred minors that were never fixed.** Each was raised by a review, judged cosmetic, and
    batched or dropped: `PLAYBACK_URL_TTL_SECONDS` and `UPLOAD_URL_TTL_SECONDS` have no test (300 → 3600
    would fail nothing); `headObject`'s null-vs-throw contract has no in-repo test; the "no Server
    Action calls `deleteObject`" invariant is prose only; a comment overstates what the console guard
    covers (`console.*`, not `log.info`); the `MediaObjectKey` brand rationale is duplicated in four
    places; `getR2Client()` builds a fresh `S3Client` per call and re-validates env, so each presign
    validates twice; `messageOf` is duplicated byte-identically in `mime.test.ts` and
    `object-key.test.ts`; escaping runs before truncation, so a control character near the boundary
    leaves a dangling partial escape; `readUploadCatalog` is untested and orders `exercise_items` by
    `position` alone, making the default-selected item effectively arbitrary; there is no
    `src/app/error.tsx`, so a catalog read failure surfaces Next's default page rather than spec §9's
    retryable framing; and trailing newlines remain unenforced (the `c56fc10` sweep fixed 13 files
    once, and nothing prevents recurrence).

12. **The attach form's client-side guard changes have no unit test.** Vitest runs `environment:
    "node"` with no React testing library, and "no new dependency" rules out adding one. The stale-
    status fixes in both forms are covered by the E2E's `attach-status` / `audio-status` assertions
    and by nothing else.

## 9. Deviations from the phase document

`phases/phase-02-r2-audio.md` is the source of truth. The implementation deviates from it in
substantive ways, listed here so a reviewer reading the phase document does not conclude the document
was followed.

### 9.1 The five decisions in `specs/r2-audio-access.md` §0

1. **`courseSlug` had no anchor.** The phase document's key convention embeds a course slug, but
   `exercises` has no `course_id`, so the triple could not be validated as written. Resolution: no
   schema change; the key is validated as course exists → `(course, skill)` linked in `course_skills`
   → exercise exists by `(skill_id, slug)`. The cost is limitation §8.2.
2. **The draft's "client posts its objectKey back to register" step was replaced.** This is the
   deviation a reader of the phase document notices first. The phase document lists "post-upload
   metadata registration" as a scope item, which reads as a second call in which the browser hands
   back what it was given. It does not exist. `requestUploadUrl` creates the `media_assets` row
   itself; the client then refers to that row **by id only**, and a key arriving from a client is
   structurally impossible rather than merely discouraged.
3. **Who may obtain a playback URL** is "published exercise + any signed-in user", with staff also
   reading drafts. Chosen to match existing RLS rather than to invent a new rule; the enrollment
   gate is deferred to Phase 04.
4. **A staff-only `attachMediaToItem` action was added.** Nothing in the phase document connects an
   uploaded asset to an exercise item, so without it the phase's own artifacts would be unplayable —
   the upload → attach → play chain is only reachable because this action exists.
5. **A chain-scoped student policy plus column grants were added.** Phase 01 granted `select` on
   `media_assets` to `authenticated` and created no student policy, so the server was the only
   boundary — contradicting `AGENTS.md` §3. Phase 02 makes RLS load-bearing and hides `object_key`
   from `authenticated` entirely. The column grants are part of the change: without them the new
   policy would publish every R2 object key in the system to any signed-in student.

### 9.2 Other deviations from the phase document

- **"presigned PUT endpoint/action" and "presigned GET endpoint/action" are Server Actions only.**
  There is no HTTP endpoint. All transport follows `src/lib/auth/actions.ts`, consistent with the
  rest of the app; there is no cross-origin API consumer and the file bytes never pass through
  Next.js.
- **"media asset/segment CRUD support as needed" is not CRUD.** Only the inserts and the RLS-scoped
  read the phase needs exist. Update and delete of an asset are absent from the *application* — no
  action performs either — and, since migration `20261004221034`, absent from the *database* as
  well: `authenticated` holds no `INSERT`, `UPDATE` or `DELETE` on either media table, so a
  teacher session cannot reach one through PostgREST either. `scripts/cleanup-media.ts` deletes
  through the service role and is an operator tool, not a feature.
- **"CORS configuration documentation" is documentation and nothing more.** The phase document asks
  for it because no automated path existed. It still does not (§8.1).
- **The key convention is `courses/{courseSlug}/{skillCode}/{exerciseSlug}/audio/{uuid}.{ext}`** —
  `assetType` is hardcoded to `audio` in this phase rather than parameterised, and the extension
  comes from the validated MIME type, never from the client's filename.
- **Two migrations, not one,** plus a third for comment correction (§3), and the `media_assets`
  constraints from §3 of this note were not in the phase document at all.
- **The limit is 10 MiB = 10 485 760 bytes, with a 5-minute TTL for both directions** — the phase
  document said only "short expiry".
- **`errors.ts` exists and spec §3's module list does not mention it** (ruling 6 above).

## 10. Follow-up

1. ~~Fix `.env.example:13` to `R2_BUCKET_NAME=yle-elearning-audio`.~~ **Done** — §6.4, with every
   other entry in the file validated against `src/lib/env.ts`.
2. ~~Make `pnpm test:e2e` load `.env.local`, the way Task 1 made `pnpm test:integration` do it.~~
   **Done** — §6.1.
3. Add the Playwright E2E job to CI (Phase 06). Until then CI cannot see any of this phase.
4. Add `"eol-last": "error"` to `eslint.config.mjs`, and a `.gitattributes` with `* text=auto
   eol=lf` — `core.autocrlf=true` is set locally and there is no `.gitattributes`.
5. Add the production origin to the bucket CORS rule at deploy time, and re-run the E2E against it.
6. Rotate `SUPABASE_SERVICE_ROLE_KEY` — carried forward from Phase 01, still the one credential worth
   rotating.
7. Phase 04: `exercises.course_id` and enrollment-gated playback; teacher account creation, which
   replaces the manual `pnpm seed` path.
8. Reconsider magic-byte sniffing at `finalizeUpload` (§8.3) — with transcoding, or the moment anyone
   other than a teacher can reach an upload form.
