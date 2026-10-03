-- Phase 01 — learning records
--
-- enrollments, attempts, attempt_answers.
--
-- These are the tables a student can write to, so the privilege split here is the
-- one that matters most. Per docs/security.md "Anti-cheating baseline": the server
-- computes the final score. A student may record *what they answered*, never the
-- verdict.
--
-- Column grants enforce that. A row policy limits which rows a student may touch;
-- only column grants stop them writing is_correct, score, or submitted_at on their
-- own attempt. Both layers are present, for the same reason as profiles.role.

create table public.enrollments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  course_id uuid not null references public.courses (id) on delete cascade,
  -- Plain text, not an enum or CHECK: the lifecycle states are still moving.
  status text not null default 'active',
  created_at timestamptz not null default now(),
  constraint enrollments_user_course_key unique (user_id, course_id)
);

create index enrollments_course_id_idx on public.enrollments (course_id);

create table public.attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  score numeric,
  max_score numeric,
  metadata jsonb,
  constraint attempts_score_within_max check (
    score is null or max_score is null or score <= max_score
  )
);

create index attempts_user_id_idx on public.attempts (user_id);
create index attempts_exercise_id_idx on public.attempts (exercise_id);

create table public.attempt_answers (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.attempts (id) on delete cascade,
  exercise_item_id uuid not null references public.exercise_items (id) on delete cascade,
  response jsonb not null,
  -- Grading output. Not student-writable; the server fills these after submission.
  is_correct boolean,
  score numeric,
  feedback jsonb,
  answered_at timestamptz not null default now(),
  constraint attempt_answers_attempt_item_key unique (attempt_id, exercise_item_id)
);

create index attempt_answers_attempt_id_idx on public.attempt_answers (attempt_id);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.enrollments enable row level security;
alter table public.attempts enable row level security;
alter table public.attempt_answers enable row level security;

-- enrollments ----------------------------------------------------------
create policy enrollments_select_own
  on public.enrollments for select to authenticated
  using (user_id = auth.uid());

create policy enrollments_insert_own
  on public.enrollments for insert to authenticated
  with check (user_id = auth.uid());

create policy enrollments_delete_own
  on public.enrollments for delete to authenticated
  using (user_id = auth.uid());

create policy enrollments_admin_all
  on public.enrollments for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

-- attempts -------------------------------------------------------------
create policy attempts_select_own
  on public.attempts for select to authenticated
  using (user_id = auth.uid());

create policy attempts_insert_own
  on public.attempts for insert to authenticated
  with check (user_id = auth.uid());

create policy attempts_update_own
  on public.attempts for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy attempts_admin_all
  on public.attempts for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

-- attempt_answers ------------------------------------------------------
-- Ownership is inherited from the parent attempt rather than stored here, so it
-- cannot drift out of sync with attempts.user_id.
--
-- The subquery reads public.attempts, which is not the table this policy governs,
-- so it introduces no recursion. It is itself filtered by attempts_select_own, so
-- a student can only ever resolve their own attempt -- the two policies agree.
create policy attempt_answers_select_own
  on public.attempt_answers for select to authenticated
  using (exists (
    select 1 from public.attempts a
    where a.id = attempt_answers.attempt_id and a.user_id = auth.uid()
  ));

create policy attempt_answers_insert_own
  on public.attempt_answers for insert to authenticated
  with check (exists (
    select 1 from public.attempts a
    where a.id = attempt_answers.attempt_id and a.user_id = auth.uid()
  ));

create policy attempt_answers_update_own
  on public.attempt_answers for update to authenticated
  using (exists (
    select 1 from public.attempts a
    where a.id = attempt_answers.attempt_id and a.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.attempts a
    where a.id = attempt_answers.attempt_id and a.user_id = auth.uid()
  ));

create policy attempt_answers_admin_all
  on public.attempt_answers for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'));

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on table public.enrollments, public.attempts, public.attempt_answers from anon, authenticated;

-- enrollments: a student manages their own rows freely.
grant select, insert, update, delete on table public.enrollments to authenticated;

-- attempts: students may open and abandon their own attempts, but cannot mark
-- their own work submitted or award themselves a score.
grant select on table public.attempts to authenticated;
grant insert (user_id, exercise_id, started_at, metadata) on table public.attempts to authenticated;
grant update (metadata) on table public.attempts to authenticated;
grant delete on table public.attempts to authenticated;

-- attempt_answers: record the response only. is_correct, score, and feedback are
-- reachable exclusively through service_role, which is what the grading Server
-- Action uses after verifying ownership server-side.
grant select on table public.attempt_answers to authenticated;
grant insert (attempt_id, exercise_item_id, response, answered_at) on table public.attempt_answers to authenticated;
grant update (response) on table public.attempt_answers to authenticated;
grant delete on table public.attempt_answers to authenticated;

grant all on table public.enrollments, public.attempts, public.attempt_answers to service_role;
