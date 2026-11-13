-- Receipts are private to the grading server; they preserve the exact result across retries.
create table public.dictation_submission_receipts (
  submission_id uuid primary key references public.attempts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  exercise_id uuid not null references public.exercises(id) on delete cascade,
  assignment_id uuid references public.classroom_assignments(id),
  request jsonb not null,
  result jsonb not null
);
alter table public.dictation_submission_receipts enable row level security;
revoke all on public.dictation_submission_receipts from public, anon, authenticated;
grant all on public.dictation_submission_receipts to service_role;
create policy dictation_receipts_service on public.dictation_submission_receipts for all to service_role using (true) with check (true);

create function public.save_dictation_submission(
  p_submission_id uuid, p_user_id uuid, p_exercise_id uuid, p_assignment_id uuid,
  p_request jsonb, p_result jsonb, p_answers jsonb, p_expected jsonb
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare receipt public.dictation_submission_receipts%rowtype; current_snapshot jsonb; published boolean;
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
  if p_assignment_id is not null and not exists (
    select 1 from public.classroom_assignments a
    join public.classroom_members m on m.group_id = a.group_id
    where a.id = p_assignment_id and a.exercise_id = p_exercise_id and m.student_id = p_user_id
  ) then raise exception 'assignment unavailable'; end if;
  select e.is_published into published from public.exercises e where e.id = p_exercise_id for update;
  if not coalesce(published, false) then raise exception 'exercise unavailable'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'answer', k.answer, 'config', k.scoring_config) order by i.position), '[]'::jsonb)
    into current_snapshot from public.exercise_items i left join public.answer_keys k on k.exercise_item_id = i.id
    where i.exercise_id = p_exercise_id;
  if current_snapshot is distinct from p_expected then raise exception 'exercise changed'; end if;
  insert into public.attempts (id, user_id, exercise_id, assignment_id, submitted_at, score, max_score)
    values (p_submission_id, p_user_id, p_exercise_id, p_assignment_id, now(), (p_result->>'score')::numeric, 1);
  insert into public.attempt_answers (attempt_id, exercise_item_id, response, score, is_correct, feedback)
    select p_submission_id, (a->>'exercise_item_id')::uuid, a->'response', (a->>'score')::numeric,
      (a->>'is_correct')::boolean, a->'feedback' from pg_catalog.jsonb_array_elements(p_answers) a;
  insert into public.dictation_submission_receipts values (p_submission_id, p_user_id, p_exercise_id, p_assignment_id, p_request, p_result);
  return p_result;
end $$;
revoke all on function public.save_dictation_submission(uuid, uuid, uuid, uuid, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_dictation_submission(uuid, uuid, uuid, uuid, jsonb, jsonb, jsonb, jsonb) to service_role;

-- Resolve completed retries before checking the current lesson state.
create function public.get_dictation_submission(p_submission_id uuid, p_user_id uuid, p_exercise_id uuid, p_assignment_id uuid, p_request jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare receipt public.dictation_submission_receipts%rowtype;
begin
  select * into receipt from public.dictation_submission_receipts where submission_id = p_submission_id;
  if not found then return null; end if;
  if receipt.user_id <> p_user_id or receipt.exercise_id <> p_exercise_id
    or receipt.assignment_id is distinct from p_assignment_id or receipt.request <> p_request then
    raise exception 'submission id already used';
  end if;
  return receipt.result;
end $$;
revoke all on function public.get_dictation_submission(uuid, uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.get_dictation_submission(uuid, uuid, uuid, uuid, jsonb) to service_role;

-- An assignment pins its grading content, including before the first learner submits.
-- Unpublishing remains available to retire an exercise.
create function public.guard_assigned_dictation() returns trigger
language plpgsql security definer set search_path = '' as $$
declare exercise uuid; published boolean;
begin
  if tg_table_name = 'classroom_assignments' then
    select e.is_published into published from public.exercises e where e.id = new.exercise_id for update;
    if not coalesce(published, false) then raise exception 'exercise unavailable'; end if;
    return new;
  elsif tg_table_name = 'exercise_items' then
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
revoke all on function public.guard_assigned_dictation() from public, anon, authenticated;
grant execute on function public.guard_assigned_dictation() to authenticated, service_role;
create trigger classroom_assignment_pin before insert on public.classroom_assignments for each row execute function public.guard_assigned_dictation();
create trigger item_assigned_guard before insert or update or delete on public.exercise_items for each row execute function public.guard_assigned_dictation();
create trigger key_assigned_guard before insert or update or delete on public.answer_keys for each row execute function public.guard_assigned_dictation();
