-- Phase 02 — correct the media table comments
--
-- Phase 01 documented the design that 20261004150529 replaced, and its statements are now
-- false. A migration is an append-only history, so those files are left exactly as they were
-- applied; this one supersedes the text rather than rewriting it.
--
-- Superseded, in 20261002170000_exercises.sql:
--
--   "No anon or student policy at all. Students receive presigned URLs minted server-side
--    after an authorization check; they never query these tables."
--
--   and, on media_assets itself:
--
--   "Metadata for audio held in object storage. Only the object key lives here; the bytes
--    never enter Postgres or Git. Clients get short-lived presigned URLs, never this row."
--
-- The second of those is a live `comment on table`, so it is what `psql \d+` and the Supabase
-- dashboard show today, and it contradicted the policy the moment that policy shipped.
--
-- And superseded, in 20261004140644_media_upload_state.sql:
--
--   "media_assets still has no student policy: students receive presigned URLs minted
--    server-side after an authorization check, and never query this table."
--
-- What is true now, in one line: a signed-in user reads a ready asset's metadata through RLS
-- when the asset is reachable from a published exercise, and only the object key stays
-- server-side. The presigned URL is unchanged -- RLS authorises the row, then the server reads
-- object_key with the service role to sign the GET.

comment on table public.media_assets is
  'Metadata for audio held in object storage. Only the object key lives here; the bytes never enter Postgres or Git. A signed-in user reads this row for a ready asset attached to a published exercise, and sees only id, mime_type, duration_ms, size_bytes and created_at. object_key is never readable by authenticated, so the server reads it with the service role and hands back a short-lived presigned URL.';

comment on table public.media_segments is
  'The span of one asset that one exercise item plays. Students read id and media_asset_id for segments attached to a published exercise; start_ms, end_ms, position and metadata stay server-side, so the segment-to-asset map of an unpublished exercise is not exposed.';
