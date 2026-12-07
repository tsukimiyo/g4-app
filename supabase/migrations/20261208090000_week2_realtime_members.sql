-- owner: D (fix) | spec-changes #36 automatic refresh
-- Chat, contrib, other and the project list subscribe to members through useLiveRefresh.
-- members was never published, and Realtime rejects the whole channel when one binding
-- names an unpublished table, so those pages (including new chat messages) never refreshed.
-- Additive only. RLS still applies: subscribers receive rows they can already select
-- ("members read" = members of the same project).
alter publication supabase_realtime add table public.members;
