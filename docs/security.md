# Security Specification

## Secrets

Never expose:

- Supabase service role key;
- Cloudflare R2 Access Key ID;
- Cloudflare R2 Secret Access Key;
- any server-only signing secret.

Only public Supabase URL and publishable key may be used in browser code.

## Authentication

Use Supabase Auth with cookie-based SSR integration.

Authentication does not equal authorization. Every protected action must verify both identity and role/ownership.

## Database

RLS must be enabled for application tables containing user-owned or privileged data.

Minimum policy categories:

- public/published read;
- owner read;
- owner insert/update where appropriate;
- teacher/admin content management;
- admin-only operations.

### Role checks inside policies

A policy that reads the table it governs recurses infinitely and Postgres aborts the
statement with `infinite recursion detected in policy`. A policy on `profiles` that
inspects `role` to decide visibility is the common instance.

Prefer a subquery that only ever matches the caller's own row:

```sql
exists (select 1 from public.profiles where id = auth.uid() and role in ('teacher','admin'))
```

That is safe on any table other than `profiles`, and needs no helper. When a policy genuinely
must read other rows of the table it governs, use a `security definer` function in a
non-exposed schema with `set search_path = ''` and schema-qualified names — an unqualified
name in a `security definer` body resolves through the caller's `search_path`, which is the
actual exploit path.

### RLS does not restrict columns

Row policies limit rows, not columns. A policy of `using (id = auth.uid()) with check
(id = auth.uid())` still lets a user rewrite any column of their own row — including a role
or price column. Pair the row policy with column-level grants:

```sql
revoke update on public.profiles from authenticated;
grant  update (display_name) on public.profiles to authenticated;
```

Never rely on an RLS policy alone to prevent privilege escalation through an updatable column.

## Independent study and assessed dictation

Study transcript publication is an explicit, permission-checked staff operation scoped to a specific exercise revision. A student can open those lines only through the independent study flow for an eligible, published exercise in an actively enrolled course. Opening the transcript records exposure. A per-sentence reveal requires a recorded check. Ordinary exercise payloads and check receipts omit private grading keys and expected words. Classroom assignments use the existing completion and review-release rules.

Teachers should choose a different recording for an unseen assessment if learners could already access the study transcript. Pausing study access cannot erase prior exposure.

The server derives the learner ID from authentication. Practice RPCs check current course access, publication, revision, session owner and item membership. The service role owns writes. Authenticated users have owner-filtered reads of saved progress and results.

## Audio

R2 bucket is private by default.

Student playback:

1. authenticated request reaches Next.js;
2. Next.js verifies the user may access the exercise/media;
3. server generates a short-lived presigned GET URL;
4. browser requests the audio directly from R2.

Teacher upload:

1. authenticated teacher/admin requests upload URL;
2. server validates MIME type and object path;
3. server generates a short-lived presigned PUT URL and records the asset as `pending`;
4. browser uploads directly to R2;
5. server confirms the object with HEAD and marks the row `ready`.

The row is written in step 3, not step 5, so that no client-supplied key is ever an input to
a write path: the key is minted once and the client refers to the row by id. `pending` means
"key minted, object may not exist yet", so a half-finished upload is never treated as
playable. A client's claim that an upload succeeded is never trusted — step 5 asks R2.

Do not accept arbitrary object keys from the client. The key is built server-side from
validated database identifiers, and the `media_assets` row is created by the server at
signing time.

A `CHECK` on `object_key` refuses a key that is empty, begins with `/`, ends with `/`,
contains `//` or a backslash, contains a `..` segment, or is longer than 512 characters.
Those rules constrain a key's *shape*, not its *location*: the constraint does not test the
`courses/` prefix, so `anywhere/whatever.mp3` satisfies it. What holds the prefix is who may
write the column, not what the constraint checks — see the grant model below.

### Media table privileges

`authenticated` is read-only on both media tables:

| Table | `authenticated` may |
|---|---|
| `media_assets` | `SELECT` on `id, mime_type, duration_ms, size_bytes, created_at` only |
| `media_segments` | `SELECT` on `id, media_asset_id` only |

There is no `INSERT`, `UPDATE` or `DELETE` grant on either table for `authenticated` or
`anon`, and no write policy either. Every write — creating the `pending` row, finalising it,
inserting a segment — is a service-role write from server code that has already made an
authorization decision. A signed-in teacher therefore cannot create a `ready` asset, retarget
an existing row's `object_key`, or delete a recording by calling PostgREST directly with their
own session, which matters because a delete cascades to the segment and nulls the item link:
the last reference to an R2 object is gone, and object storage cannot be listed by an
application that only ever selects rows.

Policy alone would not have been enough to say this. Row policies filter, they do not deny, and
a `for all` policy on a granted table leaves `DELETE` reachable; the grant is what denies, so
the tests assert the absence of an error rather than an absence of rows.

## Input validation

Validate:

- login inputs;
- exercise creation/editing;
- item content;
- scoring settings;
- upload MIME type/size metadata;
- attempt payloads.

Use Zod schemas at server boundaries.

## Password policy

| Rule | Value | Enforced by |
|---|---|---|
| Minimum length | 8 | Supabase Auth **and** `src/lib/auth/schemas.ts` |
| Composition rules | none | — |
| Periodic rotation | none | — |
| Leaked-password screening | unavailable | Pro plan and above |

Both layers enforce the same minimum on purpose. A password that passes application
validation but fails at the identity provider produces confusing errors, and the reverse lets
a weak password through any path that skips the app.

**Composition rules are deliberately not enabled.** NIST SP 800-63B (2023 revision) removed
them: they push users toward predictable shapes like `Password1!`, which appear in every
credential-stuffing list, while adding little against an attacker using leaked credentials.
Length plus breached-password screening is the current recommendation. The same revision also
advises against periodic forced rotation.

Accounts are provisioned by a teacher or administrator rather than chosen by students, so a
composition requirement here would make the teacher's job harder without making the stored
passwords safer — a complex password handed over verbally gets written down, reused, or shared.

**Leaked-password screening could not be enabled.** It is gated to the Pro plan and above, and
this project is on Free. Leave it off rather than leaving a toggle that appears enabled but
enforces nothing, which is worse than absent. Revisit if the plan changes.

**The admin API enforces password rules too.** Verified: `auth.admin.createUser` rejects a
7-character password with *"Password should be at least 8 characters."* This matters because
accounts are created server-side via the service role — `scripts/seed.ts` and the E2E suite —
not through public signup. Tightening this policy later will therefore break programmatic
provisioning, not just the sign-up path.

## Anti-cheating baseline

Do not send answer keys to the client before submission.
Do not treat client-calculated score as authoritative.
The server computes the final score.
