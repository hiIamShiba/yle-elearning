-- Wave 1 Group A — Role workspaces & B1 PET access data foundation (additive)
--
-- Adds explicit course placement, teacher course memberships, server-owned
-- completion & review tables, vocab game session storage, exercise reports,
-- and non-exposed `app_auth` authorization helpers.
--
-- Kept additive here so existing Wave 1 flows remain intact until Wave 2/4 cutover.

-- ---------------------------------------------------------------------------
-- 1. Extend exercises, classroom_groups, and attempts
-- ---------------------------------------------------------------------------

alter table public.exercises
  add column if not exists course_id uuid references public.courses (id) on delete restrict,
  add column if not exists content_revision integer not null default 1;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'exercises_content_revision_positive'
      and conrelid = 'public.exercises'::regclass
  ) then
    alter table public.exercises
      add constraint exercises_content_revision_positive
      check (content_revision >= 1);
  end if;
end $$;

create index if not exists exercises_course_id_idx on public.exercises (course_id);

-- Allow the same (skill_id, slug, exercise_type) across distinct courses while
-- keeping uniqueness inside each course (and for unmapped legacy rows before cutover).
alter table public.exercises drop constraint if exists exercises_skill_slug_type_key;

create unique index if not exists exercises_course_skill_slug_type_idx
  on public.exercises (course_id, skill_id, slug, exercise_type)
  where course_id is not null;

create unique index if not exists exercises_legacy_null_course_slug_type_idx
  on public.exercises (skill_id, slug, exercise_type)
  where course_id is null;

alter table public.classroom_groups
  add column if not exists course_id uuid references public.courses (id) on delete restrict;

create index if not exists classroom_groups_course_id_idx on public.classroom_groups (course_id);

alter table public.attempts
  add column if not exists course_id uuid references public.courses (id) on delete set null,
  add column if not exists exercise_version integer not null default 1,
  add column if not exists is_completed boolean not null default false,
  add column if not exists review_unlocked boolean not null default false,
  add column if not exists completion_evidence jsonb;

create index if not exists attempts_course_id_idx on public.attempts (course_id);
create index if not exists attempts_course_user_submitted_idx
  on public.attempts (course_id, user_id, submitted_at desc);

-- Track exercise content revisions whenever parts, items, or answer keys change on a draft.
create function public.bump_exercise_content_revision()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_exercise_id uuid;
begin
  if tg_table_name in ('exercise_parts', 'exercise_items') then
    v_exercise_id := case when tg_op = 'DELETE' then old.exercise_id else new.exercise_id end;
  else
    select i.exercise_id into v_exercise_id
    from public.exercise_items i
    where i.id = case when tg_op = 'DELETE' then old.exercise_item_id else new.exercise_item_id end;
  end if;

  if v_exercise_id is not null then
    update public.exercises
    set content_revision = content_revision + 1
    where id = v_exercise_id and not is_published;
  end if;

  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;

revoke all on function public.bump_exercise_content_revision() from public, anon, authenticated;
grant execute on function public.bump_exercise_content_revision() to service_role;

create trigger exercise_parts_bump_revision
  after insert or update or delete on public.exercise_parts
  for each row execute function public.bump_exercise_content_revision();

create trigger exercise_items_bump_revision
  after insert or update or delete on public.exercise_items
  for each row execute function public.bump_exercise_content_revision();

create trigger answer_keys_bump_revision
  after insert or update or delete on public.answer_keys
  for each row execute function public.bump_exercise_content_revision();

-- ---------------------------------------------------------------------------
-- 2. teacher_courses (course assignments for teachers)
-- ---------------------------------------------------------------------------

create table public.teacher_courses (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  course_id uuid not null references public.courses (id) on delete cascade,
  assigned_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint teacher_courses_teacher_course_key unique (teacher_id, course_id)
);

create index teacher_courses_course_id_idx on public.teacher_courses (course_id);

create function public.guard_teacher_course_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = new.teacher_id and p.role = 'teacher'
  ) then
    raise exception 'Only teacher accounts can be assigned to a course.';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_teacher_course_role() from public, anon, authenticated;
grant execute on function public.guard_teacher_course_role() to authenticated, service_role;

create trigger teacher_courses_guard_role
  before insert or update on public.teacher_courses
  for each row execute function public.guard_teacher_course_role();

alter table public.teacher_courses enable row level security;

create policy teacher_courses_select_own
  on public.teacher_courses for select to authenticated
  using (teacher_id = (select auth.uid()));

create policy teacher_courses_admin_all
  on public.teacher_courses for all to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin'
  ))
  with check (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin'
  ));

revoke all on table public.teacher_courses from public, anon, authenticated;
grant select, insert, delete on table public.teacher_courses to authenticated;
grant all on table public.teacher_courses to service_role;

-- ---------------------------------------------------------------------------
-- 3. Non-exposed authorization helper schema (`app_auth`)
-- ---------------------------------------------------------------------------

create schema if not exists app_auth;

revoke all on schema app_auth from public, anon, authenticated;
grant usage on schema app_auth to authenticated, service_role;

create function app_auth.current_user_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.profiles p
  where p.id = (select auth.uid());
$$;

create function app_auth.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin'
  );
$$;

create function app_auth.is_teacher_for_course(p_course_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_course_id is not null and exists (
    select 1
    from public.profiles p
    join public.teacher_courses tc on tc.teacher_id = p.id
    where p.id = (select auth.uid())
      and p.role = 'teacher'
      and tc.course_id = p_course_id
  );
$$;

create function app_auth.is_staff_for_course(p_course_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and (
    app_auth.is_admin() or app_auth.is_teacher_for_course(p_course_id)
  );
$$;

create function app_auth.is_enrolled_in_course(p_course_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_course_id is not null and (select auth.uid()) is not null and exists (
    select 1
    from public.enrollments e
    where e.user_id = (select auth.uid())
      and e.course_id = p_course_id
      and e.status = 'active'
  );
$$;

create function app_auth.can_access_course_content(p_course_id uuid, p_is_published boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and (
    app_auth.is_admin()
    or app_auth.is_teacher_for_course(p_course_id)
    or (coalesce(p_is_published, false) and app_auth.is_enrolled_in_course(p_course_id))
  );
$$;

create function app_auth.can_teacher_view_student_course_results(p_student_id uuid, p_course_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_student_id is not null and p_course_id is not null and (
    app_auth.is_admin()
    or (
      app_auth.is_teacher_for_course(p_course_id)
      and exists (
        select 1
        from public.classroom_groups g
        join public.classroom_members m on m.group_id = g.id
        where g.teacher_id = (select auth.uid())
          and g.course_id = p_course_id
          and m.student_id = p_student_id
      )
    )
  );
$$;

revoke all on function
  app_auth.current_user_role(),
  app_auth.is_admin(),
  app_auth.is_teacher_for_course(uuid),
  app_auth.is_staff_for_course(uuid),
  app_auth.is_enrolled_in_course(uuid),
  app_auth.can_access_course_content(uuid, boolean),
  app_auth.can_teacher_view_student_course_results(uuid, uuid)
from public, anon;

grant execute on function
  app_auth.current_user_role(),
  app_auth.is_admin(),
  app_auth.is_teacher_for_course(uuid),
  app_auth.is_staff_for_course(uuid),
  app_auth.is_enrolled_in_course(uuid),
  app_auth.can_access_course_content(uuid, boolean),
  app_auth.can_teacher_view_student_course_results(uuid, uuid)
to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. exercise_completions & attempt_item_reviews (server-written only)
-- ---------------------------------------------------------------------------

create table public.exercise_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  course_id uuid references public.courses (id) on delete set null,
  exercise_version integer not null check (exercise_version >= 1),
  first_attempt_id uuid not null references public.attempts (id) on delete cascade,
  latest_attempt_id uuid not null references public.attempts (id) on delete cascade,
  completed_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint exercise_completions_user_ex_ver_key unique (user_id, exercise_id, exercise_version)
);

create index exercise_completions_user_ex_idx
  on public.exercise_completions (user_id, exercise_id);
create index exercise_completions_course_user_idx
  on public.exercise_completions (course_id, user_id);

create trigger exercise_completions_set_updated_at
  before update on public.exercise_completions
  for each row execute function public.set_updated_at();

alter table public.exercise_completions enable row level security;

create policy exercise_completions_select_own
  on public.exercise_completions for select to authenticated
  using (user_id = (select auth.uid()));

create policy exercise_completions_select_admin
  on public.exercise_completions for select to authenticated
  using (app_auth.is_admin());

create policy exercise_completions_select_teacher_scoped
  on public.exercise_completions for select to authenticated
  using (app_auth.can_teacher_view_student_course_results(user_id, course_id));

revoke all on table public.exercise_completions from public, anon, authenticated;
grant select on table public.exercise_completions to authenticated;
grant all on table public.exercise_completions to service_role;

create table public.attempt_item_reviews (
  attempt_id uuid not null references public.attempts (id) on delete cascade,
  exercise_item_id uuid not null references public.exercise_items (id) on delete cascade,
  feedback jsonb not null,
  created_at timestamptz not null default now(),
  primary key (attempt_id, exercise_item_id)
);

create index attempt_item_reviews_attempt_id_idx
  on public.attempt_item_reviews (attempt_id);

alter table public.attempt_item_reviews enable row level security;

-- Students can read saved item review feedback ONLY once the server has unlocked review for that attempt.
create policy attempt_item_reviews_select_own_unlocked
  on public.attempt_item_reviews for select to authenticated
  using (exists (
    select 1 from public.attempts a
    where a.id = attempt_item_reviews.attempt_id
      and a.user_id = (select auth.uid())
      and a.review_unlocked = true
  ));

create policy attempt_item_reviews_select_admin
  on public.attempt_item_reviews for select to authenticated
  using (app_auth.is_admin());

create policy attempt_item_reviews_select_teacher_scoped
  on public.attempt_item_reviews for select to authenticated
  using (exists (
    select 1 from public.attempts a
    where a.id = attempt_item_reviews.attempt_id
      and a.review_unlocked = true
      and app_auth.can_teacher_view_student_course_results(a.user_id, a.course_id)
  ));

revoke all on table public.attempt_item_reviews from public, anon, authenticated;
grant select on table public.attempt_item_reviews to authenticated;
grant all on table public.attempt_item_reviews to service_role;

-- ---------------------------------------------------------------------------
-- 5. vocab_game_sessions (server-only scored vocab game mapping)
-- ---------------------------------------------------------------------------

create table public.vocab_game_sessions (
  attempt_id uuid primary key references public.attempts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  game_mode text not null check (game_mode in ('choose_meaning', 'type_word')),
  prompt_item_ids uuid[] not null,
  option_mappings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.vocab_game_sessions enable row level security;
revoke all on table public.vocab_game_sessions from public, anon, authenticated;
grant all on table public.vocab_game_sessions to service_role;

create policy vocab_game_sessions_service
  on public.vocab_game_sessions for all to service_role
  using (true) with check (true);

-- ---------------------------------------------------------------------------
-- 6. exercise_reports (admin -> teacher inbox & lifecycle)
-- ---------------------------------------------------------------------------

create table public.exercise_reports (
  id uuid primary key default gen_random_uuid(),
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  course_id uuid references public.courses (id) on delete set null,
  sender_id uuid references public.profiles (id) on delete set null,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null check (length(trim(reason)) between 1 and 2000),
  status text not null default 'open' check (status in ('open', 'acknowledged', 'resolved')),
  request_key text unique,
  acknowledged_at timestamptz,
  resolved_at timestamptz,
  resolution_note text check (resolution_note is null or length(trim(resolution_note)) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index exercise_reports_recipient_status_idx
  on public.exercise_reports (recipient_id, status, created_at desc);
create index exercise_reports_exercise_id_idx
  on public.exercise_reports (exercise_id, created_at desc);
create index exercise_reports_sender_id_idx
  on public.exercise_reports (sender_id, created_at desc);

create trigger exercise_reports_set_updated_at
  before update on public.exercise_reports
  for each row execute function public.set_updated_at();

create function public.guard_exercise_report_workflow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if not exists (
      select 1 from public.profiles p where p.id = new.recipient_id and p.role = 'teacher'
    ) then
      raise exception 'Report recipient must be a teacher account.';
    end if;
    if new.status <> 'open' then
      raise exception 'New reports must start in open status.';
    end if;
    select e.course_id into new.course_id from public.exercises e where e.id = new.exercise_id;
    return new;
  end if;

  -- UPDATE: enforce forward lifecycle transitions
  if new.status is distinct from old.status then
    if old.status = 'open' and new.status = 'acknowledged' then
      new.acknowledged_at := coalesce(new.acknowledged_at, now());
    elsif old.status in ('open', 'acknowledged') and new.status = 'resolved' then
      new.acknowledged_at := coalesce(old.acknowledged_at, now());
      new.resolved_at := coalesce(new.resolved_at, now());
    else
      raise exception 'Invalid report status transition from % to %.', old.status, new.status;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_exercise_report_workflow() from public, anon, authenticated;
grant execute on function public.guard_exercise_report_workflow() to authenticated, service_role;

create trigger exercise_reports_guard_workflow
  before insert or update on public.exercise_reports
  for each row execute function public.guard_exercise_report_workflow();

alter table public.exercise_reports enable row level security;

create policy exercise_reports_select_recipient
  on public.exercise_reports for select to authenticated
  using (recipient_id = (select auth.uid()) and app_auth.current_user_role() = 'teacher');

create policy exercise_reports_select_admin
  on public.exercise_reports for select to authenticated
  using (app_auth.is_admin());

create policy exercise_reports_insert_admin
  on public.exercise_reports for insert to authenticated
  with check (
    app_auth.is_admin()
    and sender_id = (select auth.uid())
  );

create policy exercise_reports_update_recipient
  on public.exercise_reports for update to authenticated
  using (recipient_id = (select auth.uid()) and app_auth.current_user_role() = 'teacher')
  with check (recipient_id = (select auth.uid()) and app_auth.current_user_role() = 'teacher');

create policy exercise_reports_update_admin
  on public.exercise_reports for update to authenticated
  using (app_auth.is_admin())
  with check (app_auth.is_admin());

revoke all on table public.exercise_reports from public, anon, authenticated;
grant select, insert on table public.exercise_reports to authenticated;
grant update (status, acknowledged_at, resolved_at, resolution_note) on table public.exercise_reports to authenticated;
grant all on table public.exercise_reports to service_role;
