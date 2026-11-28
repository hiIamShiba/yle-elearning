-- Wave 4 Cutover — Backfill course links, role memberships, legacy R6 completions,
-- and enforce NOT NULL + composite course uniqueness.

-- ---------------------------------------------------------------------------
-- 1. Backfill exercises.course_id
-- ---------------------------------------------------------------------------

-- Unique skill -> course mapping from course_skills
update public.exercises e
set course_id = cs.course_id
from (
  select skill_id, min(course_id::text)::uuid as course_id
  from public.course_skills
  group by skill_id
  having count(distinct course_id) = 1
) cs
where e.course_id is null
  and e.skill_id = cs.skill_id;

-- Single-course installation fallback
do $$
declare
  v_only_course_id uuid;
begin
  if (select count(*) from public.courses) = 1 then
    select id into v_only_course_id from public.courses limit 1;
    update public.exercises
    set course_id = v_only_course_id
    where course_id is null;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Backfill teacher_courses from exercise creators & classroom_groups
-- ---------------------------------------------------------------------------

insert into public.teacher_courses (teacher_id, course_id)
select distinct e.created_by, e.course_id
from public.exercises e
join public.profiles p on p.id = e.created_by
where e.created_by is not null
  and e.course_id is not null
  and p.role = 'teacher'
on conflict (teacher_id, course_id) do nothing;

-- ---------------------------------------------------------------------------
-- 3. Backfill classroom_groups.course_id (and teacher_courses from groups)
-- ---------------------------------------------------------------------------

-- From assigned exercises when all point to one course
update public.classroom_groups g
set course_id = a.course_id
from (
  select ca.group_id, min(e.course_id::text)::uuid as course_id
  from public.classroom_assignments ca
  join public.exercises e on e.id = ca.exercise_id
  where e.course_id is not null
  group by ca.group_id
  having count(distinct e.course_id) = 1
) a
where g.course_id is null
  and g.id = a.group_id;

-- From teacher's unique teacher_courses membership
update public.classroom_groups g
set course_id = tc.course_id
from (
  select teacher_id, min(course_id::text)::uuid as course_id
  from public.teacher_courses
  group by teacher_id
  having count(distinct course_id) = 1
) tc
where g.course_id is null
  and g.teacher_id = tc.teacher_id;

-- Single-course fallback for remaining groups
do $$
declare
  v_only_course_id uuid;
begin
  if (select count(*) from public.courses) = 1 then
    select id into v_only_course_id from public.courses limit 1;
    update public.classroom_groups
    set course_id = v_only_course_id
    where course_id is null;
  end if;
end $$;

insert into public.teacher_courses (teacher_id, course_id)
select distinct g.teacher_id, g.course_id
from public.classroom_groups g
join public.profiles p on p.id = g.teacher_id
where g.course_id is not null
  and p.role = 'teacher'
on conflict (teacher_id, course_id) do nothing;

-- ---------------------------------------------------------------------------
-- 4. Backfill attempts.course_id
-- ---------------------------------------------------------------------------

update public.attempts a
set course_id = e.course_id
from public.exercises e
where a.course_id is null
  and a.exercise_id = e.id
  and e.course_id is not null;

-- ---------------------------------------------------------------------------
-- 5. Backfill active student enrollments
-- ---------------------------------------------------------------------------

insert into public.enrollments (user_id, course_id, status)
select distinct s.user_id, s.course_id, 'active'
from (
  select a.user_id, a.course_id
  from public.attempts a
  where a.course_id is not null
  union
  select sc.user_id, e.course_id
  from public.study_completions sc
  join public.exercises e on e.id = sc.exercise_id
  where e.course_id is not null
  union
  select cm.student_id as user_id, cg.course_id
  from public.classroom_members cm
  join public.classroom_groups cg on cg.id = cm.group_id
  where cg.course_id is not null
) s
join public.profiles p on p.id = s.user_id
where p.role = 'student'
on conflict (user_id, course_id) do update
set status = 'active';

do $$
declare
  v_published_course_id uuid;
begin
  if (select count(*) from public.courses where is_published = true) = 1 then
    select id into v_published_course_id
    from public.courses
    where is_published = true
    limit 1;

    insert into public.enrollments (user_id, course_id, status)
    select p.id, v_published_course_id, 'active'
    from public.profiles p
    where p.role = 'student'
    on conflict (user_id, course_id) do nothing;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Evaluate legacy submitted attempts under R6 completion & review release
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
          pg_catalog.btrim(
            coalesce(
              aa.response->>'selectedOptionId',
              aa.response->>'text',
              ''
            )
          ),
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
      set latest_attempt_id = excluded.latest_attempt_id;
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 7. Enforce NOT NULL course placement & composite course uniqueness
-- ---------------------------------------------------------------------------

do $$
declare
  v_missing_ex integer;
  v_missing_groups integer;
begin
  select count(*)::integer into v_missing_ex from public.exercises where course_id is null;
  select count(*)::integer into v_missing_groups from public.classroom_groups where course_id is null;

  if v_missing_ex > 0 or v_missing_groups > 0 then
    raise exception 'Cutover blocked: % unmapped exercises and % unmapped classroom_groups remain.', v_missing_ex, v_missing_groups;
  end if;
end $$;

alter table public.exercises
  alter column course_id set not null;

alter table public.classroom_groups
  alter column course_id set not null;

drop index if exists public.exercises_course_skill_slug_type_idx;
drop index if exists public.exercises_legacy_null_course_slug_type_idx;

alter table public.exercises
  add constraint exercises_course_skill_slug_type_key
  unique (course_id, skill_id, slug, exercise_type);
