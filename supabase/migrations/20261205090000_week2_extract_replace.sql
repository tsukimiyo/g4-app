-- owner: D | Fix: repeated transcript extraction appended duplicate AI tasks | spec-changes #29, #31
-- Additive: replaces merge_week2_extract (20261203120000) with the same signature.
--
-- A draft keeps one import_id for evidence, so it can only hold one transcript's AI suggestions:
-- - same import again (client retried after a lost response) -> no-op, return the draft as is
-- - different import -> the previous extraction's suggestions that are not yet active
--   (taskId null and confidence not null) are replaced by the new ones; manual tasks
--   (confidence null) and already active tasks (taskId not null) are kept.
--   Open questions belong to that previous extraction, so they are replaced too.
create or replace function public.merge_week2_extract(p_import_id uuid, p_member_id uuid, p_lock_token uuid,
  p_tasks jsonb, p_open_questions jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_import public.transcript_imports%rowtype;
  v_opened jsonb;
  v_draft public.division_drafts%rowtype;
  v_existing jsonb;
  v_questions jsonb;
begin
  if jsonb_typeof(p_tasks) is distinct from 'array' or jsonb_typeof(p_open_questions) is distinct from 'array' then
    raise exception 'DRAFT_INVALID';
  end if;
  select * into v_import from public.transcript_imports where id = p_import_id;
  if not found then raise exception 'IMPORT_NOT_FOUND'; end if;
  if v_import.milestone_id is null then raise exception 'MILESTONE_REQUIRED'; end if;
  -- Same lock order as C's functions: project -> milestone -> draft.
  perform 1 from public.projects where id = v_import.project_id for update;
  if not found then raise exception 'PROJECT_NOT_FOUND'; end if;
  -- open_week2_draft asserts the lease and returns the open draft (or a copy of the active tasks).
  v_opened := public.open_week2_draft(v_import.project_id, v_import.milestone_id, p_member_id, p_lock_token);
  select * into v_draft from public.division_drafts where id = (v_opened->>'id')::uuid for update;
  if not found or v_draft.status <> 'draft' then raise exception 'DRAFT_LOCKED'; end if;
  if v_draft.import_id = p_import_id then
    return to_jsonb(v_draft);
  end if;
  v_existing := coalesce(v_draft.tasks, '[]'::jsonb);
  v_questions := coalesce(v_draft.open_questions, '[]'::jsonb);
  if v_draft.import_id is not null then
    select coalesce(jsonb_agg(t.value order by t.ord), '[]'::jsonb) into v_existing
      from jsonb_array_elements(v_existing) with ordinality t(value, ord)
      where not (jsonb_typeof(t.value->'taskId') is distinct from 'string'
        and jsonb_typeof(t.value->'confidence') = 'string');
    v_questions := '[]'::jsonb;
  end if;
  -- Evidence of the kept tasks points to another import and cannot be resolved any more.
  select coalesce(jsonb_agg(t.value || jsonb_build_object('evidence', '[]'::jsonb) order by t.ord), '[]'::jsonb)
    into v_existing from jsonb_array_elements(v_existing) with ordinality t(value, ord);
  update public.division_drafts set
    tasks = v_existing || p_tasks,
    open_questions = v_questions || p_open_questions,
    import_id = p_import_id,
    source = 'txt',
    updated_at = greatest(clock_timestamp(), updated_at + interval '1 microsecond')
    where id = v_draft.id returning * into v_draft;
  return to_jsonb(v_draft);
end;
$$;
revoke all on function public.merge_week2_extract(uuid,uuid,uuid,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.merge_week2_extract(uuid,uuid,uuid,jsonb,jsonb) to service_role;
