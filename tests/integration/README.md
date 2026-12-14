# C Week 1 local integration tests

Run with local Supabase (127.0.0.1:54321) and a Next.js dev server on localhost:3000 configured for that **same local DB**. Never use a cloud environment. `.env.local` is required but not committed. Check that shell environment variables and `.env.development.local` do not override the local URL/keys. Run from the repo root in a second terminal:

```powershell
node --env-file=.env.local tests/integration/test-projects.mjs
node --env-file=.env.local tests/integration/test-invites.mjs
node --env-file=.env.local tests/integration/test-drafts.mjs
node --env-file=.env.local tests/integration/test-confirm-frequency.mjs
```

The suites use the existing SDK and create independent temporary accounts and projects. They clean up only their own fixtures by default; use `--keep` on an individual suite to inspect its data. A cleanup error gives a nonzero exit code. No Google OAuth, Claude API, or new dependency is needed. Do not commit local keys, temporary snippets, or generated local data. Vitest/`pnpm check` does not run these tests; invoke them explicitly. These tests cover HTTP, authentication, RLS, RPC permissions, transactions, concurrent joins and confirmations, and C-09 regressions. They do not cover client-side stale-screen edits/votes or D/E end-to-end extraction.

## D Week 2 suites

Same setup. `test-week2-imports-notifications.mjs` hits the demo LLM cache only when the dev server runs with `LLM_USE_CACHE=1` (otherwise the extract-success part is skipped). `test-week2-reports-reviews.mjs` also calls `/api/cron/tick`, so the dev server and the suite must load the same `CRON_SECRET` (use one local env file for both). `test-week2-chat-imports.mjs` needs no LLM: if the dev server has a working LLM key, its one extract call is real (a single short test message); otherwise that step only checks the failure path.

```powershell
node --env-file=.env.local tests/integration/test-week2-imports-notifications.mjs
node --env-file=.env.local tests/integration/test-week2-reports-reviews.mjs
node --env-file=.env.local tests/integration/test-week2-chat-imports.mjs
node --env-file=.env.local tests/integration/test-week2-milestone-rules.mjs
node --env-file=.env.local tests/integration/test-week2-time-machine.mjs
node --env-file=.env.local tests/integration/test-week3-deadline-check.mjs
node --env-file=.env.local tests/integration/test-week3-chat-division.mjs
node --env-file=.env.local tests/integration/test-week3-event-machine.mjs
node --env-file=.env.local tests/integration/test-week3-event-agent.mjs
node --env-file=.env.local tests/integration/test-week3-contribution-review.mjs
node --env-file=.env.local tests/integration/test-week3-no-exceptions.mjs
```

They cover milestone transcript import (edit lock, `autoMapped`, extract merged into the open draft), division notifications with RLS, routine report periods, anonymous review dispatch, questions, re-report, test-mode reminders, `nextReportAt` and the cron secret.
