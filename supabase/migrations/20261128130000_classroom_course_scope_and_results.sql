-- Wave 3 Group G — Course-scoped classroom groups, PET assignments, and staff results
--
-- Scopes groups to courses and teacher assignments, enables all 6 exercise types
-- for classroom assignment, enforces active course enrollment for group membership,
-- and provides course-scoped staff result & submitted-answer detail RPCs.

drop policy if exists classroom_groups_read on public.classroom_groups;
drop policy if exists classroom_groups_create on public.classroom_groups;
drop policy if exists classroom_assignments_read on public.classroom_assignments;
drop policy if exists classroom_assignments_create on public.classroom_assignments;

create policy classroom_groups_select
  on public.classroom_groups for select to authenticated
  using (
    app_auth.is_admin()
    or (
      teacher_id = (select auth.uid())
      and app_auth.is_teacher_for_course(course_id)
    )
    or (
      app_auth.is_enrolled_in_course(course_id)
      and exists (
        select 1 from public.classroom_members m
        where m.group_id = id and m.student_id = (select auth.uid())
      )
    )
  );

create policy classroom_groups_insert
  on public.classroom_groups for insert to authenticated
  with check (
    course_id is not null
    and (
      app_auth.is_admin()
      or (
        teacher_id = (select auth.uid())
        and app_auth.is_teacher_for_course(course_id)
      )
    )
  );

create policy classroom_assignments_select
  on public.classroom_assignments for select to authenticated
  using (exists (
    select 1 from public.classroom_groups g
    where g.id = group_id
  ));

create policy classroom_assignments_insert
  on public.classroom_assignments for insert to authenticated
  with check (
    exists (
      select 1 from public.classroom_groups g
      where g.id = group_id
        and (
          app_auth.is_admin()
          or (g.teacher_id = (select auth.uid()) and app_auth.is_teacher_for_course(g.course_id))
        )
        and exists (
          select 1 from public.exercises e
          where e.id = exercise_id
            and e.course_id = g.course_id
            and e.is_published
            and e.exercise_type in (
              'dictation', 'vocab_deck', 'grammar_lesson', 'grammar_bank', 'reading_test', 'listening_test'
            )
            and e.permission_status in ('owned', 'licensed', 'permission-granted')
        )
    )
  );

-- Extend assigned-exercise immutability trigger to exercise_parts as well.
create or replace function public.guard_assigned_dictation() returns trigger
language plpgsql security definer set search_path = '' as $$
declare exercise uuid; published boolean;
begin
  if tg_table_name = 'classroom_assignments' then
    select e.is_published into published from public.exercises e where e.id = new.exercise_id for update;
    if not coalesce(published, false) then raise exception 'exercise unavailable'; end if;
    return new;
  elsif tg_table_name in ('exercise_items', 'exercise_parts') then
    exercise := case when tg_op = 'DELETE' then old.exercise_id else new.exercise_id end;
  else
    select i.exercise_id into exercise from public.exercise_items i where i.id = case when tg_op = 'DELETE' then old.exercise_item_id else new.exercise_item_id end;
  end if;
  perform 1 from public.exercises e where e.id = exercise for update;
  if exists (select 1 from public.classroom_assignments a where a.exercise_id = exercise) then
    raise exception 'Assigned exercises cannot be edited';
  end if;
  if tg_op = 'DELETE' then return old; else return new; end if;
end $$;

drop trigger if exists part_assigned_guard on public.exercise_parts;
create trigger part_assigned_guard
  before insert or update or delete on public.exercise_parts
  for each row execute function public.guard_assigned_dictation();

-- Require active course enrollment before adding a learner to a course group.
create or replace function public.add_classroom_member(p_group_id uuid, p_student_email text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_student_id uuid;
  v_course_id uuid;
begin
  select g.course_id into v_course_id
  from public.classroom_groups g
  where g.id = p_group_id
    and (
      app_auth.is_admin()
      or (g.teacher_id = (select auth.uid()) and app_auth.is_teacher_for_course(g.course_id))
    );

  if v_course_id is null then
    raise exception 'Unable to add learner';
  end if;

  select p.id into v_student_id
  from public.profiles p
  join auth.users u on u.id = p.id
  join public.enrollments en on en.user_id = p.id and en.course_id = v_course_id and en.status = 'active'
  where p.role = 'student'
    and lower(u.email) = lower(trim(p_student_email));

  if v_student_id is null then
    raise exception 'Unable to add learner';
  end if;

  insert into public.classroom_members(group_id, student_id)
  values (p_group_id, v_student_id)
  on conflict (group_id, student_id) do nothing;

  return true;
end;
$$;

create or replace function public.classroom_group_roster(p_group_id uuid)
returns table(student_id uuid, display_name text)
language sql stable security definer set search_path = ''
as $$
  select m.student_id, coalesce(nullif(trim(p.display_name), ''), u.email, 'Student')
  from public.classroom_members m
  join public.profiles p on p.id = m.student_id
  join auth.users u on u.id = m.student_id
  join public.classroom_groups g on g.id = m.group_id
  where g.id = p_group_id
    and (
      app_auth.is_admin()
      or (g.teacher_id = (select auth.uid()) and app_auth.is_teacher_for_course(g.course_id))
    )
  order by p.display_name nulls last, m.student_id;
$$;

drop function if exists public.classroom_roster(uuid);

create function public.classroom_roster(p_assignment_id uuid)
returns table(
  student_id uuid,
  display_name text,
  score numeric,
  max_score numeric,
  submitted_at timestamptz,
  latest_attempt_id uuid,
  is_completed boolean,
  study_completed_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select
    m.student_id,
    coalesce(nullif(trim(p.display_name), ''), u.email, 'Student'),
    latest.score,
    latest.max_score,
    latest.submitted_at,
    latest.id as latest_attempt_id,
    coalesce(latest.is_completed, false) as is_completed,
    study.completed_at as study_completed_at
  from public.classroom_assignments ca
  join public.classroom_groups g on g.id = ca.group_id
  join public.classroom_members m on m.group_id = g.id
  join public.profiles p on p.id = m.student_id
  join auth.users u on u.id = m.student_id
  left join lateral (
    select a.id, a.score, a.max_score, a.submitted_at, a.is_completed
    from public.attempts a
    where a.assignment_id = ca.id
      and a.user_id = m.student_id
      and a.submitted_at is not null
    order by a.submitted_at desc, a.id desc
    limit 1
  ) latest on true
  left join lateral (
    select sc.completed_at
    from public.study_completions sc
    where sc.exercise_id = ca.exercise_id
      and sc.user_id = m.student_id
    order by sc.completed_at desc
    limit 1
  ) study on true
  where ca.id = p_assignment_id
    and (
      app_auth.is_admin()
      or (g.teacher_id = (select auth.uid()) and app_auth.is_teacher_for_course(g.course_id))
    )
  order by p.display_name nulls last, m.student_id;
$$;

revoke all on function public.classroom_roster(uuid) from public, anon;
grant execute on function public.classroom_roster(uuid) to authenticated;

create function public.classroom_course_results(
  p_course_id uuid default null,
  p_group_id uuid default null
)
returns table(
  result_id uuid,
  source_kind text,
  attempt_id uuid,
  assignment_id uuid,
  group_id uuid,
  group_name text,
  course_id uuid,
  course_name text,
  exercise_id uuid,
  exercise_title text,
  exercise_type text,
  student_id uuid,
  student_name text,
  score numeric,
  max_score numeric,
  is_completed boolean,
  review_unlocked boolean,
  occurred_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  with visible_students as (
    select distinct on (g.course_id, m.student_id, g.id)
      g.id as group_id,
      g.name as group_name,
      g.course_id,
      m.student_id
    from public.classroom_groups g
    join public.classroom_members m on m.group_id = g.id
    where (p_course_id is null or g.course_id = p_course_id)
      and (p_group_id is null or g.id = p_group_id)
      and (
        app_auth.is_admin()
        or (g.teacher_id = (select auth.uid()) and app_auth.is_teacher_for_course(g.course_id))
      )
  ),
  scored_rows as (
    select
      a.id as result_id,
      case when a.assignment_id is not null then 'assignment' else 'independent' end as source_kind,
      a.id as attempt_id,
      a.assignment_id,
      coalesce(ca.group_id, vs_match.group_id) as group_id,
      coalesce(cg.name, vs_match.group_name) as group_name,
      a.course_id,
      c.name as course_name,
      a.exercise_id,
      e.title as exercise_title,
      e.exercise_type,
      a.user_id as student_id,
      coalesce(nullif(trim(p.display_name), ''), u.email, 'Student') as student_name,
      a.score,
      a.max_score,
      a.is_completed,
      a.review_unlocked,
      coalesce(a.submitted_at, a.started_at) as occurred_at
    from public.attempts a
    join public.exercises e on e.id = a.exercise_id
    join public.courses c on c.id = a.course_id
    join public.profiles p on p.id = a.user_id
    join auth.users u on u.id = a.user_id
    left join public.classroom_assignments ca on ca.id = a.assignment_id
    left join public.classroom_groups cg on cg.id = ca.group_id
    left join lateral (
      select vs.group_id, vs.group_name
      from visible_students vs
      where vs.student_id = a.user_id and vs.course_id = a.course_id
      order by vs.group_name, vs.group_id
      limit 1
    ) vs_match on true
    where a.submitted_at is not null
      and (p_course_id is null or a.course_id = p_course_id)
      and (
        p_group_id is null
        or ca.group_id = p_group_id
        or (a.assignment_id is null and exists (
          select 1 from visible_students vs2
          where vs2.group_id = p_group_id and vs2.student_id = a.user_id and vs2.course_id = a.course_id
        ))
      )
      and (
        app_auth.is_admin()
        or (
          a.assignment_id is not null
          and cg.teacher_id = (select auth.uid())
          and cg.course_id = a.course_id
          and app_auth.is_teacher_for_course(a.course_id)
        )
        or (
          a.assignment_id is null
          and app_auth.can_teacher_view_student_course_results(a.user_id, a.course_id)
        )
      )
  ),
  study_rows as (
    select
      sc.id as result_id,
      'study'::text as source_kind,
      null::uuid as attempt_id,
      null::uuid as assignment_id,
      vs_match.group_id,
      vs_match.group_name,
      e.course_id,
      c.name as course_name,
      sc.exercise_id,
      e.title as exercise_title,
      e.exercise_type,
      sc.user_id as student_id,
      coalesce(nullif(trim(p.display_name), ''), u.email, 'Student') as student_name,
      null::numeric as score,
      null::numeric as max_score,
      false as is_completed,
      false as review_unlocked,
      sc.completed_at as occurred_at
    from public.study_completions sc
    join public.exercises e on e.id = sc.exercise_id
    join public.courses c on c.id = e.course_id
    join public.profiles p on p.id = sc.user_id
    join auth.users u on u.id = sc.user_id
    left join lateral (
      select vs.group_id, vs.group_name
      from visible_students vs
      where vs.student_id = sc.user_id and vs.course_id = e.course_id
      order by vs.group_name, vs.group_id
      limit 1
    ) vs_match on true
    where (p_course_id is null or e.course_id = p_course_id)
      and (
        p_group_id is null
        or exists (
          select 1 from visible_students vs2
          where vs2.group_id = p_group_id and vs2.student_id = sc.user_id and vs2.course_id = e.course_id
        )
      )
      and (
        app_auth.is_admin()
        or app_auth.can_teacher_view_student_course_results(sc.user_id, e.course_id)
      )
  )
  select * from scored_rows
  union all
  select * from study_rows
  order by occurred_at desc, result_id desc;
$$;

revoke all on function public.classroom_course_results(uuid, uuid) from public, anon;
grant execute on function public.classroom_course_results(uuid, uuid) to authenticated;

create function public.classroom_student_attempt_detail(p_attempt_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_attempt public.attempts%rowtype;
  v_exercise jsonb;
  v_student jsonb;
  v_answers jsonb;
begin
  select * into v_attempt
  from public.attempts a
  where a.id = p_attempt_id;

  if not found then
    return null;
  end if;

  if not (
    app_auth.is_admin()
    or (
      v_attempt.assignment_id is not null
      and exists (
        select 1
        from public.classroom_assignments ca
        join public.classroom_groups g on g.id = ca.group_id
        where ca.id = v_attempt.assignment_id
          and g.teacher_id = (select auth.uid())
          and g.course_id = v_attempt.course_id
          and app_auth.is_teacher_for_course(v_attempt.course_id)
      )
    )
    or app_auth.can_teacher_view_student_course_results(v_attempt.user_id, v_attempt.course_id)
  ) then
    return null;
  end if;

  select jsonb_build_object(
    'id', e.id,
    'title', e.title,
    'exercise_type', e.exercise_type,
    'course_id', e.course_id,
    'course_name', c.name
  )
  into v_exercise
  from public.exercises e
  left join public.courses c on c.id = e.course_id
  where e.id = v_attempt.exercise_id;

  select jsonb_build_object(
    'id', p.id,
    'display_name', coalesce(nullif(trim(p.display_name), ''), u.email, 'Student'),
    'email', u.email
  )
  into v_student
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = v_attempt.user_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', aa.id,
    'exercise_item_id', aa.exercise_item_id,
    'position', i.position,
    'prompt', i.prompt,
    'item_kind', i.item_kind,
    'response', aa.response,
    'is_correct', aa.is_correct,
    'score', aa.score,
    'answered_at', aa.answered_at,
    'feedback', air.feedback
  ) order by i.position, aa.answered_at, aa.id), '[]'::jsonb)
  into v_answers
  from public.attempt_answers aa
  join public.exercise_items i on i.id = aa.exercise_item_id
  left join public.attempt_item_reviews air
    on air.attempt_id = aa.attempt_id and air.exercise_item_id = aa.exercise_item_id
  where aa.attempt_id = v_attempt.id;

  return jsonb_build_object(
    'attempt', jsonb_build_object(
      'id', v_attempt.id,
      'exercise_id', v_attempt.exercise_id,
      'course_id', v_attempt.course_id,
      'assignment_id', v_attempt.assignment_id,
      'started_at', v_attempt.started_at,
      'submitted_at', v_attempt.submitted_at,
      'score', v_attempt.score,
      'max_score', v_attempt.max_score,
      'is_completed', v_attempt.is_completed,
      'review_unlocked', v_attempt.review_unlocked,
      'finalization_reason', v_attempt.finalization_reason,
      'source_kind', case when v_attempt.assignment_id is not null then 'assignment' else 'independent' end
    ),
    'exercise', v_exercise,
    'student', v_student,
    'answers', v_answers
  );
end $$;

revoke all on function public.classroom_student_attempt_detail(uuid) from public, anon;
grant execute on function public.classroom_student_attempt_detail(uuid) to authenticated;
