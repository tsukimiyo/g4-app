-- owner: C
-- Explicit Data API privileges for Week 1 tables.

revoke all privileges on table
    public.projects,
    public.members,
    public.invites,
    public.transcript_imports,
    public.transcript_messages,
    public.speaker_aliases,
    public.division_drafts,
    public.division_confirmations,
    public.tasks,
    public.task_assignees
from public, anon, authenticated, service_role;

grant usage on schema public
to authenticated, service_role;

-- Frontend: authenticated SELECT only, protected by RLS.
grant select on table
    public.projects,
    public.members,
    public.invites,
    public.transcript_imports,
    public.transcript_messages,
    public.speaker_aliases,
    public.division_drafts,
    public.division_confirmations,
    public.tasks,
    public.task_assignees
to authenticated;

-- Backend: service_role CRUD.
grant select, insert, update, delete on table
    public.projects,
    public.members,
    public.invites,
    public.transcript_imports,
    public.transcript_messages,
    public.speaker_aliases,
    public.division_drafts,
    public.division_confirmations,
    public.tasks,
    public.task_assignees
to service_role;

-- RLS membership helper.
revoke all on function public.is_member(uuid)
from public, anon;

grant execute on function public.is_member(uuid)
to authenticated, service_role;