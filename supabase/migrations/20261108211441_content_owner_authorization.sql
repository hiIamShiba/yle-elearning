-- Phase 04: a teacher manages their own drafts; admins manage all drafts.
-- Publishing is a privileged operation because it must verify R2 and answer readiness.
-- Direct authenticated writes cannot set publication or ownership columns.
drop policy exercises_insert_staff on public.exercises;
drop policy exercises_update_staff on public.exercises;
create policy exercises_insert_staff on public.exercises for insert to authenticated
with check (not is_published and exists (
  select 1 from public.profiles p where p.id = (select auth.uid())
  and (p.role = 'admin' or (p.role = 'teacher' and created_by = p.id))
));
create policy exercises_update_staff on public.exercises for update to authenticated
using (not is_published and exists (
  select 1 from public.profiles p where p.id = (select auth.uid())
  and (p.role = 'admin' or (p.role = 'teacher' and created_by = p.id))
)) with check (not is_published and exists (
  select 1 from public.profiles p where p.id = (select auth.uid())
  and (p.role = 'admin' or (p.role = 'teacher' and created_by = p.id))
));
revoke insert, update on public.exercises from authenticated;
grant insert (id, skill_id, slug, external_code, title, exercise_type, instructions, difficulty, settings, created_by, source_provider, source_url, permission_status) on public.exercises to authenticated;
grant update (skill_id, slug, external_code, title, exercise_type, instructions, difficulty, settings, source_provider, source_url, permission_status) on public.exercises to authenticated;

drop policy exercise_items_write_staff on public.exercise_items;
create policy exercise_items_write_staff on public.exercise_items for all to authenticated
using (exists (
  select 1 from public.exercises e join public.profiles p on p.id = (select auth.uid())
  where e.id = exercise_items.exercise_id and not e.is_published
  and (p.role = 'admin' or (p.role = 'teacher' and e.created_by = p.id))
)) with check (exists (
  select 1 from public.exercises e join public.profiles p on p.id = (select auth.uid())
  where e.id = exercise_items.exercise_id and not e.is_published
  and (p.role = 'admin' or (p.role = 'teacher' and e.created_by = p.id))
));

drop policy answer_keys_select_staff on public.answer_keys;
drop policy answer_keys_write_staff on public.answer_keys;
create policy answer_keys_select_staff on public.answer_keys for select to authenticated
using (exists (
  select 1 from public.exercise_items i join public.exercises e on e.id = i.exercise_id
  join public.profiles p on p.id = (select auth.uid())
  where i.id = answer_keys.exercise_item_id
  and (p.role = 'admin' or (p.role = 'teacher' and e.created_by = p.id))
));
create policy answer_keys_write_staff on public.answer_keys for all to authenticated
using (exists (
  select 1 from public.exercise_items i join public.exercises e on e.id = i.exercise_id
  join public.profiles p on p.id = (select auth.uid())
  where i.id = answer_keys.exercise_item_id and not e.is_published
  and (p.role = 'admin' or (p.role = 'teacher' and e.created_by = p.id))
)) with check (exists (
  select 1 from public.exercise_items i join public.exercises e on e.id = i.exercise_id
  join public.profiles p on p.id = (select auth.uid())
  where i.id = answer_keys.exercise_item_id and not e.is_published
  and (p.role = 'admin' or (p.role = 'teacher' and e.created_by = p.id))
));
create index if not exists exercises_created_by_idx on public.exercises(created_by);
