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
-- `conrelid` is not optional in that guard. Postgres constraint names are unique per table, not
-- globally, so a same-named constraint on any other table would make this lookup match and the
-- CHECK would be silently skipped while the migration still reported success. This is the one
-- CHECK standing between permission_status and free text once Phase 04 enforces it, so skipping
-- it is the worst available failure. Same form as 20261004140644_media_upload_state.sql.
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
    select 1 from pg_constraint
    where conname = 'exercises_permission_status_check'
      and conrelid = 'public.exercises'::regclass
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
