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
--
-- This supersedes three statements about these tables, all of which described the design it
-- replaces. They are left unedited in place because a migration is an append-only history, and
-- 20261004152129_media_student_read_policy_comments.sql corrects the live database comment:
--
--   20261002170000_exercises.sql -- "No anon or student policy at all. Students receive
--   presigned URLs minted server-side after an authorization check; they never query these
--   tables." and, on media_assets, "Clients get short-lived presigned URLs, never this row."
--
--   20261004140644_media_upload_state.sql -- "media_assets still has no student policy [...]
--   they never query this table."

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

-- Row visibility for staff is untouched: the existing *_staff policies still admit them. What
-- changes is the grant, and a grant applies to a whole role, so a teacher-signed-in client
-- reads media_assets through the same five columns as a student and reaches object_key through
-- the service role -- the same route playback takes.
revoke select on table public.media_assets, public.media_segments from authenticated;

grant select (id, mime_type, duration_ms, size_bytes, created_at)
  on table public.media_assets to authenticated;

-- Deliberately not granted to `authenticated` on media_assets: object_key, created_by,
-- provider, metadata. Only the service role can read object_key, because only the server
-- needs it to presign.

-- media_segments is revoked above and then given back exactly the two columns the exists()
-- above reads. The revoke alone is not survivable: a policy expression is evaluated with the
-- caller's privileges, so without these grants every student read of media_assets fails with
-- `permission denied for table media_segments` rather than returning the published rows --
-- verified against local.
--
-- A policy expression needs no column grant of its own. `upload_state` is referenced in the
-- USING clause above and is deliberately left ungranted, so the policy can read a column no
-- query may. That is why `start_ms`, `end_ms`, `position` and `metadata` can stay unreadable
-- by students while the chain still resolves.
grant select (id, media_asset_id) on table public.media_segments to authenticated;
