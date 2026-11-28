-- Part B — Multi-exercise platform foundation
--
-- Extends the Phase 01–04 schema so the platform can import, publish, serve,
-- grade, and track study progress across multiple exercise types while keeping
-- legacy dictation flows, RLS boundaries, and existing attempts intact.

-- ---------------------------------------------------------------------------
-- 1. Extend exercises, media_assets, and attempts
-- ---------------------------------------------------------------------------

alter table public.exercises
  add column if not exists content_version text,
  add column if not exists attribution text;

alter table public.media_assets
  add column if not exists asset_kind text not null default 'audio';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'media_assets_asset_kind_check'
      and conrelid = 'public.media_assets'::regclass
  ) then
    alter table public.media_assets
      add constraint media_assets_asset_kind_check
      check (asset_kind in ('audio', 'image'));
  end if;
end $$;

alter table public.attempts
  add column if not exists expires_at timestamptz,
  add column if not exists finalization_reason text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'attempts_finalization_reason_check'
      and conrelid = 'public.attempts'::regclass
  ) then
    alter table public.attempts
      add constraint attempts_finalization_reason_check
      check (finalization_reason is null or finalization_reason in ('manual', 'expired'));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. exercise_parts
-- ---------------------------------------------------------------------------

create table public.exercise_parts (
  id uuid primary key default gen_random_uuid(),
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  part_key text not null,
  position integer not null check (position >= 1),
  title text not null,
  instructions text,
  stimulus jsonb not null default '{}'::jsonb,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint exercise_parts_exercise_position_key unique (exercise_id, position),
  constraint exercise_parts_exercise_part_key_key unique (exercise_id, part_key)
);

create index exercise_parts_exercise_id_idx on public.exercise_parts (exercise_id);

create trigger exercise_parts_set_updated_at
  before update on public.exercise_parts
  for each row execute function public.set_updated_at();

alter table public.exercise_parts enable row level security;

create policy exercise_parts_select_published
  on public.exercise_parts for select to anon, authenticated
  using (exists (
    select 1 from public.exercises e
    where e.id = exercise_parts.exercise_id and e.is_published
  ));

create policy exercise_parts_select_staff
  on public.exercise_parts for select to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role in ('teacher', 'admin')
  ));

create policy exercise_parts_write_staff
  on public.exercise_parts for all to authenticated
  using (exists (
    select 1 from public.exercises e
    join public.profiles p on p.id = (select auth.uid())
    where e.id = exercise_parts.exercise_id
      and not e.is_published
      and (p.role = 'admin' or (p.role = 'teacher' and e.created_by = p.id))
  ))
  with check (exists (
    select 1 from public.exercises e
    join public.profiles p on p.id = (select auth.uid())
    where e.id = exercise_parts.exercise_id
      and not e.is_published
      and (p.role = 'admin' or (p.role = 'teacher' and e.created_by = p.id))
  ));

revoke all on table public.exercise_parts from public, anon, authenticated;
grant select on table public.exercise_parts to anon, authenticated;
grant insert, update, delete on table public.exercise_parts to authenticated;
grant all on table public.exercise_parts to service_role;

-- ---------------------------------------------------------------------------
-- 3. Extend exercise_items
-- ---------------------------------------------------------------------------

alter table public.exercise_items
  add column if not exists part_id uuid references public.exercise_parts (id) on delete set null,
  add column if not exists stable_key text,
  add column if not exists item_kind text not null default 'question',
  add column if not exists source_ref jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'exercise_items_item_kind_check'
      and conrelid = 'public.exercise_items'::regclass
  ) then
    alter table public.exercise_items
      add constraint exercise_items_item_kind_check
      check (item_kind in ('question', 'study_card', 'theory_block', 'self_check'));
  end if;
end $$;

create index if not exists exercise_items_part_id_idx on public.exercise_items (part_id);
create unique index if not exists exercise_items_exercise_stable_key_idx
  on public.exercise_items (exercise_id, stable_key)
  where stable_key is not null;

-- ---------------------------------------------------------------------------
-- 4. exercise_media_links + media_assets visibility policy
-- ---------------------------------------------------------------------------

create table public.exercise_media_links (
  id uuid primary key default gen_random_uuid(),
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  part_id uuid references public.exercise_parts (id) on delete cascade,
  exercise_item_id uuid references public.exercise_items (id) on delete cascade,
  media_asset_id uuid not null references public.media_assets (id) on delete restrict,
  role text not null check (role in ('part_audio', 'stimulus_image', 'option_image')),
  slot_key text not null default 'main',
  alt_text text,
  created_at timestamptz not null default now(),
  constraint exercise_media_links_unique_slot unique nulls not distinct (exercise_id, role, slot_key, part_id, exercise_item_id)
);

create index exercise_media_links_exercise_id_idx on public.exercise_media_links (exercise_id);
create index exercise_media_links_part_id_idx on public.exercise_media_links (part_id);
create index exercise_media_links_item_id_idx on public.exercise_media_links (exercise_item_id);
create index exercise_media_links_media_asset_id_idx on public.exercise_media_links (media_asset_id);

alter table public.exercise_media_links enable row level security;

create policy exercise_media_links_select_published
  on public.exercise_media_links for select to authenticated
  using (exists (
    select 1 from public.exercises e
    where e.id = exercise_media_links.exercise_id and e.is_published
  ));

create policy exercise_media_links_select_staff
  on public.exercise_media_links for select to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role in ('teacher', 'admin')
  ));

-- Read-only for authenticated, matching media_segments; every write goes through service_role.
revoke all on table public.exercise_media_links from public, anon, authenticated;
grant select (id, exercise_id, part_id, exercise_item_id, media_asset_id, role, slot_key, alt_text)
  on table public.exercise_media_links to authenticated;
grant all on table public.exercise_media_links to service_role;

-- Extend media_assets visibility to ready assets linked via exercise_media_links on published exercises.
-- object_key remains ungranted to authenticated, so createPlaybackUrl() remains the sole presigning path.
create policy media_assets_select_published_links
  on public.media_assets
  for select to authenticated
  using (
    upload_state = 'ready'
    and exists (
      select 1
      from public.exercise_media_links eml
      join public.exercises e on e.id = eml.exercise_id
      where eml.media_asset_id = media_assets.id
        and e.is_published
    )
  );

-- Guard published exercise_parts and exercise_media_links from out-of-band draft edits.
create function public.guard_published_exercise_structure()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare parent_id uuid; published boolean;
begin
  parent_id := case when tg_op = 'DELETE' then old.exercise_id else new.exercise_id end;
  if tg_op = 'UPDATE' and new.exercise_id is distinct from old.exercise_id then
    raise exception 'Moving exercise structure between exercises is not supported.';
  end if;
  select e.is_published into published from public.exercises e where e.id = parent_id for update;
  if published then
    raise exception 'Unpublish this exercise before editing its content.' using errcode = '55000';
  end if;
  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;

revoke all on function public.guard_published_exercise_structure() from public, anon, authenticated;
grant execute on function public.guard_published_exercise_structure() to service_role;

create trigger exercise_parts_guard_publication
  before insert or update or delete on public.exercise_parts
  for each row execute function public.guard_published_exercise_structure();

create trigger exercise_media_links_guard_publication
  before insert or update or delete on public.exercise_media_links
  for each row execute function public.guard_published_exercise_structure();

-- ---------------------------------------------------------------------------
-- 5. study_completions (separate from scored attempts)
-- ---------------------------------------------------------------------------

create table public.study_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  mode text not null check (mode in ('flashcards', 'learn_theory')),
  progress jsonb not null default '{}'::jsonb,
  completed_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint study_completions_user_exercise_mode_key unique (user_id, exercise_id, mode)
);

create index study_completions_user_id_idx on public.study_completions (user_id);
create index study_completions_exercise_id_idx on public.study_completions (exercise_id);

create trigger study_completions_set_updated_at
  before update on public.study_completions
  for each row execute function public.set_updated_at();

alter table public.study_completions enable row level security;

create policy study_completions_select_own
  on public.study_completions for select to authenticated
  using (user_id = (select auth.uid()));

create policy study_completions_insert_own
  on public.study_completions for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.exercises e
      where e.id = study_completions.exercise_id and e.is_published
    )
  );

create policy study_completions_update_own
  on public.study_completions for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.exercises e
      where e.id = study_completions.exercise_id and e.is_published
    )
  );

create policy study_completions_delete_own
  on public.study_completions for delete to authenticated
  using (user_id = (select auth.uid()));

create policy study_completions_admin_all
  on public.study_completions for all to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin'
  ))
  with check (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin'
  ));

revoke all on table public.study_completions from public, anon, authenticated;
grant select, insert, update, delete on table public.study_completions to authenticated;
grant all on table public.study_completions to service_role;

-- ---------------------------------------------------------------------------
-- 6. exercise_submission_receipts + atomic submission RPCs
-- ---------------------------------------------------------------------------

create table public.exercise_submission_receipts (
  submission_id uuid primary key references public.attempts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  assignment_id uuid references public.classroom_assignments (id),
  request jsonb not null,
  result jsonb not null
);

alter table public.exercise_submission_receipts enable row level security;
revoke all on public.exercise_submission_receipts from public, anon, authenticated;
grant all on table public.exercise_submission_receipts to service_role;
create policy exercise_receipts_service
  on public.exercise_submission_receipts for all to service_role
  using (true) with check (true);

create function public.get_exercise_submission(
  p_submission_id uuid,
  p_user_id uuid,
  p_exercise_id uuid,
  p_assignment_id uuid,
  p_request jsonb
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare receipt public.exercise_submission_receipts%rowtype;
begin
  select * into receipt from public.exercise_submission_receipts where submission_id = p_submission_id;
  if not found then return null; end if;
  if receipt.user_id <> p_user_id or receipt.exercise_id <> p_exercise_id
    or receipt.assignment_id is distinct from p_assignment_id or receipt.request <> p_request then
    raise exception 'submission id already used';
  end if;
  return receipt.result;
end $$;

revoke all on function public.get_exercise_submission(uuid, uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.get_exercise_submission(uuid, uuid, uuid, uuid, jsonb) to service_role;

create function public.save_exercise_submission(
  p_submission_id uuid,
  p_user_id uuid,
  p_exercise_id uuid,
  p_assignment_id uuid,
  p_request jsonb,
  p_result jsonb,
  p_answers jsonb,
  p_expected jsonb,
  p_score numeric,
  p_max_score numeric,
  p_metadata jsonb,
  p_finalization_reason text
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  receipt public.exercise_submission_receipts%rowtype;
  current_snapshot jsonb;
  published boolean;
begin
  if p_finalization_reason not in ('manual', 'expired') then
    raise exception 'invalid finalization reason';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_submission_id::text, 0));

  select * into receipt from public.exercise_submission_receipts where submission_id = p_submission_id;
  if found then
    if receipt.user_id <> p_user_id or receipt.exercise_id <> p_exercise_id
      or receipt.assignment_id is distinct from p_assignment_id or receipt.request <> p_request then
      raise exception 'submission id already used';
    end if;
    return receipt.result;
  end if;

  if p_assignment_id is not null and not exists (
    select 1 from public.classroom_assignments a
    join public.classroom_members m on m.group_id = a.group_id
    where a.id = p_assignment_id and a.exercise_id = p_exercise_id and m.student_id = p_user_id
  ) then
    raise exception 'assignment unavailable';
  end if;

  select e.is_published into published from public.exercises e where e.id = p_exercise_id for update;
  if not coalesce(published, false) then
    raise exception 'exercise unavailable';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id,
    'kind', i.item_kind,
    'answer', k.answer,
    'config', k.scoring_config
  ) order by i.position, i.id), '[]'::jsonb)
  into current_snapshot
  from public.exercise_items i
  left join public.answer_keys k on k.exercise_item_id = i.id
  where i.exercise_id = p_exercise_id;

  if current_snapshot is distinct from p_expected then
    raise exception 'exercise changed';
  end if;

  insert into public.attempts (
    id, user_id, exercise_id, assignment_id, submitted_at, score, max_score, metadata, finalization_reason
  )
  values (
    p_submission_id, p_user_id, p_exercise_id, p_assignment_id, now(), p_score, p_max_score, p_metadata, p_finalization_reason
  );

  insert into public.attempt_answers (
    attempt_id, exercise_item_id, response, score, is_correct, feedback
  )
  select
    p_submission_id,
    (a->>'exercise_item_id')::uuid,
    a->'response',
    case when a->'score' is null or jsonb_typeof(a->'score') = 'null' then null else (a->>'score')::numeric end,
    case when a->'is_correct' is null or jsonb_typeof(a->'is_correct') = 'null' then null else (a->>'is_correct')::boolean end,
    a->'feedback'
  from pg_catalog.jsonb_array_elements(p_answers) a;

  insert into public.exercise_submission_receipts
  values (p_submission_id, p_user_id, p_exercise_id, p_assignment_id, p_request, p_result);

  return p_result;
end $$;

revoke all on function public.save_exercise_submission(uuid, uuid, uuid, uuid, jsonb, jsonb, jsonb, jsonb, numeric, numeric, jsonb, text) from public, anon, authenticated;
grant execute on function public.save_exercise_submission(uuid, uuid, uuid, uuid, jsonb, jsonb, jsonb, jsonb, numeric, numeric, jsonb, text) to service_role;

-- ---------------------------------------------------------------------------
-- 7. Publication snapshot & atomic idempotent draft import RPCs
-- ---------------------------------------------------------------------------

create function public.exercise_publication_snapshot(exercise_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'exercise', to_jsonb(e),
    'parts', coalesce((
      select jsonb_agg(to_jsonb(p) order by p.position, p.id)
      from public.exercise_parts p
      where p.exercise_id = e.id
    ), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'item', to_jsonb(i),
        'key', to_jsonb(k),
        'segment', to_jsonb(s),
        'segmentAsset', to_jsonb(sa)
      ) order by i.position, i.id)
      from public.exercise_items i
      left join public.answer_keys k on k.exercise_item_id = i.id
      left join public.media_segments s on s.id = i.media_segment_id
      left join public.media_assets sa on sa.id = s.media_asset_id
      where i.exercise_id = e.id
    ), '[]'::jsonb),
    'mediaLinks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'link', to_jsonb(l),
        'asset', to_jsonb(a)
      ) order by l.role, l.slot_key, l.id)
      from public.exercise_media_links l
      join public.media_assets a on a.id = l.media_asset_id
      where l.exercise_id = e.id
    ), '[]'::jsonb)
  )
  from public.exercises e
  where e.id = exercise_id;
$$;

revoke all on function public.exercise_publication_snapshot(uuid) from public, anon, authenticated;
grant execute on function public.exercise_publication_snapshot(uuid) to service_role;

create function public.publish_exercise_snapshot(exercise_id uuid, expected_snapshot jsonb)
returns boolean language plpgsql security invoker set search_path = ''
as $$
declare current_snapshot jsonb;
begin
  perform 1 from public.exercises e where e.id = exercise_id for update;
  if not found then return false; end if;
  current_snapshot := public.exercise_publication_snapshot(exercise_id);
  if expected_snapshot is null or current_snapshot is distinct from expected_snapshot then
    return false;
  end if;
  update public.exercises e set is_published = true where e.id = exercise_id;
  return true;
end;
$$;

revoke all on function public.publish_exercise_snapshot(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.publish_exercise_snapshot(uuid, jsonb) to service_role;

create function public.import_exercise_draft(
  p_actor_id uuid,
  p_actor_role text,
  p_skill_id uuid,
  p_exercise jsonb,
  p_parts jsonb,
  p_items jsonb,
  p_media_links jsonb
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_exercise_id uuid;
  v_created_by uuid;
  v_is_published boolean;
  v_created boolean := false;
  v_slug text := p_exercise->>'slug';
  v_type text := p_exercise->>'exercise_type';
  v_part jsonb;
  v_item jsonb;
  v_link jsonb;
  v_part_id uuid;
  v_item_id uuid;
  v_keep_part_keys text[] := array[]::text[];
  v_keep_stable_keys text[] := array[]::text[];
  v_part_count integer := 0;
  v_item_count integer := 0;
begin
  if p_actor_role not in ('teacher', 'admin') then
    raise exception 'Only teachers and administrators can import content.';
  end if;

  select e.id, e.created_by, e.is_published
  into v_exercise_id, v_created_by, v_is_published
  from public.exercises e
  where e.skill_id = p_skill_id
    and e.slug = v_slug
    and e.exercise_type = v_type
  for update;

  if found then
    if p_actor_role <> 'admin' and v_created_by is distinct from p_actor_id then
      raise exception 'This exercise belongs to another author.';
    end if;
    if v_is_published then
      raise exception 'Unpublish this exercise before re-importing a draft.';
    end if;

    update public.exercises
    set
      title = p_exercise->>'title',
      instructions = p_exercise->>'instructions',
      difficulty = p_exercise->>'difficulty',
      settings = coalesce(p_exercise->'settings', '{}'::jsonb),
      source_provider = coalesce(p_exercise->>'source_provider', 'original'),
      source_url = p_exercise->>'source_url',
      permission_status = coalesce(p_exercise->>'permission_status', 'unknown'),
      content_version = p_exercise->>'content_version',
      attribution = p_exercise->>'attribution'
    where id = v_exercise_id;
  else
    v_created := true;
    insert into public.exercises (
      skill_id, slug, title, exercise_type, instructions, difficulty,
      settings, source_provider, source_url, permission_status,
      content_version, attribution, created_by, is_published
    )
    values (
      p_skill_id,
      v_slug,
      p_exercise->>'title',
      v_type,
      p_exercise->>'instructions',
      p_exercise->>'difficulty',
      coalesce(p_exercise->'settings', '{}'::jsonb),
      coalesce(p_exercise->>'source_provider', 'original'),
      p_exercise->>'source_url',
      coalesce(p_exercise->>'permission_status', 'unknown'),
      p_exercise->>'content_version',
      p_exercise->>'attribution',
      p_actor_id,
      false
    )
    returning id into v_exercise_id;
  end if;

  -- Shift existing positions out of the 1..N range before upserting so reorders never collide.
  update public.exercise_items
  set position = position + 1000000
  where exercise_id = v_exercise_id and position < 1000000;

  update public.exercise_parts
  set position = position + 1000000
  where exercise_id = v_exercise_id and position < 1000000;

  -- Upsert parts preserving UUIDs by (exercise_id, part_key).
  for v_part in select value from pg_catalog.jsonb_array_elements(coalesce(p_parts, '[]'::jsonb))
  loop
    v_keep_part_keys := array_append(v_keep_part_keys, v_part->>'part_key');
    insert into public.exercise_parts (
      exercise_id, part_key, position, title, instructions, stimulus, metadata
    )
    values (
      v_exercise_id,
      v_part->>'part_key',
      (v_part->>'position')::integer,
      v_part->>'title',
      v_part->>'instructions',
      coalesce(v_part->'stimulus', '{}'::jsonb),
      coalesce(v_part->'metadata', '{}'::jsonb)
    )
    on conflict (exercise_id, part_key) do update
    set
      position = excluded.position,
      title = excluded.title,
      instructions = excluded.instructions,
      stimulus = excluded.stimulus,
      metadata = excluded.metadata;
    v_part_count := v_part_count + 1;
  end loop;

  -- Upsert items preserving UUIDs by (exercise_id, stable_key).
  for v_item in select value from pg_catalog.jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
  loop
    v_keep_stable_keys := array_append(v_keep_stable_keys, v_item->>'stable_key');
    select p.id into v_part_id
    from public.exercise_parts p
    where p.exercise_id = v_exercise_id and p.part_key = (v_item->>'part_key');

    if v_part_id is null then
      raise exception 'Unknown part_key % in item %.', v_item->>'part_key', v_item->>'stable_key';
    end if;

    insert into public.exercise_items (
      exercise_id, part_id, stable_key, position, item_kind, prompt, content, source_ref
    )
    values (
      v_exercise_id,
      v_part_id,
      v_item->>'stable_key',
      (v_item->>'position')::integer,
      v_item->>'item_kind',
      v_item->>'prompt',
      coalesce(v_item->'content', '{}'::jsonb),
      v_item->'source_ref'
    )
    on conflict (exercise_id, stable_key) where stable_key is not null do update
    set
      part_id = excluded.part_id,
      position = excluded.position,
      item_kind = excluded.item_kind,
      prompt = excluded.prompt,
      content = excluded.content,
      source_ref = excluded.source_ref
    returning id into v_item_id;

    if coalesce((v_item->>'has_answer_key')::boolean, false) then
      insert into public.answer_keys (exercise_item_id, answer, scoring_config)
      values (v_item_id, v_item->'answer', v_item->'scoring_config')
      on conflict (exercise_item_id) do update
      set answer = excluded.answer, scoring_config = excluded.scoring_config;
    else
      if exists (select 1 from public.attempt_answers aa where aa.exercise_item_id = v_item_id) then
        raise exception 'Cannot remove answer key from item % because saved answers reference it.', v_item->>'stable_key';
      end if;
      delete from public.answer_keys where exercise_item_id = v_item_id;
    end if;

    v_item_count := v_item_count + 1;
  end loop;

  -- Refuse to drop obsolete items that have saved attempt_answers so historical attempts never break.
  if exists (
    select 1
    from public.exercise_items i
    join public.attempt_answers aa on aa.exercise_item_id = i.id
    where i.exercise_id = v_exercise_id
      and (i.stable_key is null or not (i.stable_key = any(v_keep_stable_keys)))
  ) then
    raise exception 'Cannot remove items referenced by saved attempts. Bump slug or retain stable_key.';
  end if;

  delete from public.exercise_items
  where exercise_id = v_exercise_id
    and (stable_key is null or not (stable_key = any(v_keep_stable_keys)));

  delete from public.exercise_parts
  where exercise_id = v_exercise_id
    and not (part_key = any(v_keep_part_keys));

  -- Replace media links cleanly for this draft.
  delete from public.exercise_media_links where exercise_id = v_exercise_id;

  for v_link in select value from pg_catalog.jsonb_array_elements(coalesce(p_media_links, '[]'::jsonb))
  loop
    v_part_id := null;
    v_item_id := null;

    if nullif(v_link->>'part_key', '') is not null then
      select p.id into v_part_id
      from public.exercise_parts p
      where p.exercise_id = v_exercise_id and p.part_key = (v_link->>'part_key');
      if v_part_id is null then
        raise exception 'Unknown part_key % in media link.', v_link->>'part_key';
      end if;
    end if;

    if nullif(v_link->>'item_stable_key', '') is not null then
      select i.id into v_item_id
      from public.exercise_items i
      where i.exercise_id = v_exercise_id and i.stable_key = (v_link->>'item_stable_key');
      if v_item_id is null then
        raise exception 'Unknown item_stable_key % in media link.', v_link->>'item_stable_key';
      end if;
    end if;

    insert into public.exercise_media_links (
      exercise_id, part_id, exercise_item_id, media_asset_id, role, slot_key, alt_text
    )
    values (
      v_exercise_id,
      v_part_id,
      v_item_id,
      (v_link->>'media_asset_id')::uuid,
      v_link->>'role',
      coalesce(nullif(v_link->>'slot_key', ''), 'main'),
      v_link->>'alt_text'
    );
  end loop;

  return jsonb_build_object(
    'exerciseId', v_exercise_id,
    'created', v_created,
    'partCount', v_part_count,
    'itemCount', v_item_count
  );
end $$;

revoke all on function public.import_exercise_draft(uuid, text, uuid, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.import_exercise_draft(uuid, text, uuid, jsonb, jsonb, jsonb, jsonb) to service_role;
