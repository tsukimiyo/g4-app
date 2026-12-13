// owner: C | local-only schema/RLS regression. No Next.js or LLM required.
import assert from "node:assert/strict";
import { admin, account, check, cleanup, pass, projectIds, tag } from "./helpers/local-auth.mjs";

async function insert(table, values) {
  return check(await admin.from(table).insert(values).select("*").single());
}

async function project(actor, label, count) {
  const p = await insert("projects", {
    course: "HCI", team_name: "W3 schema", title: `${tag}-${label}`,
    member_count: count, final_deadline: "2099-12-31", created_by: actor.user.id,
  });
  projectIds.push(p.id);
  return p;
}

async function member(p, actor, name) {
  return insert("members", {
    project_id: p.id, user_id: actor.user.id, display_name: name, color: "#ef4444",
  });
}

async function rows(client, table, column, value, expected) {
  const r = await client.from(table).select("id", { count: "exact", head: true }).eq(column, value);
  check(r);
  assert.equal(r.count, expected, `${table}.${column}=${value}`);
}

async function rejects(result, code, message) {
  assert.equal(result.error?.code, code, JSON.stringify(result.error));
  if (message) assert.match(result.error.message, message);
}

try {
  const a = await account("requester");
  const b = await account("helper1");
  const c = await account("helper2");
  const d = await account("uninvolved");
  const outsider = await account("outsider");
  const p = await project(a, "target", 4);
  const q = await project(outsider, "control", 2);
  const ma = await member(p, a, "A");
  const mb = await member(p, b, "B");
  const mc = await member(p, c, "C");
  await member(p, d, "D");
  const mx = await member(q, outsider, "X");
  const ms = await insert("milestones", {
    project_id: p.id, created_by: ma.id, name: "Week 3",
    start_date: "2099-01-01", end_date: "2099-02-01",
  });
  const draft = await insert("division_drafts", {
    project_id: p.id, milestone_id: ms.id, created_by: ma.id,
    version: 1, source: "manual", status: "active",
  });
  const task = await insert("tasks", {
    project_id: p.id, milestone_id: ms.id, draft_id: draft.id,
    title: "Schema fixture", deadline: "2099-01-15",
  });
  await insert("task_assignees", { task_id: task.id, member_id: ma.id });

  const eventData = {
    project_id: p.id, task_id: task.id, reason: "report_missed",
    source_key: `report_missed:${tag}`, involved_member_ids: [ma.id],
  };
  const event = await insert("events", eventData);
  assert.equal(event.status, "open");
  assert.equal(event.severity, "orange");
  await rejects(await admin.from("events").insert(eventData), "23505");
  await rejects(await admin.from("events").insert({
    ...eventData, source_key: "cross-project-task", project_id: q.id, involved_member_ids: [],
  }), "23503");
  await rejects(await admin.from("events").insert({
    ...eventData, source_key: "cross-project-member", involved_member_ids: [mx.id],
  }), "P0001", /EVENT_MEMBER_INVALID/);
  await rows(b.client, "events", "id", event.id, 1);
  await rows(outsider.client, "events", "id", event.id, 0);
  await rejects(await a.client.from("events").insert({ ...eventData, source_key: "direct-write" }), "42501");
  pass("event derived state, unique source, project isolation and read-only grants");

  const vote = { project_id: p.id, event_id: event.id, member_id: ma.id, vote_type: "end", choice: "yes" };
  await insert("event_votes", vote);
  await rejects(await admin.from("event_votes").insert(vote), "23505");
  await rejects(await admin.from("event_votes").insert({ ...vote, member_id: mx.id }), "23503");
  await rejects(await admin.from("event_votes").insert({ ...vote, member_id: mb.id, choice: "invalid" }), "23514");
  check(await admin.from("event_votes").update({ choice: "no" }).eq("event_id", event.id));
  await rows(b.client, "event_votes", "event_id", event.id, 1);
  await rows(outsider.client, "event_votes", "event_id", event.id, 0);
  pass("vote uniqueness, allowed choices and membership");

  const groupData = { project_id: p.id, task_id: task.id, requester_id: ma.id, content: "Need help" };
  const group = await insert("help_request_groups", groupData);
  const first = await insert("help_requests", { group_id: group.id, project_id: p.id, recipient_id: mb.id });
  const second = await insert("help_requests", { group_id: group.id, project_id: p.id, recipient_id: mc.id });
  await rejects(await admin.from("help_request_groups").insert(groupData), "23505");
  await rejects(await admin.from("help_requests").insert({ group_id: group.id, project_id: p.id, recipient_id: mb.id }), "23505");
  await rows(a.client, "help_request_groups", "id", group.id, 1);
  await rows(a.client, "help_requests", "group_id", group.id, 0);
  await rows(b.client, "help_request_groups", "id", group.id, 1);
  await rows(b.client, "help_requests", "id", first.id, 1);
  await rows(b.client, "help_requests", "id", second.id, 0);
  await rows(c.client, "help_requests", "group_id", group.id, 1);
  await rows(d.client, "help_request_groups", "id", group.id, 0);
  await rows(d.client, "help_requests", "group_id", group.id, 0);
  await rows(outsider.client, "help_request_groups", "id", group.id, 0);
  await rows(outsider.client, "help_requests", "group_id", group.id, 0);
  await rejects(await b.client.from("help_requests").update({ status: "accepted" }).eq("id", first.id), "42501");
  const answeredAt = new Date().toISOString();
  check(await admin.from("help_requests").update({ status: "accepted", responded_at: answeredAt }).eq("id", first.id));
  await rejects(await admin.from("help_requests").update({ status: "accepted", responded_at: answeredAt }).eq("id", second.id), "23505");
  check(await admin.from("help_request_groups").update({ status: "accepted", closed_at: answeredAt }).eq("id", group.id));
  assert.equal(check(await c.client.from("help_request_groups").select("status").eq("id", group.id).single()).status, "accepted");
  pass("private invitations, aggregate status and at-most-one accepted recipient");

  const contribution = {
    project_id: p.id, member_id: mb.id, kind: "coordination", content: "Coordinated event",
    event_id: event.id, source_key: `coordination:${event.id}`,
  };
  const record = await insert("contributions", contribution);
  await rejects(await admin.from("contributions").insert(contribution), "23505");
  await rejects(await admin.from("contributions").insert({ ...contribution, member_id: mx.id }), "23503");
  await rejects(await admin.from("contributions").insert({ ...contribution, kind: "request_help" }), "23514");
  await rows(a.client, "contributions", "id", record.id, 1);
  await rows(outsider.client, "contributions", "id", record.id, 0);
  pass("contribution kinds, deduplication and project isolation");

  const channelData = { project_id: p.id, event_id: event.id, name: "Event", allow_ai: true };
  const channel = await insert("channels", channelData);
  await rejects(await admin.from("channels").insert(channelData), "23505");
  const message = { project_id: p.id, channel_id: channel.id, sender_id: mb.id, content: "Event discussion" };
  await insert("messages", message);
  const redAt = new Date().toISOString();
  const red = check(await admin.from("events").update({ coordinator_id: mb.id, red_at: redAt }).eq("id", event.id).select("*").single());
  assert.equal(red.status, "coordinating");
  assert.equal(red.severity, "red");
  const resolved = check(await admin.from("events").update({ resolved_at: new Date().toISOString() }).eq("id", event.id).select("*").single());
  assert.equal(resolved.status, "resolved");
  // 12/13：事件結束後聊天室照樣可以聊天（migration week3_demo_fixes 拿掉唯讀）
  await insert("messages", message);
  await rows(a.client, "messages", "channel_id", channel.id, 2);
  await rows(outsider.client, "messages", "channel_id", channel.id, 0);
  const ordinary = check(await admin.from("channels").select("id").eq("project_id", p.id).eq("is_default", true).single());
  await insert("messages", { ...message, channel_id: ordinary.id });
  pass("one event channel, still usable after closure, ordinary chat unchanged");

  // cleanup() also checks project cascades with all of the new FK relationships.
  console.log("Week 3 event schema regression passed.");
} finally {
  await cleanup();
}
