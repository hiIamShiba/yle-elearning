-- Classroom records are private to the owning teacher and their learners.
create table public.classroom_groups (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id),
  name text not null check (length(trim(name)) between 1 and 120),
  created_at timestamptz not null default now()
);
create table public.classroom_members (
  group_id uuid not null references public.classroom_groups(id) on delete cascade,
  student_id uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  primary key (group_id, student_id)
);
create table public.classroom_assignments (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.classroom_groups(id),
  exercise_id uuid not null references public.exercises(id),
  created_at timestamptz not null default now()
);
create index classroom_groups_teacher_idx on public.classroom_groups(teacher_id);
create index classroom_members_student_idx on public.classroom_members(student_id);
create index classroom_assignments_group_idx on public.classroom_assignments(group_id);
create index classroom_assignments_exercise_idx on public.classroom_assignments(exercise_id);
alter table public.attempts add column assignment_id uuid references public.classroom_assignments(id);
create index attempts_assignment_student_submitted_idx on public.attempts(assignment_id, user_id, submitted_at desc) where submitted_at is not null;

alter table public.classroom_groups enable row level security;
alter table public.classroom_members enable row level security;
alter table public.classroom_assignments enable row level security;
revoke all on public.classroom_groups, public.classroom_members, public.classroom_assignments from public, anon, authenticated;
grant select, insert on public.classroom_groups, public.classroom_assignments to authenticated;
grant select on public.classroom_members to authenticated;
grant all on public.classroom_groups, public.classroom_members, public.classroom_assignments to service_role;

-- Membership reads are own-only to avoid exposing classmates to students and to
-- avoid recursive policies. The owner sees names through the restricted RPC below.
create policy classroom_members_own on public.classroom_members for select to authenticated
  using (student_id = (select auth.uid()));
create policy classroom_groups_read on public.classroom_groups for select to authenticated
  using ((teacher_id = (select auth.uid()) and exists (select 1 from public.profiles owner_profile where owner_profile.id = (select auth.uid()) and owner_profile.role in ('teacher', 'admin'))) or exists (
    select 1 from public.classroom_members m where m.group_id = id and m.student_id = (select auth.uid())
  ));
create policy classroom_groups_create on public.classroom_groups for insert to authenticated
  with check (teacher_id = (select auth.uid()) and exists (
    select 1 from public.profiles p where p.id = (select auth.uid()) and p.role in ('teacher', 'admin')
  ));
create policy classroom_assignments_read on public.classroom_assignments for select to authenticated
  using (exists (select 1 from public.classroom_groups g where g.id = group_id));
create policy classroom_assignments_create on public.classroom_assignments for insert to authenticated
  with check (exists (select 1 from public.classroom_groups g where g.id = group_id and g.teacher_id = (select auth.uid()) and exists (select 1 from public.profiles owner_profile where owner_profile.id = (select auth.uid()) and owner_profile.role in ('teacher', 'admin')))
    and exists (select 1 from public.exercises e where e.id = exercise_id and e.is_published and e.exercise_type = 'dictation' and e.permission_status in ('owned', 'licensed', 'permission-granted')));

-- These tightly scoped functions expose neither profiles nor attempts generally.
-- They always check the actual caller, fix search_path, and return only fields
-- needed for the teacher's classroom. No anonymous execution is permitted.
create function public.classroom_group_roster(p_group_id uuid)
returns table(student_id uuid, display_name text)
language sql stable security definer set search_path = ''
as $$
  select m.student_id, coalesce(nullif(trim(p.display_name), ''), u.email, 'Student')
  from public.classroom_members m
  join public.profiles p on p.id = m.student_id
  join auth.users u on u.id = m.student_id
  join public.classroom_groups g on g.id = m.group_id
  where g.id = p_group_id and g.teacher_id = (select auth.uid()) and exists (select 1 from public.profiles owner_profile where owner_profile.id = (select auth.uid()) and owner_profile.role in ('teacher', 'admin'))
  order by p.display_name nulls last, m.student_id;
$$;
create function public.classroom_roster(p_assignment_id uuid)
returns table(student_id uuid, display_name text, score numeric, max_score numeric, submitted_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select m.student_id, coalesce(nullif(trim(p.display_name), ''), u.email, 'Student'), latest.score, latest.max_score, latest.submitted_at
  from public.classroom_assignments ca
  join public.classroom_groups g on g.id = ca.group_id
  join public.classroom_members m on m.group_id = g.id
  join public.profiles p on p.id = m.student_id
  join auth.users u on u.id = m.student_id
  left join lateral (
    select a.score, a.max_score, a.submitted_at from public.attempts a
    where a.assignment_id = ca.id and a.user_id = m.student_id and a.submitted_at is not null
    order by a.submitted_at desc, a.id desc limit 1
  ) latest on true
  where ca.id = p_assignment_id and g.teacher_id = (select auth.uid()) and exists (select 1 from public.profiles owner_profile where owner_profile.id = (select auth.uid()) and owner_profile.role in ('teacher', 'admin'))
  order by p.display_name nulls last, m.student_id;
$$;
create function public.add_classroom_member(p_group_id uuid, p_student_email text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_student_id uuid;
begin
  if not exists (select 1 from public.classroom_groups g where g.id = p_group_id and g.teacher_id = (select auth.uid()) and exists (select 1 from public.profiles owner_profile where owner_profile.id = (select auth.uid()) and owner_profile.role in ('teacher', 'admin'))) then
    raise exception 'Unable to add learner';
  end if;
  select p.id into v_student_id from public.profiles p join auth.users u on u.id = p.id
  where p.role = 'student' and lower(u.email) = lower(trim(p_student_email));
  if v_student_id is null then raise exception 'Unable to add learner'; end if;
  insert into public.classroom_members(group_id, student_id) values (p_group_id, v_student_id)
  on conflict (group_id, student_id) do nothing;
  return true;
end;
$$;
revoke all on function public.classroom_group_roster(uuid), public.classroom_roster(uuid), public.add_classroom_member(uuid, text) from public, anon;
grant execute on function public.classroom_group_roster(uuid), public.classroom_roster(uuid), public.add_classroom_member(uuid, text) to authenticated;
