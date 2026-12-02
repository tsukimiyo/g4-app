-- owner: C | Week 2 | spec-changes #29, #31.
-- All lease operations and future division writes serialize on the milestone row.
-- No direct authenticated execution; the API derives member_id from the session.
create function public.assert_week2_milestone_lock(
  p_project_id uuid, p_milestone_id uuid, p_member_id uuid, p_lock_token uuid
) returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.milestones
    where id = p_milestone_id and project_id = p_project_id for update;
  if not found then raise exception 'MILESTONE_NOT_FOUND'; end if;
  if not exists (select 1 from public.members
    where id = p_member_id and project_id = p_project_id) then
    raise exception 'NOT_MEMBER';
  end if;
  if not exists (
    select 1 from public.milestone_locks l
    join public.milestone_lock_tokens t using (milestone_id)
    where l.milestone_id = p_milestone_id and l.project_id = p_project_id
      and l.locked_by = p_member_id and t.lock_token = p_lock_token
      and l.expires_at > clock_timestamp()
  ) then raise exception 'EDIT_LOCK_LOST'; end if;
end;
$$;

create function public.week2_milestone_lease(
  p_project_id uuid, p_milestone_id uuid, p_member_id uuid,
  p_action text, p_lock_token uuid default null, p_idle_ms integer default 0
) returns jsonb language plpgsql set search_path = '' as $$
declare
  v_now timestamptz;
  v_lock public.milestone_locks%rowtype;
  v_token uuid;
  v_exists boolean;
  v_name text;
begin
  if p_action is null or p_action not in ('acquire', 'renew', 'release') then
    raise exception 'INVALID_LOCK_ACTION';
  end if;
  if p_action = 'renew' and (p_idle_ms is null or p_idle_ms not between 0 and 119999) then
    raise exception 'INVALID_LOCK_ACTION';
  end if;
  perform 1 from public.milestones
    where id = p_milestone_id and project_id = p_project_id for update;
  if not found then raise exception 'MILESTONE_NOT_FOUND'; end if;
  if not exists (select 1 from public.members
    where id = p_member_id and project_id = p_project_id) then
    raise exception 'NOT_MEMBER';
  end if;
  v_now := clock_timestamp();
  select * into v_lock from public.milestone_locks where milestone_id = p_milestone_id;
  v_exists := found;
  if v_exists then
    select lock_token into v_token from public.milestone_lock_tokens
      where milestone_id = p_milestone_id;
  end if;
  if p_action = 'acquire' then
    if v_exists and v_lock.expires_at > v_now then
      select display_name into v_name from public.members where id = v_lock.locked_by;
      return jsonb_build_object('state','blocked','lockedBy',v_lock.locked_by,
        'editorName',v_name,'expiresAt',v_lock.expires_at);
    end if;
    -- Expired lease, including its private credential, is replaced atomically.
    delete from public.milestone_locks where milestone_id = p_milestone_id;
    v_token := gen_random_uuid();
    insert into public.milestone_locks(milestone_id, project_id, locked_by, expires_at, updated_at)
      values (p_milestone_id, p_project_id, p_member_id, v_now + interval '120 seconds', v_now)
      returning * into v_lock;
    insert into public.milestone_lock_tokens(milestone_id, lock_token)
      values (p_milestone_id, v_token);
  elsif p_action = 'release' then
    if not v_exists then return jsonb_build_object('state','released'); end if;
    if v_lock.locked_by is distinct from p_member_id or v_token is null
       or p_lock_token is distinct from v_token then
      return jsonb_build_object('state','lost');
    end if;
    delete from public.milestone_locks where milestone_id = p_milestone_id;
    return jsonb_build_object('state','released');
  else
    if not v_exists or v_lock.expires_at <= v_now
       or v_lock.locked_by is distinct from p_member_id or v_token is null
       or p_lock_token is distinct from v_token then
      return jsonb_build_object('state','lost');
    end if;
    -- idleMs is the client's elapsed time since actual editing activity.
    -- Heartbeats without activity must not reset the lease to 120 seconds.
    update public.milestone_locks set
      expires_at = greatest(expires_at, v_now + (120000 - p_idle_ms) * interval '1 millisecond'),
      updated_at = v_now
      where milestone_id = p_milestone_id returning * into v_lock;
  end if;
  return jsonb_build_object('state','held','milestoneId',p_milestone_id,
    'lockedBy',p_member_id,'lockToken',v_token,'expiresAt',v_lock.expires_at);
end;
$$;

create function public.delete_week2_milestone(
  p_project_id uuid, p_milestone_id uuid, p_member_id uuid
) returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.milestones
    where id = p_milestone_id and project_id = p_project_id for update;
  if not found then raise exception 'MILESTONE_NOT_FOUND'; end if;
  if not exists (select 1 from public.members
    where id = p_member_id and project_id = p_project_id) then
    raise exception 'NOT_MEMBER';
  end if;
  if exists (select 1 from public.milestone_locks
    where milestone_id = p_milestone_id and expires_at > clock_timestamp()) then
    raise exception 'MILESTONE_EDITING';
  end if;
  delete from public.milestones where id = p_milestone_id and project_id = p_project_id;
end;
$$;

revoke all on function public.assert_week2_milestone_lock(uuid,uuid,uuid,uuid) from public, anon, authenticated;
revoke all on function public.week2_milestone_lease(uuid,uuid,uuid,text,uuid,integer) from public, anon, authenticated;
revoke all on function public.delete_week2_milestone(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.assert_week2_milestone_lock(uuid,uuid,uuid,uuid) to service_role;
grant execute on function public.week2_milestone_lease(uuid,uuid,uuid,text,uuid,integer) to service_role;
grant execute on function public.delete_week2_milestone(uuid,uuid,uuid) to service_role;
