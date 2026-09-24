# Spec — R2 Audio Access (Phase 02)

Status: draft (finalize numeric limits/expiries when Phase 02 starts).  
Scope source of truth: `phases/phase-02-r2-audio.md`, `docs/architecture.md` §3, `docs/security.md` Audio section.

## 1. Bucket policy

- Bucket **private**.
- No public/object-level ACL URLs for students.
- R2 access keys server-only; never in `NEXT_PUBLIC_*`, never in client bundles, never logged.

## 2. Object-key convention

Built only by the server (client supplies metadata, never raw keys):

```text
courses/{courseSlug}/{skillCode}/{exerciseSlug}/{assetType}/{uuid}.{ext}
```

- `assetType`: `audio` (Phase 02); ext from validated MIME (`mp3` → `.mp3`).
- `courseSlug`, `skillCode`, `exerciseSlug` validated against DB records the actor may manage (no unsanitized arbitrary input).

## 3. Endpoint contracts

### 3.1 Request upload URL (teacher/admin)

- Transport: Route Handler or Server Action, server-side auth via session.
- Authorization: `requireRole('teacher'|'admin')` + content-ownership check.
- Request (Zod-validated): `courseSlug`, `skillCode`, `exerciseSlug`, `mimeType`, `sizeBytes`, suggested filename metadata only.
- Server: validates MIME ∈ allowlist (`audio/mpeg`, `audio/mp3`, `audio/wav` as decided), size ≤ max (default proposal: 10 MiB), builds object key, returns:
  - `uploadUrl` (presigned PUT, short expiry, Content-Type constrained)
  - `objectKey`
  - `expiresAt`
- Client PUTs file directly to R2 with matching `Content-Type`.
- After HTTP 200, client calls **register** endpoint: server verifies upload (HEAD) and inserts `media_assets` row (provider `r2`, mime, size, metadata). Metadata row is the source of truth; orphaned objects are acceptable short-term.

### 3.2 Request playback URL (student)

- Auth: session required; server verifies user may access the exercise/media (published + enrollment rules as defined in Phase 01/03).
- Request: `mediaAssetId` or exercise/segment reference — **not** a raw client-chosen key (or key must match DB row).
- Response: presigned GET URL, short expiry, plus `durationMs` if known.

### 3.3 Expiry defaults (proposal, confirm at phase start)

| Use | TTL |
|---|---|
| Student GET | 5 minutes |
| Upload PUT | 5 minutes |
| Playback URL refreshed | on demand per exercise load; client may refetch if expired |

Presigned URLs are bearer tokens: short TTL, never logged in full, never persisted in DB.

## 4. Validation rules

- MIME allowlist enforced at signing time and by Content-Type on the signature.
- Size limit enforced at signing time (and optionally Content-Length).
- No DELETE/HEAD URLs issued to browsers in Phase 02.
- Reject path traversal / `..` / absolute paths in any component of the key.

## 5. CORS (bucket + documented)

- Allow only deployed web origins (local dev origin + production origin).
- Methods: `GET`, `PUT`, `HEAD` (minimal set needed).
- Allowed headers: `Content-Type`, plus required upload headers.
- Expose only necessary response headers.

References: Cloudflare R2 S3 API, presigned URLs, bucket CORS docs (linked from `docs/architecture.md`).

## 6. Tests

- Unauthorized user cannot obtain GET URL for protected object.
- Non-teacher cannot obtain PUT URL.
- Invalid MIME rejected; oversize rejected.
- Object key builder rejects unsafe input.
- Client bundle contains no R2 keys (static assertion/grep in test or review checklist).
- Audio plays in browser via returned URL (manual/E2E with test object).

## 7. Non-goals (Phase 02)

Waveform editor, transcoding, automatic speech segmentation, public audio URLs.
