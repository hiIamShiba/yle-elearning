-- Phase 01 — catalog
--
-- courses, skills, course_skills.
--
-- Privilege model: Postgres has no per-application role, so `authenticated` holds
-- table-level write grants on the tables teachers manage and RLS policies decide
-- which rows those writes may touch. Grants are coarse; RLS is the row boundary.
-- See AGENTS.md section 6.

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  level text,
  description text,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.courses is
  'A course of study. is_published gates student and anonymous visibility; draft content stays invisible until published.';

create table public.skills (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null
);

comment on table public.skills is
  'Reference data shared across every course. Read-only to the application; seeded, not user-managed.';

create table public.course_skills (
  course_id uuid not null references public.courses (id) on delete cascade,
  skill_id uuid not null references public.skills (id) on delete cascade,
  primary key (course_id, skill_id)
);

-- The composite primary key covers lookups by course_id; this covers the reverse
-- direction, which every skills->courses query needs.
create index course_skills_skill_id_idx on public.course_skills (skill_id);

create trigger courses_set_updated_at
  before update on public.courses
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.courses enable row level security;
alter table public.skills enable row level security;
alter table public.course_skills enable row level security;

-- The staff check below reads public.profiles filtered to auth.uid(), which only
-- ever matches the caller's own row. That row is already visible to them under
-- profiles_select_own, so no recursion and no security definer helper is needed.
-- See specs/auth-and-data-model.md section 3.1.

-- courses: the catalog is the marketing surface, so published rows are readable
-- even signed out. Drafts are staff-only.
create policy courses_select_published
  on public.courses
  for select
  to anon, authenticated
  using (is_published);

create policy courses_select_staff
  on public.courses
  for select
  to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('teacher', 'admin')
  ));

create policy courses_insert_staff
  on public.courses
  for insert
  to authenticated
  with check (exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('teacher', 'admin')
  ));

create policy courses_update_staff
  on public.courses
  for update
  to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('teacher', 'admin')
  ))
  with check (exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role in ('teacher', 'admin')
  ));

-- Deleting a course cascades to exercises, so it stays admin-only even though
-- teachers may edit content.
create policy courses_delete_admin
  on public.courses
  for delete
  to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  ));

-- skills: reference data, no content gating.
create policy skills_select_all
  on public.skills
  for select
  to anon, authenticated
  using (true);

-- course_skills: visible exactly when its parent course is published.
create policy course_skills_select_via_course
  on public.course_skills
  for select
  to anon, authenticated
  using (exists (
    select 1 from public.courses c
    where c.id = course_skills.course_id and c.is_published
  ));

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on table public.courses, public.skills, public.course_skills from anon, authenticated;

grant select on table public.courses, public.skills, public.course_skills to anon, authenticated;
grant insert, update, delete on table public.courses to authenticated;

grant all on table public.courses, public.skills, public.course_skills to service_role;
