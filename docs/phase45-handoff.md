# Week 3 C — Phase 4/5 handoff

Install after Phase 1–3. Rebase first; do not overwrite existing files. Run `git apply --check phase45-existing-routes.patch` before `git apply phase45-existing-routes.patch`. If the check fails, merge only the error mappings manually. The two handoff files at repo root are not required in the app and need not be committed.

## B: Event API

- GET `/api/projects/[pid]/events`: `{ events: Week3Event[] }`.
- GET `/api/projects/[pid]/events/[eid]`: `Week3EventDetail`.
- POST same detail path: `{action:"claim"}`, `{action:"start_end"}`, `{action:"vote_end",choice:"yes"|"no"}`, `{action:"vote_proposal",choice:"<proposal id>",version:2}`; returns `Week3EventDetail`.
- Contract: `lib/schemas/week3-events.ts`. `event.adoptedProposalId` set means voting is finalized, not resolved. `event.adoptedDraftId` set and `canSubmit` true means open existing milestone draft/lease UI. Status `resolved`/`emailed` implies chat read-only. `expiresAt` is real stored timestamp; use time-machine display conversion.
- AI proposals are structured event data; render a labeled AI proposal card in event chat. No fake human sender. A persistent AI message as first chat entry is NOT implemented; B/E must agree on display and message representation.

## D/E: server-only integration

- When D sets `red_at`, invoke `week3_event_channel(p_event_id)`; idempotently creates a public channel if needed, retains old channel. This does not itself implement scheduling.
- Call `publish_week3_proposals(p_event_id,p_expected_version,p_proposals)` after AI returns 3 distinct objects with nonempty string `id` keys; preserve E's other fields. CAS prevents old responses replacing a newer revision. Old votes deleted. `red_at` unchanged. The actual @AI trigger and proposal generation belong to D/E, not this package. For each new user request D must track which generation is current (CAS alone does not order requests by initiation time).
- After a majority is reached, `adopted_proposal_id` is set. D detects it and generates a normal milestone division draft using E. Run `validateDivision`, and existing integrity checks before linking. `link_week3_event_draft(p_event_id,p_expected_version,p_proposal_id,p_draft_id)` associates draft. Call before exposing the draft as the adopted proposal. This RPC checks project/milestone/status/version, not semantic adherence to proposal. Use the existing milestone lease mechanism and avoid overwriting unrelated open drafts. Actual AI conversion/validation and retry orchestration are not supplied here.
- Existing activation RPC activates linked draft and resolves event atomically via trigger; coordinator must hold valid lease, or any group member if no coordinator. Deadline still enforced. D scheduler must serialize red transition/email decisions using project/event lock and recheck terminal state to avoid races. Email outbox/retry not included. D must integrate time-machine shifts, event generation and AI summary.
- Policy choices: D's current rules count joined member IDs, not unfilled project capacity; self-coordination credit provisionally omitted per D. Red event remains unresolved until draft activation, including at expiry (email policy integration pending).

## Validation

Run local migrations, generate types with --local, `pnpm check`, `pnpm dev`, `node --env-file=.env.local tests/integration/test-week3-events.mjs`, prior suites, `pnpm build`. No remote deployment included.
