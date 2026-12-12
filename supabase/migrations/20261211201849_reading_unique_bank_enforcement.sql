-- Enforce per-part option uniqueness for reading_test matching items (Parts 2 and 4)
-- across partial and concurrent saves while allowing swaps, clearing, and legacy duplicate cleanup.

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
  v_entry jsonb;
  v_item_id uuid;
  v_saved integer := 0;
  v_total_incoming integer := 0;
  v_distinct_incoming integer := 0;
  v_conflict_exists boolean := false;
  v_current_answers jsonb;
begin
  select * into v_attempt
  from public.attempts a
  where a.id = p_attempt_id
  for update;

  if not found or v_attempt.user_id <> p_user_id or (v_attempt.metadata->>'runner') is distinct from 'timed_test' then
    raise exception 'attempt unavailable';
  end if;

  select e.course_id, e.exercise_type
  into v_course_id, v_exercise_type
  from public.exercises e
  where e.id = v_attempt.exercise_id;

  if v_course_id is null or not exists (
    select 1 from public.enrollments en
    where en.user_id = p_user_id and en.course_id = v_course_id and en.status = 'active'
  ) then
    raise exception 'course enrollment required';
  end if;

  if v_attempt.submitted_at is not null then
    return jsonb_build_object(
      'status', 'already_finalized',
      'attemptId', v_attempt.id,
      'submittedAt', v_attempt.submitted_at,
      'finalizationReason', v_attempt.finalization_reason
    );
  end if;

  if v_attempt.expires_at is not null and v_now > v_attempt.expires_at then
    return jsonb_build_object(
      'status', 'expired',
      'attemptId', v_attempt.id,
      'expiresAt', v_attempt.expires_at
    );
  end if;

  select
    count(*)::integer,
    count(distinct (value->>'exerciseItemId')::uuid)::integer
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
      where i.id = v_item_id
        and i.exercise_id = v_attempt.exercise_id
        and i.item_kind in ('question', 'self_check')
    ) then
      raise exception 'invalid exercise item';
    end if;
  end loop;

  if v_exercise_type = 'reading_test' then
    with incoming as (
      select
        (value->>'exerciseItemId')::uuid as item_id,
        nullif(pg_catalog.btrim(coalesce(value->'response'->>'optionId', '')), '') as option_id
      from pg_catalog.jsonb_array_elements(coalesce(p_answers, '[]'::jsonb))
    ),
    resulting as (
      select
        i.part_id,
        case
          when inc.item_id is not null then inc.option_id
          else nullif(pg_catalog.btrim(coalesce(aa.response->>'optionId', '')), '')
        end as resulting_option_id,
        (
          inc.item_id is not null
          and inc.option_id is not null
          and inc.option_id is distinct from nullif(pg_catalog.btrim(coalesce(aa.response->>'optionId', '')), '')
        ) as is_newly_assigned
      from public.exercise_items i
      left join public.attempt_answers aa
        on aa.attempt_id = v_attempt.id
        and aa.exercise_item_id = i.id
      left join incoming inc
        on inc.item_id = i.id
      where i.exercise_id = v_attempt.exercise_id
        and i.part_id is not null
        and (i.content->>'kind') = 'matching'
    )
    select exists (
      select 1
      from resulting
      where resulting_option_id is not null
      group by part_id, resulting_option_id
      having count(*) > 1 and bool_or(is_newly_assigned)
    )
    into v_conflict_exists;

    if v_conflict_exists then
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
      into v_current_answers
      from public.attempt_answers aa
      where aa.attempt_id = v_attempt.id;

      return jsonb_build_object(
        'status', 'conflict',
        'attemptId', v_attempt.id,
        'error', 'Each option can only be used once in this part.',
        'answers', v_current_answers
      );
    end if;
  end if;

  for v_entry in select value from pg_catalog.jsonb_array_elements(coalesce(p_answers, '[]'::jsonb))
  loop
    v_item_id := (v_entry->>'exerciseItemId')::uuid;

    insert into public.attempt_answers (
      attempt_id, exercise_item_id, response, answered_at, score, is_correct, feedback
    )
    values (
      v_attempt.id,
      v_item_id,
      coalesce(v_entry->'response', '{}'::jsonb),
      v_now,
      null,
      null,
      null
    )
    on conflict (attempt_id, exercise_item_id) do update
    set
      response = excluded.response,
      answered_at = excluded.answered_at
    where public.attempt_answers.score is null
      and public.attempt_answers.is_correct is null
      and public.attempt_answers.feedback is null;

    v_saved := v_saved + 1;
  end loop;

  return jsonb_build_object(
    'status', 'saved',
    'attemptId', v_attempt.id,
    'savedCount', v_saved,
    'savedAt', v_now
  );
end $$;

revoke all on function public.save_timed_attempt_answers(uuid, uuid, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.save_timed_attempt_answers(uuid, uuid, jsonb, timestamptz) to service_role;
