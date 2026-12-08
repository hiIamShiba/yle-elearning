-- Non-locking read path for catalog, history, and runner availability checks.
-- Keep eligibility predicates aligned with app_auth.eligible_dictation_practices,
-- which retains FOR SHARE row locks for write transactions.
create or replace function public.dictation_practice_available_ids(
  p_user_id uuid,
  p_exercise_ids uuid[]
)
returns uuid[]
language sql
stable
security invoker
set search_path = ''
as $$
  select array(
    select e.id
    from public.exercises e
    join public.courses c on c.id = e.course_id
    join public.enrollments n on n.course_id = c.id and n.user_id = p_user_id
    join public.profiles p on p.id = n.user_id
    join public.dictation_study_revisions r
      on r.exercise_id = e.id and r.content_revision = e.content_revision
    where e.id = any(p_exercise_ids)
      and e.exercise_type = 'dictation'
      and e.is_published
      and c.is_published
      and n.status = 'active'
      and p.role = 'student'
      and e.permission_status in ('owned', 'licensed', 'permission-granted')
      and r.enabled
  );
$$;

revoke all on function public.dictation_practice_available_ids(uuid, uuid[])
from public, anon, authenticated;

grant execute on function public.dictation_practice_available_ids(uuid, uuid[])
to service_role;
