-- Phase 02 — `authenticated` holds no write privilege on the media tables
--
-- 20261004150529 narrowed `select` on media_assets and media_segments to a column list and
-- added the student read policies. It left the write privileges Phase 01 granted in place,
-- which was the right scope for that migration and is the gap this one closes:
--
--   20261002170000_exercises.sql:198  grant select, insert, update, delete on table
--                                      public.exercises, ..., public.media_assets,
--                                      public.media_segments to authenticated;
--
-- so `authenticated` still holds table-level INSERT, UPDATE and DELETE on both media tables,
-- and `media_assets_write_staff` / `media_segments_write_staff` are `for all`, which covers
-- DELETE. A policy is inert without a grant, but a grant is live with any policy at all: any
-- signed-in teacher's session can therefore issue
--
--   supabase.from("media_assets").delete().eq("id", <any id>)
--
-- straight through PostgREST, with no application code in the path and no server-side
-- `requireRole` in front of it. The cascades are what makes that worth closing:
-- `media_segments.media_asset_id` is `on delete cascade` and
-- `exercise_items.media_segment_id` is `on delete set null`, so one DELETE removes the last
-- reference to an R2 object. Nothing in this repository can find that object again -- both
-- cleanup paths (`scripts/cleanup-media.ts` and the E2E `afterAll`) select rows by
-- `created_by` and never by listing the bucket -- so it becomes an orphan that costs money
-- and cannot be reconciled from here. The same grant lets a teacher `UPDATE` `object_key` on
-- a `ready` row, redirecting it at whatever object is signed next, or `INSERT` a `ready` row
-- naming a key the server never minted.
--
-- Phase 01 recorded this as a latent gap owned by Phase 04 (notes/future-work.md,
-- "Teacher ownership of `object_key`"). It stopped being latent the moment the first
-- `media_assets` row existed, and Phase 02 is the phase that creates them.
--
-- This is safe to revoke because nothing in the application writes media through a
-- cookie-scoped client. Every write in `src/lib/media/register.ts`
-- (`createPendingAsset`, `finalizeAsset`, `attachAssetToItem`) runs through
-- `getSupabaseAdminClient()`, and the only cookie-scoped query in the module is the
-- RLS-decided read in `findVisibleAsset`. The service role bypasses RLS and is unaffected by
-- any of this. Verified by reading every `.from("media_")` call site; the tests in
-- src/lib/media/__tests__/media-rls.integration.test.ts then prove the denial as
-- `authenticated`.

revoke insert, update, delete
  on table public.media_assets, public.media_segments
from authenticated;

-- The two write policies are dropped rather than left in place, and that is a decision rather
-- than a tidy-up. A policy without a grant denies nothing and reads as inert, but `for all`
-- covers all four commands: leaving `media_assets_write_staff` behind means any future
-- migration that re-grants *one* write command on media_assets -- to give a cookie-scoped
-- finalize path to teachers, say -- silently restores INSERT and DELETE as well. The
-- footgun survives the fix that was meant to close it, and the phase that re-grants is
-- exactly the phase that will not be looking for it.
--
-- The cost of dropping is that a future phase wanting cookie-scoped staff writes writes its
-- own policies, which is the better outcome anyway: they can be `for insert` / `for update`
-- per command rather than `for all`, and written next to the grant that makes them mean
-- something. What is *not* dropped is staff read access -- `media_assets_select_staff` and
-- `media_segments_select_staff` are untouched, so a teacher still reads a draft.

drop policy if exists media_assets_write_staff on public.media_assets;
drop policy if exists media_segments_write_staff on public.media_segments;

-- `authenticated` now holds: table-level SELECT on media_segments narrowed to two columns,
-- and on media_assets a column grant over five. It holds no INSERT, UPDATE or DELETE on
-- either table, for any role member. A phase that needs one has to say so in a migration.

comment on table public.media_assets is
  'Metadata for audio held in object storage. Only the object key lives here; the bytes never enter Postgres or Git. A signed-in user reads this row for a ready asset attached to a published exercise, and sees only id, mime_type, duration_ms, size_bytes and created_at. object_key is never readable by authenticated, so the server reads it with the service role and hands back a short-lived presigned URL. authenticated holds no INSERT, UPDATE or DELETE on this table at all: every write is a service-role write from src/lib/media/register.ts, so the media tables cannot be edited or deleted through a client session.';

comment on table public.media_segments is
  'The span of one asset that one exercise item plays. Students read id and media_asset_id for segments attached to a published exercise; start_ms, end_ms, position and metadata stay server-side, so the segment-to-asset map of an unpublished exercise is not exposed. authenticated holds no INSERT, UPDATE or DELETE on this table either; only the service role writes segments.';
