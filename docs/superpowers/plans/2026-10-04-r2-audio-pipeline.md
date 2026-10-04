# R2 Audio Pipeline — Phase 02 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A teacher can upload an audio file directly to a private Cloudflare R2 bucket and attach it to an exercise item; a signed-in student can obtain a short-lived playback URL for published exercises, and no one can obtain URLs they are not entitled to.

**Architecture:** Server Actions are the only entry point. The server mints the R2 object key from validated database identifiers, creates the `media_assets` row as `pending`, and returns a presigned PUT whose signature binds `content-type`. The browser PUTs bytes straight to R2; the server then confirms the object with `HeadObject` and flips the row to `ready`. Playback authorization is delegated to RLS: the cookie-scoped client asks the database whether the caller may see the row, and only a row already proven visible has its `object_key` read via the service role for presigning.

**Tech Stack:** Next.js 16 App Router (Server Actions, RSC), TypeScript strict, Supabase (Postgres + Auth + RLS), `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`, Zod, Vitest, Playwright.

**Spec:** `specs/r2-audio-access.md` — read it before starting. The plan implements that spec; where they disagree, the spec wins and the plan is wrong.

## Global Constraints

- Package manager is **pnpm 12.6.0** only. Never `npm`/`yarn`/`bun`; never hand-edit `pnpm-lock.yaml`.
- Verify against **Node 22** (CI's version), not the local Node 24. See "Node 22" below.
- Import with the `@/*` alias. Never hand-write `../../../` paths.
- Read env only through `getPublicEnv()` / `getServerEnv()` in `src/lib/env.ts`. Never touch `process.env` directly in app code.
- R2 credentials must never reach a client bundle, `NEXT_PUBLIC_*`, or a log line. A presigned URL is a bearer token: never log it, never persist it, never put it in an error message.
- Values, exactly:
  - Max upload size **10 MiB** = `10 * 1024 * 1024` bytes
  - Playback GET TTL **300 s**, upload PUT TTL **300 s**
  - MIME allowlist **`audio/mpeg`, `audio/mp3`, `audio/wav`** only
  - `assetType` segment is the literal `audio`
  - Object key shape: `courses/{courseSlug}/{skillCode}/{exerciseSlug}/audio/{uuid4}.{ext}`
  - `upload_state` values are exactly `pending` and `ready`
  - CORS methods `GET`, `PUT`, `HEAD`; allowed header `Content-Type`; expose `ETag`
- Every migration: create via `supabase migration new <name>`, wrap constraints in `DO` blocks (Postgres has no `ADD CONSTRAINT IF NOT EXISTS`), enable RLS on any new table, grant privileges explicitly, apply with `supabase db push`. Never MCP `apply_migration` — it corrupts migration versions.
- Verify RLS as the `anon` and `authenticated` roles. **Never** assert through `service_role`; it bypasses RLS, so such a test passes regardless of the policies.
- Unit tests live at `src/**/__tests__/**/*.test.{ts,tsx}`. DB tests are `*.integration.test.ts` inside that glob and run via `pnpm test:integration`. E2E lives at `tests/e2e/`. A test outside these globs is silently skipped and reported as passing — after adding tests, confirm the reported count went up.
- No audio in Git. Test audio is read from `local-assets/audio/sample.mp3` (gitignored), overridable with `E2E_SAMPLE_AUDIO`.
- Comments explain **why**, not what. This repo's existing code is heavily commented with rationale; match it.
- All error copy aimed at students is generic. Error copy aimed at teachers is specific and actionable.

### Node 22

The machine's default `node` is v24; CI is 22. A portable Node 22.23.3 is extracted at
`C:/Users/admin/AppData/Local/Temp/opencode/node-v22.23.3-win-x64`. Prepend it to `PATH` before
every verification command:

```bash
export PATH="/c/Users/admin/AppData/Local/Temp/opencode/node-v22.23.3-win-x64:$PATH"
```

If that directory is gone, re-download from `https://nodejs.org/dist/v22.23.3/node-v22.23.3-win-x64.zip`.
Run the full gate (`lint`, `typecheck`, `test`, `build`, `test:e2e`) under it before declaring the phase done.

### Loading `.env.local` for DB tests

Vitest does not place `.env.local` into `process.env`, so `pnpm test:integration` currently
fails with a misleading `Invalid environment configuration: SUPABASE_SERVICE_ROLE_KEY`. Task 1
fixes this in the Vitest config. Until then, tests can be run with:

```bash
RUN_INTEGRATION=1 node "C:/Users/admin/AppData/Local/Temp/opencode/run-with-env.mjs" test:integration
```

## Review Focus

Five failure modes the spec implies that are most likely to bite a real user. Each has a test
pinned to the task that owns the code.

1. **A teacher declares a size under the cap but uploads a larger object.** The declared
   `sizeBytes` is client input; only `HeadObject` reveals the truth. Expected: `finalizeUpload`
   refuses and the row stays `pending`. → Task 6
2. **The bytes are not audio at all** — a PNG or an HTML error page sent with
   `Content-Type: audio/mpeg`. Binding `content-type` into the signature stops a *mismatch*, not
   a *lie*: the header is client-supplied. Nothing sniffs magic bytes, so this is accepted today.
   Expected: accepted, and this is recorded as known debt rather than quietly assumed safe.
   → Task 9 (future-work entry)
3. **An exercise is unpublished after its audio was published.** Expected: the student's next
   playback request is denied immediately, without any cache or revocation delay. → Task 7
4. **Attaching a `pending` asset**, i.e. one whose bytes never landed. Expected: refused, because
   a segment pointing at a missing object produces an item that cannot play. → Task 6
5. **A playback URL outlives its usefulness.** Expected: it stops working after 300 s and the
   client can fetch a fresh one; nothing caches or persists it. → Task 7

## File Structure

```text
src/lib/media/
  errors.ts        MediaValidationError, MediaAuthorizationError      (new; see note)
  limits.ts        MAX_UPLOAD_BYTES, TTLs
  mime.ts          allowlist, AllowedAudioMimeType, extensionForMimeType
  object-key.ts    buildMediaObjectKey, MediaObjectKey
  storage.ts       presignUploadUrl, presignDownloadUrl, headObject, deleteObject
  register.ts      resolveUploadTarget, createPendingAsset, finalizeAsset,
                   attachAssetToItem, findVisibleAsset, readObjectKeyAsService
  actions.ts       "use server" entry points
  __tests__/
    mime.test.ts
    object-key.test.ts
    media-rls.integration.test.ts
    r2-boundary.test.ts

src/app/(teacher)/teacher/audio/
  page.tsx                     server component: exercise list + upload form
  upload-form.tsx              "use client": sign -> PUT -> finalize
  attach-form.tsx              "use client": attach an asset to an item
src/app/(protected)/media/play/[mediaAssetId]/page.tsx    server component + <audio>

scripts/cleanup-media.ts       remove E2E-created R2 objects and media rows
tests/e2e/media.spec.ts        upload -> attach -> student playback
```

`errors.ts` is a deliberate addition to the spec's module list. `actions.ts` needs to distinguish
"your file was 14 MB" (validation, teacher-facing) from "not available" (authorization,
student-facing), and neither belongs in `mime.ts` or `limits.ts`.

Responsibilities are split so that exactly one module talks to R2 (`storage.ts`) and exactly one
talks to the database (`register.ts`). `finalizeUpload` needs both, so it is orchestrated in
`actions.ts` rather than hidden inside either module.

---

### Task 1: Student read policies and column grants

The spec's §8.1. This goes first because it changes what the application is even allowed to
read, and it carries the trap described below. Everything after this task assumes the resulting
grants.

**Files:**
- Create: `supabase/migrations/<timestamp>_media_student_read_policies.sql` (generate the name with `supabase migration new media_student_read_policies`)
- Modify: `vitest.integration.config.mts`
- Create: `src/lib/media/__tests__/media-rls.integration.test.ts`
- Modify: `src/lib/supabase/database.types.ts` only if the generator output changes

**Interfaces:**
- Consumes: existing `getSupabaseAdminClient()`, `Database` types.
- Produces: `authenticated` may `select` only `(id, mime_type, duration_ms, size_bytes, created_at)` on `media_assets`, and only for `ready` assets reachable from a published exercise. `media_segments` gains a matching student select policy. Staff policies unchanged.

- [ ] **Step 1: Make `.env.local` visible to the integration config**

In `vitest.integration.config.mts`, add a setup file and keep the existing config otherwise
unchanged. The loader must tolerate a missing file, because CI has no `.env.local`:

```ts
import { defineConfig } from "vitest/config";
```

Create `src/lib/media/__tests__/setup-env.ts` exporting a function that loads `.env.local` via
Node's built-in `process.loadEnvFile`, skipping keys already present on `process.env` so a real
environment always wins, and wrapped in a try/catch for the missing-file case. Register it as
`test.setupFiles`.

Use `process.loadEnvFile`, not `loadEnv` from `vitest/config`: that export does not exist in
Vitest 5.0.1, and reaching for it would mean adding `vite` as a direct dependency, which
`AGENTS.md` section 5 forbids. `process.loadEnvFile` is Node 22 built-in and needs no dependency.

- [ ] **Step 2: Verify the setup did not break the existing suite**

Run: `pnpm test` then `RUN_INTEGRATION=1 pnpm test:integration`
Expected: 29 unit tests pass; the integration suite passes **without** the loader script. If
integration still reports the missing-key error, the setup file is not registered.

- [ ] **Step 3: Write the failing integration test**

In `media-rls.integration.test.ts`, follow the conventions of
`src/lib/auth/__tests__/rls.integration.test.ts`: gate on `RUN_INTEGRATION === "1"`, write all
fixtures with the admin client, and assert through a client signed in as the student.

Fixtures needed: one student user, one teacher user, a published exercise and a draft exercise
(each with one `exercise_item`), one `media_asset` per exercise with `upload_state = 'ready'`, and
one `media_segments` row per asset linked to its item.

Tests:

| Test | Asserts |
|---|---|
| `student sees a published asset row` | `select id, mime_type from media_assets where id = publishedAsset` returns 1 row |
| `student cannot see a draft asset row` | same query for `draftAsset` returns 0 rows |
| `student cannot read object_key` | `select object_key from media_assets` returns an error containing `permission denied` |
| `student cannot see a pending asset` | a third asset with `upload_state = 'pending'` attached to the published exercise returns 0 rows |
| `staff read a draft asset, but not its object key` | a teacher client reads the granted columns for the draft asset successfully, **and** `select("object_key")` returns a non-null error — a column grant is role-wide, so the existing `*_staff` policies still admit teachers but cannot widen their columns. Staff reach `object_key` through the service role, exactly as §8.1 states |
| `anon can read nothing` | anon holds no `select` on `media_assets` at all, so the query errors with `permission denied` rather than returning 0 rows — "no rows" would imply a policy filtered them |
| `a student reads a published segment, but not a draft one` | direct queries on `media_segments` for the granted columns `(id, media_asset_id)`, asserting `media_asset_id` for the published segment and 0 rows for the draft one. Without this, nothing would catch RLS being disabled on that table |

The third test is the one that fails loudly before the column grants land, because
`authenticated` already holds table-level `select` from Phase 01.

- [ ] **Step 4: Run it and confirm it fails for the right reason**

Run: `RUN_INTEGRATION=1 pnpm test:integration`
Expected: FAIL on the `object_key` denial test and on the published-asset-seen test (no policy
yet). Every other case passes.

- [ ] **Step 5: Write the migration**

```sql
-- Phase 02 — student read access to media
--
-- Phase 01 granted `select` on media_assets to `authenticated` but created no student
-- policy, so students were denied by RLS and every read went through the service role.
-- That made the application the only authorization boundary, which contradicts AGENTS.md
-- section 3. This restores the database as that boundary.
--
-- Column grants are part of this migration, not a follow-up. Row policies limit rows, not
-- columns, and `authenticated` already holds table-level select -- so the policy alone
-- would publish every R2 object key to any signed-in student's browser.

create policy media_assets_select_published
  on public.media_assets
  for select to authenticated
  using (
    upload_state = 'ready'
    and exists (
      select 1
      from public.exercise_items ei
      join public.media_segments ms on ms.id = ei.media_segment_id
      join public.exercises e on e.id = ei.exercise_id
      where ms.media_asset_id = media_assets.id
        and e.is_published
    )
  );

-- media_segments needs its own policy. RLS applies inside policy subqueries, so without
-- this the exists() above matches nothing: a silent total denial that looks correct and
-- behaves as "no audio exists".
create policy media_segments_select_published
  on public.media_segments
  for select to authenticated
  using (
    exists (
      select 1
      from public.exercise_items ei
      join public.exercises e on e.id = ei.exercise_id
      where ei.media_segment_id = media_segments.id
        and e.is_published
    )
  );

-- Staff keep full row access through the existing *_staff policies, which are unaffected.
-- What changes is the grant, and a grant applies to a whole role: a teacher-signed-in client
-- therefore reads the same columns as a student and reaches object_key through the service
-- role, which is the same route playback takes.
revoke select on table public.media_assets, public.media_segments from authenticated;

grant select (id, mime_type, duration_ms, size_bytes, created_at)
  on table public.media_assets to authenticated;

-- The media_segments revoke is not survivable on its own. A policy expression is evaluated
-- with the caller's privileges, so without a grant the exists() above fails with
-- `permission denied for table media_segments` on every student read rather than returning
-- the published rows. Regrant exactly the two columns that subquery reads -- verified against
-- local, not assumed.
--
-- A policy expression needs no column grant of its own: `upload_state` is referenced in the
-- USING clause above and stays ungranted, so the policy can read a column no query may. That
-- is what lets start_ms, end_ms, position and metadata remain unreadable while the chain
-- still resolves.
grant select (id, media_asset_id) on table public.media_segments to authenticated;
```

Note what is deliberately **not** granted to `authenticated` on `media_assets`: `object_key`,
`created_by`, `provider`, `metadata`. Only the service role can read `object_key`, because only
the server needs it to presign.

- [ ] **Step 6: Apply to local, then hosted**

Run: `supabase migration up --local` then `supabase db push`
Expected: local applies the migration; `db push` reports
`{"upToDate":false,...,"message":"Finished supabase db push."}`.

- [ ] **Step 7: Re-run the integration suite**

Run: `RUN_INTEGRATION=1 pnpm test:integration`
Expected: all new media tests pass, and every pre-existing RLS test in
`src/lib/auth/__tests__/rls.integration.test.ts` still passes. Do not assert an absolute test
count here: an earlier "cannot read media assets" case in the auth suite was removed by Task 1
because it asserted a policy outcome that suite does not control, so the total legitimately fell
while coverage rose. Judge by "no pre-existing test was lost", not by a number.

- [ ] **Step 8: Prove the chain works as a student, not just as the service role**

Run a `psql` script against local, as `authenticated` with `request.jwt.claims` set to the
student's id, selecting `id` from `media_assets`. Expected: exactly the published asset's id.
Repeat for the draft asset. Expected: 0 rows. This is a belt-and-braces check that the policy
matches through the chain rather than only appearing to.

- [ ] **Step 9: Check for PostgREST `select *` breakage**

Grep `src/` for `from("media_assets")` and `from("media_segments")`. Expected: no hits yet —
Task 5 is the first consumer. Any hit must name columns explicitly, because PostgREST now
rejects `select *` on these tables.

- [ ] **Step 10: Commit**

```bash
git add supabase/migrations vitest.integration.config.mts src/lib/media/__tests__
git commit -m "feat(db): student read policies on media tables with column-scoped grants"
```

---

### Task 2: MIME allowlist and size limits

**Files:**
- Create: `src/lib/media/limits.ts`, `src/lib/media/mime.ts`, `src/lib/media/errors.ts`
- Test: `src/lib/media/__tests__/mime.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  ```ts
  // errors.ts
  export class MediaValidationError extends Error {}   // teacher-facing, specific
  export class MediaAuthorizationError extends Error {} // student-facing, generic

  // limits.ts
  export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
  export const PLAYBACK_URL_TTL_SECONDS = 300;
  export const UPLOAD_URL_TTL_SECONDS = 300;

  // mime.ts
  export const ALLOWED_AUDIO_MIME_TYPES = ["audio/mpeg", "audio/mp3", "audio/wav"] as const;
  export type AllowedAudioMimeType = (typeof ALLOWED_AUDIO_MIME_TYPES)[number];
  export function isAllowedAudioMimeType(value: string): value is AllowedAudioMimeType;
  export function extensionForMimeType(mimeType: AllowedAudioMimeType): "mp3" | "wav";
  export function assertUploadSizeWithinLimit(sizeBytes: number): void; // throws MediaValidationError
  export function assertAllowedAudioMimeType(value: string): void;   // throws MediaValidationError
  ```

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import {
  ALLOWED_AUDIO_MIME_TYPES,
  assertAllowedAudioMimeType,
  assertUploadSizeWithinLimit,
  extensionForMimeType,
  isAllowedAudioMimeType,
} from "@/lib/media/mime";
import { MediaValidationError } from "@/lib/media/errors";
import { MAX_UPLOAD_BYTES } from "@/lib/media/limits";
```

Cases:

| Test | Asserts |
|---|---|
| `allows exactly three mime types` | `ALLOWED_AUDIO_MIME_TYPES` deep-equals `["audio/mpeg","audio/mp3","audio/wav"]` |
| `maps mp3 variants to mp3` | `extensionForMimeType("audio/mpeg")` and `("audio/mp3")` both `"mp3"` |
| `maps wav to wav` | `extensionForMimeType("audio/wav")` is `"wav"` |
| `rejects disallowed mime types` | `assertAllowedAudioMimeType` throws `MediaValidationError` for `audio/ogg`, `audio/mp4`, `video/mp4`, `text/plain`, `""` |
| `rejects mime types with parameters` | `"audio/mpeg; charset=binary"` throws — the allowlist compares exactly, it does not normalise |
| `accepts the size at the cap` | `assertUploadSizeWithinLimit(MAX_UPLOAD_BYTES)` does not throw |
| `rejects one byte over the cap` | `assertUploadSizeWithinLimit(MAX_UPLOAD_BYTES + 1)` throws `MediaValidationError` |
| `rejects non-integer and negative sizes` | `-1`, `1.5`, `NaN` all throw — a fractional byte count is nonsense, not a rounding case |
| `names the cap in the message` | the thrown message contains `10` and `MB` |

The parameterised-MIME test matters: browsers append `; charset=` to some types, and a lenient
comparison would silently accept a string the presigner then fails to match.

- [ ] **Step 2: Run it and confirm it fails**

Run: `pnpm test src/lib/media/__tests__/mime.test.ts`
Expected: FAIL — module not found. Confirm the reported test count increased.

- [ ] **Step 3: Implement**

`errors.ts`: two error classes with `name` set, so `instanceof` and log formatting both work.

`mime.ts`: `isAllowedAudioMimeType` as a type guard over the `as const` tuple via `includes`.
`assertUploadSizeWithinLimit` must check `Number.isInteger` before the bound check, and its
message must state the cap in MiB.

`limits.ts`: the three constants, each with a comment recording why the value is what it is.

- [ ] **Step 4: Run the test and confirm it passes**

Run: `pnpm test src/lib/media/__tests__/mime.test.ts`
Expected: PASS, 9 tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/media
git commit -m "feat(media): mime allowlist and upload size limit"
```

---

### Task 3: Object key builder

The most security-sensitive pure function in the phase, so it gets the most unit tests.

**Files:**
- Create: `src/lib/media/object-key.ts`
- Test: `src/lib/media/__tests__/object-key.test.ts`

**Interfaces:**
- Consumes: `AllowedAudioMimeType`, `extensionForMimeType` from Task 2.
- Produces:
  ```ts
  export type MediaObjectKey = string & { readonly __brand: "MediaObjectKey" };
  export function buildMediaObjectKey(input: {
    courseSlug: string;
    skillCode: string;
    exerciseSlug: string;
    mimeType: AllowedAudioMimeType;
  }): MediaObjectKey; // throws MediaValidationError on an unsafe segment
  export function isSafeKeySegment(value: string): boolean;
  ```

- [ ] **Step 1: Write the failing test**

Shape:

```ts
const valid = {
  courseSlug: "b1-preliminary",
  skillCode: "LISTENING",
  exerciseSlug: "listening-dictation-001",
  mimeType: "audio/mpeg" as const,
};
```

Acceptance cases:

| Test | Asserts |
|---|---|
| `builds the documented shape` | result matches `^courses/b1-preliminary\/LISTENING\/listening-dictation-001\/audio\/[0-9a-f-]{36}\.mp3$` |
| `generates a distinct uuid each call` | two calls with identical input differ |
| `derives the extension from the mime type` | `audio/wav` yields `.wav`; both mp3 spellings yield `.mp3` |
| `ignores any client filename` | the input has no filename field at all — assert the function's parameter type does not admit one |

Rejection cases — each must throw `MediaValidationError`:

| Test | Rejected input |
|---|---|
| `rejects parent traversal in the course slug` | `".."` |
| `rejects traversal hidden mid-segment` | `"a..b"` is **accepted**; `"a/../b"` and `"a/.."` are rejected |
| `rejects a slash in any segment` | `"a/b"` in each of the three fields |
| `rejects a backslash` | `"a\\b"` |
| `rejects a leading slash` | `"/a"` |
| `rejects a leading dot` | `".hidden"` |
| `rejects empty and whitespace segments` | `""`, `" "`, `"a b"` |
| `rejects control characters and newlines` | `"a\nb"`, `"a\tb"`, `"a\u0000b"` |
| `rejects a percent sign in any segment` | `%` anywhere in any of the three fields. This exercises the pattern's character class; it does **not** cover the explicit `value.includes("%")` guard, which is unreachable while the pattern stays as it is |
| `rejects an over-long segment` | `"a".repeat(65)` |

Two cases deserve a note in the test comments, because a naive regex gets them wrong:

- `"a..b"` **must be accepted**. Only a whole `..` *segment* is traversal. The reason is
  agreement with the database: `media_assets_object_key_safe` tests `(^|/)\.\.(/|$)`, so a
  builder using a "contains `..`" rule would reject keys the CHECK accepts and accept ones it
  rejects. A `/[^/]*\.\.[^/]*/`-style rule is wrong for the same reason.
- `".hidden"` is rejected because a leading dot has no purpose in any of the three fields and
  invites `.`/`..` confusion, not because dots are otherwise forbidden.

- [ ] **Step 2: Run it and confirm it fails**

Run: `pnpm test src/lib/media/__tests__/object-key.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

`isSafeKeySegment` returns true only for `/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/`. The
leading-alphanumeric requirement kills leading slashes, dots and control characters in one step;
the character class kills everything else.

`buildMediaObjectKey` validates all three segments, checks the mime type at runtime, derives the
extension, appends `crypto.randomUUID()`, and returns the result cast to `MediaObjectKey`. The
branded type is what stops an arbitrary string reaching `presignUploadUrl` in Task 4.

Comment the "why" of the 64-character bound — it looks arbitrary otherwise. If you also keep an
explicit `%` refusal, note that it is **unreachable** while the pattern stands (the class already
excludes `%`) and is retained only as a labelled tripwire against a future loosening of the
pattern, which is the likeliest future edit. Do not write a comment implying it filters today, and
do not write a test that claims to cover it.

- [ ] **Step 4: Run the test and confirm it passes**

Run: `pnpm test src/lib/media/__tests__/object-key.test.ts`
Expected: PASS, 14 tests.

- [ ] **Step 5: Run the whole unit suite**

Run: `pnpm test`
Expected: 43 tests (29 existing + 9 + 14... recount from the reported total; the point is the
number must exceed 29).

- [ ] **Step 6: Commit**

```bash
git add src/lib/media
git commit -m "feat(media): server-side object key builder"
```

---

### Task 4: R2 storage access

**Files:**
- Create: `src/lib/media/storage.ts`
- Test: `src/lib/media/__tests__/r2-boundary.test.ts`

**Interfaces:**
- Consumes: `getR2Client`, `getR2BucketName` from `src/lib/r2/client.ts`; `MediaObjectKey` from Task 3; the TTL constants from Task 2.
- Produces:
  ```ts
  export type PresignedUrl = { url: string; expiresAt: string }; // ISO 8601
  export type ObjectHead = { sizeBytes: number; contentType: string | null };
  export async function presignUploadUrl(key: MediaObjectKey, mimeType: AllowedAudioMimeType): Promise<PresignedUrl>;
  export async function presignDownloadUrl(key: MediaObjectKey): Promise<PresignedUrl>;
  export async function headObject(key: MediaObjectKey): Promise<ObjectHead | null>; // null when absent
  export async function deleteObject(key: string): Promise<void>;
  ```

- [ ] **Step 1: Write the failing boundary test**

`r2-boundary.test.ts` walks `src/` exactly as
`src/lib/supabase/__tests__/admin-boundary.test.ts` does, and asserts:

| Test | Asserts |
|---|---|
| `finds client components to check` | at least one file matches `^\s*["']use client["']` — guards against the walk silently finding nothing |
| `no client component imports the R2 client` | no `"use client"` file contains `@/lib/r2/client` or `@/lib/media/storage` |
| `no client component references an R2 env var` | no `"use client"` file contains `R2_` |

Without the first test, a broken glob makes the other two pass vacuously.

- [ ] **Step 2: Get RED**

Run: `pnpm test src/lib/media/__tests__/r2-boundary.test.ts`
Expected: FAIL — but not for the reason you might assume. The walk root is `src/`, and `src/`
**already contains** client components, so `finds client components to check` passes immediately.
The RED comes from the other assertions failing to resolve `@/lib/media/storage`, which does not
exist yet.

To prove the two real assertions are not vacuous, temporarily add a `"use client"` file that
imports `@/lib/r2/client`, confirm both go red, then delete it. Do not skip this: a boundary test
that cannot fail is worse than no boundary test.

- [ ] **Step 3: Implement `storage.ts`**

`presignUploadUrl` calls `getSignedUrl(getR2Client(), new PutObjectCommand({...}), { expiresIn:
UPLOAD_URL_TTL_SECONDS, signableHeaders: new Set(["content-type"]) })`. The `signableHeaders` set
is the whole point of the function and needs a comment recording that without it the presigner
signs only `host`, letting a client PUT any content type — verified against R2 as a 403.

`presignDownloadUrl` signs `GetObjectCommand` with `PLAYBACK_URL_TTL_SECONDS` and no extra
signable headers.

`headObject` returns `null` when R2 reports `NotFound`/`NoSuchKey` and rethrows anything else — a
missing object is an expected state, a credential failure is not.

`deleteObject` exists for test cleanup and takes a plain `string` because cleanup deletes by key
from a listing, not from a branded builder.

No function logs its arguments. `expiresAt` is `new Date(Date.now() + ttl * 1000).toISOString()`.

- [ ] **Step 4: Run the boundary test**

Run: `pnpm test src/lib/media/__tests__/r2-boundary.test.ts`
Expected: PASS, 3 tests.

- [ ] **Step 5: Manually verify presigning against the live bucket**

Signing is a local crypto operation, so it needs no network and no committed fixture. Write a
throwaway script **outside** the repo that calls `presignUploadUrl` with a synthetic key and
prints only the `X-Amz-SignedHeaders` value — never the URL, never the signature.

Expected: `content-type;host`. If it prints `host`, the `signableHeaders` option is not being
honoured and every later claim about MIME enforcement is false. Delete the script afterwards.

- [ ] **Step 6: Commit**

```bash
git add src/lib/media
git commit -m "feat(media): presigned URL and object head access"
```

---

### Task 5: Server Actions

**Files:**
- Create: `src/lib/media/register.ts`, `src/lib/media/actions.ts`
- Test: `src/lib/media/__tests__/actions.test.ts` (authorization and error-copy behaviour, with R2 and Supabase stubbed at the module boundary)

**Interfaces:**
- Consumes: everything from Tasks 1–4, plus `requireRole`, `requireAuth`, `getProfile`, `getSupabaseServerClient`, `getSupabaseAdminClient`.
- Produces (all exported from `actions.ts`, all `"use server"`):
  ```ts
  export type UploadUrlResult =
    | { ok: true; mediaAssetId: string; uploadUrl: string; objectKey: string; expiresAt: string }
    | { ok: false; error: string };

  export async function requestUploadUrl(input: unknown): Promise<UploadUrlResult>;
  export async function finalizeUpload(mediaAssetId: string, durationMs?: number):
    Promise<{ ok: true } | { ok: false; error: string }>;
  export async function attachMediaToItem(input: {
    mediaAssetId: string; exerciseItemId: string; startMs?: number; endMs?: number;
  }): Promise<{ ok: true; segmentId: string } | { ok: false; error: string }>;
  export async function createPlaybackUrl(mediaAssetId: string):
    Promise<{ ok: true; url: string; expiresAt: string; durationMs: number | null }
           | { ok: false; error: string }>;

  // register.ts, DB-only, called by actions.ts
  export async function resolveUploadTarget(input: {
    courseSlug: string; skillCode: string; exerciseSlug: string;
  }): Promise<{ courseId: string; skillId: string; exerciseId: string }>;
  export async function createPendingAsset(args: {
    objectKey: string; mimeType: AllowedAudioMimeType; createdBy: string;
  }): Promise<string>; // returns the new media_assets id
  export async function finalizeAsset(args: {
    mediaAssetId: string; sizeBytes: number; durationMs?: number;
  }): Promise<void>;
  export async function attachAssetToItem(args: {
    mediaAssetId: string; exerciseItemId: string; startMs?: number; endMs?: number;
  }): Promise<string>; // returns the media_segments id
  export async function findVisibleAsset(mediaAssetId: string):
    Promise<{ id: string; durationMs: number | null } | null>;   // cookie client, RLS decides
  export async function readObjectKeyAsService(mediaAssetId: string): Promise<string | null>;
  export async function readAssetAsService(mediaAssetId: string):
    Promise<{ objectKey: string; mimeType: string | null } | null>;   // needed by finalizeUpload
  ```

`readAssetAsService` is a seventh function beyond the six the operations imply. `finalizeUpload` must
compare the object's real content type against the type the row recorded, and the cookie-scoped
client cannot read `mime_type` for a `pending` row, so the row has to be re-read as the service role
before the comparison. Without it the content-type check has nothing to compare against.

Its return type carries **only** the two fields a caller uses. A function whose own doc comment
explains how dangerous the service role is should not fetch columns nothing consumes through the
role that bypasses RLS: asking for a column should be a decision someone makes on purpose.

- [ ] **Step 1: Write the failing tests**

Cover these, asserting the *error copy* as much as the control flow — the copy is a security
property here, not polish:

| Test | Asserts |
|---|---|
| `a student cannot request an upload url` | rejected, and the result contains no `uploadUrl` |
| `a signed-out caller cannot request an upload url` | rejected |
| `an unknown course is rejected before any row is created` | `{ ok: false }`, and `createPendingAsset` was not called |
| `an unlinked course/skill pair is rejected` | `{ ok: false }` |
| `an unknown exercise is rejected` | `{ ok: false }` |
| `a disallowed mime type names the type in the message` | message contains `audio/ogg` |
| `an oversize declaration states the cap` | message contains `10` and `MB` |
| `validation runs before the pending row is created` | on any rejection, `createPendingAsset` is never called — this is the ordering guarantee from spec §4.1 |
| `finalize refuses an object larger than the cap` | HEAD reports 10 MiB + 1; result is `{ ok: false }` and `finalizeAsset` is not called → **Review Focus 1** |
| `finalize refuses a pending asset that has no object` | `headObject` returns null; message says the upload did not complete |
| `finalize refuses a content-type mismatch` | HEAD reports `audio/wav` for an `audio/mpeg` row |
| `attach refuses a pending asset` | `{ ok: false }` → **Review Focus 4** |
| `attach requires explicit bounds when duration is unknown` | `endMs` omitted and `durationMs` null → `{ ok: false }` |
| `attach refuses bounds beyond a known duration` | `endMs` greater than `durationMs` → `{ ok: false }` |
| `a student cannot obtain a playback url for a draft asset` | `{ ok: false }` |
| **every student-facing playback failure returns the same string** | call it for a missing id, a pending asset and a draft asset; assert all three messages are byte-identical → prevents an enumeration oracle |
| `a teacher can obtain a playback url for a draft asset` | `{ ok: true }` |

- [ ] **Step 2: Run it and confirm it fails**

Run: `pnpm test src/lib/media/__tests__/actions.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `register.ts`**

`resolveUploadTarget` uses the admin client and runs all three lookups, throwing
`MediaValidationError` with a specific message on each miss. Drafts are resolvable: a teacher must
be able to upload to an unpublished exercise.

`createPendingAsset` inserts with `created_by` from the session — never from input. It is the only
writer of `pending` rows.

`finalizeAsset` updates `size_bytes`, `upload_state = 'ready'`, and `duration_ms` when supplied.
It never writes `object_key`.

`attachAssetToItem` re-reads the asset and requires `ready`, then inserts the segment and sets
`exercise_items.media_segment_id`.

`findVisibleAsset` uses `getSupabaseServerClient()` and names columns explicitly —
`id, duration_ms` — because PostgREST now rejects `select *` on `media_assets` (Task 1). It
returns `null` for zero rows and lets RLS make the decision.

`readObjectKeyAsService` uses `getSupabaseAdminClient()`. Its doc comment must state the rule:
only ever call it for an id already proven visible by `findVisibleAsset`, because the service role
bypasses RLS.

**`register.ts` must not import `storage.ts`.** The boundary is mutual: `storage.ts` is the only
module that may touch R2, and `register.ts` the only one that may touch the database. The first half
is enforced by `r2-boundary.test.ts`; this half is currently prose and can rot silently. This task
creates the file, so add the assertion here.

**`sizeBytes: 0` does not mean "empty file".** `ObjectHead.sizeBytes` is a non-nullable `number`, so
an unknown length is reported as `0`. `storage.ts` reasons that `0` cannot overstate an object,
which is true — but the risk runs the other way, and a caller testing `sizeBytes > 0` to detect a
truncated upload would read "R2 did not say" as "empty". Never treat `0` as proof of an empty
object.

- [ ] **Step 4: Implement `actions.ts`**

`"use server"` at the top. Every action takes `input: unknown` where it accepts structured input
and parses with a Zod schema before use — the spec requires Zod at server boundaries, and `unknown`
prevents a Client Component from bypassing validation with a typed argument.

Order in `requestUploadUrl` is fixed and load-bearing:
`requireRole` → `resolveUploadTarget` → assert MIME → assert size → `buildMediaObjectKey` →
`createPendingAsset` → `presignUploadUrl`. Any throw before `createPendingAsset` leaves no row.

`finalizeUpload` calls `headObject`, applies all three checks (exists, size, content type), then
`finalizeAsset`.

`createPlaybackUrl` is `requireAuth` → `findVisibleAsset` → (if null, return the single generic
message) → `readObjectKeyAsService` → `presignDownloadUrl`.

Define the two generic messages as exported constants in **`errors.ts`, not `actions.ts`**. A
`"use server"` module may only export async functions — SWC rejects anything else with *"Only async
functions are allowed to be exported in a `use server` file"* — so a constant exported from
`actions.ts` breaks the build. `errors.ts` also being where `MediaValidationError` lives keeps all
user-facing copy in one file.

`createPlaybackUrl` returns the generic message on every failure, for staff as well as students.
That is deliberate and does not weaken spec §9's "teacher-facing failures stay specific": staff
reach a draft or pending asset successfully, because `findVisibleAsset` is RLS-scoped and the
`*_staff` policies admit both, so staff only see the generic string when the row genuinely is not
visible to anyone. The teacher-facing specificity lives in the upload and attach paths, where
`MediaValidationError` names the actual problem.

- [ ] **Step 5: Run the tests and confirm they pass**

Run: `pnpm test src/lib/media/__tests__/actions.test.ts`
Expected: PASS. The table above has 17 rows, several of which carry more than one case, so judge by
"every named behaviour is asserted" rather than by a count. Then confirm the negative assertions
cannot pass vacuously — a test that observes only an error, and not the absence of the side effect,
will pass for the wrong reason.

- [ ] **Step 6: Confirm the new column grants did not break queries**

Run: `grep -rn 'from("media_assets")\|from("media_segments")' src/`
Expected: every hit names columns explicitly; no `select *`.

- [ ] **Step 7: Commit**

```bash
git add src/lib/media
git commit -m "feat(media): upload, finalize, attach and playback actions"
```

---

### Task 6: Teacher upload UI

**Files:**
- Create: `src/app/(teacher)/teacher/audio/page.tsx`, `upload-form.tsx`, `attach-form.tsx`

**Interfaces:**
- Consumes: `requestUploadUrl`, `finalizeUpload`, `attachMediaToItem` from Task 5.
- Produces: routes `/teacher/audio`. Required `data-testid`s, consumed by Task 9:
  `audio-course`, `audio-skill`, `audio-exercise`, `audio-file`, `audio-submit`, `audio-status`, `audio-error`, `attach-submit`, `attach-status`, `attach-error`.

- [ ] **Step 1: Write the failing boundary test**

Add to `r2-boundary.test.ts`:

| Test | Asserts |
|---|---|
| `no client component imports the admin client` | already covered by the existing admin-boundary test — do not duplicate; instead assert `upload-form.tsx` and `attach-form.tsx` do not contain `SUPABASE_SERVICE_ROLE_KEY` or `R2_` |

- [ ] **Step 2: Run it and confirm it fails**

Run: `pnpm test src/lib/media/__tests__/r2-boundary.test.ts`
Expected: FAIL — the two client components do not exist yet.

- [ ] **Step 3: Implement `page.tsx`**

Server component. `await requireRole("teacher", "admin")`, then load courses, skills and
exercises (drafts included) with the admin client and render one `upload-form.tsx` per exercise,
each receiving the ids and labels as props. This route is the role gate proof, in the same spirit
as the existing `/teacher` page.

- [ ] **Step 4: Implement `upload-form.tsx`**

`"use client"`. On submit:

1. Read the `File` from the input; reject client-side if `file.size > MAX_UPLOAD_BYTES` — but the
   server check in Task 5 is the real one and the client copy must match it.
2. `await requestUploadUrl({ courseSlug, skillCode, exerciseSlug, mimeType: file.type, sizeBytes: file.size })`.
3. On `ok: false`, render `error` into `audio-error`.
4. On success, `fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": mimeType }, body: file })`.
   The `Content-Type` must be **exactly** the value that was signed or R2 answers 403 — worth a
   comment, since it is invisible in the code otherwise.
5. If the PUT is not `res.ok`, show the status in `audio-error` and stop. Do not call finalize.
6. Compute `durationMs` by creating an `Audio` element from `URL.createObjectURL(file)` and reading
   `duration` on `loadedmetadata`. Guard for `Infinity` and `NaN`, which is what a mis-decoded file
   reports, and omit the value when either appears.
7. `await finalizeUpload(mediaAssetId, durationMs)`, then render the returned `mediaAssetId` into
   `audio-status`.
8. `URL.revokeObjectURL` in a `finally`.

- [ ] **Step 5: Implement `attach-form.tsx`**

`"use client"`. Two number inputs for `startMs`/`endMs`, left blank so the server default applies.
Submits to `attachMediaToItem` and renders the segment id into `attach-status`, errors into
`attach-error`.

- [ ] **Step 6: Verify manually**

Run: `pnpm dev`, sign in as the seeded teacher, open `/teacher/audio`, upload
`local-assets/audio/Part 1-Test1-PET Test.mp3`. Expected: `audio-status` shows a media asset id.
Check the bucket in the Cloudflare dashboard: one object under `courses/`.

- [ ] **Step 7: Run lint, typecheck and the unit suite**

Run: `pnpm lint && pnpm typecheck && pnpm test`
Expected: all clean.

- [ ] **Step 8: Commit**

```bash
git add src/app/\(teacher\)/teacher/audio src/lib/media
git commit -m "feat(teacher): audio upload and attach UI"
```

---

### Task 7: Playback route

**Files:**
- Create: `src/app/(protected)/media/play/[mediaAssetId]/page.tsx`

**Interfaces:**
- Consumes: `createPlaybackUrl` from Task 5.
- Produces: route `/media/play/[mediaAssetId]`, rendering `<audio data-testid="player" controls src={url} />` when permitted and the generic message otherwise. Required testids: `player`, `player-error`.

- [ ] **Step 1: Write the failing integration test**

In `media-rls.integration.test.ts`, add a test asserting the RLS policy itself handles
unpublication: publish the exercise, confirm the student sees the asset row, set
`is_published = false`, confirm the student now sees zero rows. → **Review Focus 3**

- [ ] **Step 2: Run it and confirm it passes**

Run: `RUN_INTEGRATION=1 pnpm test:integration`
Expected: PASS immediately — this tests Task 1's policy, so a pass here confirms the policy is
revocable. If it fails, the policy is not re-evaluated per request and Task 1 needs revisiting.

- [ ] **Step 3: Implement the page**

Server component. `await getUser()`; when signed out redirect to `/login` via `requireAuth()`.
Call `createPlaybackUrl(params.mediaAssetId)`. On `ok`, render the `<audio>` element and a
`Refresh` link carrying the same path, so an expired 300 s URL can be recovered without a new
route. On failure render `player-error` with the message the action returned.

Never render a presigned URL into a `console.log`, and never accept a URL from a query parameter.

- [ ] **Step 4: Verify manually**

Run: `pnpm dev`, sign in as a student, open the route for a published, attached asset. Expected:
the player loads and the duration shows. → **Review Focus 5**

- [ ] **Step 5: Commit**

```bash
git add src/app/\(protected\)/media src/lib/media
git commit -m "feat(media): playback route gated by RLS"
```

---

### Task 8: Cleanup script

**Files:**
- Create: `scripts/cleanup-media.ts`
- Modify: `package.json`

**Interfaces:**
- Consumes: `deleteObject` from Task 4; `getSupabaseAdminClient()`.
- Produces: `pnpm test:e2e:cleanup:media`.

- [ ] **Step 1: Implement the script**

Follow `scripts/cleanup-e2e-users.ts` for structure. Delete every R2 object whose key starts with
`courses/` **and** whose `media_assets` row has `created_by` in the set of users matching
`E2E_EMAIL_PREFIX`, then delete the corresponding `media_segments`, `exercise_items` and
`media_assets` rows in FK-safe order.

Deleting by `created_by` rather than by key prefix is deliberate: it will not delete the seeded
teacher's real uploads, and it will not leave rows behind when a test uploaded an object but never
finalized it.

Print a count of objects and rows removed. Never print a key in full alongside a credential.

- [ ] **Step 2: Add the script entry**

```json
"test:e2e:cleanup:media": "node scripts/cleanup-media.ts"
```

- [ ] **Step 3: Verify it is a no-op on a clean bucket**

Run: `pnpm test:e2e:cleanup:media`
Expected: prints zero removed and exits 0.

- [ ] **Step 4: Commit**

```bash
git add scripts/cleanup-media.ts package.json
git commit -m "chore(scripts): media cleanup for e2e runs"
```

---

### Task 9: E2E against the real bucket

**Files:**
- Create: `tests/e2e/media.spec.ts`
- Modify: `.env.example`

**Interfaces:**
- Consumes: routes from Tasks 6–7, `deleteObject` from Task 4, the testids fixed in Task 6.
- Produces: gated by `E2E_MEDIA=1`.

- [ ] **Step 1: Document the gate in `.env.example`**

Add a commented block for `E2E_MEDIA=1` explaining that it provisions throwaway accounts, uploads
to the real bucket, and requires `E2E_SAMPLE_AUDIO` or the default
`local-assets/audio/sample.mp3`.

- [ ] **Step 2: Write the failing spec**

Model it on `tests/e2e/auth.spec.ts`: gate on `E2E_MEDIA === "1"`, provision users with the
service role, use the `e2e-` email prefix.

Fixtures, all written with the admin client in `beforeAll`: a published exercise with one item, a
draft exercise with one item, a teacher, and a student.

| Test | Steps and assertions |
|---|---|
| `a teacher uploads audio and attaches it to an item` | sign in as teacher, open `/teacher/audio`, select the exercise, `setInputFiles` the sample, submit, expect `audio-status` to contain a media asset id; submit the attach form, expect `attach-status` to be non-empty |
| `a student can play audio attached to a published exercise` | sign in as student, open `/media/play/{assetId}`, expect `player` visible, then `expect.poll` an `evaluate` that returns `document.querySelector('audio').duration` and assert it is greater than 0 — a visible element alone would pass even if the audio 403s |
| `a student cannot play audio attached to a draft exercise` | open `/media/play/{draftAssetId}`, expect `player-error` visible and `player` absent |
| `a student cannot reach the upload page` | open `/teacher/audio`, expect the redirect to `/forbidden` |
| `an oversize file is rejected` | `setInputFiles` with a buffer larger than 10 MiB, expect `audio-error` to contain `10` and `MB` |

The `duration > 0` assertion is the only one that proves bytes actually flowed from R2 through
CORS into an audio decoder. Everything else is UI wiring.

- [ ] **Step 3: Confirm it fails before Task 6/7 exist**

Run: `E2E_MEDIA=1 pnpm test:e2e`
Expected: FAIL — the routes 404.

- [ ] **Step 4: Run it against the real bucket**

Run: `E2E_MEDIA=1 pnpm test:e2e`
Expected: all five pass. If `a student can play audio` fails while the others pass, the cause is
almost always CORS — the PUT or GET preflight is rejected by the browser, not by our code. Compare
the browser console message against the spec §10 configuration.

- [ ] **Step 5: Clean up and confirm the bucket is empty**

Run: `pnpm test:e2e:cleanup:media`, then list the bucket.
Expected: the script reports what it removed and the bucket returns to zero objects.

- [ ] **Step 6: Record the byte-sniffing debt**

Add to `notes/future-work.md`: binding `content-type` into the signature stops a *mismatch*, not a
*lie* — the header is client-supplied, so a non-audio file sent as `audio/mpeg` is accepted. The
options are magic-byte sniffing at `finalizeUpload` or an R2 event notification, both out of scope
now. → **Review Focus 2**

- [ ] **Step 7: Commit**

```bash
git add tests/e2e/media.spec.ts .env.example notes/future-work.md
git commit -m "test(e2e): audio upload, attach and playback against real R2"
```

---

### Task 10: Phase completion

**Files:**
- Create: `notes/phase-02-completion.md`
- Modify: `README.md` (phase table), `notes/future-work.md`

- [ ] **Step 1: Run the full gate on Node 22**

```bash
export PATH="/c/Users/admin/AppData/Local/Temp/opencode/node-v22.23.3-win-x64:$PATH"
pnpm lint && pnpm typecheck && pnpm test && pnpm build
RUN_INTEGRATION=1 pnpm test:integration
E2E_MEDIA=1 pnpm test:e2e
```

Expected: every command passes. Record the exact test counts — a suite that silently skips looks
identical to one that passes, so quote the numbers.

- [ ] **Step 2: Confirm no secret reached the client bundle**

Run: `grep -rn "R2_SECRET_ACCESS_KEY\|R2_ACCESS_KEY_ID" .next/static/` — expected: no hits.
Also confirm `.env.local` is still gitignored and not staged.

- [ ] **Step 3: Write `notes/phase-02-completion.md`**

Per `AGENTS.md` §9: files created and changed; migrations added; commands run; tests and results;
known limitations; deviations from the phase document. The deviations to record are the five in
spec §0, plus the fact that `specs/r2-audio-access.md` replaced the draft's client-posts-`objectKey`
step.

- [ ] **Step 4: Update `README.md`**

Mark Phase 2 Complete and Phase 3 Next.

- [ ] **Step 5: Verify the working tree is clean and commit**

```bash
git status --short
git add README.md notes
git commit -m "docs: phase 02 completion report"
```

---

## Self-Review

**Spec coverage.** §1 bucket policy → Task 4, Task 6 CORS comment. §2 object key → Task 3.
§3 module layout → Tasks 2–5, with `errors.ts` added deliberately. §4.1 → Task 5. §4.2 → Task 5,
with Review Focus 1 and 4 in Task 5's tests. §4.3 → Task 5. §4.4 → Tasks 5 and 7. §5 upload
state → Task 1 (migration) and Task 5. §6 limits → Task 2. §7 content-type binding → Task 4,
verified in Task 4 Step 5. §8.1 policies → Task 1. §9 error handling → Task 5, identical-string
test. §10 CORS → Task 9 Step 4 diagnosis. §11.1 → already applied. §11.2 → Task 1. §12 tests →
Tasks 2, 3, 5, 6, 9. §13 provenance → recorded in `notes/future-work.md`. §14 non-goals →
respected; no waveform, transcoding, orphan reaping or `exercises.course_id`.

**Step scan.** No step says "add appropriate validation" or "handle edge cases". Every test step
names its assertions. Code steps give exact signatures; bodies are left to the implementer except
for the migration SQL, which is copied verbatim from the spec.

**Type consistency.** `MediaObjectKey` is produced in Task 3 and consumed by
`presignUploadUrl`/`presignDownloadUrl`/`headObject` in Task 4 and by `buildMediaObjectKey` in
Task 3. `AllowedAudioMimeType` flows Task 2 → 3 → 4 → 5. `PresignedUrl.expiresAt` is an ISO
string in Task 4 and is returned unchanged by `createPlaybackUrl` in Task 5 and rendered in Task 7.
`deleteObject` takes `string`, not `MediaObjectKey`, and Task 8 uses it with plain strings.

**Review Focus.** All five are pinned: 1 → Task 5 `finalize refuses an object larger than the cap`;
2 → Task 9 Step 6; 3 → Task 7 Step 1; 4 → Task 5 `attach refuses a pending asset`; 5 → Task 7
manual verification plus the route's Refresh link.

**Proportion.** The plan is longer than the spec's task list but shorter than the code it
describes: SQL and test assertions are shown, function bodies are not. Task 3 is deliberately the
most detailed, because a permissive key builder is the one bug in this phase that would be
invisible in review and exploitable in production.
