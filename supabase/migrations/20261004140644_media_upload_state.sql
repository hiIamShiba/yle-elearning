-- Phase 02 — media upload state
--
-- The upload flow is sign-then-register: the server mints a presigned PUT URL, creates
-- the media_assets row at that moment, the browser PUTs the bytes, then the server
-- confirms the object with HEAD and finalises the row. The row therefore exists before
-- the object does, which forces two invariants that Phase 01's table did not need:
--
--   1. an asset row always carries the object key it was minted for, so object_key
--      becomes NOT NULL. Every key is built server-side from validated database
--      identifiers, which is what makes the key trustworthy;
--   2. the row records whether the object actually landed, so the server never has to
--      take a client's word for it that an upload succeeded.
--
-- upload_state is text + CHECK rather than an enum, matching profiles.role: the set of
-- states is closed today but adding one should not require a schema change
-- (AGENTS.md section 6).
--
-- `pending` rows are expected and harmless -- they are abandoned sign attempts, and
-- nothing reads them as playable. Reaping them is deliberately out of Phase 02 scope;
-- see notes/future-work.md.
--
-- RLS policies and grants are intentionally untouched. Adding a column neither widens
-- nor narrows them, and media_assets still has no student policy: students receive
-- presigned URLs minted server-side after an authorization check, and never query this
-- table. See the policy comment in 20261002170000_exercises.sql.

-- ---------------------------------------------------------------------------
-- upload_state
-- ---------------------------------------------------------------------------

alter table public.media_assets
  add column if not exists upload_state text not null default 'pending';

do $$
begin
  -- Postgres has no ADD CONSTRAINT IF NOT EXISTS, so existence is checked first.
  if not exists (
    select 1 from pg_constraint
    where conname = 'media_assets_upload_state_check'
      and conrelid = 'public.media_assets'::regclass
  ) then
    alter table public.media_assets
      add constraint media_assets_upload_state_check
      check (upload_state in ('pending', 'ready'));
  end if;
end $$;

comment on column public.media_assets.upload_state is
  'pending = signed for upload, the object may not exist yet; ready = HEAD confirmed the object and size is final.';

-- ---------------------------------------------------------------------------
-- object_key
-- ---------------------------------------------------------------------------

-- Guarded because set not null has no IF NOT EXISTS form. This aborts on any row with a
-- null key rather than silently dropping it, which is the correct failure: an asset with
-- no key cannot be played, and the fix is to inspect the row, not to weaken the column.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'media_assets'
      and column_name = 'object_key'
      and is_nullable = 'YES'
  ) then
    alter table public.media_assets
      alter column object_key set not null;
  end if;
end $$;

-- The key is a pure function of validated database identifiers, so this is defence in
-- depth rather than the primary control: it rejects anything that could escape the
-- intended prefix, including the '..' traversal the phase spec calls out.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'media_assets_object_key_safe'
      and conrelid = 'public.media_assets'::regclass
  ) then
    alter table public.media_assets
      add constraint media_assets_object_key_safe check (
        object_key <> ''
        and object_key !~ '^/'
        and object_key !~ '/$'
        and object_key !~ '//'
        and object_key !~ '\\'
        and object_key !~ '(^|/)\.\.(/|$)'
        and length(object_key) <= 512
      );
  end if;
end $$;

comment on column public.media_assets.object_key is
  'R2 object key, built server-side as courses/{courseSlug}/{skillCode}/{exerciseSlug}/audio/{uuid}.{ext}. Unique and never supplied by a client.';
