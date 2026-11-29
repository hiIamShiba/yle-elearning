-- Post-PR #5 review follow-up hardening:
-- 1. Narrow `exercise_reports` UPDATE column grants to `(status, resolution_note)`.
-- 2. Re-run idempotent legacy completion backfill recognizing `optionId` as well as `selectedOptionId`/`text`.
-- 3. Add atomic `commit_vocab_game_submission` RPC for scored vocabulary R6 finalization.

-- ---------------------------------------------------------------------------
-- 1. Narrow `exercise_reports` UPDATE column grants
-- ---------------------------------------------------------------------------
-- `guard_exercise_report_workflow()` sets `acknowledged_at` and `resolved_at`
-- automatically on status transitions, so `authenticated` does not need write
-- grants on those timestamp columns.

revoke update on table public.exercise_reports from authenticated;
grant update (status, resolution_note) on table public.exercise_reports to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Idempotent legacy MCQ `optionId` completion backfill
-- ---------------------------------------------------------------------------

do $$
declare
  rec record;
  v_required integer;
  v_answered integer;
  v_version integer;
begin
  for rec in
    select a.id, a.user_id, a.exercise_id, a.course_id, a.submitted_at,
           coalesce(a.exercise_version, e.content_revision, 1) as resolved_version,
           e.exercise_type
    from public.attempts a
    join public.exercises e on e.id = a.exercise_id
    where a.submitted_at is not null
      and a.is_completed = false
    order by a.submitted_at asc, a.id asc
  loop
    v_version := greatest(1, rec.resolved_version);

    if rec.exercise_type = 'dictation' then
      select count(*)::integer into v_required
      from public.exercise_items i
      where i.exercise_id = rec.exercise_id;

      select count(distinct aa.exercise_item_id)::integer into v_answered
      from public.attempt_answers aa
      join public.exercise_items i on i.id = aa.exercise_item_id
      where aa.attempt_id = rec.id
        and i.exercise_id = rec.exercise_id
        and coalesce(pg_catalog.btrim(coalesce(aa.response->>'text', '')), '') <> '';
    else
      select count(*)::integer into v_required
      from public.exercise_items i
      where i.exercise_id = rec.exercise_id
        and i.item_kind in ('question', 'self_check');

      select count(distinct aa.exercise_item_id)::integer into v_answered
      from public.attempt_answers aa
      join public.exercise_items i on i.id = aa.exercise_item_id
      where aa.attempt_id = rec.id
        and i.exercise_id = rec.exercise_id
        and i.item_kind in ('question', 'self_check')
        and coalesce(
          nullif(pg_catalog.btrim(coalesce(aa.response->>'optionId', '')), ''),
          nullif(pg_catalog.btrim(coalesce(aa.response->>'selectedOptionId', '')), ''),
          nullif(pg_catalog.btrim(coalesce(aa.response->>'text', '')), ''),
          ''
        ) <> '';
    end if;

    if v_required > 0 and v_answered >= v_required then
      update public.attempts
      set is_completed = true,
          review_unlocked = true,
          exercise_version = v_version
      where id = rec.id;

      insert into public.attempt_item_reviews (attempt_id, exercise_item_id, feedback)
      select aa.attempt_id, aa.exercise_item_id, aa.feedback
      from public.attempt_answers aa
      where aa.attempt_id = rec.id
        and aa.feedback is not null
      on conflict (attempt_id, exercise_item_id) do nothing;

      insert into public.exercise_completions (
        user_id, exercise_id, course_id, exercise_version,
        first_attempt_id, latest_attempt_id, completed_at
      ) values (
        rec.user_id, rec.exercise_id, rec.course_id, v_version,
        rec.id, rec.id, rec.submitted_at
      )
      on conflict (user_id, exercise_id, exercise_version) do update
      set latest_attempt_id = excluded.latest_attempt_id,
          course_id = excluded.course_id,
          updated_at = now();
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Atomic scored vocabulary finalization RPC (R6)
-- ---------------------------------------------------------------------------

create or replace function public.commit_vocab_game_submission(
  p_attempt_id uuid,
  p_user_id uuid,
  p_request jsonb,
  p_result jsonb,
  p_answers jsonb,
  p_score numeric,
  p_max_score numeric,
  p_now timestamptz default null
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_attempt public.attempts%rowtype;
  v_receipt public.exercise_submission_receipts%rowtype;
  v_session public.vocab_game_sessions%rowtype;
  v_published boolean;
  v_course_id uuid;
  v_revision integer;
  v_type text;
  v_required_count integer;
  v_matched_count integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_attempt_id::text, 0));

  select * into v_attempt
  from public.attempts a
  where a.id = p_attempt_id
  for update;

  if not found or v_attempt.user_id <> p_user_id or (v_attempt.metadata->>'runner') is distinct from 'vocab_game' then
    raise exception 'attempt unavailable';
  end if;

  if v_attempt.submitted_at is not null then
    select * into v_receipt
    from public.exercise_submission_receipts r
    where r.submission_id = p_attempt_id;
    if found and v_attempt.review_unlocked then
      return v_receipt.result;
    end if;
    raise exception 'attempt already finalized';
  end if;

  select * into v_session
  from public.vocab_game_sessions s
  where s.attempt_id = p_attempt_id
    and s.user_id = p_user_id
    and s.exercise_id = v_attempt.exercise_id;

  if not found then
    raise exception 'vocab session unavailable';
  end if;

  select e.is_published, e.course_id, e.content_revision, e.exercise_type
  into v_published, v_course_id, v_revision, v_type
  from public.exercises e
  where e.id = v_attempt.exercise_id
  for update;

  if not coalesce(v_published, false) or v_course_id is null or v_type <> 'vocab_deck' then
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

  v_required_count := coalesce(pg_catalog.array_length(v_session.prompt_item_ids, 1), 0);

  select count(distinct entries.item_id)::integer
  into v_matched_count
  from (
    select (a->>'exercise_item_id')::uuid as item_id
    from pg_catalog.jsonb_array_elements(coalesce(p_answers, '[]'::jsonb)) a
  ) entries
  where entries.item_id = any(v_session.prompt_item_ids);

  if v_required_count = 0
     or pg_catalog.jsonb_array_length(coalesce(p_answers, '[]'::jsonb)) <> v_required_count
     or v_matched_count <> v_required_count then
    raise exception 'complete every prompt in this round before submitting';
  end if;

  insert into public.attempt_answers (
    attempt_id, exercise_item_id, response, answered_at, score, is_correct, feedback
  )
  select
    p_attempt_id,
    (a->>'exercise_item_id')::uuid,
    coalesce(a->'response', '{}'::jsonb),
    v_now,
    case when a->'score' is null or jsonb_typeof(a->'score') = 'null' then null else (a->>'score')::numeric end,
    case when a->'is_correct' is null or jsonb_typeof(a->'is_correct') = 'null' then null else (a->>'is_correct')::boolean end,
    null
  from pg_catalog.jsonb_array_elements(p_answers) a
  on conflict (attempt_id, exercise_item_id) do update
  set
    response = excluded.response,
    answered_at = excluded.answered_at,
    score = excluded.score,
    is_correct = excluded.is_correct,
    feedback = null;

  insert into public.attempt_item_reviews (attempt_id, exercise_item_id, feedback)
  select
    p_attempt_id,
    (a->>'exercise_item_id')::uuid,
    coalesce(a->'feedback', '{}'::jsonb)
  from pg_catalog.jsonb_array_elements(p_answers) a
  on conflict (attempt_id, exercise_item_id) do update
  set feedback = excluded.feedback;

  update public.attempts
  set
    course_id = v_course_id,
    submitted_at = v_now,
    score = p_score,
    max_score = p_max_score,
    finalization_reason = 'manual',
    is_completed = true,
    review_unlocked = true,
    completion_evidence = jsonb_build_object(
      'mode', 'vocab_game',
      'gameMode', v_session.game_mode,
      'roundCount', v_required_count
    )
  where id = p_attempt_id;

  insert into public.exercise_completions (
    user_id, exercise_id, course_id, exercise_version,
    first_attempt_id, latest_attempt_id, completed_at
  )
  values (
    p_user_id, v_attempt.exercise_id, v_course_id, coalesce(v_attempt.exercise_version, v_revision, 1),
    p_attempt_id, p_attempt_id, v_now
  )
  on conflict (user_id, exercise_id, exercise_version) do update
  set latest_attempt_id = excluded.latest_attempt_id,
      course_id = excluded.course_id,
      updated_at = now();

  insert into public.exercise_submission_receipts (
    submission_id, user_id, exercise_id, assignment_id, request, result
  )
  values (
    p_attempt_id,
    p_user_id,
    v_attempt.exercise_id,
    v_attempt.assignment_id,
    p_request,
    p_result
  );

  return p_result;
end $$;

revoke all on function public.commit_vocab_game_submission(uuid, uuid, jsonb, jsonb, jsonb, numeric, numeric, timestamptz) from public, anon, authenticated;
grant execute on function public.commit_vocab_game_submission(uuid, uuid, jsonb, jsonb, jsonb, numeric, numeric, timestamptz) to service_role;
