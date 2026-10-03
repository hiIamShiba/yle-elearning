-- Phase 01 — exercises, answer keys, and media metadata
--
-- Created media first: exercise_items.media_segment_id references media_segments,
-- so the dependency runs the other way round from the doc's table order.
--
-- answer_keys is the sensitive table. Students must never read it, so it holds no
-- policy for `authenticated` students at all -- only staff policies. See
-- docs/data-model.md section 3 for why it is a separate table.

-- ---------------------------------------------------------------------------
-- media
-- ---------------------------------------------------------------------------

create table public.media_assets (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'r2',
  object_key text unique,
  mime_type text,
  duration_ms integer,
  size_bytes bigint,
  metadata jsonb,
  -- Nullable with on delete set null: removing a teacher account must not delete
  -- the audio other courses depend on.
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint media_assets_duration_non_negative check (duration_ms is null or duration_ms >= 0),
  constraint media_assets_size_non_negative check (size_bytes is null or size_bytes >= 0)
);

comment on table public.media_assets is
  'Metadata for audio held in object storage. Only the object key lives here; the bytes never enter Postgres or Git. Clients get short-lived presigned URLs, never this row.';

create table public.media_segments (
  id uuid primary key default gen_random_uuid(),
  media_asset_id uuid not null references public.media_assets (id) on delete cascade,
  start_ms integer not null,
  end_ms integer not null,
  position integer,
  metadata jsonb,
  constraint media_segments_end_after_start check (end_ms > start_ms)
);

create index media_segments_media_asset_id_idx on public.media_segments (media_asset_id);

-- ---------------------------------------------------------------------------
-- exercises
-- ---------------------------------------------------------------------------

create table public.exercises (
  id uuid primary key default gen_random_uuid(),
  skill_id uuid not null references public.skills (id) on delete restrict,
  slug text not null,
  external_code text,
  title text not null,
  -- Text rather than an enum: new exercise types must not require a schema change.
  exercise_type text not null,
  instructions text,
  difficulty text,
  settings jsonb not null default '{}'::jsonb,
  is_published boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint exercises_skill_slug_key unique (skill_id, slug)
);

comment on table public.exercises is
  'One exercise of a given type within a skill. settings holds type-specific configuration as JSONB; relational structure stays in exercise_items.';

create table public.exercise_items (
  id uuid primary key default gen_random_uuid(),
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  position integer not null,
  prompt text,
  content jsonb not null,
  media_segment_id uuid references public.media_segments (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint exercise_items_exercise_position_key unique (exercise_id, position)
);

create index exercise_items_media_segment_id_idx on public.exercise_items (media_segment_id);

create table public.answer_keys (
  id uuid primary key default gen_random_uuid(),
  exercise_item_id uuid not null unique references public.exercise_items (id) on delete cascade,
  answer jsonb not null,
  scoring_config jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.answer_keys is
  'Grading data, kept server-side. Selecting this table must never happen in a student-facing request; the server scores submissions.';

create trigger exercises_set_updated_at
  before update on public.exercises
  for each row execute function public.set_updated_at();

create trigger answer_keys_set_updated_at
  before update on public.answer_keys
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.exercises enable row level security;
alter table public.exercise_items enable row level security;
alter table public.answer_keys enable row level security;
alter table public.media_assets enable row level security;
alter table public.media_segments enable row level security;

-- exercises ------------------------------------------------------------
create policy exercises_select_published
  on public.exercises for select to anon, authenticated
  using (is_published);

create policy exercises_select_staff
  on public.exercises for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('teacher','admin')));

create policy exercises_insert_staff
  on public.exercises for insert to authenticated
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('teacher','admin')));

create policy exercises_update_staff
  on public.exercises for update to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('teacher','admin')))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('teacher','admin')));

create policy exercises_delete_admin
  on public.exercises for delete to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

-- exercise_items: visibility is inherited from the parent exercise.
create policy exercise_items_select_published
  on public.exercise_items for select to anon, authenticated
  using (exists (
    select 1 from public.exercises e
    where e.id = exercise_items.exercise_id and e.is_published
  ));

create policy exercise_items_select_staff
  on public.exercise_items for select to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('teacher','admin')
  ));

create policy exercise_items_write_staff
  on public.exercise_items for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('teacher','admin')))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('teacher','admin')));

-- answer_keys ----------------------------------------------------------
-- Staff policies only. There is deliberately no policy granting students access,
-- so a student select returns zero rows rather than being filtered after the fact.
create policy answer_keys_select_staff
  on public.answer_keys for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('teacher','admin')));

create policy answer_keys_write_staff
  on public.answer_keys for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('teacher','admin')))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('teacher','admin')));

-- media ----------------------------------------------------------------
-- No anon or student policy at all. Students receive presigned URLs minted
-- server-side after an authorization check; they never query these tables.
create policy media_assets_select_staff
  on public.media_assets for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('teacher','admin')));

create policy media_assets_write_staff
  on public.media_assets for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('teacher','admin')))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('teacher','admin')));

create policy media_segments_select_staff
  on public.media_segments for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('teacher','admin')));

create policy media_segments_write_staff
  on public.media_segments for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('teacher','admin')))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('teacher','admin')));

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on table
  public.exercises, public.exercise_items, public.answer_keys,
  public.media_assets, public.media_segments
from anon, authenticated;

grant select on table public.exercises, public.exercise_items to anon, authenticated;
grant select, insert, update, delete on table
  public.exercises, public.exercise_items, public.answer_keys,
  public.media_assets, public.media_segments
to authenticated;

grant all on table
  public.exercises, public.exercise_items, public.answer_keys,
  public.media_assets, public.media_segments
to service_role;
