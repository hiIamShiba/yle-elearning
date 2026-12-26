-- Pin the Reading mode at creation. Missing markers on earlier attempts mean
-- automatic expiry. A digital deadline ends editing and leaves submission pending.
create or replace function public.load_active_timed_attempt(
  p_user_id uuid,
  p_exercise_id uuid,
  p_assignment_id uuid default null,
  p_now timestamptz default null
) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_attempt public.attempts%rowtype;
  v_revision integer;
  v_answers jsonb;
  v_duration integer;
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
    when (v_attempt.metadata->>'durationMinutes') ~ '^\d+$'
      then (v_attempt.metadata->>'durationMinutes')::integer
    else null
  end;

  return jsonb_build_object(
    'status',
      case
        when v_attempt.expires_at is not null and (
          v_now > v_attempt.expires_at or
          (v_now = v_attempt.expires_at and v_attempt.metadata->>'digitalReading' = 'true')
        )
          then 'expired_pending'
        else 'active'
      end,
    'attemptId', v_attempt.id,
    'digitalReading', coalesce(v_attempt.metadata->>'digitalReading' = 'true', false),
    'assignmentId', v_attempt.assignment_id,
    'startedAt', v_attempt.started_at,
    'expiresAt', v_attempt.expires_at,
    'durationMinutes', v_duration,
    'answers', v_answers
  );
end $$;

revoke all on function public.load_active_timed_attempt(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.load_active_timed_attempt(uuid, uuid, uuid, timestamptz) to service_role;

-- Keep the trailing argument optional while the previous runner is deployed.
drop function public.start_timed_attempt(uuid, uuid, uuid, integer, timestamptz, integer);

create function public.start_timed_attempt(
  p_user_id uuid,
  p_exercise_id uuid,
  p_assignment_id uuid,
  p_duration_minutes integer,
  p_now timestamptz default null,
  p_expected_revision integer default null,
  p_digital_reading boolean default false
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

  if p_digital_reading and v_exercise_type <> 'reading_test' then
    raise exception 'invalid digital Reading exercise';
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

  -- Mirror resolveMaxDurationMinutes, including the default for non-integers.
  if jsonb_typeof(v_configured_max) = 'number' then
    if trunc(v_configured_max::numeric) = v_configured_max::numeric then
      v_max_minutes := greatest(1, least(180, v_configured_max::numeric));
    end if;
  end if;
  if p_duration_minutes is not null and p_duration_minutes not between 1 and v_max_minutes then
    raise exception 'invalid test duration';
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

  v_expires_at := case
    when p_duration_minutes is null then null
    else v_now + pg_catalog.make_interval(mins => p_duration_minutes)
  end;

  v_metadata := jsonb_build_object(
    'runner', 'timed_test',
    'digitalReading', coalesce(p_digital_reading, false),
    'timed', p_duration_minutes is not null,
    'durationMinutes', p_duration_minutes
  );

  insert into public.attempts (
    user_id, exercise_id, course_id, assignment_id,
    started_at, expires_at, exercise_version, is_completed, review_unlocked, metadata
  )
  values (
    p_user_id, p_exercise_id, v_course_id, p_assignment_id,
    v_now, v_expires_at, v_revision, false, false, v_metadata
  )
  returning * into v_attempt;

  return jsonb_build_object(
    'status', 'started',
    'digitalReading', coalesce(p_digital_reading, false),
    'attemptId', v_attempt.id,
    'assignmentId', v_attempt.assignment_id,
    'startedAt', v_attempt.started_at,
    'expiresAt', v_attempt.expires_at,
    'durationMinutes', p_duration_minutes,
    'answers', '[]'::jsonb
  );
end $$;

revoke all on function public.start_timed_attempt(uuid, uuid, uuid, integer, timestamptz, integer, boolean) from public, anon, authenticated;
grant execute on function public.start_timed_attempt(uuid, uuid, uuid, integer, timestamptz, integer, boolean) to service_role;

create or replace function public.save_timed_attempt_answers(
  p_attempt_id uuid,
  p_user_id uuid,
  p_answers jsonb,
  p_now timestamptz default null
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
begin
  select * into v_attempt from public.attempts a where a.id = p_attempt_id for update;
  if not found then
    return jsonb_build_object('status', 'attempt_unavailable', 'attemptId', p_attempt_id);
  end if;
  if v_attempt.user_id <> p_user_id or (v_attempt.metadata->>'runner') is distinct from 'timed_test' then
    raise exception 'attempt unavailable';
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

  if v_attempt.expires_at is not null and v_now > v_attempt.expires_at then
    if v_attempt.metadata->>'digitalReading' = 'true' then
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

  return jsonb_build_object('status', 'saved', 'attemptId', v_attempt.id, 'savedCount', v_saved, 'savedAt', v_now);
end $$;

revoke all on function public.save_timed_attempt_answers(uuid, uuid, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.save_timed_attempt_answers(uuid, uuid, jsonb, timestamptz) to service_role;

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

  if v_attempt.submitted_at is not null then
    select * into v_receipt from public.exercise_submission_receipts r where r.submission_id = p_attempt_id;
    if found and v_attempt.review_unlocked then
      return v_receipt.result;
    end if;
    raise exception 'attempt already finalized';
  end if;

  if v_attempt.metadata->>'digitalReading' = 'true' and p_finalization_reason is distinct from 'manual' then
    raise exception 'explicit submission required';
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
    when v_attempt.expires_at is not null and v_now > v_attempt.expires_at then 'expired'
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
      completion_evidence = jsonb_build_object('mode', 'timed_test', 'finalizationReason', v_effective_reason)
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
