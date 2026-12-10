-- owner: D | Week 3 整理成分工修正（spec-changes #44）
-- Milestone 已經有分工時，extract 改用 E 的 reviseDivision()：AI 回傳「整份修改後的任務清單」，
-- 由這個函式整份寫回草稿（merge_week2_extract 是把新任務接在後面，已有分工時會重複新增）。
-- 呼叫端先用 open_week2_draft 拿到草稿與 updated_at，LLM 跑完再寫回；
-- 中間草稿被改過（另一個分頁）→ DRAFT_CHANGED，不覆蓋別人的修改。
-- 只新增函式，不改資料表、不動既有函式。
create function public.revise_week2_extract(p_draft_id uuid, p_import_id uuid, p_member_id uuid,
  p_lock_token uuid, p_expected_updated_at timestamptz, p_tasks jsonb, p_open_questions jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_import public.transcript_imports%rowtype;
  v_draft public.division_drafts%rowtype;
begin
  if jsonb_typeof(p_tasks) is distinct from 'array' or jsonb_typeof(p_open_questions) is distinct from 'array' then
    raise exception 'DRAFT_INVALID';
  end if;
  select * into v_import from public.transcript_imports where id = p_import_id;
  if not found then raise exception 'IMPORT_NOT_FOUND'; end if;
  -- 鎖專題 → 確認編輯鎖 → 鎖草稿、確認還是草稿、updated_at 沒變
  v_draft := public.lock_week2_draft(p_draft_id, p_member_id, p_lock_token, p_expected_updated_at);
  if v_draft.project_id <> v_import.project_id or v_draft.milestone_id is distinct from v_import.milestone_id then
    raise exception 'IMPORT_NOT_FOUND';
  end if;
  update public.division_drafts set
    tasks = p_tasks,
    open_questions = p_open_questions,
    import_id = p_import_id,
    source = 'txt',
    updated_at = greatest(clock_timestamp(), updated_at + interval '1 microsecond')
    where id = p_draft_id returning * into v_draft;
  return to_jsonb(v_draft);
end;
$$;
revoke all on function public.revise_week2_extract(uuid,uuid,uuid,uuid,timestamptz,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.revise_week2_extract(uuid,uuid,uuid,uuid,timestamptz,jsonb,jsonb) to service_role;
