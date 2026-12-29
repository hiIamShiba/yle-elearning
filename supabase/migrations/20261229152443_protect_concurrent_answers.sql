create or replace function public.save_timed_attempt_answers(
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
    -- The attempt row is locked above. Compare only edited questions so independent
    -- tabs can save unrelated changes. Accept retries of an already applied write.
    if exists (
      select 1 from pg_catalog.jsonb_array_elements(p_answers) as incoming(entry)
      left join public.attempt_answers aa on aa.attempt_id = v_attempt.id
        and aa.exercise_item_id = (entry->>'exerciseItemId')::uuid
      where entry ? 'expected'
        and coalesce(aa.response, '{}'::jsonb) is distinct from (entry->'expected')
        and coalesce(aa.response, '{}'::jsonb) is distinct from (entry->'response')
    ) then
      select coalesce(jsonb_agg(jsonb_build_object('exerciseItemId', aa.exercise_item_id, 'response', aa.response)), '[]'::jsonb)
      into v_current_answers from public.attempt_answers aa where aa.attempt_id = v_attempt.id;
      return jsonb_build_object('status', 'conflict', 'attemptId', v_attempt.id,
        'error', 'Another tab changed these answers. Review the saved answers before trying again.',
        'answers', v_current_answers);
    end if;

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

create or replace function public.lock_listening_attempt(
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
       or p_expected_checkpoint_revision <> v_cp.checkpoint_revision
       -- A takeover may add unsaved responses but cannot replace the current owner's edits.
       or exists (
         select 1 from pg_catalog.jsonb_array_elements(p_answers) as incoming(entry)
         join public.attempt_answers aa on aa.attempt_id = v_attempt.id
           and aa.exercise_item_id = (entry->>'exerciseItemId')::uuid
         where aa.response is distinct from (entry->'response')
       ) then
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
