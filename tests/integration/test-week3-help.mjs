// owner: C | Local-only help API + transactional RPC integration; run pnpm dev first.
import assert from "node:assert/strict";
import { admin, account, check, cleanup, expect, pass, projectIds, request, tag } from "./helpers/local-auth.mjs";

async function insert(table, values) {
  return check(await admin.from(table).insert(values).select("*").single());
}
const mine = (actor) => request("/api/help-requests/mine", actor, undefined, "GET");
const send = (actor, tid, content = "需要協助測試") => request(`/api/tasks/${tid}/help-requests`, actor, { content });
const respond = (actor, hid, action) => request(`/api/help-requests/${hid}/respond`, actor, { action });
const invitations = (gid) => admin.from("help_requests").select("*").eq("group_id", gid).then(check);
const countEvents = async (gid) => {
  const r = await admin.from("events").select("id", { count: "exact", head: true }).eq("source_key", `help_unanswered:${gid}`);
  check(r);
  return r.count;
};

try {
  const A = await account("help-a");
  const B = await account("help-b");
  const C = await account("help-c");
  const X = await account("help-x");
  const p = await insert("projects", { course: "HCI", team_name: "W3 help", title: `${tag}-help`, member_count: 3, final_deadline: "2099-12-31", created_by: A.user.id });
  projectIds.push(p.id);
  const member = (actor, name) => insert("members", { project_id: p.id, user_id: actor.user.id, display_name: name, color: "#ef4444" });
  const a = await member(A, "A");
  const b = await member(B, "B");
  const c = await member(C, "C");
  const ms = await insert("milestones", { project_id: p.id, created_by: a.id, name: "Week 3", start_date: "2099-01-01", end_date: "2099-02-01" });
  const draft = await insert("division_drafts", { project_id: p.id, milestone_id: ms.id, created_by: a.id, version: 1, source: "manual", status: "active" });
  async function task(title, owners = [a.id], progress = 0) {
    const t = await insert("tasks", { project_id: p.id, milestone_id: ms.id, draft_id: draft.id, title, deadline: "2099-01-15", progress });
    check(await admin.from("task_assignees").insert(owners.map((member_id) => ({ task_id: t.id, member_id }))));
    return t;
  }
  const t = await task("Race");
  expect(await send(null, t.id), 401, "UNAUTHENTICATED");
  expect(await send(X, t.id), 404, "TASK_NOT_FOUND");
  expect(await send(B, t.id), 403, "NOT_ASSIGNEE");
  expect(await send(A, t.id, "   "), 400, "VALIDATION_FAILED");
  const denied = await A.client.rpc("create_week3_help", { p_task_id: t.id, p_member_id: a.id, p_content: "no" });
  assert.ok(denied.error, "authenticated client must not execute write RPC");
  const [first, duplicate] = await Promise.all([send(A, t.id), send(A, t.id)]);
  expect(first, 200); expect(duplicate, 200);
  const gid = first.data.request.id;
  assert.equal(duplicate.data.request.id, gid);
  assert.equal(first.data.request.status, "pending");
  const rows = await invitations(gid);
  assert.deepEqual(rows.map((h) => h.recipient_id).sort(), [b.id, c.id].sort());
  const bh = rows.find((h) => h.recipient_id === b.id);
  const ch = rows.find((h) => h.recipient_id === c.id);
  const am = await mine(A); expect(am, 200);
  assert.equal(am.data.sent.find((g) => g.id === gid).invitationId, null);
  assert.equal(am.data.received.length, 0);
  const bm = await mine(B); expect(bm, 200);
  assert.equal(bm.data.received.find((g) => g.id === gid).invitationId, bh.id);
  assert.equal(bm.data.received.find((g) => g.id === gid).requesterName, "A");
  const xm = await mine(X); expect(xm, 200);
  assert.deepEqual(xm.data, { sent: [], received: [] });
  expect(await respond(A, bh.id, "accept"), 404, "HELP_NOT_FOUND");
  expect(await respond(B, ch.id, "accept"), 404, "HELP_NOT_FOUND");
  assert.equal(check(await A.client.from("help_requests").select("id").eq("group_id", gid)).length, 0);
  pass("Auth, validation, duplicate send, private invitations and no recipient list");

  const rs = await Promise.all([respond(B, bh.id, "accept"), respond(C, ch.id, "accept")]);
  rs.forEach((r) => { expect(r, 200); assert.equal(r.data.request.status, "accepted"); });
  assert.equal(rs.filter((r) => r.data.myResponse === "accepted").length, 2);
  const owners = check(await admin.from("task_assignees").select("*").eq("task_id", t.id));
  assert.equal(owners.length, 3);
  assert.equal(owners.filter((o) => o.joined_via === "help").length, 2);
  assert.equal((await invitations(gid)).filter((h) => h.status === "accepted").length, 2);
  const [bAfter, cAfter] = await Promise.all([mine(B), mine(C)]);
  for (const m of [bAfter, cAfter]) { expect(m, 200); assert.equal(m.data.received.find((g) => g.id === gid).status, "accepted"); }
  assert.equal(await countEvents(gid), 0);
  const recordedHelp = check(
  await admin
    .from("contributions")
    .select("kind,member_id")
    .eq("task_id", t.id)
);

assert.equal(
  recordedHelp.length,
  2,
  "acceptance is recorded as help, not completion"
);

assert.ok(recordedHelp.every((r) => r.kind === "help"));
  pass("Concurrent acceptance adds both helpers; others see aggregate result");

  const sequential = await task("Sequential acceptance");
  const sr = await send(A, sequential.id); expect(sr, 200);
  const sg = sr.data.request.id;
  const si = await invitations(sg);
  const sb = si.find((h) => h.recipient_id === b.id);
  const sc = si.find((h) => h.recipient_id === c.id);
  expect(await respond(B, sb.id, "accept"), 200);
  const waiting = await mine(C); expect(waiting, 200);
  const remaining = waiting.data.received.find((g) => g.id === sg);
  assert.equal(remaining.status, "accepted");
  assert.equal(remaining.myResponse, "pending");
  const joined = await respond(C, sc.id, "accept"); expect(joined, 200);
  assert.equal(joined.data.myResponse, "accepted");
  expect(await respond(C, sc.id, "accept"), 200);
  assert.equal(check(await admin.from("task_assignees").select("member_id").eq("task_id", sequential.id)).length, 3);
  assert.equal(await countEvents(sg), 0);
  pass("An outstanding invitation remains actionable after first acceptance; replay is safe");

  const d = await task("All decline");
  const dr = await send(A, d.id); expect(dr, 200);
  const dg = dr.data.request.id;
  const ds = await invitations(dg);
  const db = ds.find((h) => h.recipient_id === b.id);
  const dc = ds.find((h) => h.recipient_id === c.id);
  const decline1 = await respond(B, db.id, "decline"); expect(decline1, 200);
  assert.equal(decline1.data.request.status, "pending");
  assert.equal(decline1.data.myResponse, "declined");
  assert.equal(await countEvents(dg), 0);
  expect(await respond(B, db.id, "decline"), 200);
  const decline2 = await respond(C, dc.id, "decline"); expect(decline2, 200);
  assert.equal(decline2.data.request.status, "coordinated");
  assert.ok(decline2.data.request.eventId);
  assert.equal(await countEvents(dg), 1);
  assert.ok((await invitations(dg)).every((h) => h.status === "pending" && h.responded_at === null));
  const e = check(await admin.from("events").select("*").eq("id", decline2.data.request.eventId).single());
  assert.equal(e.reason, "help_unanswered"); assert.equal(e.severity, "orange");
  assert.deepEqual(e.involved_member_ids, [a.id]);
  const replay = await respond(B, db.id, "accept"); expect(replay, 200);
  assert.equal(replay.data.request.status, "coordinated");
  assert.equal(await countEvents(dg), 1);
  pass("All decline escalates immediately, clears declined answers, and is idempotent");

  const part = await task("Existing co-owner", [a.id, b.id]);
  const pr = await send(A, part.id); expect(pr, 200);
  assert.deepEqual((await invitations(pr.data.request.id)).map((h) => h.recipient_id), [c.id]);
  const all = await task("No candidates", [a.id, b.id, c.id]);
  const ar = await send(A, all.id); expect(ar, 200);
  assert.equal(ar.data.request.status, "coordinated");
  assert.equal(await countEvents(ar.data.request.id), 1);
  // 12/14：Milestone 結束之前，完工的任務也可以求助、有人答應；結束之後才擋
  const done = await task("Done", [a.id], 100);
  const doneSent = await send(A, done.id); expect(doneSent, 200);
  const doneHelp = (await invitations(doneSent.data.request.id)).find((h) => h.recipient_id === b.id);
  expect(await respond(B, doneHelp.id, "accept"), 200);
  check(await admin.from("milestones").update({ start_date: "2020-01-01", end_date: "2020-02-01" }).eq("id", ms.id));
  expect(await send(A, (await task("Done late", [a.id], 100)).id), 409, "TASK_COMPLETED");
  check(await admin.from("milestones").update({ start_date: "2099-01-01", end_date: "2099-02-01" }).eq("id", ms.id));
  pass("Excludes all co-owners; no candidates escalates immediately; completed task allowed until the milestone ends");

  const timeout = await task("Timeout");
  const tr = await send(A, timeout.id); expect(tr, 200);
  const tg = tr.data.request.id;
  const early = check(await admin.rpc("expire_week3_help", { p_group_id: tg }));
  assert.equal(early.status, "pending");
  const asked = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
  check(await admin.from("help_request_groups").update({ asked_at: asked }).eq("id", tg));
  const late = (await invitations(tg)).find((h) => h.recipient_id === b.id);
  const [tick, lateReply] = await Promise.all([admin.rpc("expire_week3_help", { p_group_id: tg }).then(check), respond(B, late.id, "accept")]);
  assert.equal(tick.status, "coordinated"); expect(lateReply, 200);
  assert.equal(lateReply.data.request.status, "coordinated");
  assert.equal(await countEvents(tg), 1);
  const te = check(await admin.from("events").select("started_at").eq("id", tick.event_id).single());
  assert.equal(Date.parse(te.started_at), Date.parse(asked) + 24 * 60 * 60 * 1000);
  assert.equal(check(await admin.from("task_assignees").select("member_id").eq("task_id", timeout.id)).length, 1);
  pass("Timeout race: deadline is honored even when the scheduler and acceptance overlap");
  console.log("ALL WEEK 3 HELP TESTS PASSED");
} finally {
  await cleanup();
}
