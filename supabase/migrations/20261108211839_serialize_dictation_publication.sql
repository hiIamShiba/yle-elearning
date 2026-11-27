-- R2 checks happen outside a transaction. Publish only the exact database snapshot
-- that those checks validated, then serialize item/key writes on the parent row.
create function public.dictation_publication_snapshot(exercise_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'exercise', to_jsonb(e),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
      'item', to_jsonb(i), 'key', to_jsonb(k), 'segment', to_jsonb(s), 'asset', to_jsonb(a)
    ) order by i.position, i.id)
    from public.exercise_items i
    left join public.answer_keys k on k.exercise_item_id = i.id
    left join public.media_segments s on s.id = i.media_segment_id
    left join public.media_assets a on a.id = s.media_asset_id
    where i.exercise_id = e.id), '[]'::jsonb)
  ) from public.exercises e where e.id = exercise_id;
$$;
revoke all on function public.dictation_publication_snapshot(uuid) from public, anon, authenticated;
grant execute on function public.dictation_publication_snapshot(uuid) to service_role;

create function public.publish_dictation_snapshot(exercise_id uuid, expected_snapshot jsonb)
returns boolean language plpgsql security invoker set search_path = ''
as $$
declare current_snapshot jsonb;
begin
  perform 1 from public.exercises e where e.id = exercise_id for update;
  if not found then return false; end if;
  current_snapshot := public.dictation_publication_snapshot(exercise_id);
  if expected_snapshot is null or current_snapshot is distinct from expected_snapshot then
    return false;
  end if;
  update public.exercises e set is_published = true where e.id = exercise_id;
  return true;
end;
$$;
revoke all on function public.publish_dictation_snapshot(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.publish_dictation_snapshot(uuid, jsonb) to service_role;

create function public.guard_published_dictation_content()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare parent_id uuid; published boolean;
begin
  if tg_table_name = 'exercise_items' then
    parent_id := case when tg_op = 'DELETE' then old.exercise_id else new.exercise_id end;
    if tg_op = 'UPDATE' and new.exercise_id is distinct from old.exercise_id then
      raise exception 'Moving an existing exercise item is not supported.';
    end if;
  else
    select i.exercise_id into parent_id from public.exercise_items i
    where i.id = case when tg_op = 'DELETE' then old.exercise_item_id else new.exercise_item_id end;
    if tg_op = 'UPDATE' and new.exercise_item_id is distinct from old.exercise_item_id then
      raise exception 'Moving an existing answer key is not supported.';
    end if;
  end if;
  select e.is_published into published from public.exercises e where e.id = parent_id for update;
  -- A missing parent during ON DELETE CASCADE is intentional teardown, not an edit.
  if published then
    raise exception 'Unpublish this exercise before editing its content.' using errcode = '55000';
  end if;
  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;
revoke all on function public.guard_published_dictation_content() from public, anon, authenticated;
grant execute on function public.guard_published_dictation_content() to service_role;

create trigger exercise_items_guard_publication
before insert or update or delete on public.exercise_items
for each row execute function public.guard_published_dictation_content();
create trigger answer_keys_guard_publication
before insert or update or delete on public.answer_keys
for each row execute function public.guard_published_dictation_content();
