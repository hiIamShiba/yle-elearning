-- Study copies are revision-scoped and intentionally separate from private grading keys.
create table public.dictation_study_revisions (
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  content_revision integer not null check (content_revision > 0),
  enabled boolean not null default true,
  published_at timestamptz not null default now(),
  primary key (exercise_id, content_revision)
);

create table public.dictation_study_lines (
  exercise_id uuid not null,
  content_revision integer not null,
  exercise_item_id uuid not null,
  position integer not null check (position > 0),
  study_text text not null check (length(btrim(study_text)) > 0 and length(study_text) <= 5000),
  speaker_label text check (length(btrim(speaker_label)) between 1 and 100),
  primary key (exercise_id, content_revision, exercise_item_id),
  unique (exercise_id, content_revision, position),
  foreign key (exercise_id, content_revision)
    references public.dictation_study_revisions (exercise_id, content_revision) on delete cascade
);

create table public.dictation_practice_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  exercise_id uuid not null,
  course_id uuid not null references public.courses (id) on delete cascade,
  content_revision integer not null,
  active_tab text not null check (active_tab in ('transcript', 'dictation')),
  active_item_id uuid not null,
  revision integer not null default 0 check (revision >= 0),
  started_at timestamptz not null default now(),
  transcript_opened_at timestamptz,
  finished_at timestamptz,
  result_id uuid unique references public.attempts (id) on delete set null,
  review_result_id uuid references public.attempts (id) on delete cascade,
  review_summary jsonb,
  foreign key (exercise_id, content_revision)
    references public.dictation_study_revisions (exercise_id, content_revision) on delete cascade
);

create unique index dictation_practice_open_session
  on public.dictation_practice_sessions (user_id, exercise_id, content_revision, review_result_id) nulls not distinct
  where finished_at is null;
create index dictation_practice_sessions_user_id on public.dictation_practice_sessions (user_id);
create index dictation_practice_sessions_study_revision
  on public.dictation_practice_sessions (exercise_id, content_revision);
create index dictation_practice_sessions_course_id on public.dictation_practice_sessions (course_id);
create index dictation_practice_sessions_review_result_id on public.dictation_practice_sessions (review_result_id);

create table public.dictation_practice_items (
  session_id uuid not null references public.dictation_practice_sessions (id) on delete cascade,
  exercise_item_id uuid not null,
  position integer not null check (position > 0),
  draft text not null default '' check (length(draft) <= 10000),
  first_response jsonb,
  first_feedback jsonb,
  first_checked_at timestamptz,
  latest_response jsonb,
  latest_feedback jsonb,
  latest_checked_at timestamptz,
  check_count integer not null default 0 check (check_count >= 0),
  revealed_at timestamptz,
  replayed_since_check boolean not null default false,
  corrected_after_replay boolean not null default false,
  primary key (session_id, exercise_item_id),
  unique (session_id, position)
);

create table public.dictation_practice_check_receipts (
  session_id uuid not null,
  request_id uuid not null,
  exercise_item_id uuid not null,
  response jsonb not null,
  feedback jsonb not null,
  primary key (session_id, request_id),
  foreign key (session_id, exercise_item_id)
    references public.dictation_practice_items (session_id, exercise_item_id) on delete cascade
);

create index dictation_practice_check_receipts_item
  on public.dictation_practice_check_receipts (session_id, exercise_item_id);

create table public.dictation_practice_results (
  id uuid primary key references public.attempts (id) on delete cascade,
  session_id uuid not null unique references public.dictation_practice_sessions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  exercise_id uuid not null,
  content_revision integer not null,
  finished_at timestamptz not null,
  transcript_opened_at timestamptz,
  summary jsonb not null
);
create index dictation_practice_results_user_id on public.dictation_practice_results (user_id);

alter table public.dictation_study_revisions enable row level security;
alter table public.dictation_study_lines enable row level security;
alter table public.dictation_practice_sessions enable row level security;
alter table public.dictation_practice_items enable row level security;
alter table public.dictation_practice_check_receipts enable row level security;
alter table public.dictation_practice_results enable row level security;

revoke all on table public.dictation_study_revisions, public.dictation_study_lines,
  public.dictation_practice_sessions, public.dictation_practice_items,
  public.dictation_practice_check_receipts, public.dictation_practice_results from public, anon, authenticated;
grant select on table public.dictation_practice_sessions, public.dictation_practice_items,
  public.dictation_practice_results to authenticated;
grant select, insert, update, delete on table public.dictation_study_revisions, public.dictation_study_lines,
  public.dictation_practice_sessions, public.dictation_practice_items,
  public.dictation_practice_check_receipts, public.dictation_practice_results to service_role;

-- Study lines and check receipts are available only through server operations.
create policy dictation_study_revisions_server on public.dictation_study_revisions
  for all to service_role using (true) with check (true);
create policy dictation_study_lines_server on public.dictation_study_lines
  for all to service_role using (true) with check (true);
create policy dictation_practice_receipts_server on public.dictation_practice_check_receipts
  for all to service_role using (true) with check (true);

create policy dictation_practice_sessions_owner on public.dictation_practice_sessions
  for select to authenticated using (user_id = (select auth.uid()));
create policy dictation_practice_items_owner on public.dictation_practice_items
  for select to authenticated using (
    exists (
      select 1 from public.dictation_practice_sessions s
      where s.id = dictation_practice_items.session_id and s.user_id = (select auth.uid())
    )
  );
create policy dictation_practice_results_owner on public.dictation_practice_results
  for select to authenticated using (user_id = (select auth.uid()));

-- An operator explicitly approves the complete learner-facing copy for one revision.
-- Republishing the same text is idempotent. A changed copy requires a new revision.
create function public.publish_dictation_study(
  p_exercise_id uuid,
  p_content_revision integer,
  p_lines jsonb,
  p_enabled boolean default true
) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_exercise public.exercises;
  v_existing jsonb;
  v_aligned jsonb;
  v_item_count integer;
begin
  select e.* into v_exercise from public.exercises e
  where e.id = p_exercise_id for update;
  if not found or v_exercise.exercise_type <> 'dictation'
    or v_exercise.content_revision is distinct from p_content_revision then
    raise exception 'practice_unavailable';
  end if;

  if not p_enabled then
    update public.dictation_study_revisions set enabled = false
    where exercise_id = p_exercise_id and content_revision = p_content_revision;
    return;
  end if;

  if not v_exercise.is_published
    or v_exercise.permission_status not in ('owned', 'licensed', 'permission-granted') then
    raise exception 'study_publication_not_permitted';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' then
    raise exception 'study_lines_misaligned';
  end if;

  select count(*) into v_item_count
  from public.exercise_items i where i.exercise_id = p_exercise_id;

  select jsonb_agg(jsonb_build_object(
    'exercise_item_id', i.id, 'position', i.position,
    'study_text', line.study_text, 'speaker_label', nullif(btrim(line.speaker_label), '')
  ) order by i.position) into v_aligned
  from jsonb_to_recordset(p_lines) as line(position integer, study_text text, speaker_label text)
  join public.exercise_items i on i.exercise_id = p_exercise_id and i.position = line.position
  join public.answer_keys k on k.exercise_item_id = i.id
  where line.study_text = k.answer->>'transcript'
    and length(btrim(line.study_text)) > 0 and length(line.study_text) <= 5000;

  if v_item_count not between 1 and 200 or jsonb_array_length(p_lines) <> v_item_count
    or coalesce(jsonb_array_length(v_aligned), 0) <> v_item_count
    or (select count(distinct a->>'position') from jsonb_array_elements(v_aligned) a) <> v_item_count then
    raise exception 'study_lines_misaligned';
  end if;

  select jsonb_agg(jsonb_build_object(
    'exercise_item_id', l.exercise_item_id, 'position', l.position,
    'study_text', l.study_text, 'speaker_label', l.speaker_label
  ) order by l.position) into v_existing
  from public.dictation_study_lines l
  where l.exercise_id = p_exercise_id and l.content_revision = p_content_revision;

  if v_existing is not null and v_existing is distinct from v_aligned then
    raise exception 'study_copy_requires_new_revision';
  end if;

  insert into public.dictation_study_revisions (exercise_id, content_revision, enabled)
  values (p_exercise_id, p_content_revision, true)
  on conflict (exercise_id, content_revision) do update set enabled = true;

  if v_existing is null then
    insert into public.dictation_study_lines (
      exercise_id, content_revision, exercise_item_id, position, study_text, speaker_label
    )
    select p_exercise_id, p_content_revision, a.exercise_item_id, a.position, a.study_text, a.speaker_label
    from jsonb_to_recordset(v_aligned)
      as a(exercise_item_id uuid, position integer, study_text text, speaker_label text);
  end if;
end;
$$;

-- This private helper holds eligibility rows stable for the transaction.
create function app_auth.eligible_dictation_practices(p_user_id uuid, p_exercise_ids uuid[])
returns table (exercise_id uuid, course_id uuid, content_revision integer)
language sql security invoker set search_path = '' as $$
  select e.id, e.course_id, e.content_revision
  from public.exercises e
  join public.courses c on c.id = e.course_id
  join public.enrollments n on n.course_id = c.id and n.user_id = p_user_id
  join public.profiles p on p.id = n.user_id
  join public.dictation_study_revisions r
    on r.exercise_id = e.id and r.content_revision = e.content_revision
  where e.id = any(p_exercise_ids) and e.exercise_type = 'dictation'
    and e.is_published and c.is_published and n.status = 'active' and p.role = 'student'
    and e.permission_status in ('owned', 'licensed', 'permission-granted')
    and r.enabled
  for share of e, c, n, p, r;
$$;

create function public.dictation_practice_available_ids(p_user_id uuid, p_exercise_ids uuid[])
returns uuid[]
language sql security invoker set search_path = '' as $$
  select array(select q.exercise_id from app_auth.eligible_dictation_practices(p_user_id, p_exercise_ids) q);
$$;

create function app_auth.dictation_practice_state(p_session_id uuid)
returns jsonb
language sql security invoker set search_path = '' as $$
  select jsonb_build_object(
    'session', to_jsonb(s),
    'items', coalesce(
      (select jsonb_agg(to_jsonb(i) order by i.position)
       from public.dictation_practice_items i where i.session_id = s.id),
      '[]'::jsonb
    )
  )
  from public.dictation_practice_sessions s where s.id = p_session_id;
$$;

create function public.start_dictation_practice(
  p_user_id uuid, p_exercise_id uuid, p_tab text default 'transcript', p_review_result_id uuid default null
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_course_id uuid;
  v_content_revision integer;
  v_session_id uuid;
  v_item_ids uuid[];
  v_summary jsonb;
begin
  select q.course_id, q.content_revision into v_course_id, v_content_revision
  from app_auth.eligible_dictation_practices(p_user_id, array[p_exercise_id]) q;
  if not found then raise exception 'practice_unavailable'; end if;

  if p_review_result_id is not null then
    select r.summary into v_summary
    from public.dictation_practice_results r
    where r.id = p_review_result_id and r.user_id = p_user_id
      and r.exercise_id = p_exercise_id and r.content_revision = v_content_revision;
    if not found then raise exception 'practice_unavailable'; end if;
  end if;

  select array_agg(l.exercise_item_id order by l.position) into v_item_ids
  from public.dictation_study_lines l
  where l.exercise_id = p_exercise_id and l.content_revision = v_content_revision
    and (p_review_result_id is null or exists (
      select 1 from jsonb_array_elements(v_summary->'items') item
      where item->>'itemId' = l.exercise_item_id::text and item->>'outcome' <> 'first_exact'
    ));
  if v_item_ids is null then raise exception 'practice_unavailable'; end if;

  -- Serialize concurrent starts for this learner/revision/run kind, without locking other learners.
  perform pg_advisory_xact_lock(hashtextextended(
    concat_ws(':', 'dictation-practice', p_user_id, p_exercise_id, v_content_revision, p_review_result_id), 0
  ));
  select s.id into v_session_id from public.dictation_practice_sessions s
  where s.user_id = p_user_id and s.exercise_id = p_exercise_id
    and s.content_revision = v_content_revision and s.finished_at is null
    and s.review_result_id is not distinct from p_review_result_id
  for update;
  if found then
    if p_tab = 'dictation' and p_review_result_id is null then
      update public.dictation_practice_sessions
      set active_tab = 'dictation', revision = revision + 1
      where id = v_session_id and active_tab = 'transcript';
    end if;
    return app_auth.dictation_practice_state(v_session_id);
  end if;

  insert into public.dictation_practice_sessions (
    user_id, exercise_id, course_id, content_revision, active_tab, active_item_id, review_result_id
  ) values (
    p_user_id, p_exercise_id, v_course_id, v_content_revision, p_tab, v_item_ids[1], p_review_result_id
  ) returning id into v_session_id;

  insert into public.dictation_practice_items (session_id, exercise_item_id, position)
  select v_session_id, l.exercise_item_id, l.position from public.dictation_study_lines l
  where l.exercise_id = p_exercise_id and l.content_revision = v_content_revision
    and l.exercise_item_id = any(v_item_ids);
  return app_auth.dictation_practice_state(v_session_id);
end;
$$;
create function app_auth.finish_dictation_practice(p_session_id uuid, p_confirm_unresolved boolean)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_session public.dictation_practice_sessions;
  v_result public.dictation_practice_results;
  v_summary jsonb;
  v_total integer;
  v_first_exact integer;
  v_unresolved integer;
  v_finished_at timestamptz := clock_timestamp();
begin
  -- The caller holds the session row lock and has verified exercise eligibility.
  select s.* into strict v_session
  from public.dictation_practice_sessions s where s.id = p_session_id;

  if v_session.finished_at is not null then
    select r.* into strict v_result from public.dictation_practice_results r
    where r.id = coalesce(v_session.review_result_id, v_session.result_id);
    if v_session.review_result_id is null then
      return jsonb_build_object('result', to_jsonb(v_result));
    end if;
    return jsonb_build_object('result', to_jsonb(v_result), 'reviewSummary', v_session.review_summary);
  end if;

  with outcomes as (
    select i.*,
      case
        when i.revealed_at is not null then 'revealed'
        when (i.first_feedback->>'exact')::boolean then 'first_exact'
        when (i.latest_feedback->>'exact')::boolean then 'corrected'
        else 'unresolved'
      end as outcome
    from public.dictation_practice_items i where i.session_id = p_session_id
  )
  select count(*), count(*) filter (where outcome = 'first_exact'),
    count(*) filter (where outcome = 'unresolved'),
    jsonb_build_object(
      'total', count(*),
      'firstExact', count(*) filter (where outcome = 'first_exact'),
      'corrected', count(*) filter (where outcome = 'corrected'),
      'revealed', count(*) filter (where outcome = 'revealed'),
      'unresolved', count(*) filter (where outcome = 'unresolved'),
      'correctedAfterReplay', count(*) filter (where outcome = 'corrected' and corrected_after_replay),
      'transcriptOpenedBeforeFirstCheck', v_session.transcript_opened_at <= min(first_checked_at),
      'items', jsonb_agg(jsonb_build_object(
        'itemId', exercise_item_id, 'position', position, 'outcome', outcome,
        'correctedAfterReplay', outcome = 'corrected' and corrected_after_replay
      ) order by position)
    )
  into v_total, v_first_exact, v_unresolved, v_summary
  from outcomes;

  if v_unresolved > 0 and p_confirm_unresolved is not true then
    raise exception 'unresolved_lines';
  end if;

  if v_session.review_result_id is not null then
    select r.* into strict v_result from public.dictation_practice_results r
    where r.id = v_session.review_result_id;
    update public.dictation_practice_sessions
    set finished_at = v_finished_at, review_summary = v_summary, revision = revision + 1
    where id = p_session_id;
    return jsonb_build_object('result', to_jsonb(v_result), 'reviewSummary', v_summary);
  end if;

  -- Reuse the session UUID so a finished practice round has a stable attempt ID.
  insert into public.attempts (
    id, user_id, exercise_id, course_id, started_at, submitted_at, score, max_score,
    metadata, exercise_version, is_completed, review_unlocked, completion_evidence
  ) values (
    p_session_id, v_session.user_id, v_session.exercise_id, v_session.course_id,
    v_session.started_at, v_finished_at, v_first_exact, v_total,
    jsonb_build_object('runner', 'dictation_practice'), v_session.content_revision,
    true, true, jsonb_build_object('mode', 'dictation_practice', 'requiredItemCount', v_total)
  );

  insert into public.dictation_practice_results (
    id, session_id, user_id, exercise_id, content_revision, finished_at, transcript_opened_at, summary
  ) values (
    p_session_id, p_session_id, v_session.user_id, v_session.exercise_id, v_session.content_revision,
    v_finished_at, v_session.transcript_opened_at, v_summary
  ) returning * into v_result;

  insert into public.exercise_completions (
    user_id, exercise_id, course_id, exercise_version, first_attempt_id, latest_attempt_id
  ) values (
    v_session.user_id, v_session.exercise_id, v_session.course_id, v_session.content_revision,
    p_session_id, p_session_id
  )
  on conflict (user_id, exercise_id, exercise_version) do update
    set latest_attempt_id = excluded.latest_attempt_id, updated_at = now();

  update public.dictation_practice_sessions
  set finished_at = v_finished_at, result_id = p_session_id, revision = revision + 1
  where id = p_session_id;
  return jsonb_build_object('result', to_jsonb(v_result));
end;
$$;

create function public.mutate_dictation_practice(
  p_user_id uuid, p_session_id uuid, p_operation text, p_input jsonb default '{}'::jsonb
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_session public.dictation_practice_sessions;
  v_item public.dictation_practice_items;
  v_receipt public.dictation_practice_check_receipts;
  v_eligible record;
  v_item_id uuid := (p_input->>'itemId')::uuid;
  v_active_item_id uuid := (p_input->>'activeItemId')::uuid;
  v_request_id uuid := (p_input->>'requestId')::uuid;
  v_response jsonb := p_input->'response';
  v_feedback jsonb := p_input->'feedback';
  v_extra jsonb := '{}'::jsonb;
  v_now timestamptz;
  v_exact boolean;
begin
  select s.* into v_session from public.dictation_practice_sessions s
  where s.id = p_session_id and s.user_id = p_user_id;
  if not found then raise exception 'practice_unavailable'; end if;

  -- Match the same lock order as start/resume: first eligibility, then the session.
  select q.* into v_eligible
  from app_auth.eligible_dictation_practices(p_user_id, array[v_session.exercise_id]) q;
  if not found or v_eligible.content_revision <> v_session.content_revision
    or v_eligible.course_id <> v_session.course_id then
    raise exception 'practice_unavailable';
  end if;

  select s.* into strict v_session from public.dictation_practice_sessions s
  where s.id = p_session_id for update;
  v_now := clock_timestamp();

  if p_operation = 'load' then
    return app_auth.dictation_practice_state(p_session_id);
  end if;

  if p_operation = 'check' then
    select r.* into v_receipt from public.dictation_practice_check_receipts r
    where r.session_id = p_session_id and r.request_id = v_request_id;
    if found then
      if v_receipt.exercise_item_id is distinct from v_item_id
        or v_receipt.response is distinct from v_response then
        raise exception 'check_request_reused';
      end if;
      return app_auth.dictation_practice_state(p_session_id)
        || jsonb_build_object('feedback', v_receipt.feedback);
    end if;
  end if;

  if p_operation = 'finish' then
    v_extra := app_auth.finish_dictation_practice(p_session_id, (p_input->>'confirmUnresolved')::boolean);
    return app_auth.dictation_practice_state(p_session_id) || v_extra;
  end if;

  if v_session.finished_at is not null then raise exception 'finished_session'; end if;
  if v_item_id is not null or p_operation in ('check', 'reveal', 'replay') or p_input ? 'draft' then
    select i.* into v_item from public.dictation_practice_items i
    where i.session_id = p_session_id and i.exercise_item_id = v_item_id;
    if not found then raise exception 'practice_unavailable'; end if;
  end if;

  case p_operation
    when 'save' then
      if (p_input->>'revision')::integer is distinct from v_session.revision then
        raise exception 'stale_revision' using errcode = 'PT409';
      end if;
      if v_active_item_id is not null and not exists (
        select 1 from public.dictation_practice_items i
        where i.session_id = p_session_id and i.exercise_item_id = v_active_item_id
      ) then
        raise exception 'practice_unavailable';
      end if;
      if p_input ? 'draft' then
        if (v_item.latest_feedback->>'exact')::boolean
          and (p_input->>'draft') is distinct from v_item.draft then
          raise exception 'sentence_sealed';
        end if;
        update public.dictation_practice_items set draft = p_input->>'draft'
        where session_id = p_session_id and exercise_item_id = v_item_id;
      end if;
      update public.dictation_practice_sessions
      set active_tab = coalesce(p_input->>'tab', active_tab),
        active_item_id = coalesce(v_active_item_id, active_item_id),
        revision = revision + 1
      where id = p_session_id;

    when 'transcript' then
      select jsonb_build_object('lines', coalesce(jsonb_agg(jsonb_build_object(
        'exercise_item_id', l.exercise_item_id, 'position', l.position,
        'study_text', l.study_text, 'speaker_label', l.speaker_label
      ) order by l.position), '[]'::jsonb)) into v_extra
      from public.dictation_study_lines l
      where l.exercise_id = v_session.exercise_id and l.content_revision = v_session.content_revision;

      update public.dictation_practice_sessions
      set active_tab = 'transcript', transcript_opened_at = coalesce(transcript_opened_at, v_now),
        revision = revision + 1
      where id = p_session_id and (transcript_opened_at is null or active_tab <> 'transcript');

    when 'check' then
      if (p_input->>'contentRevision')::integer is distinct from v_session.content_revision then
        raise exception 'practice_unavailable';
      end if;
      if v_request_id is null or jsonb_typeof(v_feedback->'exact') is distinct from 'boolean'
        or jsonb_typeof(v_response->'text') is distinct from 'string'
        or jsonb_typeof(v_response->'unheard') is distinct from 'boolean'
        or length(v_response->>'text') > 10000
        or (v_response->>'text' !~ '[^[:space:]]' and (v_response->>'unheard')::boolean is not true)
        or ((v_feedback->>'exact')::boolean and (v_response->>'unheard')::boolean) then
        raise exception 'invalid_check';
      end if;
      if (v_item.latest_feedback->>'exact')::boolean then raise exception 'sentence_sealed'; end if;
      v_exact := (v_feedback->>'exact')::boolean;
      insert into public.dictation_practice_check_receipts (
        session_id, request_id, exercise_item_id, response, feedback
      ) values (p_session_id, v_request_id, v_item_id, v_response, v_feedback);
      update public.dictation_practice_items
      set first_response = coalesce(first_response, v_response),
        first_feedback = coalesce(first_feedback, v_feedback),
        first_checked_at = coalesce(first_checked_at, v_now),
        latest_response = v_response, latest_feedback = v_feedback, latest_checked_at = v_now,
        draft = case when (v_response->>'unheard')::boolean then draft else v_response->>'text' end,
        check_count = check_count + 1,
        corrected_after_replay = v_exact and check_count > 0 and replayed_since_check,
        replayed_since_check = false
      where session_id = p_session_id and exercise_item_id = v_item_id;
      update public.dictation_practice_sessions set revision = revision + 1 where id = p_session_id;
      v_extra := jsonb_build_object('feedback', v_feedback);

    when 'replay' then
      if v_item.check_count > 0 and not v_item.replayed_since_check
        and (v_item.latest_feedback->>'exact')::boolean is false
        and (p_input->>'checkCount')::integer = v_item.check_count then
        update public.dictation_practice_items set replayed_since_check = true
        where session_id = p_session_id and exercise_item_id = v_item_id;
        update public.dictation_practice_sessions set revision = revision + 1 where id = p_session_id;
      end if;

    when 'reveal' then
      if v_item.check_count = 0 or
        (v_item.revealed_at is null and (v_item.latest_feedback->>'exact')::boolean) then
        raise exception 'reveal_unavailable';
      end if;

      select jsonb_build_object('line', jsonb_build_object(
        'exercise_item_id', l.exercise_item_id, 'position', l.position,
        'study_text', l.study_text, 'speaker_label', l.speaker_label
      )) into strict v_extra
      from public.dictation_study_lines l
      where l.exercise_id = v_session.exercise_id and l.content_revision = v_session.content_revision
        and l.exercise_item_id = v_item_id;

      if v_item.revealed_at is null then
        update public.dictation_practice_items set revealed_at = v_now
        where session_id = p_session_id and exercise_item_id = v_item_id;
        update public.dictation_practice_sessions set revision = revision + 1 where id = p_session_id;
      end if;

    else raise exception 'invalid_operation';
  end case;

  return app_auth.dictation_practice_state(p_session_id) || v_extra;
end;
$$;

revoke all on function public.publish_dictation_study(uuid, integer, jsonb, boolean),
  public.dictation_practice_available_ids(uuid, uuid[]),
  public.start_dictation_practice(uuid, uuid, text, uuid),
  public.mutate_dictation_practice(uuid, uuid, text, jsonb),
  app_auth.eligible_dictation_practices(uuid, uuid[]),
  app_auth.dictation_practice_state(uuid),
  app_auth.finish_dictation_practice(uuid, boolean)
from public, anon, authenticated;

grant execute on function public.publish_dictation_study(uuid, integer, jsonb, boolean),
  public.dictation_practice_available_ids(uuid, uuid[]),
  public.start_dictation_practice(uuid, uuid, text, uuid),
  public.mutate_dictation_practice(uuid, uuid, text, jsonb),
  app_auth.eligible_dictation_practices(uuid, uuid[]),
  app_auth.dictation_practice_state(uuid),
  app_auth.finish_dictation_practice(uuid, boolean)
to service_role;
grant usage on schema app_auth to service_role;

-- Enable only the tracked, original three-line B1 pilot if it is already seeded.
-- The operator seed workflow can publish it later on a fresh environment.
do $$
declare
  v_pilot record;
  v_lines constant jsonb := '[
    {"position":1,"study_text":"Jasper collects purple shells."},
    {"position":2,"study_text":"Mabel paints quiet villages."},
    {"position":3,"study_text":"Curious neighbours gather plums."}
  ]';
  v_audio_key constant text :=
    'courses/b1-preliminary/LISTENING/listening-dictation-001/audio/6f1c9a30-5b2e-4d18-9a47-3e8c1b7d2042.wav';
begin
  select e.id, e.content_revision into v_pilot
  from public.exercises e
  join public.courses c on c.id = e.course_id
  join public.skills sk on sk.id = e.skill_id
  where c.slug = 'b1-preliminary' and sk.code = 'LISTENING'
    and e.slug = 'listening-dictation-001' and e.exercise_type = 'dictation'
    and e.is_published and e.source_provider = 'original' and e.permission_status = 'owned'
    and (select count(*) from public.exercise_items i where i.exercise_id = e.id) = 3
    and (
      select count(*)
      from public.exercise_items i
      join public.answer_keys k on k.exercise_item_id = i.id
      join public.media_segments s on s.id = i.media_segment_id and s.position = i.position
      join public.media_assets a on a.id = s.media_asset_id
      join jsonb_to_recordset(v_lines) as l(position integer, study_text text)
        on l.position = i.position and l.study_text = k.answer->>'transcript'
      where i.exercise_id = e.id and a.object_key = v_audio_key and a.upload_state = 'ready'
    ) = 3;

  if found then
    perform public.publish_dictation_study(v_pilot.id, v_pilot.content_revision, v_lines, true);
  end if;
end;
$$;
