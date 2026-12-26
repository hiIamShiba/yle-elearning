# Future Work

Live list of outstanding work. Items removed as they land. Phase outcomes are recorded in
`notes/phase-XX-completion.md`.

## B1 practice papers

Follow the [digital test lifecycle](../specs/digital-test-lifecycle.md) and implement the papers independently.

- [Reading plan](../specs/reading-exercises/digital-implementation-plan.md) — Configure timing before entry, open at Q1 and confirm the timed expiry behavior before rollout.
- [Listening plan](../specs/listening-exercises/digital-implementation-plan.md) — Verify the audio joins and closing instructions, implement automatic checkpoints and test recovery through the end of playback.
- Check the legacy launcher's **Start a new test** flow. Remounting the launch panel resets the previous timing choice and can repeat the initial setup notice.
- **SQL cleanup for digital Listening checkpoints (deferred non-blocking):** In a future forward migration (do not modify `20261226010000_digital_listening_checkpoints.sql` in place), convert `listening_attempt_checkpoints.media_sequence` from comma-delimited `text` to `uuid[]` with a length/element constraint (matching `bookmarked_item_ids`), and extract a shared SQL helper function for the repeated `attempt_answers` JSON aggregation subquery.

## Security

- **Leaked-password screening is Pro-gated.** The toggle in Supabase Auth → Email refuses to
  save on the Free plan, so it is not active. It stays off deliberately rather than appearing
  enabled while enforcing nothing. Revisit if the project moves to Pro. The rest of the
  password policy is documented in `docs/security.md`.

## Phase 02 prerequisites

- **Cloudflare R2**: account, private bucket and credentials are in place — bucket
  `yle-elearning-audio` verified reachable (HeadBucket 200), presigning verified; the bucket has since been seeded.
  **Still outstanding: bucket CORS.** `GetBucketCors` returns 403 with the current R2
  token, so CORS cannot be read or set from the app and must be configured in the
  Cloudflare dashboard (Phase 02 needs `GET`/`PUT`/`HEAD` from the web origin, with
  `Content-Type` in `AllowedHeaders` because the upload signature binds it).

## Phase 02 design decisions deferred

- **Reaping abandoned uploads.** `upload_state = 'pending'` rows are orphaned sign
  attempts. Nothing reads them as playable, so they are inert for now, but they
  accumulate. A cleanup needs both a reaper and probably a partial index on
  `upload_state`.
- **Re-attaching an item orphans the previous segment.** `attachAssetToItem` inserts a new
  `media_segments` row and overwrites `exercise_items.media_segment_id` without touching the
  segment the item pointed at before. The previous asset therefore stays `ready` with nothing
  referencing it. Spec §4.3 prescribes exactly this sequence, so it is a design decision rather
  than a slip, and there is no security consequence: a student reaches an asset only through an
  item's segment, and an unreferenced segment matches no `exists()`, so the orphan is invisible
  to every read policy. The cost is operational — the orphaned asset and its segment look
  identical to test debris to `scripts/cleanup-media.ts`, which selects by `created_by` and never
  by bucket listing, so it would be deleted by an operator's cleanup run whenever its creator
  matches the prefix in force at the time. The real fix is to update or delete the superseded
  segment inside the same transaction as the item update, and to decide whether replacing a
  recording should be reversible at all; the interim mitigation is a reaper that finds
  `ready` assets no segment references, in the same pass as the abandoned-`pending` reaper
  above.
- **A zero-byte upload is not rejected.** `assertUploadSizeWithinLimit(0)` passes, so an empty
  object can be registered `ready` and then fail at playback. Phase 02's brief enumerated negative,
  fractional and `NaN` sizes and was silent on zero, and rejecting it belongs with content
  management rather than with the transport pipeline. Related: `ObjectHead.sizeBytes` is a
  non-nullable `number`, so "R2 did not say" is reported as `0` — `finalizeUpload` must not treat
  that as proof of an empty object.
- **A bound `content-type` is not a verified one.** Signing `content-type` into the
  presigned PUT (spec §7) stops a *mismatch*: R2 recomputes the signature over the
  request it received and returns 403 when the header is not the one that was signed,
  which spec §12.1 probed against the live bucket. It does not stop a *lie*, because
  the header is still client-supplied. Anyone holding a presigned URL can PUT a text
  file, an image or an arbitrary blob announced as `audio/mpeg`, `finalizeUpload` will
  record it as `ready` — the HEAD's content type matches what was signed — and the
  failure surfaces much later as a broken player for the student rather than as a
  refused upload for the teacher. This is a deliberate deferral, not an oversight.
  The two real fixes are magic-byte sniffing at `finalizeUpload` (compare the first few
  KB of the stored object against the declared type) and an R2 event notification
  feeding a validation job. Neither is free today: sniffing pulls object bytes through
  the server on every upload, and Phase 02's whole design is that the bytes never
  travel through Next.js (spec §1); the notification route needs a queue and a
  reaper, which is the same deferred reaper as abandoned `pending` rows. What holds
  the line for now is the MIME allowlist, the branded object key and the signature
  binding — a defence-in-depth stack, not content validation. Revisit with transcoding,
  or the moment anyone other than a teacher can reach an upload form.

## Phase 03 verification and follow-ups

- **Local migration remains pending:** `20261105015422` was applied and tested on the intended
  hosted target; apply and verify it separately when local development resumes.
- **Regrade fixture cleanup:** improve cleanup when fixture seeding fails partway through; this is
  a nonblocking test reliability follow-up, not an atomicity guarantee.
- **Cleanup diagnostics:** Node's `MODULE_TYPELESS_PACKAGE_JSON` warnings remain; investigate narrowly rather than changing package semantics broadly.
- **Optional seeded-teacher E2E:** `role gate` / `admits the seeded teacher account` needs both
  `E2E_TEACHER_EMAIL` and `E2E_TEACHER_PASSWORD`; provisioned student and teacher role tests ran.
- **Seed item removal is refused.** Obsolete positions require a history-preserving atomic workflow;
  concurrent seed operators are not serialized across R2 and Postgres.
- **Upload exercise selection:** slug-only catalog ordering is nondeterministic on ties;
  wrong type error wording, raw type labels and the fake
  PostgREST error code are smaller follow-ups.
- **Test improvements:** add mixed normalization and repeated-token/residual-gap cases; strengthen
  assert provenance default; avoid unnecessary schema-test casts. Live player cases passed, but
  the unmount test uses internal `window.next.router`, present in the installed Next
  browser build including production but version-sensitive; Flight response rewriting and bounded
  timing observations are also sensitive.
- **Full precision LCS:** extras do not lower the score or `isCorrect` if all expected words match;
  decide whether a future product policy should penalize them.

## Phase 05 prerequisites

- **Abandoned-attempt TTL:** attempts are created on submit, so navigating away beforehand leaves
  nothing. A crash between insert and update can leave residue. Define a TTL only once attempts are
  displayed, when abandonment can be distinguished from an old attempt worth retaining.
- **Exercise discovery:** no discovery route exists; students currently need a direct URL.

## Phase 06 prerequisite

- **Audio generation is Windows-only:** `scripts/make-dictation-audio.ps1` uses System.Speech;
  no documented macOS/Linux alternative exists.

## Local development

- **The local Vector container was crash-looping on an IPv6 routing fault, and is now disabled.**
  Supabase's local log aggregator connects to the Docker daemon to capture container logs; on this
  host it resolved the daemon gateway to an IPv6 address and got `Network unreachable`, so it shut
  itself down and its restart policy looped it indefinitely. `supabase stop && supabase start` does
  **not** fix it — that was the first guess and it was wrong. `[analytics] enabled = false` in
  `supabase/config.toml` stops the container being created at all; every other local service starts
  normally and nothing in the project reads those logs. Flip it back if your Docker has IPv6
  connectivity to the host and you want `supabase logs`.

- `supabase start` requires Docker Desktop. The stack replays every migration from scratch,
  so it doubles as a check that migrations are portable — a migration that only works
  against hosted will fail here.
- The RLS integration suite is ~7x faster locally than hosted. Iterate locally, sign off
  against hosted.
- Set `auto_expose_new_tables = false` in `supabase/config.toml` if it is ever reset, or the
  local stack grants `anon`/`authenticated` on new tables and a policy can pass locally
  while failing hosted.

## Later phases

- **Sample MP3 provenance**: `local-assets/audio/Part 1-Test1-PET Test.mp3` is PET practice
  material. It is a local, never-committed test fixture, which is fine, but it must not be
  seeded into course content without `permissionStatus` metadata recorded per
  `docs/content-spec.md` (README product constraint). Phase 03 seeding depends on this.
- **Playwright in CI**: add an E2E job in Phase 06 (browser install + build + start + test).
  CI currently runs lint → typecheck → unit → build only, so the E2E and integration suites
  are locally verified only.
- **Content provenance**: keep `permissionStatus` metadata ready for enforcement (see the
  README product constraint).
- **Teacher-facing account creation**: replace the manual `pnpm seed` path. Registration is
  closed on the project, so this becomes the only way to create accounts (Phase 04).
- **Re-enable email confirmation** before shipping password reset. The free-tier email quota
  is currently exhausted, which would block it.
- **Proxy session-refresh cost**: `src/proxy.ts` adds roughly 220ms per matched request for
  the `auth.getUser()` round trip. Revisit in Phase 06 if it shows up in real use; Supabase's
  strict-JWT mode replaces the network call with a local signature check.
- **Hand-written UUIDs will fail `z.uuid()`.** Every media action validates `mediaAssetId` with
  `z.uuid()`, which rejects unhyphenated ids **and** hyphenated ids whose version nibble is outside
  1–8. `gen_random_uuid()` always passes, so nothing today is affected — but a Phase 03/04 seed
  script that writes a "nice-looking" id such as `00000000-0000-0000-0000-000000000001` will be
  rejected at the action boundary. Verified against Zod 4.6.5.
- **The `E2E_EMAIL_PREFIX` guard is still hand-verified only.** The ordering of the cleanup
  scripts is now pinned by tests, but the prefix rule inside `scripts/cleanup-media.ts` and
  `scripts/cleanup-e2e-users.ts` is not: it was exercised by hand with nine bad values and no
  test fails if either guard is deleted. The rule is also duplicated across the two scripts with
  nothing keeping them in step. This is the one input that decides whether a cleanup deletes
  throwaway test accounts or every account in the project, so it deserves the same treatment the
  ordering got.
- **The playback route's staff-draft branch has no test.** A teacher presigning a *draft* asset's
  audio works, and was checked once over HTTP during Phase 02, but the E2E only covers the
  student-denied direction. The row-visibility half is integration-tested, so what is missing is
  that the route reaches it: a refactor that denied staff the same way it denies students would
  pass every current test.
- **Local Node is 24, CI is 22.** No version manager is installed (`nvm`/`fnm`/`volta`
  all absent). Verification used a portable Node 22.23.3 extracted outside the repo, so the
  Node 22 gate is reproducible without touching the system install.
- **Manual-test fixtures are still in the hosted database.** Two exercises
  (`manual-test-published`, `manual-test-draft`, each with one item) and three accounts
  (`teacher-dev@`, `admin-dev@`, `student-dev@example.com`, password `<previous seed password>`) were
  provisioned for manual testing after Phase 02. `scripts/cleanup-media.ts` will not remove them —
  it selects by `created_by` against the `e2e-` email prefix, and these belong to real accounts.
  Remove them before Phase 03 or they will read as authored course content; Phase 03 also needs
  to decide what the real B1 course content is.
- **The E2E suite asserts nothing about the browser console.** Both defects found during Phase 02
  manual testing — a hydration mismatch and a Base UI warning on `/forbidden` — fired as console
  errors *while every test passed*, because nothing captures console output. The
  `a student cannot reach the upload page` test visits that exact route and only checked the URL.
  **Deferred to Phase 03 deliberately**, so the allowlist is written once against real console noise
  rather than twice.

  What to build: a helper attached to each test's `page` that collects `console` messages of type
  `error` and `pageerror` (uncaught exceptions), asserting the list is empty at test end — wired into
  the media and smoke suites. Assert on `pageerror` unconditionally, and on console `error` behind a
  short explicit allowlist of messages known to be benign. A blanket "zero console errors" rule will
  eventually fail on a dev-mode Next.js notice or a failed favicon request, and the tempting response
  is then to widen the allowlist until it catches nothing — worse than not having it. Failures must
  print the actual message, not a count.

  Note that the agent-facing browser tools can read a page's console interactively, which makes them
  a useful *second opinion* on the finished assertion — catching the case where it passes because the
  filter is too wide. They cannot be part of the suite: nothing in `tests/e2e/` can invoke them, so
  they would not run in CI or protect a future change.
- **`pnpm test:e2e:cleanup` no longer matches its name.** It delegates to the combined runner, so
  it now deletes media as well as accounts. That is deliberate — it preserves muscle memory while
  removing the orphaning behaviour — but a reader could reasonably expect accounts only. Deleting
  the entry outright would cost a comment rewrite in `tests/e2e/media.spec.ts` and the Phase 02
  completion note.

## Resolved

- **Non-locking read path for `public.dictation_practice_available_ids` (`20261207182200_dictation_practice_available_ids_non_locking`):** `public.dictation_practice_available_ids` now executes the same `stable` `security invoker` eligibility joins (`set search_path = ''`, `service_role`-only execute) without acquiring `for share` row locks, while `app_auth.eligible_dictation_practices` retains `for share` for `start_dictation_practice` and `mutate_dictation_practice`.

- **Creator-less `media_assets` cleanup diagnostic (`scripts/cleanup-media.ts`):** `countCreatorlessAssets` now checks `exercise_media_links` and `media_segments` -> `exercise_items` so live system-seeded recordings with `created_by IS NULL` are preserved quietly via info log while only truly unreferenced creator-less assets emit the unreachable-orphan warning.

- **Role Workspaces, course-scoped authorization & delayed answer release (`20261128100000`–`20261128140000`):**
  `exercises.course_id` and `classroom_groups.course_id` are now required and indexed via `exercises_course_skill_slug_type_key`, playback and catalog reads enforce student enrollment / teacher assignment / staff role, answer keys are withheld until attempt completion, `/signup` is closed to self-registration, and dedicated Student/Teacher/Admin workspaces (plus staff preview, reports inbox, and teacher results) are live. See `notes/role-workspaces-completion.md`.

- **Phase 03 hosted live acceptance:** the graded-answer migration was applied to the intended
  hosted target; 58 integration tests, the seed and no-op rerun, real playback/submission, all nine
  dictation E2E cases, and safe cleanup completed. See `notes/phase-03-completion.md` for the
  optional seeded-teacher skip, local migration status and precise cleanup bounds.

- Supabase project created and linked; `.env.local` populated.
- `auto_expose_new_tables = false` set in `supabase/config.toml` to match the hosted
  project, so local and hosted RLS behave identically.
- GitHub private repo created; `main` pushed and CI green.
- `vitest.config.ts` renamed to `vitest.config.mts` (ESM warning resolved).
- `public.rls_auto_enable()` revoked from PUBLIC by migration
  `20261003100000_revoke_rls_auto_enable`. The automatic-RLS toggle does not remove that
  function, so it stayed callable by `anon` until this migration.
- **Password policy decided and documented** in `docs/security.md`: minimum length 8 in both
  Supabase Auth and the Zod schema, no composition rules, no rotation. Composition rules were
  considered and rejected on the NIST SP 800-63B grounds recorded there. Confirmed the admin
  API enforces the minimum, so provisioning would break if the policy is ever tightened.
- **Service role key rotated.** The `sb_secret_…` value shared in a chat transcript during Phase 01
  setup has been replaced in Project Settings → API, and `.env.local` carries the new key. Verified:
  the admin client authenticates, and the full Phase 02 gate passes against the rotated key.
- **`authenticated` holds no write privilege on the media tables** (migration
  `20261004221034_media_authenticated_write_revoked`). Phase 01's `grant select, insert,
  update, delete … to authenticated` survived the §11.2 column-grant change, which narrowed
  `select` only, and the Phase 01 `media_assets_write_staff` / `media_segments_write_staff`
  policies are `for all`, so `DELETE` was reachable by any signed-in teacher straight through
  PostgREST. Phase 01 recorded this as latent; it stopped being latent the moment the first
  `media_assets` row existed, because a delete cascades to the segment, nulls the item link and
  strands an R2 object that nothing here can list its way back to. Confirmed by mutation against
  local before fixing: the new integration tests failed on all three write assertions, and the
  database was left holding two forged `ready` rows whose keys the server had never minted. Both
  the grants and the policies are now gone; the policies were dropped rather than left inert
  because `for all` would silently restore all three commands on the next partial re-grant.
- MCP `apply_migration` corrupts migration versions — use `supabase db push` instead.
- Local/hosted parity verified: same 12 tables, same RLS flags, identical `anon` grants,
  19/19 RLS tests green on both.
- **`media_assets` upload state migrated** (`20261004140644_media_upload_state`):
  `object_key` is now `NOT NULL`, `upload_state text NOT NULL DEFAULT 'pending' CHECK
  (upload_state IN ('pending','ready'))`, plus `media_assets_object_key_safe` rejecting
  empty/absolute/trailing-slash/double-slash/backslash/`..`/over-512-char keys. Applied to
  local and hosted with `supabase db push`. Constraints are wrapped in `DO` blocks because
  Postgres has no `ADD CONSTRAINT IF NOT EXISTS`. RLS policies and grants deliberately
  unchanged — verified identical on both projects, and a traversal key is refused on hosted.
- **Phase 02 scope settled**: object key validated as course + (course, skill) + exercise by
  (skill, slug) with no `exercises.course_id`; the sign endpoint creates the `media_assets`
  row so a client key is never an input to a write path; playback is gated on published
  exercise + signed-in user. Limits: 10 MiB, 5-minute GET and PUT TTL, MIME allowlist
  `audio/mpeg` / `audio/mp3` / `audio/wav`.
- **Cleanup ordering is enforced, not documented.** `media_assets.created_by` is
  `on delete set null`, so `pnpm test:e2e:cleanup` used to null the creator of every row an
  E2E run wrote, after which `scripts/cleanup-media.ts` could only count them and warn and the
  objects behind them stayed in a private bucket with no row naming them. The order was prose in
  two script headers and `.env.example`, which a person has to read at the moment they can get
  it wrong. Now: `scripts/cleanup-e2e-all.ts` runs media then accounts and **stops before the
  account sweep if the media sweep did not complete**, `pnpm test:e2e:cleanup:all` runs that, and
  a Playwright `globalTeardown` runs it at the end of every `pnpm test:e2e` — so an interrupted
  run heals on the next one, whatever gates that next run sets. The teardown never fails the
  Playwright run: it caught its own failures and reported them. Verified by forcing
  `tests/e2e/media.spec.ts`'s object delete to throw, which made the suite keep 2 rows and 2
  accounts by design; the teardown then reported `Removed 2 object(s), 2 media_assets row(s),
  2 media_segments row(s)` and only afterwards `Deleting 2 user(s)`.

  Enforced at every entry point too, not only the new ones. A review caught that `pnpm test:e2e:cleanup`
  had survived as a standalone script running `cleanup-e2e-users.ts` with no media step — which is
  the orphan as a single command, and contradicted the claim that the order is enforced rather than
  documented. It now **delegates to the runner**, and `scripts/cleanup-e2e-users.ts` has no entry
  point of its own: `pnpm test:e2e:cleanup`, `pnpm test:e2e:cleanup:all` and the `globalTeardown`
  are all one runner, and reaching the account script alone means running `node` on the file
  directly, which the header says not to do. `pnpm test:e2e:cleanup:media` is kept as a standalone
  entry because it deletes media and never an account, so it cannot orphan anything; it is the safe
  half, not a hole in the rule. `.env.example` and both script headers now describe the enforced
  order instead of teaching a sequence. `scripts/__tests__/cleanup-e2e-all.test.ts` pins the order,
  the stop-on-failure behaviour and the entry-point paths, and runs under `pnpm test` via the
  `scripts/**/__tests__` glob added to `vitest.config.mts` (AGENTS.md §7).
- **The failing media run no longer accumulates accounts silently.** It still keeps them, and
  that is still the correct trade, but the `globalTeardown` above now sweeps them on the way
  out of the same run, so the `retries: 2` × `fullyParallel` multiplication described above is
  bounded by one run instead of by somebody noticing.
- **Trailing newline is enforced, for JS/TS.** `"eol-last": "error"` is in `eslint.config.mjs`, so
  the recurrence the Phase 02 sweep (task 7, commit `c56fc10`) fixed by hand can no longer pass
  `pnpm lint` **in JavaScript and TypeScript**. Verified by stripping the newline from
  `src/lib/media/mime.ts` — lint fails with `Newline required at end of file but not found` — and by
  the rule firing on two new files the editor silently truncated while this was being written.
  `notes/phase-02-completion.md` needed the same one-byte fix first.

  The coverage is narrower than "the repository", and the earlier wording of this entry claimed
  otherwise. ESLint only opens the file types the config names, so it cannot reach `.md`, `.css` or
  `.svg` at all: the five `public/*.svg` files still have no trailing newline, and nothing will
  fail if they acquire one differently. That is a non-issue — they are text, `.gitattributes`
  correctly leaves them text, and nothing serving them cares — but it does mean the enforcement is
  per-file-type rather than repo-wide, and a claim of the latter would be the kind of thing that
  stops being true silently. `src/app/favicon.ico` is the other file the rule does not reach, and
  for the opposite reason: it is binary, so it must never be given an exemption or a newline.
- **Line endings are pinned.** `.gitattributes` carries `* text=auto eol=lf` plus explicit
  `binary` marks, so the `LF will be replaced by CRLF` warnings stop and a Windows clone checks
  out LF. Committed blobs were already LF, so this renormalised nothing — confirmed by
  `git add --renormalize`, by a forced re-checkout of `AGENTS.md` flipping CRLF→LF with a clean
  `git status` afterwards, and by `src/app/favicon.ico` surviving the same forced re-checkout
  byte-identical (`binary` is doing its job).
- **Every command that reads `.env.local` now has a loader.** Vite, Playwright and bare `node` all
  leave the file out of `process.env`, so five commands failed on a clean checkout with a misleading
  "Invalid environment configuration: SUPABASE_SERVICE_ROLE_KEY" — the key was in the file and never
  reached the process. `src/lib/media/__tests__/setup-env.ts` (Vitest `setupFiles`) and
  `playwright.config.ts` now call Node's `process.loadEnvFile`, which leaves already-set variables
  alone and tolerates the missing file CI has; the operator scripts are reached through
  `node --env-file-if-exists=.env.local` in `package.json`. No dependency was added. **The lesson
  worth keeping:** a new script that reads `process.env` inherits this bug unless its entry point is
  one of those two forms.
- **Sample dictation audio is in place**: `local-assets/audio/sample.mp3` (3.0 MB, MPEG layer III,
  56 kbps mono, ~7.4 min), gitignored and overridable with `E2E_SAMPLE_AUDIO`. The E2E suite uploads
  it for real, so the MP3 byte path is covered — verified passing. Its provenance is still open; see
  **Sample MP3 provenance** under Later phases.

## B1 Preliminary batch rollout (28 November 2026)

- **Operator production deploy & attribution text:** All 34 B1 structured JSONs (`content/b1-preliminary/{vocabulary,grammar,reading,listening}/`) and Listening media assets (`data/working/listening/media-manifest.json`) are prepared and verified locally. Before running live publication:
  1. Upload the 100 Listening media objects (16 MP3s including `A34`/`A44` derivatives + 84 Part 1 PNGs) and register `media_assets` via `node --import ./scripts/content-loader.mjs --env-file-if-exists=.env.local scripts/upload-listening-media.ts --actor <teacher-or-admin-uuid>`.
  2. Import and publish all 34 exercises under `b1-preliminary` via `node --import ./scripts/content-loader.mjs --env-file-if-exists=.env.local scripts/seed-b1-preliminary.ts --actor <teacher-or-admin-uuid> --publish`.
  3. Finalize printed source attribution strings (`source.attribution`) for `V01`, `G01`, `R01`–`R04`, and `L01`–`L04` once supplied.

## Saved result explanation review (30 November 2026)

The canonical B1 files were checked across the six exercise types. Reading Test 1 now has a draft explanation for each of its 32 scored items. A content reviewer should verify the wording before updating the published paper. In particular, Question 11 also mentions Dad being able to enjoy the views, so verify the intended distinction between options A and D against the source key.

| Canonical content | Remaining explanation coverage |
|---|---|
| Reading Tests 2–4 | 96 scored items lack item-level explanations. |
| Listening Tests 1–4 | 100 scored items lack explanations. Use the approved recordings or transcripts to check the evidence for each answer. |
| Relative Clauses Bank | 64 of 124 auto-scored items have explanations. All 80 self-check items have rubrics. |
| Relative Clauses Learn | All five scored checkpoint items have explanations. |
| Vocabulary decks | Scored rounds generate feedback from card meanings and headwords. The study cards have no separate rationale field. |
| Dictation sample | The three segments have canonical transcripts. Word-level feedback identifies differences in the learner’s transcription. |

## Dictation study pilot

Observe learners using the three-sentence pilot before expanding the recording library. Compare corrections made after replay for learners who opened the transcript first and those who began with a cold listen. Teacher-configurable preview on individual assignments and timed automatic replay are follow-ups in the [implementation plan](../specs/dictation-practice/plan.md).

### Optional speaker label authoring (`dictation_study_lines.speaker_label`)

- **Current state:** The database schema (`public.dictation_study_lines.speaker_label` with `check (length(btrim(speaker_label)) between 1 and 100)`), `public.publish_dictation_study` RPC (`p_lines[].speaker_label`), and learner UI ([`PracticeTranscript`](../src/features/exercises/dictation/practice/PracticeTranscript.tsx) and [`PracticeSentence`](../src/features/exercises/dictation/practice/PracticeSentence.tsx) reveal view) already support optional speaker names. However, `StudyPublicationForm` (`src/features/content/forms.tsx`), `setStudyPublication` (`src/features/content/actions.ts`), and `scripts/seed-content.ts` (`contentSchema` and `--publish-study` RPC call) do not accept or pass `speaker_label` yet.
- **Decision needed:** Choose where authors supply speaker labels — per-line optional inputs in `StudyPublicationForm` at study-publish time, on `ItemForm` / `exercise_items`, or in canonical JSON imports only.
- **Verification when implemented:** Add Zod validation unit tests (trim blank strings to `null`, enforce max 100 chars), an integration test confirming `publish_dictation_study` requires a new `content_revision` to change speaker labels on an already-published revision, and an E2E assertion in both **Full transcript** and **Show sentence** reveal.
