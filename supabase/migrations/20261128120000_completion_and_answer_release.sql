-- Wave 2 Group D — First completion & answer release RPCs (R6)
--
-- Enforces server-verified enrollment, assignment course alignment, version
-- tracking, meaningful response requirements, multipart section saving,
-- and atomic unlock of `attempt_item_reviews` + `exercise_completions`.

-- Scope active timed/structured attempts per (user_id, exercise_id, assignment_id)
-- so independent and assigned attempts never collide or resume each other.
drop index if exists public.attempts_active_timed_test_key;
create unique index attempts_active_timed_test_key
  on public.attempts (user_id, exercise_id, coalesce(assignment_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where submitted_at is null and (metadata->>'runner') = 'timed_test';

create unique index if not exists attempts_active_structured_key
  on public.attempts (user_id, exercise_id, coalesce(assignment_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where submitted_at is null and (metadata->>'runner') = 'structured_practice';

-- ---------------------------------------------------------------------------
-- 1. Dictation submission & receipt replay (requires all items non-whitespace)
-- ---------------------------------------------------------------------------

create or replace function public.get_dictation_submission(
  p_submission_id uuid,
  p_user_id uuid,
  p_exercise_id uuid,
  p_assignment_id uuid,
  p_request jsonb
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  receipt public.exercise_submission_receipts%rowtype;
  legacy_receipt public.dictation_submission_receipts%rowtype;
  v_unlocked boolean;
begin
  select * into legacy_receipt from public.dictation_submission_receipts where submission_id = p_submission_id;
  if not found then return null; end if;
  if legacy_receipt.user_id <> p_user_id or legacy_receipt.exercise_id <> p_exercise_id
    or legacy_receipt.assignment_id is distinct from p_assignment_id or legacy_receipt.request <> p_request then
    raise exception 'submission id already used';
  end if;
  select a.review_unlocked into v_unlocked from public.attempts a where a.id = p_submission_id;
  if not coalesce(v_unlocked, false) then
    raise exception 'review not unlocked';
  end if;
  return legacy_receipt.result;
end $$;

create or replace function public.save_dictation_submission(
  p_submission_id uuid,
  p_user_id uuid,
  p_exercise_id uuid,
  p_assignment_id uuid,
  p_request jsonb,
  p_result jsonb,
  p_answers jsonb,
  p_expected jsonb
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  receipt public.dictation_submission_receipts%rowtype;
  current_snapshot jsonb;
  v_published boolean;
  v_course_id uuid;
  v_revision integer;
  v_required_count integer;
  v_answered_count integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_submission_id::text, 0));

  select * into receipt from public.dictation_submission_receipts where submission_id = p_submission_id;
  if found then
    if receipt.user_id <> p_user_id or receipt.exercise_id <> p_exercise_id
      or receipt.assignment_id is distinct from p_assignment_id or receipt.request <> p_request then
      raise exception 'submission id already used';
    end if;
    return receipt.result;
  end if;

  select e.is_published, e.course_id, e.content_revision
  into v_published, v_course_id, v_revision
  from public.exercises e
  where e.id = p_exercise_id
  for update;

  if not coalesce(v_published, false) or v_course_id is null then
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

  select count(*) into v_required_count
  from public.exercise_items i
  where i.exercise_id = p_exercise_id;

  select count(*) into v_answered_count
  from pg_catalog.jsonb_array_elements(p_answers) a
  where length(trim(coalesce(a->'response'->>'text', ''))) > 0;

  if v_required_count = 0 or v_answered_count <> v_required_count then
    raise exception 'complete all items before submitting';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'answer', k.answer, 'config', k.scoring_config) order by i.position), '[]'::jsonb)
  into current_snapshot
  from public.exercise_items i
  left join public.answer_keys k on k.exercise_item_id = i.id
  where i.exercise_id = p_exercise_id;

  if current_snapshot is distinct from p_expected then
    raise exception 'exercise changed';
  end if;

  insert into public.attempts (
    id, user_id, exercise_id, course_id, assignment_id,
    submitted_at, score, max_score, exercise_version,
    is_completed, review_unlocked, completion_evidence
  )
  values (
    p_submission_id, p_user_id, p_exercise_id, v_course_id, p_assignment_id,
    now(), (p_result->>'score')::numeric, 1, v_revision,
    true, true, jsonb_build_object('mode', 'dictation', 'requiredItemCount', v_required_count)
  );

  insert into public.attempt_answers (attempt_id, exercise_item_id, response, score, is_correct, feedback)
  select
    p_submission_id,
    (a->>'exercise_item_id')::uuid,
    a->'response',
    (a->>'score')::numeric,
    (a->>'is_correct')::boolean,
    null
  from pg_catalog.jsonb_array_elements(p_answers) a;

  insert into public.attempt_item_reviews (attempt_id, exercise_item_id, feedback)
  select
    p_submission_id,
    (a->>'exercise_item_id')::uuid,
    coalesce(a->'review_feedback', a->'feedback', '[]'::jsonb)
  from pg_catalog.jsonb_array_elements(p_answers) a;

  insert into public.exercise_completions (
    user_id, exercise_id, course_id, exercise_version, first_attempt_id, latest_attempt_id
  )
  values (
    p_user_id, p_exercise_id, v_course_id, v_revision, p_submission_id, p_submission_id
  )
  on conflict (user_id, exercise_id, exercise_version) do update
  set latest_attempt_id = excluded.latest_attempt_id,
      course_id = excluded.course_id,
      updated_at = now();

  insert into public.dictation_submission_receipts values (p_submission_id, p_user_id, p_exercise_id, p_assignment_id, p_request, p_result);
  return p_result;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Single-shot structured/vocab submission RPCs (manual only)
-- ---------------------------------------------------------------------------

create or replace function public.get_exercise_submission(
  p_submission_id uuid,
  p_user_id uuid,
  p_exercise_id uuid,
  p_assignment_id uuid,
  p_request jsonb
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  receipt public.exercise_submission_receipts%rowtype;
  v_unlocked boolean;
begin
  select * into receipt from public.exercise_submission_receipts where submission_id = p_submission_id;
  if not found then return null; end if;
  if receipt.user_id <> p_user_id or receipt.exercise_id <> p_exercise_id
    or receipt.assignment_id is distinct from p_assignment_id or receipt.request <> p_request then
    raise exception 'submission id already used';
  end if;
  select a.review_unlocked into v_unlocked from public.attempts a where a.id = p_submission_id;
  if not coalesce(v_unlocked, false) then
    raise exception 'review not unlocked';
  end if;
  return receipt.result;
end $$;

create or replace function public.save_exercise_submission(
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
  v_published boolean;
  v_course_id uuid;
  v_revision integer;
  v_type text;
begin
  if p_finalization_reason <> 'manual' then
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

  select e.is_published, e.course_id, e.content_revision, e.exercise_type
  into v_published, v_course_id, v_revision, v_type
  from public.exercises e
  where e.id = p_exercise_id
  for update;

  if not coalesce(v_published, false) or v_course_id is null then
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
    id, user_id, exercise_id, course_id, assignment_id,
    submitted_at, score, max_score, metadata, finalization_reason,
    exercise_version, is_completed, review_unlocked, completion_evidence
  )
  values (
    p_submission_id, p_user_id, p_exercise_id, v_course_id, p_assignment_id,
    now(), p_score, p_max_score, p_metadata, p_finalization_reason,
    v_revision, true, true, jsonb_build_object('mode', v_type, 'submittedItems', pg_catalog.jsonb_array_length(p_answers))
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
    null
  from pg_catalog.jsonb_array_elements(p_answers) a;

  insert into public.attempt_item_reviews (attempt_id, exercise_item_id, feedback)
  select
    p_submission_id,
    (a->>'exercise_item_id')::uuid,
    coalesce(a->'feedback', '{}'::jsonb)
  from pg_catalog.jsonb_array_elements(p_answers) a;

  insert into public.exercise_completions (
    user_id, exercise_id, course_id, exercise_version, first_attempt_id, latest_attempt_id
  )
  values (
    p_user_id, p_exercise_id, v_course_id, v_revision, p_submission_id, p_submission_id
  )
  on conflict (user_id, exercise_id, exercise_version) do update
  set latest_attempt_id = excluded.latest_attempt_id,
      course_id = excluded.course_id,
      updated_at = now();

  insert into public.exercise_submission_receipts
  values (p_submission_id, p_user_id, p_exercise_id, p_assignment_id, p_request, p_result);

  return p_result;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Multipart structured practice (save sections -> finalize all sections)
-- ---------------------------------------------------------------------------

create function public.load_active_structured_attempt(
  p_user_id uuid,
  p_exercise_id uuid,
  p_assignment_id uuid default null
) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_attempt public.attempts%rowtype;
  v_answers jsonb;
  v_saved_part_ids jsonb;
  v_remaining_part_ids jsonb;
begin
  select * into v_attempt
  from public.attempts a
  where a.user_id = p_user_id
    and a.exercise_id = p_exercise_id
    and a.assignment_id is not distinct from p_assignment_id
    and a.submitted_at is null
    and (a.metadata->>'runner') = 'structured_practice'
  limit 1;

  if not found then
    return jsonb_build_object('status', 'none');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'exerciseItemId', aa.exercise_item_id,
    'response', aa.response
  ) order by aa.answered_at, aa.id), '[]'::jsonb)
  into v_answers
  from public.attempt_answers aa
  where aa.attempt_id = v_attempt.id;

  select
    coalesce(jsonb_agg(p.id order by p.position) filter (where stats.required_cnt > 0 and stats.saved_cnt = stats.required_cnt), '[]'::jsonb),
    coalesce(jsonb_agg(p.id order by p.position) filter (where stats.required_cnt > 0 and stats.saved_cnt < stats.required_cnt), '[]'::jsonb)
  into v_saved_part_ids, v_remaining_part_ids
  from public.exercise_parts p
  join lateral (
    select
      count(*) filter (where i.item_kind in ('question', 'self_check')) as required_cnt,
      count(*) filter (
        where i.item_kind in ('question', 'self_check')
          and (
            length(trim(coalesce(aa.response->>'optionId', ''))) > 0
            or length(trim(coalesce(aa.response->>'text', ''))) > 0
          )
      ) as saved_cnt
    from public.exercise_items i
    left join public.attempt_answers aa
      on aa.exercise_item_id = i.id and aa.attempt_id = v_attempt.id
    where i.part_id = p.id
  ) stats on true
  where p.exercise_id = p_exercise_id;

  return jsonb_build_object(
    'status', 'active',
    'attemptId', v_attempt.id,
    'exerciseVersion', v_attempt.exercise_version,
    'savedPartIds', v_saved_part_ids,
    'remainingPartIds', v_remaining_part_ids,
    'answers', v_answers
  );
end $$;

revoke all on function public.load_active_structured_attempt(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.load_active_structured_attempt(uuid, uuid, uuid) to service_role;

create function public.save_structured_section_progress(
  p_user_id uuid,
  p_exercise_id uuid,
  p_assignment_id uuid,
  p_part_id uuid,
  p_answers jsonb
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_published boolean;
  v_course_id uuid;
  v_revision integer;
  v_type text;
  v_attempt public.attempts%rowtype;
  v_part_required_cnt integer;
  v_entry jsonb;
  v_item_id uuid;
  v_saved_cnt integer := 0;
  v_saved_part_ids jsonb;
  v_remaining_part_ids jsonb;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text || ':' || p_exercise_id::text || ':' || coalesce(p_assignment_id::text, 'none'), 0)
  );

  select e.is_published, e.course_id, e.content_revision, e.exercise_type
  into v_published, v_course_id, v_revision, v_type
  from public.exercises e
  where e.id = p_exercise_id;

  if not coalesce(v_published, false) or v_course_id is null or v_type not in ('grammar_lesson', 'grammar_bank') then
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

  if not exists (
    select 1 from public.exercise_parts p
    where p.id = p_part_id and p.exercise_id = p_exercise_id
  ) then
    raise exception 'section unavailable';
  end if;

  select count(*) into v_part_required_cnt
  from public.exercise_items i
  where i.exercise_id = p_exercise_id
    and i.part_id = p_part_id
    and i.item_kind in ('question', 'self_check');

  if v_part_required_cnt = 0 then
    raise exception 'section has no gradable items';
  end if;

  select * into v_attempt
  from public.attempts a
  where a.user_id = p_user_id
    and a.exercise_id = p_exercise_id
    and a.assignment_id is not distinct from p_assignment_id
    and a.submitted_at is null
    and (a.metadata->>'runner') = 'structured_practice'
  for update;

  if not found then
    insert into public.attempts (
      user_id, exercise_id, course_id, assignment_id,
      exercise_version, is_completed, review_unlocked,
      metadata
    )
    values (
      p_user_id, p_exercise_id, v_course_id, p_assignment_id,
      v_revision, false, false,
      jsonb_build_object('runner', 'structured_practice')
    )
    returning * into v_attempt;
  elsif v_attempt.exercise_version <> v_revision then
    raise exception 'exercise changed';
  end if;

  for v_entry in select value from pg_catalog.jsonb_array_elements(coalesce(p_answers, '[]'::jsonb))
  loop
    v_item_id := (v_entry->>'exerciseItemId')::uuid;
    if not exists (
      select 1 from public.exercise_items i
      where i.id = v_item_id
        and i.exercise_id = p_exercise_id
        and i.part_id = p_part_id
        and i.item_kind in ('question', 'self_check')
    ) then
      raise exception 'invalid exercise item';
    end if;

    if length(trim(coalesce(v_entry->'response'->>'optionId', ''))) = 0
       and length(trim(coalesce(v_entry->'response'->>'text', ''))) = 0 then
      raise exception 'complete all items in this section before saving';
    end if;

    insert into public.attempt_answers (
      attempt_id, exercise_item_id, response, answered_at, score, is_correct, feedback
    )
    values (
      v_attempt.id,
      v_item_id,
      v_entry->'response',
      now(),
      null,
      null,
      null
    )
    on conflict (attempt_id, exercise_item_id) do update
    set response = excluded.response,
        answered_at = excluded.answered_at
    where public.attempt_answers.score is null
      and public.attempt_answers.is_correct is null
      and public.attempt_answers.feedback is null;

    v_saved_cnt := v_saved_cnt + 1;
  end loop;

  if v_saved_cnt <> v_part_required_cnt then
    raise exception 'complete all items in this section before saving';
  end if;

  select
    coalesce(jsonb_agg(p.id order by p.position) filter (where stats.required_cnt > 0 and stats.saved_cnt = stats.required_cnt), '[]'::jsonb),
    coalesce(jsonb_agg(p.id order by p.position) filter (where stats.required_cnt > 0 and stats.saved_cnt < stats.required_cnt), '[]'::jsonb)
  into v_saved_part_ids, v_remaining_part_ids
  from public.exercise_parts p
  join lateral (
    select
      count(*) filter (where i.item_kind in ('question', 'self_check')) as required_cnt,
      count(*) filter (
        where i.item_kind in ('question', 'self_check')
          and (
            length(trim(coalesce(aa.response->>'optionId', ''))) > 0
            or length(trim(coalesce(aa.response->>'text', ''))) > 0
          )
      ) as saved_cnt
    from public.exercise_items i
    left join public.attempt_answers aa
      on aa.exercise_item_id = i.id and aa.attempt_id = v_attempt.id
    where i.part_id = p.id
  ) stats on true
  where p.exercise_id = p_exercise_id;

  return jsonb_build_object(
    'attemptId', v_attempt.id,
    'exerciseVersion', v_attempt.exercise_version,
    'savedPartIds', v_saved_part_ids,
    'remainingPartIds', v_remaining_part_ids,
    'allSectionsSaved', pg_catalog.jsonb_array_length(v_remaining_part_ids) = 0
  );
end $$;

revoke all on function public.save_structured_section_progress(uuid, uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_structured_section_progress(uuid, uuid, uuid, uuid, jsonb) to service_role;

create function public.commit_structured_attempt_finalization(
  p_attempt_id uuid,
  p_user_id uuid,
  p_expected jsonb,
  p_answers jsonb,
  p_score numeric,
  p_max_score numeric,
  p_result jsonb
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_attempt public.attempts%rowtype;
  v_receipt public.exercise_submission_receipts%rowtype;
  v_published boolean;
  v_course_id uuid;
  v_revision integer;
  v_current_snapshot jsonb;
  v_missing_count integer;
  v_required_count integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_attempt_id::text, 0));

  select * into v_attempt
  from public.attempts a
  where a.id = p_attempt_id
  for update;

  if not found or v_attempt.user_id <> p_user_id or (v_attempt.metadata->>'runner') is distinct from 'structured_practice' then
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

  select e.is_published, e.course_id, e.content_revision
  into v_published, v_course_id, v_revision
  from public.exercises e
  where e.id = v_attempt.exercise_id
  for update;

  if not coalesce(v_published, false) or v_course_id is null then
    raise exception 'exercise unavailable';
  end if;

  if v_attempt.exercise_version <> v_revision then
    raise exception 'exercise changed';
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

  select count(*),
         count(*) filter (
           where length(trim(coalesce(aa.response->>'optionId', ''))) = 0
             and length(trim(coalesce(aa.response->>'text', ''))) = 0
         )
  into v_required_count, v_missing_count
  from public.exercise_items i
  left join public.attempt_answers aa
    on aa.exercise_item_id = i.id and aa.attempt_id = p_attempt_id
  where i.exercise_id = v_attempt.exercise_id
    and i.item_kind in ('question', 'self_check');

  if v_required_count = 0 or v_missing_count > 0 then
    raise exception 'complete all sections before finalizing';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id,
    'kind', i.item_kind,
    'answer', k.answer,
    'config', k.scoring_config
  ) order by i.position, i.id), '[]'::jsonb)
  into v_current_snapshot
  from public.exercise_items i
  left join public.answer_keys k on k.exercise_item_id = i.id
  where i.exercise_id = v_attempt.exercise_id;

  if v_current_snapshot is distinct from p_expected then
    raise exception 'exercise changed';
  end if;

  insert into public.attempt_answers (
    attempt_id, exercise_item_id, response, answered_at, score, is_correct, feedback
  )
  select
    p_attempt_id,
    (a->>'exercise_item_id')::uuid,
    coalesce(a->'response', '{}'::jsonb),
    now(),
    case when a->'score' is null or jsonb_typeof(a->'score') = 'null' then null else (a->>'score')::numeric end,
    case when a->'is_correct' is null or jsonb_typeof(a->'is_correct') = 'null' then null else (a->>'is_correct')::boolean end,
    null
  from pg_catalog.jsonb_array_elements(p_answers) a
  on conflict (attempt_id, exercise_item_id) do update
  set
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
    submitted_at = now(),
    score = p_score,
    max_score = p_max_score,
    finalization_reason = 'manual',
    is_completed = true,
    review_unlocked = true,
    completion_evidence = jsonb_build_object('mode', 'structured_practice', 'requiredItemCount', v_required_count)
  where id = p_attempt_id;

  insert into public.exercise_completions (
    user_id, exercise_id, course_id, exercise_version, first_attempt_id, latest_attempt_id
  )
  values (
    p_user_id, v_attempt.exercise_id, v_course_id, v_attempt.exercise_version, p_attempt_id, p_attempt_id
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
    jsonb_build_object('structuredAttemptId', p_attempt_id),
    p_result
  );

  return p_result;
end $$;

revoke all on function public.commit_structured_attempt_finalization(uuid, uuid, jsonb, jsonb, numeric, numeric, jsonb) from public, anon, authenticated;
grant execute on function public.commit_structured_attempt_finalization(uuid, uuid, jsonb, jsonb, numeric, numeric, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Timed test RPCs (course enrollment, assignment isolation, completion unlock)
-- ---------------------------------------------------------------------------

drop function if exists public.load_active_timed_attempt(uuid, uuid, timestamptz);

create function public.load_active_timed_attempt(
  p_user_id uuid,
  p_exercise_id uuid,
  p_assignment_id uuid default null,
  p_now timestamptz default null
) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_attempt public.attempts%rowtype;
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
  v_entry jsonb;
  v_item_id uuid;
  v_saved integer := 0;
begin
  select * into v_attempt
  from public.attempts a
  where a.id = p_attempt_id
  for update;

  if not found or v_attempt.user_id <> p_user_id or (v_attempt.metadata->>'runner') is distinct from 'timed_test' then
    raise exception 'attempt unavailable';
  end if;

  select e.course_id into v_course_id from public.exercises e where e.id = v_attempt.exercise_id;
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
  v_current_snapshot jsonb;
  v_latest_save timestamptz;
  v_effective_reason text;
  v_final_result jsonb;
begin
  if p_finalization_reason not in ('manual', 'expired') then
    raise exception 'invalid finalization reason';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_attempt_id::text, 0));

  select * into v_attempt
  from public.attempts a
  where a.id = p_attempt_id
  for update;

  if not found or v_attempt.user_id <> p_user_id or (v_attempt.metadata->>'runner') is distinct from 'timed_test' then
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

  select e.is_published, e.course_id, e.content_revision
  into v_published, v_course_id, v_revision
  from public.exercises e
  where e.id = v_attempt.exercise_id
  for update;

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

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id,
    'kind', i.item_kind,
    'answer', k.answer,
    'config', k.scoring_config
  ) order by i.position, i.id), '[]'::jsonb)
  into v_current_snapshot
  from public.exercise_items i
  left join public.answer_keys k on k.exercise_item_id = i.id
  where i.exercise_id = v_attempt.exercise_id;

  if v_current_snapshot is distinct from p_expected then
    raise exception 'exercise changed';
  end if;

  select max(aa.answered_at) into v_latest_save
  from public.attempt_answers aa
  where aa.attempt_id = p_attempt_id;

  if v_latest_save is distinct from p_expected_latest_save then
    raise exception 'answers_changed_retry';
  end if;

  v_effective_reason := case
    when v_attempt.expires_at is not null and v_now > v_attempt.expires_at then 'expired'
    else p_finalization_reason
  end;

  v_final_result := jsonb_set(p_result, '{finalizationReason}', to_jsonb(v_effective_reason));

  insert into public.attempt_answers (
    attempt_id, exercise_item_id, response, answered_at, score, is_correct, feedback
  )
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
  set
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
    finalization_reason = v_effective_reason,
    is_completed = true,
    review_unlocked = true,
    completion_evidence = jsonb_build_object('mode', 'timed_test', 'finalizationReason', v_effective_reason)
  where id = p_attempt_id;

  insert into public.exercise_completions (
    user_id, exercise_id, course_id, exercise_version, first_attempt_id, latest_attempt_id
  )
  values (
    p_user_id, v_attempt.exercise_id, v_course_id, coalesce(v_attempt.exercise_version, v_revision), p_attempt_id, p_attempt_id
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
    jsonb_build_object('timedAttemptId', p_attempt_id),
    v_final_result
  );

  return v_final_result;
end $$;
