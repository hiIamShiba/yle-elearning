-- Wave 2 Group C — Role- and course-scoped authorization & RLS
--
-- Replaces publication-only student reads and creator-only teacher edits with
-- explicit course membership policies, removes anonymous catalog access and
-- student self-enrollment, revokes direct student read of `attempt_answers.feedback`,
-- and updates `import_exercise_draft` to authorize by course and preserve attribution.

-- ---------------------------------------------------------------------------
-- 1. Revoke anonymous access to course content & drop old policies
-- ---------------------------------------------------------------------------

revoke select on table
  public.courses,
  public.course_skills,
  public.exercises,
  public.exercise_items,
  public.exercise_parts
from anon;

drop policy if exists courses_select_published on public.courses;
drop policy if exists courses_select_staff on public.courses;
drop policy if exists courses_insert_staff on public.courses;
drop policy if exists courses_update_staff on public.courses;
drop policy if exists courses_delete_admin on public.courses;

drop policy if exists course_skills_select_via_course on public.course_skills;

drop policy if exists enrollments_insert_own on public.enrollments;
drop policy if exists enrollments_delete_own on public.enrollments;

drop policy if exists exercises_select_published on public.exercises;
drop policy if exists exercises_select_staff on public.exercises;
drop policy if exists exercises_insert_staff on public.exercises;
drop policy if exists exercises_update_staff on public.exercises;
drop policy if exists exercises_delete_admin on public.exercises;

drop policy if exists exercise_parts_select_published on public.exercise_parts;
drop policy if exists exercise_parts_select_staff on public.exercise_parts;
drop policy if exists exercise_parts_write_staff on public.exercise_parts;

drop policy if exists exercise_items_select_published on public.exercise_items;
drop policy if exists exercise_items_select_staff on public.exercise_items;
drop policy if exists exercise_items_write_staff on public.exercise_items;

drop policy if exists answer_keys_select_staff on public.answer_keys;
drop policy if exists answer_keys_write_staff on public.answer_keys;

drop policy if exists exercise_media_links_select_published on public.exercise_media_links;
drop policy if exists exercise_media_links_select_staff on public.exercise_media_links;

drop policy if exists media_segments_select_published on public.media_segments;
drop policy if exists media_segments_select_staff on public.media_segments;

drop policy if exists media_assets_select_published on public.media_assets;
drop policy if exists media_assets_select_published_links on public.media_assets;
drop policy if exists media_assets_select_staff on public.media_assets;

drop policy if exists study_completions_insert_own on public.study_completions;
drop policy if exists study_completions_update_own on public.study_completions;

drop policy if exists attempts_insert_own on public.attempts;

-- ---------------------------------------------------------------------------
-- 2. courses & course_skills (admin-managed; course-scoped reads)
-- ---------------------------------------------------------------------------

create policy courses_select_authorized
  on public.courses for select to authenticated
  using (app_auth.can_access_course_content(id, is_published));

create policy courses_insert_admin
  on public.courses for insert to authenticated
  with check (app_auth.is_admin());

create policy courses_update_admin
  on public.courses for update to authenticated
  using (app_auth.is_admin())
  with check (app_auth.is_admin());

create policy courses_delete_admin
  on public.courses for delete to authenticated
  using (app_auth.is_admin());

grant insert, delete on table public.course_skills to authenticated;

create policy course_skills_select_authorized
  on public.course_skills for select to authenticated
  using (exists (
    select 1 from public.courses c
    where c.id = course_skills.course_id
      and app_auth.can_access_course_content(c.id, c.is_published)
  ));

create policy course_skills_write_admin
  on public.course_skills for all to authenticated
  using (app_auth.is_admin())
  with check (app_auth.is_admin());

-- ---------------------------------------------------------------------------
-- 3. enrollments (no student self-enrollment; admin-managed; teacher read)
-- ---------------------------------------------------------------------------

create policy enrollments_select_teacher_course
  on public.enrollments for select to authenticated
  using (app_auth.is_teacher_for_course(course_id));

-- ---------------------------------------------------------------------------
-- 4. exercises, exercise_parts, exercise_items, answer_keys
-- ---------------------------------------------------------------------------

revoke insert, update on public.exercises from authenticated;
grant insert (
  id, course_id, skill_id, slug, external_code, title, exercise_type,
  instructions, difficulty, settings, created_by, source_provider, source_url,
  permission_status, content_version, attribution
) on public.exercises to authenticated;
grant update (
  course_id, skill_id, slug, external_code, title, exercise_type,
  instructions, difficulty, settings, source_provider, source_url,
  permission_status, content_version, attribution
) on public.exercises to authenticated;

create policy exercises_select_authorized
  on public.exercises for select to authenticated
  using (app_auth.can_access_course_content(course_id, is_published));

create policy exercises_insert_staff
  on public.exercises for insert to authenticated
  with check (
    not is_published
    and course_id is not null
    and (
      app_auth.is_admin()
      or (app_auth.is_teacher_for_course(course_id) and created_by = (select auth.uid()))
    )
  );

create policy exercises_update_staff
  on public.exercises for update to authenticated
  using (not is_published and app_auth.is_staff_for_course(course_id))
  with check (not is_published and course_id is not null and app_auth.is_staff_for_course(course_id));

create policy exercises_delete_admin
  on public.exercises for delete to authenticated
  using (app_auth.is_admin());

create policy exercise_parts_select_authorized
  on public.exercise_parts for select to authenticated
  using (exists (
    select 1 from public.exercises e
    where e.id = exercise_parts.exercise_id
      and app_auth.can_access_course_content(e.course_id, e.is_published)
  ));

create policy exercise_parts_write_staff
  on public.exercise_parts for all to authenticated
  using (exists (
    select 1 from public.exercises e
    where e.id = exercise_parts.exercise_id
      and not e.is_published
      and app_auth.is_staff_for_course(e.course_id)
  ))
  with check (exists (
    select 1 from public.exercises e
    where e.id = exercise_parts.exercise_id
      and not e.is_published
      and app_auth.is_staff_for_course(e.course_id)
  ));

create policy exercise_items_select_authorized
  on public.exercise_items for select to authenticated
  using (exists (
    select 1 from public.exercises e
    where e.id = exercise_items.exercise_id
      and app_auth.can_access_course_content(e.course_id, e.is_published)
  ));

create policy exercise_items_write_staff
  on public.exercise_items for all to authenticated
  using (exists (
    select 1 from public.exercises e
    where e.id = exercise_items.exercise_id
      and not e.is_published
      and app_auth.is_staff_for_course(e.course_id)
  ))
  with check (exists (
    select 1 from public.exercises e
    where e.id = exercise_items.exercise_id
      and not e.is_published
      and app_auth.is_staff_for_course(e.course_id)
  ));

create policy answer_keys_select_staff
  on public.answer_keys for select to authenticated
  using (exists (
    select 1 from public.exercise_items i
    join public.exercises e on e.id = i.exercise_id
    where i.id = answer_keys.exercise_item_id
      and app_auth.is_staff_for_course(e.course_id)
  ));

create policy answer_keys_write_staff
  on public.answer_keys for all to authenticated
  using (exists (
    select 1 from public.exercise_items i
    join public.exercises e on e.id = i.exercise_id
    where i.id = answer_keys.exercise_item_id
      and not e.is_published
      and app_auth.is_staff_for_course(e.course_id)
  ))
  with check (exists (
    select 1 from public.exercise_items i
    join public.exercises e on e.id = i.exercise_id
    where i.id = answer_keys.exercise_item_id
      and not e.is_published
      and app_auth.is_staff_for_course(e.course_id)
  ));

-- ---------------------------------------------------------------------------
-- 5. Media visibility (course-aware)
-- ---------------------------------------------------------------------------

create policy exercise_media_links_select_authorized
  on public.exercise_media_links for select to authenticated
  using (exists (
    select 1 from public.exercises e
    where e.id = exercise_media_links.exercise_id
      and app_auth.can_access_course_content(e.course_id, e.is_published)
  ));

create policy media_segments_select_authorized
  on public.media_segments for select to authenticated
  using (exists (
    select 1 from public.exercise_items ei
    join public.exercises e on e.id = ei.exercise_id
    where ei.media_segment_id = media_segments.id
      and app_auth.can_access_course_content(e.course_id, e.is_published)
  ));

create policy media_assets_select_authorized
  on public.media_assets for select to authenticated
  using (
    app_auth.is_admin()
    or (created_by = (select auth.uid()) and app_auth.current_user_role() = 'teacher')
    or (
      upload_state = 'ready'
      and (
        exists (
          select 1
          from public.exercise_items ei
          join public.media_segments ms on ms.id = ei.media_segment_id
          join public.exercises e on e.id = ei.exercise_id
          where ms.media_asset_id = media_assets.id
            and app_auth.can_access_course_content(e.course_id, e.is_published)
        )
        or exists (
          select 1
          from public.exercise_media_links eml
          join public.exercises e on e.id = eml.exercise_id
          where eml.media_asset_id = media_assets.id
            and app_auth.can_access_course_content(e.course_id, e.is_published)
        )
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 6. study_completions, attempts, attempt_answers
-- ---------------------------------------------------------------------------

create policy study_completions_insert_own
  on public.study_completions for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.exercises e
      where e.id = study_completions.exercise_id
        and e.is_published
        and app_auth.is_enrolled_in_course(e.course_id)
    )
  );

create policy study_completions_update_own
  on public.study_completions for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.exercises e
      where e.id = study_completions.exercise_id
        and e.is_published
        and app_auth.is_enrolled_in_course(e.course_id)
    )
  );

create policy study_completions_select_teacher_scoped
  on public.study_completions for select to authenticated
  using (exists (
    select 1 from public.exercises e
    where e.id = study_completions.exercise_id
      and app_auth.can_teacher_view_student_course_results(study_completions.user_id, e.course_id)
  ));

create policy attempts_insert_own
  on public.attempts for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.exercises e
      where e.id = attempts.exercise_id
        and e.is_published
        and app_auth.is_enrolled_in_course(e.course_id)
    )
  );

create policy attempts_select_teacher_scoped
  on public.attempts for select to authenticated
  using (app_auth.can_teacher_view_student_course_results(user_id, course_id));

-- Hide raw feedback column on attempt_answers from direct authenticated reads;
-- unlocked review feedback is served strictly through `attempt_item_reviews`.
revoke select on table public.attempt_answers from authenticated;
grant select (id, attempt_id, exercise_item_id, response, is_correct, score, answered_at)
  on table public.attempt_answers to authenticated;

create policy attempt_answers_select_teacher_scoped
  on public.attempt_answers for select to authenticated
  using (exists (
    select 1 from public.attempts a
    where a.id = attempt_answers.attempt_id
      and app_auth.can_teacher_view_student_course_results(a.user_id, a.course_id)
  ));

-- ---------------------------------------------------------------------------
-- 7. Course-scoped import_exercise_draft RPC (preserves creator attribution)
-- ---------------------------------------------------------------------------

drop function if exists public.import_exercise_draft(uuid, text, uuid, jsonb, jsonb, jsonb, jsonb);

create function public.import_exercise_draft(
  p_actor_id uuid,
  p_actor_role text,
  p_course_id uuid,
  p_skill_id uuid,
  p_exercise jsonb,
  p_parts jsonb,
  p_items jsonb,
  p_media_links jsonb
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_exercise_id uuid;
  v_is_published boolean;
  v_created boolean := false;
  v_slug text := p_exercise->>'slug';
  v_type text := p_exercise->>'exercise_type';
  v_part jsonb;
  v_item jsonb;
  v_link jsonb;
  v_part_id uuid;
  v_item_id uuid;
  v_keep_part_keys text[] := array[]::text[];
  v_keep_stable_keys text[] := array[]::text[];
  v_part_count integer := 0;
  v_item_count integer := 0;
begin
  if p_actor_role not in ('teacher', 'admin') then
    raise exception 'Only teachers and administrators can import content.';
  end if;

  if p_actor_role = 'teacher' and not exists (
    select 1 from public.teacher_courses tc
    where tc.teacher_id = p_actor_id and tc.course_id = p_course_id
  ) then
    raise exception 'You are not assigned to this destination course.';
  end if;

  if not exists (
    select 1 from public.course_skills cs
    where cs.course_id = p_course_id and cs.skill_id = p_skill_id
  ) then
    raise exception 'Assign this skill to the course before importing.';
  end if;

  select e.id, e.is_published
  into v_exercise_id, v_is_published
  from public.exercises e
  where e.course_id = p_course_id
    and e.skill_id = p_skill_id
    and e.slug = v_slug
    and e.exercise_type = v_type
  for update;

  if found then
    if v_is_published then
      raise exception 'Unpublish this exercise before re-importing a draft.';
    end if;

    -- Preserve original `created_by` when a colleague in the same course updates the draft.
    update public.exercises
    set
      title = p_exercise->>'title',
      instructions = p_exercise->>'instructions',
      difficulty = p_exercise->>'difficulty',
      settings = coalesce(p_exercise->'settings', '{}'::jsonb),
      source_provider = coalesce(p_exercise->>'source_provider', 'original'),
      source_url = p_exercise->>'source_url',
      permission_status = coalesce(p_exercise->>'permission_status', 'unknown'),
      content_version = p_exercise->>'content_version',
      attribution = p_exercise->>'attribution'
    where id = v_exercise_id;
  else
    v_created := true;
    insert into public.exercises (
      course_id, skill_id, slug, title, exercise_type, instructions, difficulty,
      settings, source_provider, source_url, permission_status,
      content_version, attribution, created_by, is_published
    )
    values (
      p_course_id,
      p_skill_id,
      v_slug,
      p_exercise->>'title',
      v_type,
      p_exercise->>'instructions',
      p_exercise->>'difficulty',
      coalesce(p_exercise->'settings', '{}'::jsonb),
      coalesce(p_exercise->>'source_provider', 'original'),
      p_exercise->>'source_url',
      coalesce(p_exercise->>'permission_status', 'unknown'),
      p_exercise->>'content_version',
      p_exercise->>'attribution',
      p_actor_id,
      false
    )
    returning id into v_exercise_id;
  end if;

  update public.exercise_items
  set position = position + 1000000
  where exercise_id = v_exercise_id and position < 1000000;

  update public.exercise_parts
  set position = position + 1000000
  where exercise_id = v_exercise_id and position < 1000000;

  for v_part in select value from pg_catalog.jsonb_array_elements(coalesce(p_parts, '[]'::jsonb))
  loop
    v_keep_part_keys := array_append(v_keep_part_keys, v_part->>'part_key');
    insert into public.exercise_parts (
      exercise_id, part_key, position, title, instructions, stimulus, metadata
    )
    values (
      v_exercise_id,
      v_part->>'part_key',
      (v_part->>'position')::integer,
      v_part->>'title',
      v_part->>'instructions',
      coalesce(v_part->'stimulus', '{}'::jsonb),
      coalesce(v_part->'metadata', '{}'::jsonb)
    )
    on conflict (exercise_id, part_key) do update
    set
      position = excluded.position,
      title = excluded.title,
      instructions = excluded.instructions,
      stimulus = excluded.stimulus,
      metadata = excluded.metadata;
    v_part_count := v_part_count + 1;
  end loop;

  for v_item in select value from pg_catalog.jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
  loop
    v_keep_stable_keys := array_append(v_keep_stable_keys, v_item->>'stable_key');
    select p.id into v_part_id
    from public.exercise_parts p
    where p.exercise_id = v_exercise_id and p.part_key = (v_item->>'part_key');

    if v_part_id is null then
      raise exception 'Unknown part_key % in item %.', v_item->>'part_key', v_item->>'stable_key';
    end if;

    insert into public.exercise_items (
      exercise_id, part_id, stable_key, position, item_kind, prompt, content, source_ref
    )
    values (
      v_exercise_id,
      v_part_id,
      v_item->>'stable_key',
      (v_item->>'position')::integer,
      v_item->>'item_kind',
      v_item->>'prompt',
      coalesce(v_item->'content', '{}'::jsonb),
      v_item->'source_ref'
    )
    on conflict (exercise_id, stable_key) where stable_key is not null do update
    set
      part_id = excluded.part_id,
      position = excluded.position,
      item_kind = excluded.item_kind,
      prompt = excluded.prompt,
      content = excluded.content,
      source_ref = excluded.source_ref
    returning id into v_item_id;

    if coalesce((v_item->>'has_answer_key')::boolean, false) then
      insert into public.answer_keys (exercise_item_id, answer, scoring_config)
      values (v_item_id, v_item->'answer', v_item->'scoring_config')
      on conflict (exercise_item_id) do update
      set answer = excluded.answer, scoring_config = excluded.scoring_config;
    else
      if exists (select 1 from public.attempt_answers aa where aa.exercise_item_id = v_item_id) then
        raise exception 'Cannot remove answer key from item % because saved answers reference it.', v_item->>'stable_key';
      end if;
      delete from public.answer_keys where exercise_item_id = v_item_id;
    end if;

    v_item_count := v_item_count + 1;
  end loop;

  if exists (
    select 1
    from public.exercise_items i
    join public.attempt_answers aa on aa.exercise_item_id = i.id
    where i.exercise_id = v_exercise_id
      and (i.stable_key is null or not (i.stable_key = any(v_keep_stable_keys)))
  ) then
    raise exception 'Cannot remove items referenced by saved attempts. Bump slug or retain stable_key.';
  end if;

  delete from public.exercise_items
  where exercise_id = v_exercise_id
    and (stable_key is null or not (stable_key = any(v_keep_stable_keys)));

  delete from public.exercise_parts
  where exercise_id = v_exercise_id
    and not (part_key = any(v_keep_part_keys));

  delete from public.exercise_media_links where exercise_id = v_exercise_id;

  for v_link in select value from pg_catalog.jsonb_array_elements(coalesce(p_media_links, '[]'::jsonb))
  loop
    v_part_id := null;
    v_item_id := null;

    if nullif(v_link->>'part_key', '') is not null then
      select p.id into v_part_id
      from public.exercise_parts p
      where p.exercise_id = v_exercise_id and p.part_key = (v_link->>'part_key');
      if v_part_id is null then
        raise exception 'Unknown part_key % in media link.', v_link->>'part_key';
      end if;
    end if;

    if nullif(v_link->>'item_stable_key', '') is not null then
      select i.id into v_item_id
      from public.exercise_items i
      where i.exercise_id = v_exercise_id and i.stable_key = (v_link->>'item_stable_key');
      if v_item_id is null then
        raise exception 'Unknown item_stable_key % in media link.', v_link->>'item_stable_key';
      end if;
    end if;

    insert into public.exercise_media_links (
      exercise_id, part_id, exercise_item_id, media_asset_id, role, slot_key, alt_text
    )
    values (
      v_exercise_id,
      v_part_id,
      v_item_id,
      (v_link->>'media_asset_id')::uuid,
      v_link->>'role',
      coalesce(nullif(v_link->>'slot_key', ''), 'main'),
      v_link->>'alt_text'
    );
  end loop;

  return jsonb_build_object(
    'exerciseId', v_exercise_id,
    'created', v_created,
    'partCount', v_part_count,
    'itemCount', v_item_count
  );
end $$;

revoke all on function public.import_exercise_draft(uuid, text, uuid, uuid, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.import_exercise_draft(uuid, text, uuid, uuid, jsonb, jsonb, jsonb, jsonb) to service_role;
