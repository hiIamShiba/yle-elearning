-- Harden timed_test RLS on attempts INSERT and prevent revision-mismatch deadlocks
-- when an exercise is republished while an unsubmitted timed_test attempt is open.

alter policy attempts_insert_own on public.attempts
  with check (
    user_id = (select auth.uid())
    and coalesce(metadata->>'runner', '') <> 'timed_test'
    and exists (
      select 1 from public.exercises e
      where e.id = attempts.exercise_id
        and e.is_published
        and app_auth.is_enrolled_in_course(e.course_id)
    )
  );

-- ---------------------------------------------------------------------------
-- load_active_timed_attempt: report superseded when exercise_version != content_revision
-- ---------------------------------------------------------------------------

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
        when v_attempt.expires_at is not null and v_now > v_attempt.expires_at
          then 'expired_pending'
        else 'active'
      end,
    'attemptId', v_attempt.id,
    'assignmentId', v_attempt.assignment_id,
    'startedAt', v_attempt.started_at,
    'expiresAt', v_attempt.expires_at,
    'durationMinutes', v_duration,
    'answers', v_answers
  );
end $$;

revoke all on function public.load_active_timed_attempt(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.load_active_timed_attempt(uuid, uuid, uuid, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- start_timed_attempt: clear obsolete unsubmitted timed attempt on revision bump
-- ---------------------------------------------------------------------------

create or replace function public.start_timed_attempt(
  p_user_id uuid,
  p_exercise_id uuid,
  p_assignment_id uuid,
  p_duration_minutes integer,
  p_now timestamptz default null
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_exercise_type text;
  v_published boolean;
  v_course_id uuid;
  v_revision integer;
  v_attempt public.attempts%rowtype;
  v_expires_at timestamptz;
  v_metadata jsonb;
  v_answers jsonb;
  v_duration integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text || ':' || p_exercise_id::text || ':' || coalesce(p_assignment_id::text, 'none'), 0)
  );

  select e.exercise_type, e.is_published, e.course_id, e.content_revision
  into v_exercise_type, v_published, v_course_id, v_revision
  from public.exercises e
  where e.id = p_exercise_id;

  if not coalesce(v_published, false) or v_course_id is null or v_exercise_type not in ('reading_test', 'listening_test') then
    raise exception 'exercise unavailable';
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

  select * into v_attempt
  from public.attempts a
  where a.user_id = p_user_id
    and a.exercise_id = p_exercise_id
    and a.assignment_id is not distinct from p_assignment_id
    and a.submitted_at is null
    and (a.metadata->>'runner') = 'timed_test'
  for update;

  if found then
    if v_attempt.exercise_version is not null
       and v_revision is not null
       and v_attempt.exercise_version <> v_revision then
      delete from public.attempts where id = v_attempt.id;
    else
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
            when v_attempt.expires_at is not null and v_now > v_attempt.expires_at
              then 'expired_pending'
            else 'resumed'
          end,
        'attemptId', v_attempt.id,
        'assignmentId', v_attempt.assignment_id,
        'startedAt', v_attempt.started_at,
        'expiresAt', v_attempt.expires_at,
        'durationMinutes', v_duration,
        'answers', v_answers
      );
    end if;
  end if;

  if p_duration_minutes is not null and (p_duration_minutes < 1 or p_duration_minutes > 180) then
    raise exception 'invalid test duration';
  end if;

  v_expires_at := case
    when p_duration_minutes is null then null
    else v_now + pg_catalog.make_interval(mins => p_duration_minutes)
  end;

  v_metadata := jsonb_build_object(
    'runner', 'timed_test',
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
    'attemptId', v_attempt.id,
    'assignmentId', v_attempt.assignment_id,
    'startedAt', v_attempt.started_at,
    'expiresAt', v_attempt.expires_at,
    'durationMinutes', p_duration_minutes,
    'answers', '[]'::jsonb
  );
end $$;

revoke all on function public.start_timed_attempt(uuid, uuid, uuid, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.start_timed_attempt(uuid, uuid, uuid, integer, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- save_timed_attempt_answers: return superseded when content_revision changed
-- ---------------------------------------------------------------------------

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
  if not found or v_attempt.user_id <> p_user_id or (v_attempt.metadata->>'runner') is distinct from 'timed_test' then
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
