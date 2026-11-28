# Spec — R2 Audio Access (Phase 02)

Status: **final**. Supersedes the draft of the same name.

See the [R2 access model](../docs/architecture.md#3-r2-access-model), [audio security](../docs/security.md#audio), and [data model](../docs/data-model.md).

## 0. Decisions taken during Phase 02 planning

Five points the phase document left open or the live schema contradicted, resolved during
Phase 02 planning:

| Question | Decision | Consequence |
|---|---|---|
| `courseSlug` has no anchor — `exercises` has no `course_id` | Validate the triple: course exists, (course, skill) is linked, exercise exists by `(skill_id, slug)`. No schema change. | An exercise cannot be traced to a course, so playback cannot be enrollment-gated. Deferred to Phase 04. |
| Client posted its `objectKey` back to "register" | The sign step creates the `media_assets` row. Register refers to the row **by id only**. | A client-supplied key is never an input to any write path. |
| Who may obtain a playback URL | Published exercise + any signed-in user. Staff may also read drafts. | Matches existing RLS, where published `exercises`/`exercise_items` are already readable by `anon`. |
| Assets were unplayable once uploaded — nothing attached them | Add a staff-only `attachMediaToItem` action. | The upload → attach → play chain is reachable from the app. |
| Students had no read policy on `media_assets`, so the server was the only boundary | Chain-scoped student policy plus column grants hiding `object_key`. | RLS becomes the authorization boundary as `AGENTS.md` §3 requires. See §8.1. |

The object key is a *namespace*, never an authorization input. Authorization is resolved from
database rows on every request.

## 1. Bucket policy

- Bucket private. `yle-elearning-audio`.
- No public or object-level ACL URLs, ever.
- R2 credentials are server-only: read through `getServerEnv()` in `src/lib/env.ts` only,
  never in `NEXT_PUBLIC_*`, never in a client bundle, never logged.
- Presigned URLs are bearer tokens. Short TTL, never persisted, never logged in full.

## 2. Object-key convention

```text
courses/{courseSlug}/{skillCode}/{exerciseSlug}/audio/{uuid}.{ext}
```

Built **only** by `buildMediaObjectKey`, a pure function whose inputs are identifiers
already resolved from the database. `assetType` is `audio` in Phase 02. The extension comes
from the validated MIME type, never from the client's filename — `Part 1-Test1-PET Test.mp3`
and `sample.mp3` both yield `.mp3`.

Because the builder has no database access it *cannot* validate anything itself; the three
lookups happen in `resolveUploadTarget` before it is called. That makes skipping validation
structurally impossible rather than merely discouraged.

The client supplies metadata only. A key arriving from a client is a bug.

## 3. Module layout

```text
src/lib/media/
  mime.ts          MIME allowlist + MIME -> extension map        pure
  limits.ts        size cap, TTLs, single source of truth        pure
  object-key.ts    buildMediaObjectKey(...)                      pure, no I/O
  storage.ts       headObject, presignUploadUrl, presignDownloadUrl   R2 only
  register.ts      resolveUploadTarget, finalizeUpload, attachMediaToItem   DB only
  actions.ts       "use server" entry points                     session auth
```

The dangerous rules — traversal rejection, MIME allowlisting, extension mapping, size caps —
live in pure functions that unit-test with no credentials and no mocks.

The split is strict: **exactly one module talks to R2 and exactly one talks to the database.**
`finalizeUpload` needs both, which is why it is an orchestration in `actions.ts` rather than a
function inside either module — an I/O boundary stays visible in the call graph instead of
being hidden inside a "helpers" file.

All transport is **Server Actions**, consistent with `src/lib/auth/actions.ts`. There is no
cross-origin API consumer, and the file bytes never pass through Next.js — the browser PUTs
straight to R2.

## 4. Operations

### 4.1 `requestUploadUrl` — teacher/admin

Input (Zod): `courseSlug`, `skillCode`, `exerciseSlug`, `mimeType`, `sizeBytes`.

1. `requireRole("teacher", "admin")`.
2. `resolveUploadTarget` — course exists; `(course, skill)` exists in `course_skills`;
   exercise exists by `(skill_id, slug)`.
3. Validate `mimeType` ∈ allowlist and `sizeBytes` ≤ cap.
4. Build the object key.
5. Insert the `media_assets` row: `provider = 'r2'`, `object_key`, `mime_type`,
   `created_by` from the session, `upload_state = 'pending'`.
6. Presign a PUT, binding `content-type`.

Returns `{ mediaAssetId, uploadUrl, objectKey, expiresAt }`.

Steps 2–4 all complete **before** step 5, so a rejected request cannot leave a `pending` row
behind.

### 4.2 `finalizeUpload` — teacher/admin

Input: `mediaAssetId`, optional `durationMs`.

1. `requireRole("teacher", "admin")`.
2. Load the row.
3. `HeadObject`: must exist; `contentLength` ≤ cap; `contentType` matches the signed value.
4. Write `size_bytes` from the **actual** length, set `upload_state = 'ready'`, store
   `durationMs` when supplied.

`durationMs` is the single client-supplied number, and is treated as an untrusted hint — the
browser measured it and nothing verifies it until Phase 03 needs it.

### 4.3 `attachMediaToItem` — teacher/admin

Input: `mediaAssetId`, `exerciseItemId`, optional `startMs` / `endMs`.

`endMs` defaults to the asset's `durationMs`. When `durationMs` is unknown the caller must
supply both bounds explicitly — the action does not guess, because a wrong `end_ms` produces
an item that plays the wrong span of audio.

Require the asset to be `ready`; require the item to exist; validate segment bounds (the
database enforces `end_ms > start_ms`, and the action rejects an `endMs` beyond a known
duration); insert `media_segments`; set `exercise_items.media_segment_id`.

Returns the segment id.

### 4.4 `createPlaybackUrl` — any signed-in user

Input: `mediaAssetId`.

1. `requireAuth()`.
2. **Authorize through RLS.** Select the asset with the cookie-based server client, naming
   columns explicitly. The §8.1 policy decides; zero rows means not available. No
   application-side published check is consulted at this point, and no reason is disclosed.
3. Only once the row is proven visible, read `object_key` through the admin client to presign.
4. Presign a GET, 5-minute TTL.

Returns `{ url, expiresAt, durationMs }`.

The two-step shape is deliberate. RLS makes the authorization decision, and the admin client —
which bypasses it — is used only for the secret-bearing column of a row already proven visible.
Staff reach draft audio through the `*_select_staff` read policies, which are unchanged. The
`for all` write policies were dropped along with the `authenticated` write grants, so a staff
session cannot reach `object_key` or delete a row through PostgREST — every write goes through the
service role after a server-side role check.

A draft exercise's audio is genuinely unreachable for a student, because the policy's join
requires `is_published`.

## 5. Upload state

```text
requestUploadUrl        finalizeUpload        attachMediaToItem
      |                       |                        |
   [pending] ------------> [ready] --------------> playable
```

The row exists before the bytes do, which is the whole point: `pending` means "key minted,
object may not exist yet". A `pending` row is never served as playable, and a failed or
expired upload is retryable against the same asset id. Orphaned `pending` rows from abandoned
sign attempts are inert; reaping them is out of scope (see `notes/future-work.md`).

`upload_state` is text + CHECK, matching `profiles.role`: the set is closed today, but adding a
state should not require a schema change.

## 6. Limits

| Limit | Value | Rationale |
|---|---|---|
| Max upload size | 10 MiB | B1 dictation clips are short; ≈11 min of 128 kbps MP3 |
| Student GET TTL | 5 min | Presigned URLs are bearer tokens |
| Upload PUT TTL | 5 min | Same |
| MIME allowlist | `audio/mpeg`, `audio/mp3`, `audio/wav` | Browser-supported; transcoding is a non-goal |

Enforced twice: at signing time against the declared `sizeBytes`, and at finalize time
against the length R2 actually reports.

Rejected as nonsensical rather than merely oversized: negative, fractional and `NaN` sizes.
A **zero-byte** file is *not* rejected — nothing in this phase requires it, so a zero-byte
object can be registered `ready` and then fail at playback. Rejecting it belongs with content
management, not with the transport pipeline.

A content type is compared exactly. `"audio/mpeg; charset=binary"` is rejected rather than
normalised, because the presigned signature is computed over the literal string the client
sends and a lenient comparison would accept a value the signature cannot match.

## 7. Content-Type binding

The AWS presigner signs only `host` by default, so a client could PUT arbitrary bytes under a
permitted content type. `createUploadUrl` therefore passes
`signableHeaders: new Set(["content-type"])`, making R2 reject a mismatched header at the
signature check rather than relying on our own validation alone.

A mismatch at HEAD is a **failure**, not a warning: the bytes are not what was validated.

Bucket CORS must allow the `Content-Type` request header, or the preflight fails and a
correct upload is rejected by the browser.

## 8. Authorization

| Operation | Student | Teacher | Admin | Signed out |
|---|---|---|---|---|
| `requestUploadUrl` | no | yes | yes | no |
| `finalizeUpload` | no | yes | yes | no |
| `attachMediaToItem` | no | yes | yes | no |
| `createPlaybackUrl` (published) | yes | yes | yes | no |
| `createPlaybackUrl` (draft) | no | yes | yes | no |

### 8.1 Student read access to `media_assets`

Phase 01 granted `select` on `media_assets` to `authenticated` but created no student policy,
so students were denied by RLS and every read went through the admin client. That made the
server the only authorization boundary, which contradicts `AGENTS.md` §3 ("Supabase RLS is the
database authorization boundary"). Phase 02 closes that gap.

**Policies.** A student may select an asset row when the asset is `ready` *and* is reachable
from a published exercise:

```sql
exists (
  select 1
  from public.exercise_items ei
  join public.media_segments ms on ms.id = ei.media_segment_id
  join public.exercises e on e.id = ei.exercise_id
  where ms.media_asset_id = media_assets.id
    and e.is_published
)
```

`media_segments` needs a matching student policy. RLS applies inside policy subqueries, so
without one this policy matches **nothing** — a silent total denial that looks correct and
behaves as "no audio exists".

**Column grants are part of this change, not an optional extra.** Row policies limit rows, not
columns, and `authenticated` already holds table-level `select` on both media tables. Without a
grant change this policy would publish every R2 object key in the system to any signed-in
student's browser:

```sql
revoke select on table public.media_assets, public.media_segments from authenticated;

grant select (id, mime_type, duration_ms, size_bytes, created_at)
  on table public.media_assets to authenticated;

grant select (id, media_asset_id) on table public.media_segments to authenticated;
```

The `media_segments` regrant is not optional. A policy expression is evaluated with the caller's
privileges, so revoking that table's `select` without regranting makes the `exists()` above fail
with `permission denied for table media_segments` on every student read — an error rather than
the intended empty result. Only the two columns the subquery reads are granted back.

A policy expression needs no column grant of its own: `upload_state` is referenced by the `USING`
clause while staying ungranted, so a policy can read a column no query is permitted to. That is
what lets `start_ms`, `end_ms`, `position` and `metadata` remain unreadable by students while the
chain still resolves.

`object_key` is deliberately unreadable by `authenticated`. Only the service role can read it,
because only the server needs it to presign. A consequence to remember when writing queries:
PostgREST rejects `select *` on these tables, so app code must name columns explicitly.

**Grants are role-wide, not per-user.** A teacher-signed-in client reads the same five columns as
a student; the `*_select_staff` policies still admit teachers, but they cannot widen a column
grant. Staff therefore reach `object_key` through the service role, exactly as playback does.
And because `anon` holds no `select` on these tables at all, an anonymous query is *denied*
outright rather than returning zero rows.

**`authenticated` is read-only on both media tables.** Phase 01 granted table-level
`insert, update, delete` here, and its `*_write_staff` policies are `for all`, so before
§11.3 that included `DELETE`: a signed-in teacher could delete an asset row straight through
PostgREST, and the cascade (`media_segments` on delete cascade, `exercise_items.media_segment_id`
on delete set null) would remove the last reference to an R2 object. Nothing in this repository
lists the bucket, so that object becomes unrecoverable. Revoked in §11.3.

**RLS becomes load-bearing rather than decorative.** `createPlaybackUrl` authorizes by querying
through the cookie-based server client and letting the policy decide; zero rows means denied,
with no application-side error message to leak. Only after the row is proven visible does it
read `object_key` via the admin client to presign. The published-exercise rule is then enforced
twice — once by the database, once by the action — which is what makes a future server-side bug
survivable.

Staff may read drafts: existing `*_staff` policies are unchanged, and draft assets are excluded
from the student policy by the `is_published` join rather than by a separate rule.

## 9. Error handling

A presigned URL is a bearer token, so it never appears in a log line or an error message. Errors
identify the subject by `mediaAssetId` where that helps — but never in a student-facing message,
because the student supplied that id and echoing it back leaks nothing while making otherwise
identical failures differ per request.

- **Student-facing failures collapse.** For a non-staff caller, "no such asset", "still
  uploading" and "belongs to an unpublished exercise" all return one generic *not available*
  response. Otherwise asset ids can be probed to enumerate draft exercises. A malformed id is
  rejected earlier still, by schema validation, with its own message: a value that fails validation
  cannot name a real row, so the split discloses nothing about what exists.
- **Teacher-facing failures stay specific.** A rejected MIME type or oversize file returns a
  precise, actionable reason — that teacher needs to know the file was 14 MB.
- **R2 unreachable is a 503, not a 500**, so the UI can say "try again".
- **A failed finalize leaves the row `pending`** and reports "the upload did not complete"
  rather than a generic error.
- No automatic retry and no cleanup job for abandoned rows. Recorded in `notes/future-work.md`.

## 10. CORS

Configured in the Cloudflare dashboard. `GetBucketCors` returns 403 with the current R2 token,
so the app can neither read nor set it.

```json
{
  "AllowedOrigins": ["http://localhost:3000"],
  "AllowedMethods": ["GET", "PUT", "HEAD"],
  "ExposeHeaders": ["ETag"],
  "AllowedHeaders": ["Content-Type"],
  "MaxAgeSeconds": 3600
}
```

`AllowedOrigins` currently lists only the dev origin because the project is not deployed yet.
Add the production origin at deploy time; add `https://*.vercel.app` only if preview
deployments need to upload, otherwise every preview URL must be added by hand.

`GET`, `PUT`, `HEAD` is the minimal set the phase needs. No `DELETE` URL is ever issued to a
browser.

## 11. Schema changes

### 11.1 `20261004140644_media_upload_state`

Applied to local and hosted:

- `upload_state text NOT NULL DEFAULT 'pending' CHECK (upload_state IN ('pending','ready'))`
- `object_key` → `NOT NULL`
- `media_assets_object_key_safe` — refuses empty, absolute, trailing-slash, double-slash,
  backslash, `..`-segment, and over-512-character keys

Constraints are created inside `DO` blocks, because Postgres has no
`ADD CONSTRAINT IF NOT EXISTS`. RLS policies and grants are deliberately unchanged and were
verified identical on both projects.

The key check is defence in depth. The primary control is that the server mints every key.

### 11.2 Student media read policies

A second migration adds the §8.1 policies and the column grants, and grants
`media_segments` its student read policy. It changes grants, so it is applied to local and
hosted in the same way as 11.1.

### 11.3 Write grants revoked from `authenticated`

A third migration revokes `insert, update, delete` on both media tables from `authenticated` and
drops the now-inert `*_write_staff` policies. It is a grant change, so it is applied to local and
hosted in the same way as 11.1.

The policies are dropped rather than left behind on purpose: they are `for all`, so leaving them
means any later migration that re-grants *one* write command silently restores all three. A
policy with no grant denies nothing but keeps the trap armed; the cost of dropping is that a
future phase wanting cookie-scoped staff writes writes its own policies, which it should do
anyway since they can be per-command rather than `for all`.

The resulting denial is asserted as an **absent error**, never as zero affected rows. Row
policies filter; they do not deny. A test that asserted "no rows changed" would pass against a
policy-only fix in which the write was still accepted and silently discarded, so the grant is
what the test checks.

All three migrations must be verified as the `anon` and `authenticated` roles. `service_role`
bypasses RLS, so a test written against it passes whether or not the policies are correct.

## 12. Tests

| Layer | Proves | Location |
|---|---|---|
| Unit | key builder rejects traversal/injection and maps MIME → extension; size cap; state names | `src/lib/media/__tests__/` |
| Integration | student cannot read `media_assets`; staff can; the `upload_state` constraint rejects unknown states; attach bounds rejected; **the chain-scoped policy matches a published asset and denies a draft one**; **a student cannot read `object_key` at all**; **`authenticated` cannot insert, update or delete either media table** | `*.integration.test.ts` |
| E2E (browser) | teacher uploads a real file via presigned PUT → attaches → student plays it (`duration > 0`, not element visibility); student cannot obtain a draft's URL; oversize rejected in the UI | `tests/e2e/` |
| Static | no client component imports the R2 client or references an `R2_` variable | alongside the existing `admin-boundary.test.ts` |

The E2E suite runs against the **real** R2 bucket, and the reason is narrower than "a mock
would miss two risks". A mock *can* cover signature binding, because §12.1 already did it from a
plain script — an HTTP 403 needs no browser. What a script cannot do is observe a **CORS** failure,
because that refusal is made by the browser before any request reaches the bucket, and CORS is
unreadable from here (`GetBucketCors` is 403 with the current token). So the two halves are covered
by two different mechanisms, and only the browser can supply the second:

| Risk | Verified by |
|---|---|
| Signature binding (§7) | the §12.1 probe, from a script — a mismatched `Content-Type` is refused with 403 |
| CORS configuration (§10) | the E2E suite, in a browser — `Content-Type` is not a CORS-safelisted header, so the presigned `PUT` is preceded by a preflight the bucket must allow |

Note what the playback `GET` does **not** contribute. The `<audio>` element carries no
`crossorigin` attribute (see the note in `src/app/(protected)/media/play/[mediaAssetId]/page.tsx`),
so it fetches in no-CORS mode and playback works regardless of the bucket's CORS configuration.
`duration > 0` proves the bytes flowed and reached a decoder; it does not prove CORS. A bucket with
no CORS rule at all would still play, which is the deliberate consequence of not making playback
depend on an unreadable setting.

Cleanup removes created objects, rows and users. Object deletion is selected by `created_by` and
never by key prefix, and a row is deleted only after its own object is confirmed gone — see
`scripts/cleanup-media.ts`, which is the tool an operator runs for a killed run.

Verification runs as the `authenticated` and `anon` roles, never `service_role`, which
bypasses RLS and would pass regardless of the policies.

### 12.1 Pre-verified by probe

The R2 round trip was probed against the live bucket before implementation, and the results
are recorded here so they are not re-litigated later. Seven checks, all passing:

| Check | Result |
|---|---|
| presigned PUT issued | `SignedHeaders=content-type;host` |
| **mismatched `Content-Type` refused** | **HTTP 403** |
| presigned PUT with matching type | HTTP 200 |
| HEAD length and type | exact, `audio/mpeg` |
| presigned GET round trip | bytes identical (sha256 prefix match) |
| unsigned GET | HTTP 400 — the bucket is private |
| probe object removed afterwards | bucket returned to 0 objects |

The 403 on a mismatched content type is the load-bearing result: it is what makes spec §7 a
verified property of R2 rather than an assumption about SDK behaviour. Note that this probe needs no
browser — a script issuing the PUT sees the 403 directly — which is why §12 does not claim the
browser for signature binding. CORS is the opposite case and stays unverifiable from here
(`GetBucketCors` is 403 with the current token); it is confirmed by the E2E suite instead, through
the upload's preflight rather than through playback.

### 12.2 Test audio

`local-assets/audio/sample.mp3`, gitignored, overridable with `E2E_SAMPLE_AUDIO`. Until a real
file is present the suites synthesise a short WAV in-process; MP3-specific assertions are
skipped with a message naming the missing file, so the suite stays green without pretending to
cover the MP3 byte path.

The bucket is private, so playback is only provable through a presigned URL — which is the
point.

## 13. Provenance

The current sample file is PET practice material. It is a **local, never-committed test
fixture** and must not be seeded into course content without `permissionStatus` metadata
recorded per `docs/content-spec.md`. Phase 03 seeding decisions depend on this.

## 14. Non-goals

Waveform editor, transcoding, automatic speech segmentation, public audio URLs, browser-issued
DELETE/HEAD URLs, orphan reaping, enrollment-gated playback, and
`exercises.course_id`.

## 15. References

- https://developers.cloudflare.com/r2/api/s3/
- https://developers.cloudflare.com/r2/api/s3/presigned-urls/
- https://developers.cloudflare.com/r2/buckets/cors/
