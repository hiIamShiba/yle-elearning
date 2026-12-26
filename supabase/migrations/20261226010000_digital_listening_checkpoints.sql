-- Digital Listening automatic checkpoints, server-enforced playback lock,
-- and post-lock / early-finalization guards.

create table public.listening_attempt_checkpoints (
  attempt_id uuid primary key references public.attempts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  exercise_id uuid not null references public.exercises(id) on delete cascade,
  paper_revision integer not null,
  media_sequence text not null,
  checkpoint_revision integer not null default 1 check (checkpoint_revision >= 1),
  phase text not null default 'waiting_play'
    check (phase in ('waiting_play', 'playing', 'interrupted', 'locked')),
  track_index smallint not null default 0 check (track_index between 0 and 3),
  media_asset_id uuid not null references public.media_assets(id),
  offset_ms integer not null default 0 check (offset_ms >= 0),
  current_item_id uuid null references public.exercise_items(id) on delete set null,
  bookmarked_item_ids uuid[] not null default '{}',
  volume real not null default 1.0 check (volume >= 0 and volume <= 1),
  active_owner_id text null,
  last_answer_revision integer not null default 0 check (last_answer_revision >= 0),
  playback_started_at timestamptz null,
  locked_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint listening_checkpoints_locked_consistency
    check ((phase = 'locked') = (locked_at is not null))
);

create index listening_attempt_checkpoints_user_id_idx
  on public.listening_attempt_checkpoints (user_id);

alter table public.listening_attempt_checkpoints enable row level security;

revoke all on public.listening_attempt_checkpoints from public, anon, authenticated;
grant select on public.listening_attempt_checkpoints to authenticated;
grant all on public.listening_attempt_checkpoints to service_role;

create policy listening_checkpoints_select_own
  on public.listening_attempt_checkpoints
  for select
  to authenticated
  using (user_id = (select auth.uid()));

-- Helper: serialize a checkpoint row to the JSON shape consumed by the app.
create or replace function public.listening_checkpoint_to_json(
  p_cp public.listening_attempt_checkpoints
) returns jsonb
language sql immutable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'attemptId', p_cp.attempt_id,
    'paperRevision', p_cp.paper_revision,
    'mediaSequence', p_cp.media_sequence,
    'checkpointRevision', p_cp.checkpoint_revision,
    'phase', p_cp.phase,
    'trackIndex', p_cp.track_index,
    'mediaAssetId', p_cp.media_asset_id,
    'offsetMs', p_cp.offset_ms,
    'currentItemId', p_cp.current_item_id,
    'bookmarkedItemIds', coalesce(to_jsonb(p_cp.bookmarked_item_ids), '[]'::jsonb),
    'volume', p_cp.volume,
    'activeOwnerId', p_cp.active_owner_id,
    'lastAnswerRevision', p_cp.last_answer_revision,
    'lockedAt', p_cp.locked_at,
    'updatedAt', p_cp.updated_at
  );
$$;

revoke all on function public.listening_checkpoint_to_json(public.listening_attempt_checkpoints) from public, anon, authenticated;
grant execute on function public.listening_checkpoint_to_json(public.listening_attempt_checkpoints) to service_role;

-- ---------------------------------------------------------------------------
-- load_active_timed_attempt: support digital Reading locking & digital Listening checkpoint
-- ---------------------------------------------------------------------------

create or replace function public.load_active_timed_attempt(
  p_user_id uuid,
  p_exercise_id uuid,
  p_assignment_id uuid default null,
  p_now timestamptz default null
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_attempt public.attempts%rowtype;
  v_revision integer;
  v_answers jsonb;
  v_duration integer;
  v_digital_reading boolean := false;
  v_digital_listening boolean := false;
  v_checkpoint public.listening_attempt_checkpoints%rowtype;
  v_checkpoint_json jsonb := null;
begin
  select * into v_attempt
  from public.attempts a
  where a.user_id = p_user_id
    and a.exercise_id = p_exercise_id
    and a.assignment_id is not distinct from p_assignment_id
    and a.submitted_at is null
    and (a.metadata->>'runner') = 'timed_test'
  limit 1;

  if not found then
    return jsonb_build_object('status', 'none');
  end if;

  v_digital_reading := coalesce(v_attempt.metadata->>'digitalReading' = 'true', false);
  v_digital_listening := coalesce((v_attempt.metadata->>'digitalListening')::boolean, false);

  -- A locked digital Reading resume must see any accepted save that still holds the attempt lock.
  if v_digital_reading and v_attempt.expires_at is not null and v_now >= v_attempt.expires_at then
    select * into v_attempt from public.attempts a
    where a.id = v_attempt.id and a.submitted_at is null for update;
    if not found then
      return jsonb_build_object('status', 'none');
    end if;
  end if;

  select e.content_revision into v_revision
  from public.exercises e
  where e.id = v_attempt.exercise_id;

  if v_attempt.exercise_version is not null
     and v_revision is not null
     and v_attempt.exercise_version <> v_revision then
    return jsonb_build_object(
      'status', 'superseded',
      'attemptId', v_attempt.id
    );
  end if;

  if v_digital_listening then
    select * into v_checkpoint
    from public.listening_attempt_checkpoints c
    where c.attempt_id = v_attempt.id;
    if found then
      v_checkpoint_json := public.listening_checkpoint_to_json(v_checkpoint);
    end if;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'exerciseItemId', aa.exercise_item_id,
        'response', aa.response
      )
      order by aa.answered_at, aa.id
    ),
    '[]'::jsonb
  )
  into v_answers
  from public.attempt_answers aa
  where aa.attempt_id = v_attempt.id;

  v_duration := case
    when v_digital_listening then null
    when (v_attempt.metadata->>'durationMinutes') ~ '^\d+$'
      then (v_attempt.metadata->>'durationMinutes')::integer
    else null
  end;

  return jsonb_build_object(
    'status',
      case
        when v_digital_listening then 'active'
        when v_attempt.expires_at is not null and (
          v_now > v_attempt.expires_at or
          (v_digital_reading and v_now = v_attempt.expires_at)
        )
          then 'expired_pending'
        else 'active'
      end,
    'attemptId', v_attempt.id,
    'assignmentId', v_attempt.assignment_id,
    'digitalReading', v_digital_reading,
    'digitalListening', v_digital_listening,
    'checkpoint', v_checkpoint_json,
    'startedAt', v_attempt.started_at,
    'expiresAt', case when v_digital_listening then null else v_attempt.expires_at end,
    'durationMinutes', v_duration,
    'answers', v_answers
  );
end $$;

revoke all on function public.load_active_timed_attempt(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.load_active_timed_attempt(uuid, uuid, uuid, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- start_timed_attempt: support mutually exclusive digital Reading and Listening modes
-- ---------------------------------------------------------------------------

drop function if exists public.start_timed_attempt(uuid, uuid, uuid, integer, timestamptz, integer);
drop function if exists public.start_timed_attempt(uuid, uuid, uuid, integer, timestamptz, integer, boolean);

create function public.start_timed_attempt(
  p_user_id uuid,
  p_exercise_id uuid,
  p_assignment_id uuid,
  p_duration_minutes integer,
  p_now timestamptz default null,
  p_expected_revision integer default null,
  p_digital_reading boolean default false,
  p_digital_listening boolean default false,
  p_media_sequence text default null,
  p_initial_media_asset_id uuid default null,
  p_initial_item_id uuid default null,
  p_owner_id text default null
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_exercise_type text;
  v_published boolean;
  v_course_id uuid;
  v_revision integer;
  v_configured_max jsonb;
  v_max_minutes integer := 180;
  v_attempt public.attempts%rowtype;
  v_expires_at timestamptz;
  v_metadata jsonb;
  v_state jsonb;
  v_checkpoint public.listening_attempt_checkpoints%rowtype;
  v_checkpoint_json jsonb := null;
  v_media_ids text[];
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text || ':' || p_exercise_id::text || ':' || coalesce(p_assignment_id::text, 'none'), 0)
  );

  -- Match finalization's lock order (attempt then exercise). The advisory
  -- lock above serializes starts even when no attempt exists yet.
  select * into v_attempt
  from public.attempts a
  where a.user_id = p_user_id
    and a.exercise_id = p_exercise_id
    and a.assignment_id is not distinct from p_assignment_id
    and a.submitted_at is null
    and (a.metadata->>'runner') = 'timed_test'
  for update;

  select e.exercise_type, e.is_published, e.course_id, e.content_revision, e.settings->'maxDurationMinutes'
  into v_exercise_type, v_published, v_course_id, v_revision, v_configured_max
  from public.exercises e
  where e.id = p_exercise_id
  for share;

  if not coalesce(v_published, false) or v_course_id is null or v_exercise_type not in ('reading_test', 'listening_test') then
    raise exception 'exercise unavailable';
  end if;

  if coalesce(p_digital_reading, false) and coalesce(p_digital_listening, false) then
    raise exception 'cannot enable both digital Reading and digital Listening';
  end if;

  if coalesce(p_digital_reading, false) and v_exercise_type <> 'reading_test' then
    raise exception 'invalid digital Reading exercise';
  end if;

  if coalesce(p_digital_listening, false) and v_exercise_type <> 'listening_test' then
    raise exception 'digital listening requires a listening test';
  end if;

  if not exists (
    select 1 from public.enrollments en
    where en.user_id = p_user_id and en.course_id = v_course_id and en.status = 'active'
  ) then
    raise exception 'course enrollment required';
  end if;

  if p_assignment_id is not null and not exists (
    select 1 from public.classroom_assignments a
    join public.classroom_groups g on g.id = a.group_id
    join public.classroom_members m on m.group_id = a.group_id
    where a.id = p_assignment_id
      and a.exercise_id = p_exercise_id
      and g.course_id = v_course_id
      and m.student_id = p_user_id
  ) then
    raise exception 'assignment unavailable';
  end if;

  if p_expected_revision is not null and p_expected_revision is distinct from v_revision then
    return jsonb_build_object('status', 'superseded');
  end if;

  if not coalesce(p_digital_listening, false) then
    -- Mirror resolveMaxDurationMinutes, including the default for non-integers.
    if jsonb_typeof(v_configured_max) = 'number' then
      if trunc(v_configured_max::numeric) = v_configured_max::numeric then
        v_max_minutes := greatest(1, least(180, v_configured_max::numeric));
      end if;
    end if;
    if p_duration_minutes is not null and p_duration_minutes not between 1 and v_max_minutes then
      raise exception 'invalid test duration';
    end if;
  end if;

  if v_attempt.id is not null then
    if v_attempt.exercise_version is not null
       and v_revision is not null
       and v_attempt.exercise_version <> v_revision then
      delete from public.attempts where id = v_attempt.id;
    else
      -- Resume uses the stored mode even when rollout settings change.
      v_state := public.load_active_timed_attempt(p_user_id, p_exercise_id, p_assignment_id, v_now);
      if v_state->>'status' = 'active' then
        return v_state || jsonb_build_object('status', 'resumed');
      end if;
      return v_state;
    end if;
  end if;

  if coalesce(p_digital_listening, false) then
    v_media_ids := pg_catalog.string_to_array(coalesce(p_media_sequence, ''), ',');
    if coalesce(pg_catalog.array_length(v_media_ids, 1), 0) <> 4
       or p_initial_media_asset_id is null
       or v_media_ids[1] <> p_initial_media_asset_id::text then
      raise exception 'invalid listening media sequence';
    end if;
    if not exists (
      select 1 from public.exercise_media_links eml
      where eml.exercise_id = p_exercise_id
        and eml.media_asset_id = p_initial_media_asset_id
        and eml.role = 'part_audio'
    ) then
      raise exception 'initial listening media not linked';
    end if;
    if p_initial_item_id is not null and not exists (
      select 1 from public.exercise_items i
      where i.id = p_initial_item_id
        and i.exercise_id = p_exercise_id
        and i.item_kind = 'question'
    ) then
      raise exception 'invalid initial listening item';
    end if;

    v_expires_at := null;
    v_metadata := jsonb_build_object(
      'runner', 'timed_test',
      'timed', false,
      'durationMinutes', null,
      'digitalReading', false,
      'digitalListening', true
    );
  else
    v_expires_at := case
      when p_duration_minutes is null then null
      else v_now + pg_catalog.make_interval(mins => p_duration_minutes)
    end;
    v_metadata := jsonb_build_object(
      'runner', 'timed_test',
      'digitalReading', coalesce(p_digital_reading, false),
      'digitalListening', false,
      'timed', p_duration_minutes is not null,
      'durationMinutes', p_duration_minutes
    );
  end if;

  insert into public.attempts (
    user_id, exercise_id, course_id, assignment_id,
    started_at, expires_at, exercise_version, is_completed, review_unlocked, metadata
  )
  values (
    p_user_id, p_exercise_id, v_course_id, p_assignment_id,
    v_now, v_expires_at, v_revision, false, false, v_metadata
  )
  returning * into v_attempt;

  if coalesce(p_digital_listening, false) then
    insert into public.listening_attempt_checkpoints (
      attempt_id, user_id, exercise_id, paper_revision, media_sequence,
      checkpoint_revision, phase, track_index, media_asset_id, offset_ms,
      current_item_id, bookmarked_item_ids, volume, active_owner_id,
      last_answer_revision, locked_at, created_at, updated_at
    )
    values (
      v_attempt.id, p_user_id, p_exercise_id, v_revision, p_media_sequence,
      1, 'waiting_play', 0, p_initial_media_asset_id, 0,
      p_initial_item_id, '{}', 1.0, p_owner_id,
      0, null, v_now, v_now
    )
    returning * into v_checkpoint;
    v_checkpoint_json := public.listening_checkpoint_to_json(v_checkpoint);
  end if;

  return jsonb_build_object(
    'status', 'started',
    'attemptId', v_attempt.id,
    'assignmentId', v_attempt.assignment_id,
    'digitalReading', coalesce(p_digital_reading, false),
    'digitalListening', coalesce(p_digital_listening, false),
    'checkpoint', v_checkpoint_json,
    'startedAt', v_attempt.started_at,
    'expiresAt', v_attempt.expires_at,
    'durationMinutes', case when coalesce(p_digital_listening, false) then null else p_duration_minutes end,
    'answers', '[]'::jsonb
  );
end $$;

revoke all on function public.start_timed_attempt(uuid, uuid, uuid, integer, timestamptz, integer, boolean, boolean, text, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.start_timed_attempt(uuid, uuid, uuid, integer, timestamptz, integer, boolean, boolean, text, uuid, uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- save_listening_checkpoint: server-validated automatic checkpoint writes
-- ---------------------------------------------------------------------------

create or replace function public.save_listening_checkpoint(
  p_attempt_id uuid,
  p_user_id uuid,
  p_owner_id text,
  p_claim_ownership boolean,
  p_expected_checkpoint_revision integer,
  p_paper_revision integer,
  p_phase text,
  p_track_index integer,
  p_media_asset_id uuid,
  p_offset_ms integer,
  p_current_item_id uuid,
  p_bookmarked_item_ids uuid[],
  p_volume real,
  p_answer_revision integer default null,
  p_answers jsonb default null,
  p_now timestamptz default null
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_attempt public.attempts%rowtype;
  v_cp public.listening_attempt_checkpoints%rowtype;
  v_course_id uuid;
  v_revision integer;
  v_published boolean;
  v_media_ids text[];
  v_asset_duration integer;
  v_max_offset integer;
  v_playback_started_at timestamptz;
  v_prior_duration_ms bigint := 0;
  v_min_prior_elapsed bigint := 0;
  v_elapsed_ms bigint := 0;
  v_total_incoming integer := 0;
  v_distinct_incoming integer := 0;
  v_entry jsonb;
  v_item_id uuid;
  v_bookmark_id uuid;
  v_current_answers jsonb;
begin
  if p_phase not in ('waiting_play', 'playing', 'interrupted') then
    raise exception 'invalid listening phase transition';
  end if;
  if p_track_index not between 0 and 3 or p_offset_ms < 0 or p_volume < 0 or p_volume > 1 then
    raise exception 'invalid checkpoint bounds';
  end if;

  select * into v_attempt
  from public.attempts a
  where a.id = p_attempt_id
  for update;

  if not found then
    return jsonb_build_object('status', 'attempt_unavailable', 'attemptId', p_attempt_id);
  end if;
  if v_attempt.user_id <> p_user_id or not coalesce((v_attempt.metadata->>'digitalListening')::boolean, false) then
    raise exception 'attempt unavailable';
  end if;

  select * into v_cp
  from public.listening_attempt_checkpoints c
  where c.attempt_id = p_attempt_id
  for update;

  if not found then
    raise exception 'checkpoint unavailable';
  end if;

  select e.course_id, e.content_revision, e.is_published
  into v_course_id, v_revision, v_published
  from public.exercises e
  where e.id = v_attempt.exercise_id
  for share;

  if not coalesce(v_published, false) or v_course_id is null then
    raise exception 'exercise unavailable';
  end if;

  if not exists (
    select 1 from public.enrollments en
    where en.user_id = p_user_id and en.course_id = v_course_id and en.status = 'active'
  ) then
    raise exception 'course enrollment required';
  end if;

  if v_attempt.assignment_id is not null and not exists (
    select 1 from public.classroom_assignments a
    join public.classroom_groups g on g.id = a.group_id
    join public.classroom_members m on m.group_id = a.group_id
    where a.id = v_attempt.assignment_id
      and a.exercise_id = v_attempt.exercise_id
      and g.course_id = v_course_id
      and m.student_id = p_user_id
  ) then
    raise exception 'assignment unavailable';
  end if;

  if v_attempt.submitted_at is not null then
    return jsonb_build_object('status', 'already_finalized', 'attemptId', v_attempt.id);
  end if;

  if v_attempt.exercise_version is not null
     and v_revision is not null
     and v_attempt.exercise_version <> v_revision then
    return jsonb_build_object('status', 'superseded', 'attemptId', v_attempt.id);
  end if;

  if p_paper_revision is distinct from v_cp.paper_revision then
    return jsonb_build_object(
      'status', 'stale_revision',
      'checkpoint', public.listening_checkpoint_to_json(v_cp)
    );
  end if;

  if v_cp.phase = 'locked' then
    select coalesce(
      jsonb_agg(
        jsonb_build_object('exerciseItemId', aa.exercise_item_id, 'response', aa.response)
        order by aa.answered_at, aa.id
      ),
      '[]'::jsonb
    )
    into v_current_answers
    from public.attempt_answers aa
    where aa.attempt_id = v_attempt.id;

    return jsonb_build_object(
      'status', 'locked',
      'checkpoint', public.listening_checkpoint_to_json(v_cp),
      'answers', v_current_answers
    );
  end if;

  if not coalesce(p_claim_ownership, false)
     and v_cp.active_owner_id is not null
     and p_owner_id is not null
     and v_cp.active_owner_id <> p_owner_id then
    return jsonb_build_object(
      'status', 'stale_owner',
      'checkpoint', public.listening_checkpoint_to_json(v_cp)
    );
  end if;

  if coalesce(p_claim_ownership, false)
     and v_cp.active_owner_id is not null
     and v_cp.active_owner_id is distinct from p_owner_id
     and (p_expected_checkpoint_revision is null or p_expected_checkpoint_revision <> v_cp.checkpoint_revision) then
    return jsonb_build_object(
      'status', 'stale_owner',
      'checkpoint', public.listening_checkpoint_to_json(v_cp)
    );
  end if;

  if p_expected_checkpoint_revision is not null
     and p_expected_checkpoint_revision <> v_cp.checkpoint_revision then
    return jsonb_build_object(
      'status', 'stale_revision',
      'checkpoint', public.listening_checkpoint_to_json(v_cp)
    );
  end if;

  -- Prevent rolling back from active/interrupted to waiting_play.
  if v_cp.phase in ('playing', 'interrupted') and p_phase = 'waiting_play' then
    return jsonb_build_object(
      'status', 'stale_revision',
      'checkpoint', public.listening_checkpoint_to_json(v_cp)
    );
  end if;

  -- Monotonic playback guard: older tabs or delayed requests cannot roll audio backward.
  if p_track_index < v_cp.track_index
     or (p_track_index = v_cp.track_index and p_offset_ms < v_cp.offset_ms) then
    return jsonb_build_object(
      'status', 'stale_revision',
      'checkpoint', public.listening_checkpoint_to_json(v_cp)
    );
  end if;

  v_media_ids := pg_catalog.string_to_array(v_cp.media_sequence, ',');
  if coalesce(pg_catalog.array_length(v_media_ids, 1), 0) <> 4
     or v_media_ids[p_track_index + 1] <> p_media_asset_id::text then
    raise exception 'invalid listening media asset';
  end if;

  v_playback_started_at := coalesce(
    v_cp.playback_started_at,
    case when p_phase in ('playing', 'interrupted') then v_now else null end
  );

  if p_track_index > 0 then
    if v_playback_started_at is null then
      raise exception 'listening playback not started';
    end if;
    select coalesce(sum(ma.duration_ms), 0)::bigint into v_prior_duration_ms
    from public.media_assets ma
    where ma.id = any((v_media_ids[1:p_track_index])::uuid[]);

    if v_prior_duration_ms > 0 then
      v_min_prior_elapsed := greatest(0, v_prior_duration_ms - least(20000, round(v_prior_duration_ms * 0.10)::bigint));
      v_elapsed_ms := floor(extract(epoch from (v_now - v_playback_started_at)) * 1000)::bigint;
      if v_elapsed_ms < v_min_prior_elapsed then
        raise exception 'implausible listening playback progress';
      end if;
    end if;
  end if;

  select ma.duration_ms into v_asset_duration
  from public.media_assets ma
  where ma.id = p_media_asset_id;
  v_max_offset := case
    when v_asset_duration is not null and v_asset_duration > 0 then v_asset_duration + 5000
    else 3600000
  end;
  if p_offset_ms > v_max_offset then
    raise exception 'invalid listening offset';
  end if;

  if p_current_item_id is not null and not exists (
    select 1 from public.exercise_items i
    where i.id = p_current_item_id
      and i.exercise_id = v_attempt.exercise_id
      and i.item_kind = 'question'
  ) then
    raise exception 'invalid exercise item';
  end if;

  if p_bookmarked_item_ids is not null then
    foreach v_bookmark_id in array p_bookmarked_item_ids
    loop
      if not exists (
        select 1 from public.exercise_items i
        where i.id = v_bookmark_id
          and i.exercise_id = v_attempt.exercise_id
          and i.item_kind = 'question'
      ) then
        raise exception 'invalid bookmarked item';
      end if;
    end loop;
  end if;

  if p_answers is not null and jsonb_typeof(p_answers) = 'array' and pg_catalog.jsonb_array_length(p_answers) > 0 then
    if p_answer_revision is null or p_answer_revision < 0 then
      raise exception 'answer revision required';
    end if;

    select count(*)::integer, count(distinct (value->>'exerciseItemId')::uuid)::integer
    into v_total_incoming, v_distinct_incoming
    from pg_catalog.jsonb_array_elements(p_answers);

    if v_total_incoming <> v_distinct_incoming then
      raise exception 'duplicate exercise item in checkpoint payload';
    end if;

    if p_answer_revision < v_cp.last_answer_revision then
      select coalesce(
        jsonb_agg(
          jsonb_build_object('exerciseItemId', aa.exercise_item_id, 'response', aa.response)
          order by aa.answered_at, aa.id
        ),
        '[]'::jsonb
      )
      into v_current_answers
      from public.attempt_answers aa
      where aa.attempt_id = v_attempt.id;

      return jsonb_build_object(
        'status', 'stale_revision',
        'checkpoint', public.listening_checkpoint_to_json(v_cp),
        'answers', v_current_answers
      );
    end if;

    for v_entry in select value from pg_catalog.jsonb_array_elements(p_answers)
    loop
      v_item_id := (v_entry->>'exerciseItemId')::uuid;
      if not exists (
        select 1 from public.exercise_items i
        where i.id = v_item_id
          and i.exercise_id = v_attempt.exercise_id
          and i.item_kind in ('question', 'self_check')
      ) then
        raise exception 'invalid exercise item';
      end if;

      insert into public.attempt_answers (attempt_id, exercise_item_id, response, answered_at, score, is_correct, feedback)
      values (v_attempt.id, v_item_id, coalesce(v_entry->'response', '{}'::jsonb), v_now, null, null, null)
      on conflict (attempt_id, exercise_item_id) do update
      set response = excluded.response, answered_at = excluded.answered_at
      where public.attempt_answers.score is null
        and public.attempt_answers.is_correct is null
        and public.attempt_answers.feedback is null;
    end loop;
  end if;

  update public.listening_attempt_checkpoints
  set
    checkpoint_revision = v_cp.checkpoint_revision + 1,
    phase = p_phase,
    track_index = p_track_index::smallint,
    media_asset_id = p_media_asset_id,
    offset_ms = p_offset_ms,
    current_item_id = p_current_item_id,
    bookmarked_item_ids = coalesce(p_bookmarked_item_ids, '{}'),
    volume = p_volume,
    playback_started_at = v_playback_started_at,
    active_owner_id = case
      when coalesce(p_claim_ownership, false) or v_cp.active_owner_id is null then coalesce(p_owner_id, v_cp.active_owner_id)
      else v_cp.active_owner_id
    end,
    last_answer_revision = case
      when p_answer_revision is not null then greatest(v_cp.last_answer_revision, p_answer_revision)
      else v_cp.last_answer_revision
    end,
    updated_at = v_now
  where attempt_id = v_attempt.id
  returning * into v_cp;

  return jsonb_build_object(
    'status', 'saved',
    'checkpoint', public.listening_checkpoint_to_json(v_cp)
  );
end $$;

revoke all on function public.save_listening_checkpoint(uuid, uuid, text, boolean, integer, integer, text, integer, uuid, integer, uuid, uuid[], real, integer, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.save_listening_checkpoint(uuid, uuid, text, boolean, integer, integer, text, integer, uuid, integer, uuid, uuid[], real, integer, jsonb, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- claim_listening_ownership: explicit tab takeover without overwriting state
-- ---------------------------------------------------------------------------

create or replace function public.claim_listening_ownership(
  p_attempt_id uuid,
  p_user_id uuid,
  p_owner_id text,
  p_now timestamptz default null
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_attempt public.attempts%rowtype;
  v_cp public.listening_attempt_checkpoints%rowtype;
  v_course_id uuid;
  v_revision integer;
  v_published boolean;
  v_current_answers jsonb;
begin
  if p_owner_id is null or pg_catalog.btrim(p_owner_id) = '' then
    raise exception 'owner id required';
  end if;

  select * into v_attempt
  from public.attempts a
  where a.id = p_attempt_id
  for update;

  if not found then
    return jsonb_build_object('status', 'attempt_unavailable', 'attemptId', p_attempt_id);
  end if;
  if v_attempt.user_id <> p_user_id or not coalesce((v_attempt.metadata->>'digitalListening')::boolean, false) then
    raise exception 'attempt unavailable';
  end if;

  select * into v_cp
  from public.listening_attempt_checkpoints c
  where c.attempt_id = p_attempt_id
  for update;

  if not found then
    raise exception 'checkpoint unavailable';
  end if;

  select e.course_id, e.content_revision, e.is_published
  into v_course_id, v_revision, v_published
  from public.exercises e
  where e.id = v_attempt.exercise_id
  for share;

  if not coalesce(v_published, false) or v_course_id is null then
    raise exception 'exercise unavailable';
  end if;

  if not exists (
    select 1 from public.enrollments en
    where en.user_id = p_user_id and en.course_id = v_course_id and en.status = 'active'
  ) then
    raise exception 'course enrollment required';
  end if;

  if v_attempt.assignment_id is not null and not exists (
    select 1 from public.classroom_assignments a
    join public.classroom_groups g on g.id = a.group_id
    join public.classroom_members m on m.group_id = a.group_id
    where a.id = v_attempt.assignment_id
      and a.exercise_id = v_attempt.exercise_id
      and g.course_id = v_course_id
      and m.student_id = p_user_id
  ) then
    raise exception 'assignment unavailable';
  end if;

  if v_attempt.submitted_at is not null then
    return jsonb_build_object('status', 'already_finalized', 'attemptId', v_attempt.id);
  end if;

  if v_attempt.exercise_version is not null
     and v_revision is not null
     and v_attempt.exercise_version <> v_revision then
    return jsonb_build_object('status', 'superseded', 'attemptId', v_attempt.id);
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object('exerciseItemId', aa.exercise_item_id, 'response', aa.response)
      order by aa.answered_at, aa.id
    ),
    '[]'::jsonb
  )
  into v_current_answers
  from public.attempt_answers aa
  where aa.attempt_id = v_attempt.id;

  if v_cp.phase = 'locked' then
    return jsonb_build_object(
      'status', 'locked',
      'checkpoint', public.listening_checkpoint_to_json(v_cp),
      'answers', v_current_answers
    );
  end if;

  update public.listening_attempt_checkpoints
  set
    active_owner_id = p_owner_id,
    checkpoint_revision = v_cp.checkpoint_revision + 1,
    updated_at = v_now
  where attempt_id = v_attempt.id
  returning * into v_cp;

  return jsonb_build_object(
    'status', 'claimed',
    'checkpoint', public.listening_checkpoint_to_json(v_cp),
    'answers', v_current_answers
  );
end $$;

revoke all on function public.claim_listening_ownership(uuid, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_listening_ownership(uuid, uuid, text, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- lock_listening_attempt: atomic final snapshot + immutable lock transition
-- ---------------------------------------------------------------------------

drop function if exists public.lock_listening_attempt(uuid, uuid, text, boolean, uuid, integer, integer, jsonb, timestamptz);

create function public.lock_listening_attempt(
  p_attempt_id uuid,
  p_user_id uuid,
  p_owner_id text,
  p_claim_ownership boolean,
  p_media_asset_id uuid,
  p_offset_ms integer,
  p_answer_revision integer,
  p_answers jsonb default '[]'::jsonb,
  p_now timestamptz default null,
  p_expected_checkpoint_revision integer default null
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_attempt public.attempts%rowtype;
  v_cp public.listening_attempt_checkpoints%rowtype;
  v_course_id uuid;
  v_revision integer;
  v_published boolean;
  v_media_ids text[];
  v_asset_duration integer;
  v_total_duration_ms bigint := 0;
  v_min_final_offset integer := 1;
  v_max_offset integer;
  v_min_elapsed_ms bigint := 0;
  v_elapsed_ms bigint := 0;
  v_total_incoming integer := 0;
  v_distinct_incoming integer := 0;
  v_entry jsonb;
  v_item_id uuid;
  v_current_answers jsonb;
begin
  if p_owner_id is null or pg_catalog.btrim(p_owner_id) = '' then
    raise exception 'owner id required';
  end if;
  select * into v_attempt
  from public.attempts a
  where a.id = p_attempt_id
  for update;

  if not found then
    return jsonb_build_object('status', 'attempt_unavailable', 'attemptId', p_attempt_id);
  end if;
  if v_attempt.user_id <> p_user_id or not coalesce((v_attempt.metadata->>'digitalListening')::boolean, false) then
    raise exception 'attempt unavailable';
  end if;

  select * into v_cp
  from public.listening_attempt_checkpoints c
  where c.attempt_id = p_attempt_id
  for update;

  if not found then
    raise exception 'checkpoint unavailable';
  end if;

  select e.course_id, e.content_revision, e.is_published
  into v_course_id, v_revision, v_published
  from public.exercises e
  where e.id = v_attempt.exercise_id
  for share;

  if not coalesce(v_published, false) or v_course_id is null then
    raise exception 'exercise unavailable';
  end if;

  if not exists (
    select 1 from public.enrollments en
    where en.user_id = p_user_id and en.course_id = v_course_id and en.status = 'active'
  ) then
    raise exception 'course enrollment required';
  end if;

  if v_attempt.assignment_id is not null and not exists (
    select 1 from public.classroom_assignments a
    join public.classroom_groups g on g.id = a.group_id
    join public.classroom_members m on m.group_id = a.group_id
    where a.id = v_attempt.assignment_id
      and a.exercise_id = v_attempt.exercise_id
      and g.course_id = v_course_id
      and m.student_id = p_user_id
  ) then
    raise exception 'assignment unavailable';
  end if;

  if v_attempt.submitted_at is not null then
    return jsonb_build_object('status', 'already_finalized', 'attemptId', v_attempt.id);
  end if;

  if v_attempt.exercise_version is not null
     and v_revision is not null
     and v_attempt.exercise_version <> v_revision then
    return jsonb_build_object('status', 'superseded', 'attemptId', v_attempt.id);
  end if;

  -- Idempotent lock: never overwrite already-locked responses.
  if v_cp.phase = 'locked' then
    select coalesce(
      jsonb_agg(
        jsonb_build_object('exerciseItemId', aa.exercise_item_id, 'response', aa.response)
        order by aa.answered_at, aa.id
      ),
      '[]'::jsonb
    )
    into v_current_answers
    from public.attempt_answers aa
    where aa.attempt_id = v_attempt.id;

    return jsonb_build_object(
      'status', 'already_locked',
      'checkpoint', public.listening_checkpoint_to_json(v_cp),
      'answers', v_current_answers
    );
  end if;

  if v_cp.active_owner_id is not null and v_cp.active_owner_id <> p_owner_id then
    if not coalesce(p_claim_ownership, false)
       or p_expected_checkpoint_revision is null
       or p_expected_checkpoint_revision <> v_cp.checkpoint_revision then
      select coalesce(
        jsonb_agg(
          jsonb_build_object('exerciseItemId', aa.exercise_item_id, 'response', aa.response)
          order by aa.answered_at, aa.id
        ),
        '[]'::jsonb
      )
      into v_current_answers
      from public.attempt_answers aa
      where aa.attempt_id = v_attempt.id;

      return jsonb_build_object(
        'status', 'stale_owner',
        'checkpoint', public.listening_checkpoint_to_json(v_cp),
        'answers', v_current_answers
      );
    end if;
  end if;

  if p_answer_revision is null or p_answer_revision < v_cp.last_answer_revision then
    select coalesce(
      jsonb_agg(
        jsonb_build_object('exerciseItemId', aa.exercise_item_id, 'response', aa.response)
        order by aa.answered_at, aa.id
      ),
      '[]'::jsonb
    )
    into v_current_answers
    from public.attempt_answers aa
    where aa.attempt_id = v_attempt.id;

    return jsonb_build_object(
      'status', 'stale_revision',
      'checkpoint', public.listening_checkpoint_to_json(v_cp),
      'answers', v_current_answers
    );
  end if;

  -- Plausible progress checks (client playback reports are client evidence).
  if v_cp.phase = 'waiting_play'
     or v_cp.playback_started_at is null
     or v_now < v_cp.playback_started_at then
    raise exception 'listening playback not started';
  end if;

  v_media_ids := pg_catalog.string_to_array(v_cp.media_sequence, ',');
  if coalesce(pg_catalog.array_length(v_media_ids, 1), 0) <> 4
     or v_media_ids[4] <> p_media_asset_id::text then
    raise exception 'invalid final listening media asset';
  end if;

  select ma.duration_ms into v_asset_duration
  from public.media_assets ma
  where ma.id = p_media_asset_id;

  select coalesce(sum(ma.duration_ms), 0)::bigint into v_total_duration_ms
  from public.media_assets ma
  where ma.id = any(v_media_ids::uuid[]);

  v_max_offset := case
    when v_asset_duration is not null and v_asset_duration > 0 then v_asset_duration + 5000
    else 3600000
  end;
  v_min_final_offset := case
    when v_asset_duration is not null and v_asset_duration > 0
      then greatest(1, v_asset_duration - least(10000, round(v_asset_duration * 0.10)::integer))
    else 1
  end;
  if p_offset_ms < v_min_final_offset
     or p_offset_ms > v_max_offset
     or (v_cp.track_index = 3 and p_offset_ms < v_cp.offset_ms) then
    raise exception 'invalid final listening offset';
  end if;

  if v_total_duration_ms > 0 then
    v_elapsed_ms := floor(extract(epoch from (v_now - v_cp.playback_started_at)) * 1000)::bigint;
    v_min_elapsed_ms := greatest(0, v_total_duration_ms - least(30000, round(v_total_duration_ms * 0.10)::bigint));
    if v_elapsed_ms < v_min_elapsed_ms then
      raise exception 'implausible listening playback progress';
    end if;
  end if;

  select count(*)::integer, count(distinct (value->>'exerciseItemId')::uuid)::integer
  into v_total_incoming, v_distinct_incoming
  from pg_catalog.jsonb_array_elements(coalesce(p_answers, '[]'::jsonb));

  if v_total_incoming <> v_distinct_incoming then
    raise exception 'duplicate exercise item in lock payload';
  end if;

  -- Commit final answer snapshot (including cleared empty {} entries) atomically.
  for v_entry in select value from pg_catalog.jsonb_array_elements(coalesce(p_answers, '[]'::jsonb))
  loop
    v_item_id := (v_entry->>'exerciseItemId')::uuid;
    if not exists (
      select 1 from public.exercise_items i
      where i.id = v_item_id
        and i.exercise_id = v_attempt.exercise_id
        and i.item_kind in ('question', 'self_check')
    ) then
      raise exception 'invalid exercise item';
    end if;

    insert into public.attempt_answers (attempt_id, exercise_item_id, response, answered_at, score, is_correct, feedback)
    values (v_attempt.id, v_item_id, coalesce(v_entry->'response', '{}'::jsonb), v_now, null, null, null)
    on conflict (attempt_id, exercise_item_id) do update
    set response = excluded.response, answered_at = excluded.answered_at
    where public.attempt_answers.score is null
      and public.attempt_answers.is_correct is null
      and public.attempt_answers.feedback is null;
  end loop;

  update public.listening_attempt_checkpoints
  set
    checkpoint_revision = v_cp.checkpoint_revision + 1,
    phase = 'locked',
    track_index = 3,
    media_asset_id = p_media_asset_id,
    offset_ms = p_offset_ms,
    active_owner_id = p_owner_id,
    last_answer_revision = greatest(v_cp.last_answer_revision, coalesce(p_answer_revision, 0)),
    locked_at = v_now,
    updated_at = v_now
  where attempt_id = v_attempt.id
  returning * into v_cp;

  select coalesce(
    jsonb_agg(
      jsonb_build_object('exerciseItemId', aa.exercise_item_id, 'response', aa.response)
      order by aa.answered_at, aa.id
    ),
    '[]'::jsonb
  )
  into v_current_answers
  from public.attempt_answers aa
  where aa.attempt_id = v_attempt.id;

  return jsonb_build_object(
    'status', 'locked',
    'checkpoint', public.listening_checkpoint_to_json(v_cp),
    'answers', v_current_answers
  );
end $$;

revoke all on function public.lock_listening_attempt(uuid, uuid, text, boolean, uuid, integer, integer, jsonb, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.lock_listening_attempt(uuid, uuid, text, boolean, uuid, integer, integer, jsonb, timestamptz, integer) to service_role;

-- ---------------------------------------------------------------------------
-- save_timed_attempt_answers: reject writes after digital Listening lock
-- and enforce ownership + revision checks for active digital Listening
-- ---------------------------------------------------------------------------

drop function if exists public.save_timed_attempt_answers(uuid, uuid, jsonb, timestamptz);

create function public.save_timed_attempt_answers(
  p_attempt_id uuid,
  p_user_id uuid,
  p_answers jsonb,
  p_now timestamptz default null,
  p_owner_id text default null,
  p_answer_revision integer default null
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_attempt public.attempts%rowtype;
  v_course_id uuid;
  v_exercise_type text;
  v_revision integer;
  v_entry jsonb;
  v_item_id uuid;
  v_saved integer := 0;
  v_total_incoming integer := 0;
  v_distinct_incoming integer := 0;
  v_conflict_exists boolean := false;
  v_current_answers jsonb;
  v_digital_reading boolean := false;
  v_digital_listening boolean := false;
  v_cp public.listening_attempt_checkpoints%rowtype;
begin
  select * into v_attempt from public.attempts a where a.id = p_attempt_id for update;
  if not found then
    return jsonb_build_object('status', 'attempt_unavailable', 'attemptId', p_attempt_id);
  end if;
  if v_attempt.user_id <> p_user_id or (v_attempt.metadata->>'runner') is distinct from 'timed_test' then
    raise exception 'attempt unavailable';
  end if;

  v_digital_reading := coalesce(v_attempt.metadata->>'digitalReading' = 'true', false);
  v_digital_listening := coalesce((v_attempt.metadata->>'digitalListening')::boolean, false);
  if v_digital_reading then
    -- Evaluate the cutoff after waiting for any preceding answer write.
    v_now := coalesce(p_now, pg_catalog.clock_timestamp());
  end if;

  select e.course_id, e.exercise_type, e.content_revision
  into v_course_id, v_exercise_type, v_revision
  from public.exercises e where e.id = v_attempt.exercise_id;

  if v_course_id is null or not exists (
    select 1 from public.enrollments en where en.user_id = p_user_id and en.course_id = v_course_id and en.status = 'active'
  ) then
    raise exception 'course enrollment required';
  end if;

  if v_attempt.submitted_at is not null then
    return jsonb_build_object('status', 'already_finalized', 'attemptId', v_attempt.id, 'submittedAt', v_attempt.submitted_at, 'finalizationReason', v_attempt.finalization_reason);
  end if;

  if v_attempt.exercise_version is not null
     and v_revision is not null
     and v_attempt.exercise_version <> v_revision then
    return jsonb_build_object('status', 'superseded', 'attemptId', v_attempt.id);
  end if;

  if v_digital_listening then
    select * into v_cp
    from public.listening_attempt_checkpoints c
    where c.attempt_id = v_attempt.id
    for update;

    if not found then
      raise exception 'checkpoint unavailable';
    end if;

    if v_cp.phase = 'locked' then
      select coalesce(jsonb_agg(jsonb_build_object('exerciseItemId', aa.exercise_item_id, 'response', aa.response) order by aa.answered_at, aa.id), '[]'::jsonb)
      into v_current_answers from public.attempt_answers aa where aa.attempt_id = v_attempt.id;

      return jsonb_build_object(
        'status', 'locked',
        'attemptId', v_attempt.id,
        'lockedAt', v_cp.locked_at,
        'answers', v_current_answers
      );
    end if;

    if p_owner_id is null
       or pg_catalog.btrim(p_owner_id) = ''
       or p_answer_revision is null
       or p_answer_revision < 0 then
      raise exception 'digital listening answers require owner and revision';
    end if;

    if v_cp.active_owner_id is not null and v_cp.active_owner_id <> p_owner_id then
      select coalesce(jsonb_agg(jsonb_build_object('exerciseItemId', aa.exercise_item_id, 'response', aa.response) order by aa.answered_at, aa.id), '[]'::jsonb)
      into v_current_answers from public.attempt_answers aa where aa.attempt_id = v_attempt.id;

      return jsonb_build_object(
        'status', 'stale_owner',
        'attemptId', v_attempt.id,
        'checkpoint', public.listening_checkpoint_to_json(v_cp),
        'answers', v_current_answers
      );
    end if;

    if p_answer_revision < v_cp.last_answer_revision then
      select coalesce(jsonb_agg(jsonb_build_object('exerciseItemId', aa.exercise_item_id, 'response', aa.response) order by aa.answered_at, aa.id), '[]'::jsonb)
      into v_current_answers from public.attempt_answers aa where aa.attempt_id = v_attempt.id;

      return jsonb_build_object(
        'status', 'stale_revision',
        'attemptId', v_attempt.id,
        'checkpoint', public.listening_checkpoint_to_json(v_cp),
        'answers', v_current_answers
      );
    end if;
  elsif v_attempt.expires_at is not null and (
    v_now > v_attempt.expires_at or (v_digital_reading and v_now = v_attempt.expires_at)
  ) then
    if v_digital_reading then
      -- Return the accepted snapshot while holding the attempt lock.
      return public.load_active_timed_attempt(
        p_user_id, v_attempt.exercise_id, v_attempt.assignment_id, v_now
      ) || jsonb_build_object('status', 'expired');
    end if;
    return jsonb_build_object('status', 'expired', 'attemptId', v_attempt.id, 'expiresAt', v_attempt.expires_at);
  end if;

  select count(*)::integer, count(distinct (value->>'exerciseItemId')::uuid)::integer
  into v_total_incoming, v_distinct_incoming
  from pg_catalog.jsonb_array_elements(coalesce(p_answers, '[]'::jsonb));

  if v_total_incoming <> v_distinct_incoming then
    raise exception 'duplicate exercise item in save payload';
  end if;

  for v_entry in select value from pg_catalog.jsonb_array_elements(coalesce(p_answers, '[]'::jsonb))
  loop
    v_item_id := (v_entry->>'exerciseItemId')::uuid;
    if not exists (
      select 1 from public.exercise_items i
      where i.id = v_item_id and i.exercise_id = v_attempt.exercise_id and i.item_kind in ('question', 'self_check')
    ) then
      raise exception 'invalid exercise item';
    end if;
  end loop;

  if v_exercise_type = 'reading_test' then
    with incoming as (
      select (value->>'exerciseItemId')::uuid as item_id,
             nullif(pg_catalog.btrim(coalesce(value->'response'->>'optionId', '')), '') as option_id
      from pg_catalog.jsonb_array_elements(coalesce(p_answers, '[]'::jsonb))
    ),
    resulting as (
      select i.part_id,
             case when inc.item_id is not null then inc.option_id else nullif(pg_catalog.btrim(coalesce(aa.response->>'optionId', '')), '') end as resulting_option_id,
             (inc.item_id is not null and inc.option_id is not null and inc.option_id is distinct from nullif(pg_catalog.btrim(coalesce(aa.response->>'optionId', '')), '')) as is_newly_assigned
      from public.exercise_items i
      left join public.attempt_answers aa on aa.attempt_id = v_attempt.id and aa.exercise_item_id = i.id
      left join incoming inc on inc.item_id = i.id
      where i.exercise_id = v_attempt.exercise_id
        and i.part_id is not null
        and (i.content->>'kind') = 'matching'
        and public.is_unique_option_reading_part(v_attempt.exercise_id, i.part_id)
    )
    select exists (
      select 1 from resulting where resulting_option_id is not null
      group by part_id, resulting_option_id
      having count(*) > 1 and bool_or(is_newly_assigned)
    ) into v_conflict_exists;

    if v_conflict_exists then
      select coalesce(jsonb_agg(jsonb_build_object('exerciseItemId', aa.exercise_item_id, 'response', aa.response) order by aa.answered_at, aa.id), '[]'::jsonb)
      into v_current_answers from public.attempt_answers aa where aa.attempt_id = v_attempt.id;

      return jsonb_build_object('status', 'conflict', 'attemptId', v_attempt.id, 'error', 'Each option can only be used once in this part.', 'answers', v_current_answers);
    end if;
  end if;

  for v_entry in select value from pg_catalog.jsonb_array_elements(coalesce(p_answers, '[]'::jsonb))
  loop
    v_item_id := (v_entry->>'exerciseItemId')::uuid;
    insert into public.attempt_answers (attempt_id, exercise_item_id, response, answered_at, score, is_correct, feedback)
    values (v_attempt.id, v_item_id, coalesce(v_entry->'response', '{}'::jsonb), v_now, null, null, null)
    on conflict (attempt_id, exercise_item_id) do update
    set response = excluded.response, answered_at = excluded.answered_at
    where public.attempt_answers.score is null and public.attempt_answers.is_correct is null and public.attempt_answers.feedback is null;
    v_saved := v_saved + 1;
  end loop;

  if v_digital_listening then
    update public.listening_attempt_checkpoints
    set
      last_answer_revision = greatest(v_cp.last_answer_revision, p_answer_revision),
      updated_at = v_now
    where attempt_id = v_attempt.id;
  end if;

  return jsonb_build_object('status', 'saved', 'attemptId', v_attempt.id, 'savedCount', v_saved, 'savedAt', v_now);
end $$;

revoke all on function public.save_timed_attempt_answers(uuid, uuid, jsonb, timestamptz, text, integer) from public, anon, authenticated;
grant execute on function public.save_timed_attempt_answers(uuid, uuid, jsonb, timestamptz, text, integer) to service_role;

-- ---------------------------------------------------------------------------
-- commit_timed_attempt_finalization: require locked checkpoint for digital Listening
-- ---------------------------------------------------------------------------

create or replace function public.commit_timed_attempt_finalization(
  p_attempt_id uuid,
  p_user_id uuid,
  p_expected jsonb,
  p_answers jsonb,
  p_score numeric,
  p_max_score numeric,
  p_result jsonb,
  p_finalization_reason text,
  p_expected_latest_save timestamptz default null,
  p_now timestamptz default null
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_attempt public.attempts%rowtype;
  v_receipt public.exercise_submission_receipts%rowtype;
  v_published boolean;
  v_course_id uuid;
  v_revision integer;
  v_exercise_type text;
  v_current_snapshot jsonb;
  v_latest_save timestamptz;
  v_effective_reason text;
  v_final_result jsonb;
  v_conflict_exists boolean := false;
  v_digital_reading boolean := false;
  v_digital_listening boolean := false;
  v_cp public.listening_attempt_checkpoints%rowtype;
begin
  if p_finalization_reason not in ('manual', 'expired') then
    raise exception 'invalid finalization reason';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_attempt_id::text, 0));

  select * into v_attempt from public.attempts a where a.id = p_attempt_id for update;
  if not found then
    return jsonb_build_object('status', 'attempt_unavailable', 'attemptId', p_attempt_id);
  end if;
  if v_attempt.user_id <> p_user_id or (v_attempt.metadata->>'runner') is distinct from 'timed_test' then
    raise exception 'attempt unavailable';
  end if;

  v_digital_reading := coalesce(v_attempt.metadata->>'digitalReading' = 'true', false);
  v_digital_listening := coalesce((v_attempt.metadata->>'digitalListening')::boolean, false);
  if v_digital_reading then
    -- Evaluate the cutoff after waiting for any preceding answer write.
    v_now := coalesce(p_now, pg_catalog.clock_timestamp());
  end if;

  if v_attempt.submitted_at is not null then
    select * into v_receipt from public.exercise_submission_receipts r where r.submission_id = p_attempt_id;
    if found and v_attempt.review_unlocked then
      return v_receipt.result;
    end if;
    raise exception 'attempt already finalized';
  end if;

  if v_digital_reading and p_finalization_reason is distinct from 'manual' then
    raise exception 'explicit submission required';
  end if;

  if v_digital_listening then
    select * into v_cp
    from public.listening_attempt_checkpoints c
    where c.attempt_id = p_attempt_id
    for update;

    if not found or v_cp.phase <> 'locked' or v_cp.locked_at is null then
      raise exception 'listening attempt not locked';
    end if;
  end if;

  select e.is_published, e.course_id, e.content_revision, e.exercise_type
  into v_published, v_course_id, v_revision, v_exercise_type
  from public.exercises e where e.id = v_attempt.exercise_id for update;

  if not coalesce(v_published, false) or v_course_id is null then
    raise exception 'exercise unavailable';
  end if;

  if v_attempt.exercise_version is not null
     and v_revision is not null
     and v_attempt.exercise_version <> v_revision then
    return jsonb_build_object('status', 'superseded', 'attemptId', v_attempt.id);
  end if;

  if not exists (
    select 1 from public.enrollments en where en.user_id = p_user_id and en.course_id = v_course_id and en.status = 'active'
  ) then
    raise exception 'course enrollment required';
  end if;

  if v_attempt.assignment_id is not null and not exists (
    select 1 from public.classroom_assignments a
    join public.classroom_groups g on g.id = a.group_id
    join public.classroom_members m on m.group_id = a.group_id
    where a.id = v_attempt.assignment_id and a.exercise_id = v_attempt.exercise_id and g.course_id = v_course_id and m.student_id = p_user_id
  ) then
    raise exception 'assignment unavailable';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.item_kind, 'answer', k.answer, 'config', k.scoring_config) order by i.position, i.id), '[]'::jsonb)
  into v_current_snapshot
  from public.exercise_items i left join public.answer_keys k on k.exercise_item_id = i.id
  where i.exercise_id = v_attempt.exercise_id;

  if v_current_snapshot is distinct from p_expected then
    raise exception 'exercise changed';
  end if;

  select max(aa.answered_at) into v_latest_save from public.attempt_answers aa where aa.attempt_id = p_attempt_id;
  if v_latest_save is distinct from p_expected_latest_save then
    raise exception 'answers_changed_retry';
  end if;

  if v_exercise_type = 'reading_test' then
    with incoming as (
      select (a->>'exercise_item_id')::uuid as item_id,
             nullif(pg_catalog.btrim(coalesce(a->'response'->>'optionId', '')), '') as option_id
      from pg_catalog.jsonb_array_elements(coalesce(p_answers, '[]'::jsonb)) a
    ),
    resulting as (
      select i.part_id,
             case when inc.item_id is not null then inc.option_id else nullif(pg_catalog.btrim(coalesce(aa.response->>'optionId', '')), '') end as resulting_option_id,
             (inc.item_id is not null and inc.option_id is not null and inc.option_id is distinct from nullif(pg_catalog.btrim(coalesce(aa.response->>'optionId', '')), '')) as is_newly_assigned
      from public.exercise_items i
      left join public.attempt_answers aa on aa.attempt_id = v_attempt.id and aa.exercise_item_id = i.id
      left join incoming inc on inc.item_id = i.id
      where i.exercise_id = v_attempt.exercise_id
        and i.part_id is not null
        and (i.content->>'kind') = 'matching'
        and public.is_unique_option_reading_part(v_attempt.exercise_id, i.part_id)
    )
    select exists (
      select 1 from resulting where resulting_option_id is not null
      group by part_id, resulting_option_id
      having count(*) > 1 and bool_or(is_newly_assigned)
    ) into v_conflict_exists;

    if v_conflict_exists then
      raise exception 'duplicate option in unique reading bank';
    end if;
  end if;

  v_effective_reason := case
    when v_digital_listening then 'manual'
    when v_attempt.expires_at is not null and (
      v_now > v_attempt.expires_at or (v_digital_reading and v_now = v_attempt.expires_at)
    ) then 'expired'
    else p_finalization_reason
  end;

  v_final_result := jsonb_set(p_result, '{finalizationReason}', to_jsonb(v_effective_reason));

  insert into public.attempt_answers (attempt_id, exercise_item_id, response, answered_at, score, is_correct, feedback)
  select
    p_attempt_id,
    (a->>'exercise_item_id')::uuid,
    coalesce(a->'response', '{}'::jsonb),
    coalesce((a->>'answered_at')::timestamptz, v_attempt.started_at),
    case when a->'score' is null or jsonb_typeof(a->'score') = 'null' then null else (a->>'score')::numeric end,
    case when a->'is_correct' is null or jsonb_typeof(a->'is_correct') = 'null' then null else (a->>'is_correct')::boolean end,
    null
  from pg_catalog.jsonb_array_elements(p_answers) a
  on conflict (attempt_id, exercise_item_id) do update
  set score = excluded.score, is_correct = excluded.is_correct, feedback = null;

  insert into public.attempt_item_reviews (attempt_id, exercise_item_id, feedback)
  select p_attempt_id, (a->>'exercise_item_id')::uuid, coalesce(a->'feedback', '{}'::jsonb)
  from pg_catalog.jsonb_array_elements(p_answers) a
  on conflict (attempt_id, exercise_item_id) do update set feedback = excluded.feedback;

  update public.attempts
  set course_id = v_course_id, submitted_at = v_now, score = p_score, max_score = p_max_score,
      finalization_reason = v_effective_reason, is_completed = true, review_unlocked = true,
      completion_evidence = jsonb_build_object(
        'mode', case when v_digital_listening then 'digital_listening' else 'timed_test' end,
        'finalizationReason', v_effective_reason
      )
  where id = p_attempt_id;

  insert into public.exercise_completions (user_id, exercise_id, course_id, exercise_version, first_attempt_id, latest_attempt_id)
  values (p_user_id, v_attempt.exercise_id, v_course_id, coalesce(v_attempt.exercise_version, v_revision), p_attempt_id, p_attempt_id)
  on conflict (user_id, exercise_id, exercise_version) do update
  set latest_attempt_id = excluded.latest_attempt_id, course_id = excluded.course_id, updated_at = now();

  insert into public.exercise_submission_receipts (submission_id, user_id, exercise_id, assignment_id, request, result)
  values (p_attempt_id, p_user_id, v_attempt.exercise_id, v_attempt.assignment_id, jsonb_build_object('timedAttemptId', p_attempt_id), v_final_result);

  return v_final_result;
end $$;

revoke all on function public.commit_timed_attempt_finalization(uuid, uuid, jsonb, jsonb, numeric, numeric, jsonb, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.commit_timed_attempt_finalization(uuid, uuid, jsonb, jsonb, numeric, numeric, jsonb, text, timestamptz, timestamptz) to service_role;
