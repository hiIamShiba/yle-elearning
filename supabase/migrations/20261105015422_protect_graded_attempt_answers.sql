-- Students may edit only ungraded draft answers. The admin policy remains an
-- independent permissive policy; authenticated students do not satisfy it.
alter policy attempt_answers_insert_own on public.attempt_answers
  with check (exists (
    select 1 from public.attempts a
    where a.id = attempt_answers.attempt_id
      and a.user_id = (select auth.uid())
      and a.submitted_at is null
  ));

alter policy attempt_answers_update_own on public.attempt_answers
  using (
    score is null and is_correct is null and feedback is null
    and exists (
      select 1 from public.attempts a
      where a.id = attempt_answers.attempt_id
        and a.user_id = (select auth.uid())
        and a.submitted_at is null
    )
  )
  with check (
    score is null and is_correct is null and feedback is null
    and exists (
      select 1 from public.attempts a
      where a.id = attempt_answers.attempt_id
        and a.user_id = (select auth.uid())
        and a.submitted_at is null
    )
  );
