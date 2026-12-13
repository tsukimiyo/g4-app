// owner: C | Local-only regression for historical deadlines.
import assert from "node:assert/strict";
import { admin, check, pass, request, expect, cleanup } from "./helpers/local-auth.mjs";
import { fixture, acquire, open, task, patch, save, submit, snapshot, activeTasks, openPath } from "./helpers/week2-division.mjs";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const date = n => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const past = date(-3), changed = date(-2);
try {
  const f = await fixture();
  const { owner, mate, mid, oid, aid } = f;
  check(await admin.from("milestones").update({ start_date: date(-30), end_date: date(30) }).eq("id", mid));
  let token = await acquire(f, owner), draft = await open(f, owner, token);
  const saved = await patch(draft, owner, token, [task("Completed", oid, { deadline: date(5) }), task("Incomplete", oid, { deadline: date(6) })]);
  expect(saved, 200);
  assert.deepEqual(saved.data.warnings, [{ code: "MEMBER_NO_TASK", memberId: aid }]);
  draft = saved.data.draft;
  expect(await submit(draft, owner, token), 200);
  const firstId = draft.id, first = await activeTasks(mid);
  const complete = first.find(t => t.title === "Completed"), incomplete = first.find(t => t.title === "Incomplete");
  assert.ok(complete && incomplete);
  pass("MEMBER_NO_TASK alone does not block submission");
  // Simulate elapsed time; active draft JSON remains unchanged, so it is not a trusted baseline.
  check(await admin.from("tasks").update({ deadline: past, progress: 100 }).eq("id", complete.id));
  check(await admin.from("tasks").update({ deadline: past, progress: 50, report_every_days: 7, report_time: "09:05" }).eq("id", incomplete.id));
  token = await acquire(f, mate);
  const reopened = await request(openPath(f), mate, { milestoneId: mid, lockToken: token });
  expect(reopened, 201); draft = reopened.data.draft;
  const finished = draft.tasks.find(t => t.taskId === complete.id), unfinished = draft.tasks.find(t => t.taskId === incomplete.id);
  assert.equal(finished.deadline, past); assert.equal(unfinished.deadline, past);
  const advisory = [{ code: "MEMBER_NO_TASK", memberId: aid }, { code: "DEADLINE_PAST", taskKey: unfinished.key }];
  assert.deepEqual(reopened.data.warnings, advisory);
  const unchanged = [{ ...finished, title: "Completed revised" }, { ...unfinished, title: "Incomplete revised" }];
  const edited = await patch(draft, mate, token, unchanged);
  expect(edited, 200); assert.deepEqual(edited.data.warnings, advisory); draft = edited.data.draft;
  pass("Open and PATCH distinguish completed and incomplete historical tasks");
  for (const bad of [
    [...unchanged, task("New past", oid, { deadline: changed })],
    [unchanged[0], { ...unchanged[1], deadline: changed }],
    [unchanged[1], { ...unchanged[0], deadline: changed }],
  ]) {
    draft = await save(draft, mate, token, bad);
    const failed = await submit(draft, mate, token);
    expect(failed, 409, "DRAFT_HAS_WARNINGS");
    assert.ok(failed.data.error.details.warnings.some(w => w.code === "DEADLINE_PAST"));
    assert.ok(!failed.data.error.details.warnings.some(w => w.code === "MEMBER_NO_TASK"));
    const ms = check(await admin.from("milestones").select("updated_at").eq("id", mid).single());
    const rpc = await admin.rpc("activate_week2_draft", {
      p_draft_id: draft.id, p_member_id: aid, p_lock_token: token,
      p_expected_updated_at: draft.updatedAt, p_expected_milestone_updated_at: ms.updated_at, p_expected_members: [oid, aid],
    });
    assert.equal(rpc.error?.message, "DRAFT_INVALID", JSON.stringify(rpc));
    assert.equal((await snapshot(firstId)).status, "active");
    assert.equal((await snapshot(draft.id)).status, "draft");
    const current = await activeTasks(mid);
    assert.equal(current.find(t => t.id === complete.id).title, complete.title);
    assert.equal(current.find(t => t.id === incomplete.id).deadline, past);
    assert.equal(check(await admin.from("milestone_locks").select("milestone_id").eq("milestone_id", mid)).length, 1);
  }
  pass("New or changed past deadlines blocked by API and direct RPC; transaction rolls back");
  for (const [bad, code] of [
    [[{ ...unchanged[0], assignees: [] }, unchanged[1]], "TASK_NO_ASSIGNEE"],
    [[{ ...unchanged[0], deadline: null }, unchanged[1]], "DEADLINE_MISSING"],
    [[{ ...unchanged[0], deadline: date(31) }, unchanged[1]], "DEADLINE_AFTER_FINAL"],
    [[{ ...unchanged[0], deadline: date(-31) }, unchanged[1]], "DEADLINE_BEFORE_MILESTONE"],
    [[{ ...unchanged[0], title: unchanged[1].title }, unchanged[1]], "DUPLICATE_TITLE"],
  ]) {
    draft = await save(draft, mate, token, bad);
    const failed = await submit(draft, mate, token);
    expect(failed, 409, "DRAFT_HAS_WARNINGS");
    assert.ok(failed.data.error.details.warnings.some(w => w.code === code), code);
  }
  draft = await save(draft, mate, token, []);
  expect(await submit(draft, mate, token), 409, "DRAFT_HAS_WARNINGS");
  pass("Other blocking rules unchanged");
  draft = await save(draft, mate, token, [...unchanged, task("Due today", oid, { deadline: today })]);
  expect(await submit(draft, mate, token), 200);
  const result = await activeTasks(mid), kept = result.find(t => t.id === incomplete.id);
  assert.equal(result.length, 3); assert.equal(result.find(t => t.id === complete.id).progress, 100);
  assert.equal(kept.progress, 50); assert.equal(kept.deadline, past);
  assert.equal(kept.report_every_days, 7); assert.equal(kept.report_time, "23:59:00"); // 12/13：一律 23:59
  assert.equal((await snapshot(firstId)).status, "superseded");
  assert.equal(check(await admin.from("milestone_locks").select("milestone_id").eq("milestone_id", mid)).length, 0);
  pass("Unchanged overdue dates and due today activate; IDs, progress, frequency preserved");
  token = await acquire(f, owner); draft = await open(f, owner, token);
  draft = await save(draft, owner, token, draft.tasks.map(t => t.taskId === complete.id ? { ...t, deadline: today } : t));
  expect(await submit(draft, owner, token), 200);
  assert.equal((await activeTasks(mid)).find(t => t.id === complete.id).deadline, today);
  pass("Changed deadline to today allowed");
  console.log("ALL WEEK 2 DEADLINE WARNING TESTS PASSED");
} finally { await cleanup(); }
