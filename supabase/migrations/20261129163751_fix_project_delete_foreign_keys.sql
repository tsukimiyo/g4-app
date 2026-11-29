-- owner: C
-- Allow project-level cascade deletion while preserving
-- foreign key integrity at the end of each transaction.

alter table public.transcript_imports
  alter constraint transcript_imports_created_by_fkey
  deferrable initially deferred;

alter table public.transcript_messages
  alter constraint transcript_messages_member_id_fkey
  deferrable initially deferred;

alter table public.speaker_aliases
  alter constraint speaker_aliases_member_id_fkey
  deferrable initially deferred;

alter table public.division_drafts
  alter constraint division_drafts_created_by_fkey
  deferrable initially deferred,
  alter constraint division_drafts_import_id_fkey
  deferrable initially deferred;

alter table public.division_confirmations
  alter constraint division_confirmations_member_id_fkey
  deferrable initially deferred;

alter table public.tasks
  alter constraint tasks_draft_id_fkey
  deferrable initially deferred;

alter table public.task_assignees
  alter constraint task_assignees_member_id_fkey
  deferrable initially deferred;