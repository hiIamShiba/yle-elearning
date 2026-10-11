# Phase 03 Dictation Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A student opens a Dictation exercise, plays each audio segment, types a transcript, submits, and receives a server-computed score with a word-level diff and the canonical transcript, with the attempt persisted.

**Architecture:** Two pure modules (`normalization.ts`, `scoring.ts`) hold the whole grading algorithm. A Server Component loader builds the payload using the cookie-scoped Supabase client so RLS decides visibility; a Server Action loads answer keys through the service role and grades. `attempts` is written in three steps — insert, insert answers, update scores — because `submitted_at` is nullable and already models "opened but not graded", which makes a crash's residue a legal, inert shape rather than a repair problem.

**Tech Stack:** Next.js 16 App Router, TypeScript strict, React 19 Server/Client Components, Supabase (Auth + Postgres + RLS), Cloudflare R2 via `@aws-sdk/client-s3`, Zod 4, Vitest 5, Playwright. pnpm 12.6.0.

**Spec:** `docs/superpowers/specs/2026-10-12-phase-03-dictation-engine-design.md` — read it before starting. The plan argues from it; where they disagree, the spec wins and the plan is wrong.

## Global Constraints

- pnpm 12.6.0 only. Never `npm install`, `npm ci`, `yarn`, or `bun`. Never hand-edit `pnpm-lock.yaml`.
- **Node 22 is the gate.** Local default is v24. Prepend `C:/Users/admin/AppData/Local/Temp/opencode/node-v22.23.3-win-x64` to `PATH` before the completion gate. `node -v` must report v22.
- Import with the `@/*` alias, which maps to `src/*`. Never hand-write `../../../`.
- No new dependency. `@aws-sdk/client-s3`, `zod` and everything else are already present.
- Migrations are applied with `supabase db push`, never MCP `apply_migration` — Phase 01 established that `apply_migration` corrupts version prefixes.
- Every migration that creates a table must enable RLS and grant explicitly in the same file. This phase's migration creates no table.
- Test placement: unit `src/**/__tests__/**/*.test.{ts,tsx}`; integration `*.integration.test.ts` in the same tree, run via `pnpm test:integration`; E2E `tests/e2e/`.
- **No React testing library exists and none may be added.** Vitest runs `environment: "node"`. Client components are therefore covered by E2E only — this is Phase 02's established position, not a shortcut.
- `eol-last` is an ESLint error. `.gitattributes` pins LF. Every file this plan creates ends in a newline.
- Baseline before Task 1: **113 unit tests / 10 files.** The count must rise, or the new tests are not running.

## Review Focus

The five conditions most likely to bite a real person, which no task's happy path exercises. Each has a test, named in the task that owns the code.

1. **The transcript repeats a word** (`the cat sat on the mat`). Two identical expected words give the LCS a genuine tie, and a tie broken right instead of left silently reshapes the diff and can change the score. → Task 4.
2. **The presigned URL expires mid-playback.** TTL is 300s and a real student takes longer. Without the 30-second margin the audio stops mid-sentence and reports a failure that did not happen. → Task 8.
3. **The student leaves an item blank**, or pastes only whitespace. `attempt_answers.response` is `NOT NULL`, so "no answer" must be representable as `""`, and it must grade 0 rather than vanish from the mean. → Task 4 and Task 7.
4. **A transcript word also appears in the exercise's own instructions or prompt**, so the payload-leak assertion fails on correct code. The seed sentences must be lexically disjoint from all UI copy. → Task 12.
5. **The contributor is on macOS or Linux**, where `System.Speech` does not exist at all. The E2E then has no audio and fails in a way that looks like a product bug. Already known rather than discovered: the probe on this machine found the type unresolvable until `Add-Type` ran, and `pwsh` is not installed here either, so Task 5 pins `powershell.exe` explicitly. → Task 5.

6. **The WAV header is read at the wrong offset.** Block-align sits at 32, bits-per-sample at 34, byte-rate at 28, and reading one for another yields a duration off by a factor of eight — the probe produced 45,868 ms for a 5.7-second clip. Every `endMs` is derived from this number. → Task 5, via `wavDurationMs` and its unit test.

---

## File Structure

**Created**

```
supabase/migrations/<ts>_exercise_provenance_and_slug_uniqueness.sql
src/features/exercises/dictation/types.ts               shared vocabulary; the ONLY module a client imports
src/features/exercises/dictation/normalization.ts       pure: string -> string[]
src/features/exercises/dictation/scoring.ts             pure: (expected, response, config) -> grade
src/features/exercises/dictation/loader.ts              server-only: payload builder
src/features/exercises/dictation/actions.ts             "use server": submitDictation
src/features/exercises/dictation/DictationExercise.tsx  client: state + submit + inline result
src/features/exercises/dictation/DictationPlayer.tsx    client: audio, segment bounds, URL renewal
src/features/exercises/dictation/DictationItem.tsx      client: textarea + result
src/features/exercises/dictation/DiffView.tsx           client: shared diff rendering
src/app/(protected)/learn/exercises/[exerciseId]/page.tsx
src/features/exercises/dictation/__tests__/{normalization,scoring,loader,actions,boundary}.test.ts
src/features/exercises/dictation/__tests__/{dictation-rls,regrade}.integration.test.ts
src/lib/exercises/__tests__/schema.integration.test.ts
content/b1-preliminary/listening-dictation-001.json     TRACKED — source of truth
scripts/make-dictation-audio.ps1                        Windows-only generator
scripts/seed-content.ts                                 idempotent, service role
scripts/__tests__/seed-content.test.ts
tests/e2e/dictation.spec.ts                             gated on E2E_DICTATION=1

local-assets/audio/dictation-001.wav                    derived, gitignored
local-assets/audio/dictation-001.timing.json            derived, gitignored
```

**Modified**

```
src/lib/media/register.ts            resolveUploadTarget pins (skill, slug, exercise_type)
src/lib/media/actions.ts             requestUploadUrl takes exerciseType
src/app/(teacher)/teacher/audio/*    the cascade gains an exercise-type dimension
src/lib/supabase/database.types.ts   regenerated after the migration
.env.example                         E2E_DICTATION, seed script, content path
notes/future-work.md                 abandoned-attempt TTL -> Phase 05
README.md                            phase table
```

`src/features/exercises/dictation/` is new; nothing under `src/features/` exists yet.

---

## Task 1: Provenance columns and exercise uniqueness

**Files:**
- Create: `supabase/migrations/<ts>_exercise_provenance_and_slug_uniqueness.sql`
- Create: `src/lib/exercises/__tests__/schema.integration.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `public.exercises.source_provider text NOT NULL DEFAULT 'original'`, `.source_url text NULL`, `.permission_status text NOT NULL DEFAULT 'unknown'` constrained to `('owned','licensed','permission-granted','reference-only','unknown')`; constraint `exercises_skill_slug_key` dropped and `exercises_skill_slug_type_key unique (skill_id, slug, exercise_type)` added.

- [ ] **Step 1: Generate the migration filename**

Run: `npx supabase migration new exercise_provenance_and_slug_uniqueness`
Expected: prints a new timestamped path under `supabase/migrations/`. Use that exact filename everywhere below.

- [ ] **Step 2: Write the migration**

```sql
-- Phase 03 — provenance on exercises, and two exercises per skill
--
-- provenance: docs/content-spec.md requires provider / sourceUrl / permissionStatus to travel with
-- content. permission_status defaults to 'unknown', NOT 'owned': the default must not assert a
-- legal conclusion nobody reached, so an unseeded row is unpublishable rather than presumed clear.
-- Existing rows backfill to 'unknown', which is correct — they have no recorded provenance.
--
-- text + CHECK rather than an enum (AGENTS.md section 6 reserves enums for stable closed sets, and
-- this list grows when Phase 04 starts enforcing it). The CHECK is wrapped in a DO block because
-- Postgres has no ADD CONSTRAINT IF NOT EXISTS.
--
-- uniqueness: exercises_skill_slug_key allowed exactly one exercise per skill, so a second
-- Dictation could not exist under LISTENING. Exercise type is what distinguishes them, so the
-- unique key becomes (skill_id, slug, exercise_type). Dropping rather than keeping the old
-- constraint matters: a surviving narrower unique key would silently make the wider one dead.
--
-- NO policies and NO grants in this migration. `exercises` already has both from
-- 20261002170000_exercises.sql, so there is nothing new to prove about RLS here.

alter table public.exercises
  add column if not exists source_provider  text not null default 'original',
  add column if not exists source_url       text,
  add column if not exists permission_status text not null default 'unknown';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'exercises_permission_status_check'
  ) then
    alter table public.exercises
      add constraint exercises_permission_status_check
      check (permission_status in
        ('owned', 'licensed', 'permission-granted', 'reference-only', 'unknown'));
  end if;
end $$;

alter table public.exercises drop constraint if exists exercises_skill_slug_key;
alter table public.exercises
  add constraint exercises_skill_slug_type_key unique (skill_id, slug, exercise_type);

comment on column public.exercises.permission_status is
  'Rights provenance. Defaults to unknown so nothing is presumed publishable; Phase 04 enforces it.';
```

- [ ] **Step 3: Apply locally and to hosted**

Run: `npx supabase db push`
Expected: applies the one migration, then `npx supabase migration list` shows local and remote timestamps matching for every row.

- [ ] **Step 4: Write the failing integration test**

`src/lib/exercises/__tests__/schema.integration.test.ts`. Use `getSupabaseAdminClient()` from `@/lib/supabase/admin` and create fixtures under a unique slug suffix so parallel runs cannot collide. Assert:

```ts
it("defaults permission_status to unknown rather than owned", ...)
  // insert an exercise with no permission_status; expect the row's value === "unknown"

it("refuses a permission_status outside the allowed set", ...)
  // expect the insert to fail and the error to name exercises_permission_status_check

it("allows two exercises with the same slug under one skill when their types differ", ...)
  // insert ("probe-x", "dictation") then ("probe-x", "cloze"); both succeed

it("still refuses a duplicate (skill_id, slug, exercise_type)", ...)
  // insert ("probe-x", "dictation") twice; second must fail

it("records source_provider and source_url when supplied", ...)
```

Each test creates its own fixture course, skill and exercise and deletes them in `afterAll`. Delete the exercise rows first — `answer_keys` and `exercise_items` cascade from `exercises`.

- [ ] **Step 5: Run it**

Run: `RUN_INTEGRATION=1 pnpm test:integration`
Expected: PASS, 5 tests.

- [ ] **Step 6: Regenerate database types**

Run: `npx supabase gen types typescript --project-id hbnnihfhhrouwtuicvfs > src/lib/supabase/database.types.ts`
Expected: the three new columns appear on the `exercises` row type, and `pnpm typecheck` passes. If the CLI writes to stdout with a preamble banner, strip the banner — the file must start with the `export type` declaration.

- [ ] **Step 7: Commit**

```bash
git add supabase/migrations src/lib/exercises src/lib/supabase/database.types.ts
git commit -m "feat(db): provenance on exercises, and two exercises per skill"
```

---

## Task 2: Pin exercise identity on (skill, slug, exercise_type)

Phase 02 code, touched by Phase 03. Recorded as spec §7 deviation.

**Files:**
- Modify: `src/lib/media/register.ts` — `resolveUploadTarget`
- Modify: `src/lib/media/actions.ts` — `requestUploadUrlSchema`, `requestUploadUrl`
- Modify: `src/app/(teacher)/teacher/audio/{page,upload-form,select-field}.tsx`
- Test: `src/lib/media/__tests__/actions.test.ts` (existing file)

**Interfaces:**
- Consumes: Task 1's `exercises_skill_slug_type_key`.
- Produces: `resolveUploadTarget(input: { courseSlug: string; skillCode: string; exerciseSlug: string; exerciseType: string }): Promise<UploadTarget>`; `requestUploadUrl(input: unknown)` accepts an `exerciseType` field.

- [ ] **Step 1: Write the failing test**

In `src/lib/media/__tests__/actions.test.ts`, add a case that calls `requestUploadUrl` with `exerciseType: "dictation"` and an exercise that exists under that type, asserting it resolves. Also assert the same call with `exerciseType: "cloze"` against a dictation-only exercise returns `ok: false` with the existing "The exercise slug does not match any exercise in that skill." message.

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm test src/lib/media/__tests__/actions.test.ts`
Expected: FAIL — the schema strips `exerciseType`, so the lookup is still ambiguous and the negative case resolves instead of failing.

- [ ] **Step 3: Change `resolveUploadTarget`**

Add `exerciseType` to its parameter type and add `.eq("exercise_type", input.exerciseType)` to the exercise query. That is the whole fix: `maybeSingle()` currently throws on multiple rows, so leaving the predicate out would turn a second exercise into an error rather than a selection.

- [ ] **Step 4: Change `requestUploadUrl`**

Add `exerciseType: z.string().min(1, "Choose an exercise type for this recording.")` to `requestUploadUrlSchema`, and pass it into the `resolveUploadTarget` call. Leave `buildMediaObjectKey` alone — its signature is unchanged, and the documented key convention stays `courses/{courseSlug}/{skillCode}/{exerciseSlug}/audio/{uuid}.{ext}`.

- [ ] **Step 5: Update the teacher cascade**

`CatalogExercise` in `register.ts` gains `exerciseType: string`, `readUploadCatalog` selects `exercise_type`, and `select-field.tsx` groups or labels exercises by type so two same-slug entries are distinguishable in the dropdown. Run `pnpm seed` is not needed — the seeded course has no exercises yet.

- [ ] **Step 6: Run the tests**

Run: `pnpm test`
Expected: PASS, and the count is **higher than 113** by however many cases this task adds.

- [ ] **Step 7: Commit**

```bash
git add src/lib/media src/app/\(teacher\)/teacher/audio
git commit -m "fix(media): pin exercise identity on (skill, slug, exercise_type)"
```

---

## Task 3: Vocabulary and normalization

**Files:**
- Create: `src/features/exercises/dictation/types.ts`
- Create: `src/features/exercises/dictation/normalization.ts`
- Test: `src/features/exercises/dictation/__tests__/normalization.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `DictationScoringConfig`, `DiffEntry`, `DictationExercisePayload`, `SubmitDictationResult` from `types.ts`; `normalizeForScoring(raw: string, config: DictationScoringConfig): string[]` from `normalization.ts`.

- [ ] **Step 1: Write `types.ts`**

Four types, exactly as spec §4.7 and §2.2 define them. `DictationScoringConfig` is `{ mode: "word_accuracy"; ignoreCase: boolean; ignorePunctuation: boolean }`. `DiffEntry` is the four-variant union. `DictationExercisePayload` and `SubmitDictationResult` are the spec's shapes verbatim, including `canonicalTranscript` and both `expected` and `response` normalized arrays.

`types.ts` must import nothing. It is the one module a `"use client"` file is allowed to import, so an import here is a leak waiting to happen.

- [ ] **Step 2: Write the failing tests**

`normalization.test.ts`, one `describe` per config flag:

```ts
describe("ignoreCase", () => {
  it("folds case when enabled", ...)       // "The Cat" -> ["the","cat"]
  it("preserves case when disabled", ...)   // "The Cat" -> ["The","Cat"]
});

describe("whitespace", () => {
  it("trims and collapses internal runs", ...)  // "  a   b  " -> ["a","b"]
  it("returns [] for a whitespace-only string", ...)
  it("returns [] for the empty string", ...)
});

describe("ignorePunctuation", () => {
  it("strips an apostrophe inside a contraction", ...)   // "don't" -> ["dont"]
  it("strips a possessive apostrophe", ...)              // "John's" -> ["Johns"]
  it("matches curved and straight quotes", ...)          // "“hi”" and "\"hi\"" -> ["hi"]
  it("strips trailing punctuation", ...)                 // "cat." -> ["cat"]
  it("keeps punctuation when disabled", ...)             // "cat." -> ["cat."]
  it("collapses a hyphenated compound", ...)             // "well-known" -> ["wellknown"]  // accepted cost, spec section 2.1
});

describe("unicode", () => {
  it("normalizes NFC and NFD to the same words", ...)    // "café" NFC vs NFD -> ["café"]
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `pnpm test src/features/exercises/dictation/__tests__/normalization.test.ts`
Expected: FAIL — unresolved import for `@/features/exercises/dictation/normalization`.

- [ ] **Step 4: Implement `normalizeForScoring`**

Five ordered steps per spec §2.1. Step 4 strips `/[\p{P}\p{S}]/gu` when `ignorePunctuation` — note `\p{S}` as well as `\p{P}`, so a stray currency or math symbol in a candidate answer is normalised away rather than becoming a substitution. Step 5 returns `[]` when nothing survives, which is what makes `expectedWordCount = 0` reachable in Task 4.

Use `Array.from(...)` over `String.prototype.split` where you iterate code points, so an emoji or a surrogate pair is not split into two halves.

- [ ] **Step 5: Run the tests**

Run: `pnpm test`
Expected: PASS, count above 113 + 12.

- [ ] **Step 6: Commit**

```bash
git add src/features/exercises/dictation
git commit -m "feat(dictation): shared types and the normalization pipeline"
```

---

## Task 4: Scoring

**Files:**
- Create: `src/features/exercises/dictation/scoring.ts`
- Test: `src/features/exercises/dictation/__tests__/scoring.test.ts`

**Interfaces:**
- Consumes: `DictationScoringConfig`, `DiffEntry` from Task 3.
- Produces: `DictationGradeResult = { score: number; isCorrect: boolean; expected: string[]; response: string[]; diff: DiffEntry[] }` and `gradeDictation(input: { expected: string; response: string; config: DictationScoringConfig }): DictationGradeResult`.

- [ ] **Step 1: Write the failing tests**

Cover spec §5 rows 1, 5, 6, 7, 8, 9, plus the cases the documents left implicit:

```ts
it("scores an exact match as 1 with every entry correct", ...)
it("reports one missing word and scores (n-1)/n", ...)
it("reports one extra word without changing the denominator", ...)      // row 6
it("reports one substituted word", ...)
it("reports every word missing for an empty response", ...)             // row 8, score 0
it("scores an empty response against empty expected as 1", ...)         // row 9
it("scores 0 when expected is empty and the response is not", ...)
it("scores 0.67 for expected 'a b c' against response 'b c'", ...)      // LCS, not positional
it("breaks LCS ties left-first and is deterministic across runs", ...)
it("aligns repeated words without inflating the score", ...)
  // expected "the cat sat on the mat", response "the cat sat on a mat"
  // correct === 5, and score === 1 — the second "the"/"mat" pair must not double-count
it("is idempotent: grading the normalized form grades identically", ...)
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm test src/features/exercises/dictation/__tests__/scoring.test.ts`
Expected: FAIL — unresolved import for `@/features/exercises/dictation/scoring`.

- [ ] **Step 3: Implement the LCS**

`alignWords(expected: string[], response: string[]): Array<{ expectedIndex?: number; responseIndex?: number }>`.

Bottom-up DP over an `(n+1) × (m+1)` table of match lengths, then a backtrack from `[0][0]`. **On a tie, prefer consuming the expected word** — i.e. emit `missing` before `correct` — which makes the backtrack left-first and deterministic. A greedy or forward-walking implementation will pass the obvious cases and fail the tie test, so write the tie test first and keep it.

- [ ] **Step 4: Implement the diff assembly**

`gradeDictation` calls `normalizeForScoring` on both inputs, runs the alignment, then walks the two leftover lists in parallel: both non-empty → `substituted`, expected only → `missing`, response only → `extra`. This is spec §2.2 step 2 and it must be explicit code, not an emergent property of the backtrack.

- [ ] **Step 5: Implement the score**

```ts
score = expected.length === 0
  ? (response.length === 0 ? 1 : 0)
  : correctCount / expected.length;
isCorrect = score === 1;
```

`correctCount` counts `correct` entries only. `substituted`, `missing` and `extra` contribute nothing.

- [ ] **Step 6: Run the tests**

Run: `pnpm test`
Expected: PASS, count above the Task 3 figure + 13.

- [ ] **Step 7: Commit**

```bash
git add src/features/exercises/dictation
git commit -m "feat(dictation): LCS word alignment and scoring"
```

---

## Task 5: Seed content, audio generator, seed script

The heaviest task, and the one that decides whether the E2E can run at all.

**Both risky halves were probed on this machine before this plan was written**, and one of them failed:

| Risk | Result |
|---|---|
| `System.Speech.Synthesis.SpeechSynthesizer` resolvable? | **No** — `Unable to find type`. It loads only after `Add-Type -AssemblyName System.Speech`. Step 5 pins that line. |
| An English voice installed? | Yes: Microsoft David Desktop, Microsoft Zira Desktop. Offline, deterministic. |
| WAV round trip? | Yes — one sentence produced a valid 252,892-byte file. |
| Direct PUT/HEAD/DELETE to R2 from a Node script? | Yes, all four succeeded against `yle-elearning-audio`. The probe object was deleted. |

**Segment timings are measured, never authored.** The content file carries transcripts only; the generator emits a timing file from the bytes it just produced; the seed script independently re-derives the duration and refuses to seed if the two disagree. See step 5 for why the third check exists.

**Files:**
- Create: `content/b1-preliminary/listening-dictation-001.json`
- Create: `scripts/make-dictation-audio.ps1`
- Create: `scripts/seed-content.ts`
- Test: `scripts/__tests__/seed-content.test.ts`

**Interfaces:**
- Consumes: Task 1's columns and `exercises_skill_slug_type_key`; Phase 02's `media_assets_object_key_safe` constraint.
- Produces: `wavDurationMs(buffer: Buffer): number` and `assertSegmentsWithinAudio(timings, durationMs)` exported from `scripts/seed-content.ts`; `local-assets/audio/dictation-001.timing.json` written by the generator; a published exercise `b1-preliminary / LISTENING / dictation / listening-dictation-001` with N items, each with an `answer_keys` row and a `media_segments` row, all reproducible by re-running `pnpm seed:content`.

- [ ] **Step 1: Write the content file**

Shape per `docs/content-spec.md`, with these values fixed:

```json
{
  "courseSlug": "b1-preliminary",
  "skillCode": "LISTENING",
  "exerciseType": "dictation",
  "slug": "listening-dictation-001",
  "title": "Listening Dictation 001",
  "instructions": "Listen and type what you hear.",
  "source": { "provider": "original", "sourceUrl": null, "permissionStatus": "owned" },
  "publish": true,
  "audio": {
    "mimeType": "audio/wav",
    "objectKey": "courses/b1-preliminary/LISTENING/listening-dictation-001/audio/6f1c9a30-5b2e-4d18-9a47-3e8c1b7d2042.wav"
  },
  "items": [
    { "position": 1, "transcript": "..." },
    { "position": 2, "transcript": "..." },
    { "position": 3, "transcript": "..." }
  ]
}
```

**No `startMs` or `endMs`.** The draft spec showed them in the content file; they are now produced by the generator and live in `local-assets/audio/dictation-001.timing.json`. Authoring them here is what the probe proved to be the trap — see step 5.

**The three transcripts must share no vocabulary with any UI string in the app** — no word from them may appear in `instructions`, in a button label, or in any copy a test asserts on. Task 12's leak assertion greps the rendered HTML for every transcript word, and a collision between, say, "museum" and a heading produces a failure that looks like a security bug and is not. Choose distinctive proper nouns and check them against `src/app/**` before committing.

`answer` is `{"transcript": "<transcript>"}` and `scoring_config` is `{"mode":"word_accuracy","ignoreCase":true,"ignorePunctuation":true}`. Put the `answer`/`scoring_config` shape in the seed script's Zod schema, not in the content file, so the content file stays the shape `docs/content-spec.md` documents.

**The `objectKey` is read from the content file, not minted.** This is a deliberate difference from Phase 02's runtime path and it needs justifying in the file's header: Phase 02 mints at signing time because the caller is an untrusted browser, and a fixed key there would let a re-sign overwrite a live asset. Here the caller is a tracked file in Git, so a stable key makes re-seeding idempotent — editing a transcript rewrites the same object, which is exactly what an edit should do. `media_assets_object_key_safe` still validates the shape at insert time, so a malformed key is refused by Postgres rather than stored.

- [ ] **Step 2: Write the failing test**

`scripts/__tests__/seed-content.test.ts` imports the script's pure helpers as siblings (`../seed-content`, per the `scripts/**/__tests__` glob), which requires the script to export its Zod schema, `wavDurationMs`, `assertSegmentsWithinAudio` and its row-shaping functions, and to run `main()` only when invoked directly.

```ts
it("rejects a content file whose permissionStatus is missing", ...)
it("rejects a transcript that is not a non-empty string", ...)
it("maps an item to answer_keys.answer as { transcript }", ...)
it("builds a DictationScoringConfig with ignoreCase and ignorePunctuation true", ...)
it("refuses a content file whose objectKey does not start with the course prefix", ...)

it("derives a duration from byteRate rather than from block align", ...)
  // fixture: 44100 Hz mono 16-bit, 44100 bytes of audio -> 1000 ms.
  // The probe read block-align at offset 32 instead of bits-per-sample at 34 and returned
  // 45,868 ms for a 5.7 s clip, so this pins the arithmetic that actually decides the value.

it("refuses segments whose endMs exceeds the recording duration", ...)
  // assertSegmentsWithinAudio([{ endMs: 9000 }], 8000) throws, naming both numbers
it("refuses segments that are not in ascending, non-overlapping order", ...)
it("accepts segments that exactly reach the recording duration", ...)
```

- [ ] **Step 3: Run to verify it fails**

Run: `pnpm test scripts/__tests__/seed-content.test.ts`
Expected: FAIL — the script does not exist.

- [ ] **Step 4: Implement `scripts/seed-content.ts`**

Zod-parse the JSON, load `local-assets/audio/dictation-001.timing.json`, then in order: resolve course/skill (upsert by natural key); upsert the exercise on `(skill_id, slug, exercise_type)` writing `source_provider`, `source_url`, `permission_status` from `source`, and `is_published` from `publish`; upsert each item on `(exercise_id, position)`; upsert each `answer_keys` row on `exercise_item_id`; ensure the audio exists.

For the audio: `HeadObject` on `objectKey` first. If it is absent, `PutObjectCommand` the file from `local-assets/audio/dictation-001.wav`, then `HeadObject` again to read the true `ContentLength` and content type. Upsert the `media_assets` row on `object_key` with `size_bytes` from R2 and `duration_ms` from `wavDurationMs`, then upsert a `media_segments` row per timing entry and point `exercise_items.media_segment_id` at it.

`duration_ms` is written from the **local file's** header, never from R2's `ContentLength` — R2 reports bytes, not milliseconds, and Phase 02 already recorded that "R2 did not say" is indistinguishable from `0`.

Idempotence is the requirement: running `pnpm seed:content` twice must leave byte-identical rows. Use `upsert` on natural keys throughout, and never generate a fresh `object_key`.

Build the Supabase and S3 clients inline with `createClient` and `S3Client`, following the header of `scripts/cleanup-media.ts` — Node cannot resolve the `@/*` alias, so nothing from `src/` may be imported here. That constraint is why `objectKey` comes from the content file rather than from `buildMediaObjectKey`.

If the WAV or the timing file is missing, print which one and the command that produces it, and exit non-zero. A half-seeded exercise with no audio makes the loader throw `notFound()`, which reads as "no such exercise" and sends whoever hits it looking in the wrong place.

- [ ] **Step 5: Write the audio generator**

`scripts/make-dictation-audio.ps1` reads the content JSON, speaks the item transcripts into **one** WAV at `local-assets/audio/dictation-001.wav`, and writes `local-assets/audio/dictation-001.timing.json`.

Three lines are load-bearing and each corresponds to a failure the probe actually hit:

```powershell
Add-Type -AssemblyName System.Speech   # 1. without this the type does not resolve at all
$synth = [System.Speech.Synthesis.SpeechSynthesizer]::new()
$synth.Rate = -1                       # 2. slower than default; dictation must be followable
$synth.SetOutputToWaveFile($outPath)   # 3. without this, Speak() plays to the audio device
try { $synth.Speak($speech) } finally { $synth.Dispose() }
```

1. Without `Add-Type`, `[System.Speech.Synthesis.SpeechSynthesizer]::new()` throws `Unable to find type` — which reads as a missing OS feature rather than a missing line.
2. `Rate = -1` is the slowest useful setting; dictation the learner cannot follow is not a dictation exercise.
3. `SetOutputToWaveFile` is what redirects output from the speakers to the file.

To derive the timings, **speak each item to its own temporary WAV, measure it, then concatenate**. The durations come from the generated bytes, never from a guess:

```powershell
$dur = [math]::Round(($bytes.Length - 44) / $byteRate * 1000)
```

**`byteRate` is at header offset 28.** Not block-align (32), not bits-per-sample (34) — reading block-align as if it were bits-per-sample is the specific mistake the probe made, and it produced a duration 8× too large. `Step 5`'s unit test pins the arithmetic.

Concatenating WAV bodies requires the outputs to share a sample rate, bit depth and channel count; `SpeechSynthesizer` uses one format for the whole run, so they do. Write the final file's RIFF sizes after concatenation rather than trusting a per-item length.

The header of the `.ps1` must record three things a future reader cannot infer: it is **Windows-only**; it must run under **`powershell.exe` (Windows PowerShell 5.1), not `pwsh`** — `pwsh` is not installed on this machine and `System.Speech` is not in PowerShell 7's base runtime without a NuGet package, so a PS7 user gets a second, different failure; and the **content JSON is the source of truth**, not this script.

The script also states that the whole exercise's speech is one WAV carved into segments, so no per-item files exist.

- [ ] **Step 6: Register the scripts**

Add to `package.json`:

```json
"audio:dictation": "powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/make-dictation-audio.ps1",
"seed:content": "node --env-file-if-exists=.env.local scripts/seed-content.ts"
```

`powershell.exe` is named explicitly, not `powershell`, so a contributor on PowerShell 7 gets the documented Windows-only error rather than a type-resolution error. The `--env-file-if-exists` form on the Node script is load-bearing, not stylistic: bare `node` does not read `.env.local`, and Phase 02's completion note records three operator scripts failing with a misleading "not set" error before this was fixed.

- [ ] **Step 7: Generate, seed, and verify**

Run: `pnpm audio:dictation`, then `pnpm seed:content`, then re-run `pnpm seed:content` and confirm the second run reports no inserts.
Expected: the first seed prints the exercise id and N items; the second is a no-op. If the timing file and the WAV disagree, the seed **fails** and names both numbers — that is the check working, not a bug.

Confirm the generated timings are sane before seeding:

```bash
cat local-assets/audio/dictation-001.timing.json
```

Expected: three entries, ascending, `startMs` of each equal to the previous `endMs`, and the last `endMs` at or just under the WAV's duration. A last `endMs` far below the duration means the concatenation wrote less audio than was spoken.

Verify against the database:

```sql
select e.slug, e.permission_status, e.is_published,
       count(i.id) as items,
       count(ak.id) as keys,
       count(s.id) as segments
from public.exercises e
left join public.exercise_items i on i.exercise_id = e.id
left join public.answer_keys ak on ak.exercise_item_id = i.id
left join public.media_segments s on s.id = i.media_segment_id
where e.slug = 'listening-dictation-001'
group by e.slug, e.permission_status, e.is_published;
```

Expected: `owned`, `true`, `3`, `3`, `3`.

- [ ] **Step 8: Run the tests**

Run: `pnpm test`
Expected: PASS, count above the Task 4 figure + 10.

- [ ] **Step 9: Commit**

```bash
git add content scripts package.json
git commit -m "feat(content): seedable dictation exercise with provenance and generated audio"
```

---

## Task 6: Loader

**Files:**
- Create: `src/features/exercises/dictation/loader.ts`
- Test: `src/features/exercises/dictation/__tests__/loader.test.ts`

**Interfaces:**
- Consumes: Task 3's `DictationExercisePayload`; Phase 02's `createPlaybackUrl` and `buildMediaObjectKey` conventions.
- Produces: `loadDictationExercise(exerciseId: string): Promise<DictationExercisePayload>`, throwing `notFound()` when the exercise is not visible or not gradable.

- [ ] **Step 1: Write the failing tests**

Mock `getSupabaseServerClient` and `getSupabaseAdminClient` to return fixed rows, following the mocking style already used in `src/lib/media/__tests__/actions.test.ts`.

```ts
it("selects exercise columns without selecting exercise_items.content", ...)
  // assert the select string for exercise_items never contains "content"
it("returns zero items rather than throwing when content is null", ...)
it("calls notFound when the cookie-scoped query returns no exercise", ...)
it("calls notFound when exercise_type is not dictation", ...)
it("calls notFound when the exercise is not published", ...)     // RLS returns nothing; assert anyway
it("calls notFound when any item has no media segment", ...)
it("calls notFound when any item has no answer_keys row", ...)   // spec section 3 step 6
it("returns one presigned URL for the shared asset", ...)        // not one per item
it("carries mediaAssetId, startMs, endMs and expiresAt per item", ...)
it("omits exercises.settings from the payload", ...)             // spec section 4.7
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm test src/features/exercises/dictation/__tests__/loader.test.ts`
Expected: FAIL — unresolved import.

- [ ] **Step 3: Implement the loader**

Two reads, in this order:

```ts
const supabase = await getSupabaseServerClient();      // RLS decides visibility
const exercise = await supabase.from("exercises")
  .select("id, slug, title, instructions, exercise_type, is_published")
  .eq("id", exerciseId).eq("exercise_type", "dictation").maybeSingle();
```

Then the items **with named columns and `content` absent from the list**:

```ts
admin.from("exercise_items")
  .select("id, position, prompt, media_segment_id")
  .eq("exercise_id", exerciseId).order("position");
```

`content` is `jsonb not null` and reachable, so a `select("*")` would ship whatever is in it to every student in the RSC payload. Name the columns.

Then, via the service role and only after the cookie read succeeded, the segment bounds and the shared asset id. Every item in a Phase 03 exercise points at the same asset — one file, N segments — so resolve the distinct asset ids and presign **once per distinct asset**, not once per item. Verify the count is 1 in the test above so a future per-item change has to be deliberate.

- [ ] **Step 4: Run the tests**

Run: `pnpm test`
Expected: PASS, count above the Task 5 figure + 10.

- [ ] **Step 5: Commit**

```bash
git add src/features/exercises/dictation
git commit -m "feat(dictation): RLS-scoped exercise loader"
```

---

## Task 7: submitDictation

**Files:**
- Create: `src/features/exercises/dictation/actions.ts`
- Test: `src/features/exercises/dictation/__tests__/actions.test.ts`

**Interfaces:**
- Consumes: `gradeDictation` (Task 4), `DictationScoringConfig` / `SubmitDictationResult` (Task 3).
- Produces: `submitDictation(input: unknown): Promise<SubmitDictationResult>`.

- [ ] **Step 1: Write the failing tests**

```ts
it("refuses the whole submission when one item id belongs to another exercise", ...)
  // two items, one foreign -> ok:false, and NO attempt row written
it("grades an omitted item as zero rather than skipping it", ...)   // Review Focus 3
it("grades a whitespace-only response as zero", ...)
it("takes user_id from the session and ignores one in the payload", ...)
it("refuses when an item has no answer_keys row", ...)
it("refuses an exercise with zero items", ...)                      // the NaN mean guard
it("writes attempt, then attempt_answers, then updates the attempt", ...)
it("stores the mean of item scores with max_score 1", ...)
it("returns the canonical transcript only after grading", ...)
it("never echoes a client-supplied score", ...)                     // unknown key -> Zod strips or rejects
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm test src/features/exercises/dictation/__tests__/actions.test.ts`
Expected: FAIL — unresolved import.

- [ ] **Step 3: Implement the schema**

```ts
const submitSchema = z.object({
  exerciseId: z.uuid("That is not an exercise id."),
  answers: z.array(z.object({
    exerciseItemId: z.uuid("That is not an exercise item id."),
    response: z.string().max(MAX_RESPONSE_CHARS, "That answer is too long."),
  })).max(MAX_ITEMS_PER_SUBMISSION),
});
```

`z.object` strips unknown keys, so a client that sends `score` or `user_id` has them discarded before the handler sees them. `MAX_RESPONSE_CHARS` is 5000 and `MAX_ITEMS_PER_SUBMISSION` is 200 — a dictation answer is a sentence, and both bounds exist so the action cannot be used to write megabytes into `attempt_answers.response`.

- [ ] **Step 4: Implement the ten steps**

In order, per spec §3: `requireAuth()` outside any `try`; parse; read the exercise and its items through the **cookie** client; refuse if any submitted id is not in that list; read `answer_keys` through the **service role**; refuse if any item lacks a row; fill omitted items with `{ text: "" }`; grade; write; return.

Nothing is written before the write step, so steps 4–7 are refusals, not repairs.

- [ ] **Step 5: Implement the three-step write**

```ts
await admin.from("attempts").insert({ user_id: userId, exercise_id: exerciseId, started_at: now });
await admin.from("attempt_answers").insert(rows);      // every item, including blank ones
await admin.from("attempts").update({ submitted_at: now, score, max_score: 1 }).eq("id", attemptId);
```

All three through the service role. A student's PostgREST session cannot write `score`, `is_correct` or `submitted_at` at all — Phase 01's column grants mean the database rejects the attempt independently of this code.

- [ ] **Step 6: Run the tests**

Run: `pnpm test`
Expected: PASS, count above the Task 6 figure + 10.

- [ ] **Step 7: Commit**

```bash
git add src/features/exercises/dictation
git commit -m "feat(dictation): server-side grading and attempt persistence"
```

---

## Task 8: The exercise page and its client components

The only task with no unit tests, by construction — there is no React testing library and none may be added.

**Files:**
- Create: `src/features/exercises/dictation/{DictationExercise,DictationPlayer,DictationItem,DiffView}.tsx`
- Create: `src/app/(protected)/learn/exercises/[exerciseId]/page.tsx`

**Interfaces:**
- Consumes: `DictationExercisePayload`, `SubmitDictationResult`, `DiffEntry` (Task 3); `loadDictationExercise` (Task 6); `submitDictation` (Task 7); `createPlaybackUrl` (Phase 02).
- Produces: route `/learn/exercises/[exerciseId]`, authenticated.

- [ ] **Step 1: Write the page**

```tsx
export default async function DictationExercisePage({ params }: PageProps<"/learn/exercises/[exerciseId]">) {
  await requireAuth();
  const { exerciseId } = await params;
  const payload = await loadDictationExercise(exerciseId);
  return <DictationExercise payload={payload} />;
}
```

No `returnTo`, matching the `media/play` route: nothing in this app reads `?next=`.

- [ ] **Step 2: Write `DictationPlayer`**

`<audio>` with `preload="metadata"`, **no `crossorigin`** — the Phase 02 comment on `media/play` explains why, and that reasoning transfers unchanged. Segment bounds are client-side because native controls cannot bound playback:

```ts
const play = async () => {
  const el = audioRef.current;
  if (!el) return;
  if (Date.now() >= Date.parse(expiresAt) - RENEW_MARGIN_MS) {
    const fresh = await createPlaybackUrl(mediaAssetId);   // Review Focus 2
    if (!fresh.ok) { setError(fresh.error); return; }
    setUrl(fresh.url); setExpiresAt(fresh.expiresAt);
    el.src = fresh.url;
  }
  el.currentTime = startMs / 1000;
  await el.play();
};
```

`onTimeUpdate` pauses at `endMs` and rewinds to `startMs`. `RENEW_MARGIN_MS` is 30_000.

- [ ] **Step 3: Write `DictationItem` and `DiffView`**

`<label>` bound to a `<textarea>` with a visible focus ring. `DiffView` renders each `DiffEntry` with **both** a colour and a text marker plus an `aria-label` — colour alone fails WCAG 1.4.1, and a student who cannot tell missing from substituted cannot use the feedback.

- [ ] **Step 4: Write `DictationExercise`**

Holds `Record<string, string>` of responses, a `useTransition` submit, and the inline result. Disable the submit button while the transition is pending — spec §3.3 records that this is UX polish and not a server-side guarantee.

The result replaces the inputs in place; there is no navigation and no result route.

- [ ] **Step 5: Verify by hand**

Run `pnpm dev`, sign in as `student-dev@example.com`, open `/learn/exercises/<the seeded id>`, play an item, type an answer, submit. Confirm the score, the diff, and the canonical transcript render, and that `attempts` gained a row.

- [ ] **Step 6: Run the gates that do cover this task**

Run: `pnpm lint && pnpm typecheck && pnpm build`
Expected: all clean. `next typegen` must be re-run because a new route was added.

- [ ] **Step 7: Commit**

```bash
git add src/features/exercises/dictation src/app/\(protected\)/learn
git commit -m "feat(dictation): exercise page, player, item input and diff view"
```

---

## Task 9: Client boundary

**Files:**
- Create: `src/features/exercises/dictation/__tests__/boundary.test.ts`

**Interfaces:**
- Consumes: nothing at runtime; reads `src/features/` as text.
- Produces: a test that fails if a `"use client"` module under `src/features/` imports the admin client, `answer_keys`, or the scoring modules.

- [ ] **Step 1: Write the test**

Walk `src/features/` with `readdirSync`/`readFileSync`, the way `r2-boundary.test.ts` walks `src/`. For every file whose text contains `"use client"`:

```ts
it("imports no module that can read an answer key", ...)
it("imports no scoring or normalization module", ...)
it("imports no admin client", ...)
it("writes nothing to localStorage or sessionStorage", ...)
```

The last one carries the presigned URL property from spec §6. A 300-second bearer token must not outlive the request that minted it, and a browser module that writes one to storage would hold it for the tab's lifetime. Asserting it as text is the only way to check without a React testing library, and it is cheap.

Assert the module list is non-empty, so the walk cannot pass vacuously by finding no client files.

- [ ] **Step 2: Prove non-vacuity**

Create `src/features/exercises/dictation/tmp-offender.tsx` containing `"use client"` and an import of `@/features/exercises/dictation/scoring`. Re-run: the scoring test must FAIL.
Expected: FAIL on the temporary file.

- [ ] **Step 3: Remove the offender and re-run**

Delete `tmp-offender.tsx`, re-run.
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/features/exercises/dictation/__tests__/boundary.test.ts
git commit -m "test(dictation): pin the client/server boundary"
```

Phase 02's completion note §7 records a boundary test that proved nothing because its walk root already contained client components. Step 2 exists because of that.

---

## Task 10: Dictation RLS integration

**Files:**
- Create: `src/features/exercises/dictation/__tests__/dictation-rls.integration.test.ts`

**Interfaces:**
- Consumes: Task 1's schema, Task 5's fixtures.
- Produces: proof that Phase 01's grants still hold under a real dictation attempt.

- [ ] **Step 1: Write the tests**

Using the fixture style in `src/lib/auth/__tests__/rls.integration.test.ts` — real users, real rows, asserted as `anon` and `authenticated`:

```ts
it("refuses a student select of answer_keys", ...)                       // zero rows, no error
it("refuses anon select of answer_keys", ...)                            // error or zero rows — assert whichever, explicitly
it("refuses a student writing score on their own attempt", ...)          // PostgREST error, assert the error not the absence of rows
it("refuses a student writing is_correct on their own attempt", ...)
it("refuses a student setting submitted_at on their own attempt", ...)
it("refuses a student inserting an attempt_answers row for another student's attempt", ...)
it("lets a student read their own graded attempt and its answers", ...)
it("lets a student read a published exercise but not a draft", ...)
it("refuses anon reading attempts", ...)
```

The three write refusals assert **the error**, not the absence of rows. Phase 02's completion note §11 explains why: a policy absence yields zero rows, a missing grant yields `permission denied`, and only the second proves the column grant.

- [ ] **Step 2: Run**

Run: `RUN_INTEGRATION=1 pnpm test:integration`
Expected: PASS, 9 tests, and the pre-existing 39 still pass.

- [ ] **Step 3: Commit**

```bash
git add src/features/exercises/dictation
git commit -m "test(dictation): attempts stay server-graded under RLS"
```

---

## Task 11: Reproducibility integration

**Files:**
- Create: `src/features/exercises/dictation/__tests__/regrade.integration.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces: proof of the acceptance criterion "result is reproducible from the saved response + answer key".

- [ ] **Step 1: Write the test**

```ts
it("reproduces the stored attempt score from response + answer key", ...)
  // insert an attempt + graded answers through submitDictation (real service-role path)
  // read attempt_answers.response and answer_keys.answer back
  // re-run gradeDictation on them
  // expect the recomputed per-item scores and the mean to equal attempts.score exactly

it("reproduces exactly across repeated runs", ...)
  // grade the same persisted row ten times; expect identical diffs

it("does not depend on the order the answers are read in", ...)
  // reverse the row order; expect the same per-item scores
```

Assert equality with `toBe`, not `toBeCloseTo`. A stored `numeric` round-trips through PostgREST as a JS number, so the recomputation must be bit-identical or the criterion is not met.

- [ ] **Step 2: Run**

Run: `RUN_INTEGRATION=1 pnpm test:integration`
Expected: PASS, 3 tests.

- [ ] **Step 3: Commit**

```bash
git add src/features/exercises/dictation
git commit -m "test(dictation): grading is reproducible from the persisted response"
```

---

## Task 12: E2E

**Files:**
- Create: `tests/e2e/dictation.spec.ts`
- Modify: `.env.example`

**Interfaces:**
- Consumes: everything above.
- Produces: the phase's end-to-end acceptance evidence.

- [ ] **Step 1: Write the spec**

Follow `tests/e2e/media.spec.ts`: provision throwaway teacher and student accounts with an `e2e-` email prefix, provision or reuse the seeded content, and delete everything in `afterAll`.

```ts
test("a student completes a dictation exercise and the attempt is persisted", async ({ page, request }) => {
  // login as the throwaway student
  // open /learn/exercises/<seeded id>
  // click play on item 1; assert audio.duration > 0  (same poll as media.spec.ts)
  // type a deliberately imperfect answer in each item
  // submit
  // assert the score, the diff, and the canonical transcript are visible
  // assert the page HTML contains none of the transcript words that were NOT typed   // Review Focus 4
  // assert via the admin client that an attempts row exists for this user
  // assert no transcript word appears in the HTML of the pre-submit page             // the leak assertion
});
```

The leak assertion must run against the page **before** submitting, when there is nothing to show a transcript yet. Assert it on the fetched HTML, not on rendered text, because the leak would be in the RSC payload inside a `<script>` tag.

- [ ] **Step 2: Gate it**

Guard the whole file with `test.skip(!process.env.E2E_DICTATION, "Set E2E_DICTATION=1 to run dictation tests against a live project")`, matching the existing `E2E_MEDIA` and `E2E_AUTH` guards.

Document `E2E_DICTATION` in `.env.example` alongside the other two, including that it needs a real project and a non-empty bucket, and that it leaves debris if it fails so `pnpm test:e2e:cleanup:all` is the way back.

- [ ] **Step 3: Run it**

Run: `E2E_DICTATION=1 pnpm test:e2e`
Expected: PASS. Then confirm cleanup:

```bash
pnpm test:e2e:cleanup:all
```

Expected: `0 object(s), 0 media_assets row(s), …` and no leftover `e2e-` accounts.

- [ ] **Step 4: Confirm the gating still works**

Run: `pnpm test:e2e`
Expected: the dictation tests are **skipped with a reason**, not silently absent. Phase 02's completion note §6 is explicit that skips must be named, never counted as green.

- [ ] **Step 5: Commit**

```bash
git add tests/e2e .env.example
git commit -m "test(e2e): dictation exercise end to end"
```

---

## Task 13: Documentation and the completion gate

**Files:**
- Modify: `notes/future-work.md`, `README.md`, `.env.example`

- [ ] **Step 1: Record the deferred items in `notes/future-work.md`**

Add a **Phase 05 prerequisites** section with the abandoned-attempt TTL, carrying the reasoning the user established: Phase 03 creates attempts at submit time so a student navigating away leaves nothing, the residue is a crash between insert and update, and a TTL is only meaningful once attempts are displayed — before that a reaper cannot distinguish an abandoned attempt from an old one.

Also add: exercise discovery has no route (Phase 05), and `scripts/make-dictation-audio.ps1` is Windows-only with no documented alternative (flagged for Phase 06 so a non-Windows contributor hits it knowingly).

Do not remove any existing item. Every Phase 02 item that landed moved to **Resolved**; the Phase 02 follow-ups that just landed should be moved there too.

- [ ] **Step 2: Update `README.md`**

Phase 3 → Complete, with `notes/phase-03-completion.md` as the outcome row.

- [ ] **Step 3: Run the full gate on Node 22**

```bash
export PATH="/c/Users/admin/AppData/Local/Temp/opencode/node-v22.23.3-win-x64:$PATH"
node -v                       # must print v22.23.3
pnpm lint
pnpm typecheck
pnpm test
pnpm build
RUN_INTEGRATION=1 pnpm test:integration
E2E_DICTATION=1 pnpm test:e2e
pnpm test:e2e:cleanup:all
grep -rlo "R2_SECRET_ACCESS_KEY\|R2_ACCESS_KEY_ID\|R2_ACCOUNT_ID\|sb_secret_" .next/static/
```

Expected: all clean; the final `grep` prints nothing and exits 1. A green TypeScript build is not evidence of correctness — the counts are.

- [ ] **Step 4: Write `notes/phase-03-completion.md`**

Per `AGENTS.md` §9: files created and changed, migrations added, commands run, tests and results, known limitations, deviations from the phase document. Every deviation in spec §7 gets a paragraph, not a line — in particular the `resolveUploadTarget` change (Phase 02 code touched), the seed script's direct R2 write, and the apostrophe-rule correction to a spec that contradicted itself.

- [ ] **Step 5: Commit**

```bash
git add notes README.md .env.example
git commit -m "docs: phase 03 completion report"
```

---

## Execution Notes

Run the gate with Node 22 prepended to `PATH` at least once before declaring the phase complete — local default is v24 and CI is 22.

Apply migrations with `supabase db push` only. If a migration is applied through MCP, delete and re-create it with the CLI rather than trying to repair the version prefix.

If Task 8's manual verification fails to play audio, check the URL renewal path before anything else: it is the one assumption in the spec (§4.2) that has never been exercised, because Phase 02's only caller of `createPlaybackUrl` is a Server Component and this is the first call from a Client Component.

Task 5's two environmental risks were probed on this machine before the plan was written — TTS and the direct-to-R2 write. Both work, but only with the specifics pinned in Task 5. If a future contributor reports that seeding fails, check those two lines before debugging the seed logic: `Add-Type -AssemblyName System.Speech` is absent from almost every copy-paste of this pattern found online, and its absence reports as a missing operating-system feature rather than a missing line.