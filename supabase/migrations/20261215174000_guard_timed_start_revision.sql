-- Keep the trailing argument optional while the previous runner is deployed.
drop function public.start_timed_attempt(uuid, uuid, uuid, integer, timestamptz);

create function public.start_timed_attempt(
  p_user_id uuid,
  p_exercise_id uuid,
  p_assignment_id uuid,
  p_duration_minutes integer,
  p_now timestamptz default null,
  p_expected_revision integer default null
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
  v_answers jsonb;
  v_duration integer;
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

revoke all on function public.start_timed_attempt(uuid, uuid, uuid, integer, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.start_timed_attempt(uuid, uuid, uuid, integer, timestamptz, integer) to service_role;
