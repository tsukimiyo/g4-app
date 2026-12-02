// owner: C | Local-only API integration tests. Start Next.js with local Supabase.
import assert from "node:assert/strict";
import { admin, projectIds, tag, check, pass, account, request, expect, cleanup } from "./helpers/local-auth.mjs";

try {
  const owner = await account("milestone-owner");
  const teammate = await account("milestone-teammate");
  const outsider = await account("milestone-outsider");
  // Verify the fixtures in the local DB before making write requests.
  const project = check(await admin.from("projects").insert({
    course: "HCI", team_name: "Local Week 2", title: `Milestone ${tag}`,
    member_count: 2, final_deadline: "2099-12-31", created_by: owner.user.id,
  }).select("id").single());
  const pid = project.id;
  projectIds.push(pid);
  const members = check(await admin.from("members").insert([
    { project_id: pid, user_id: owner.user.id, display_name: "Owner", color: "#ef4444" },
    { project_id: pid, user_id: teammate.user.id, display_name: "Teammate", color: "#3b82f6" },
  ]).select("id,user_id"));
  const actorMember = (actor) => members.find((m) => m.user_id === actor.user.id).id;
  const root = `/api/projects/${pid}/milestones`;
  const body = { name: "Implementation", startDate: "2099-01-01", endDate: "2099-01-31" };
  expect(await request(root, null, body), 401, "UNAUTHENTICATED");
  expect(await request(root, outsider, body), 403, "NOT_MEMBER");
  expect(await request(root, owner, { ...body, startDate: "2099-02-30" }), 400, "VALIDATION_FAILED");
  expect(await request(root, owner, { ...body, endDate: "2098-12-31" }), 400, "VALIDATION_FAILED");
  const created = await request(root, teammate, body);
  expect(created, 201);
  const mid = created.data.milestone.id;
  assert.equal(created.data.milestone.createdBy, actorMember(teammate));
  assert.equal(check(await admin.from("milestones").select("project_id").eq("id", mid).single()).project_id, pid);
  const path = `${root}/${mid}`;
  const lockPath = `${path}/lock`;
  expect(await request(path, outsider, { name: "Unauthorized" }, "PATCH"), 403, "NOT_MEMBER");
  const modified = await request(path, owner, { name: "Updated" }, "PATCH");
  expect(modified, 200);
  assert.equal(modified.data.milestone.name, "Updated");
  expect(await request(path, owner, { endDate: "2098-12-31" }, "PATCH"), 400, "VALIDATION_FAILED");
  pass("Milestone authentication, member creation/update and date validation");

  expect(await request(lockPath, outsider), 403, "NOT_MEMBER");
  const actors = [owner, teammate];
  const results = await Promise.all(actors.map((a) => request(lockPath, a)));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const wi = results.findIndex((r) => r.status === 200);
  const winner = actors[wi];
  const loser = actors[1 - wi];
  const held = results[wi].data;
  assert.equal(held.state, "held");
  assert.equal(held.lockedBy, actorMember(winner));
  expect(results[1 - wi], 409, "MILESTONE_LOCKED");
  assert.equal(results[1 - wi].data.error.details.lockedBy, actorMember(winner));
  assert.ok(!JSON.stringify(results[1 - wi].data).includes(held.lockToken));
  expect(await request(lockPath, winner), 409, "MILESTONE_LOCKED");
  expect(await request(lockPath, loser, { lockToken: held.lockToken }, "DELETE"), 409, "EDIT_LOCK_LOST");
  expect(await request(path, owner, undefined, "DELETE"), 409, "MILESTONE_EDITING");
  const secretRead = await loser.client.from("milestone_lock_tokens").select("lock_token").eq("milestone_id", mid);
  assert.ok(secretRead.error || secretRead.data.length === 0);
  const direct = await winner.client.rpc("week2_milestone_lease", {
    p_project_id: pid, p_milestone_id: mid, p_member_id: actorMember(winner), p_action: "acquire",
  });
  assert.ok(["42501", "PGRST202"].includes(direct.error?.code), JSON.stringify(direct.error));
  pass("Concurrent lock acquisition, token isolation and deletion guard");

  // Simulate recent activity and inactivity without sleeping for two minutes.
  const now = Date.now();
  const expiry = new Date(now + 60000).toISOString();
  check(await admin.from("milestone_locks").update({
    updated_at: new Date(now - 60000).toISOString(), expires_at: expiry,
  }).eq("milestone_id", mid));
  const idle = await request(lockPath, winner, { lockToken: held.lockToken, idleMs: 90000 }, "PATCH");
  expect(idle, 200);
  assert.equal(Date.parse(idle.data.expiresAt), Date.parse(expiry));
  const renewed = await request(lockPath, winner, { lockToken: held.lockToken, idleMs: 0 }, "PATCH");
  expect(renewed, 200);
  assert.ok(Date.parse(renewed.data.expiresAt) > Date.parse(expiry));
  assert.equal(renewed.data.lockToken, held.lockToken);
  expect(await request(lockPath, winner, { lockToken: held.lockToken, idleMs: 120000 }, "PATCH"), 400, "VALIDATION_FAILED");
  check(await admin.from("milestone_locks").update({
    updated_at: new Date(now - 180000).toISOString(), expires_at: new Date(now - 60000).toISOString(),
  }).eq("milestone_id", mid));
  expect(await request(lockPath, winner, { lockToken: held.lockToken, idleMs: 0 }, "PATCH"), 409, "EDIT_LOCK_LOST");
  const takeover = await request(lockPath, loser);
  expect(takeover, 200);
  assert.notEqual(takeover.data.lockToken, held.lockToken);
  expect(await request(lockPath, winner, { lockToken: held.lockToken }, "DELETE"), 409, "EDIT_LOCK_LOST");
  expect(await request(lockPath, loser, { lockToken: takeover.data.lockToken }, "DELETE"), 200);
  assert.equal(check(await admin.from("milestone_lock_tokens").select("milestone_id").eq("milestone_id", mid)).length, 0);
  pass("Idle heartbeat, expiry, takeover, stale token and release");

  // Separate milestones can be edited independently.
  const other = await request(root, owner, { ...body, name: "Independent" });
  expect(other, 201);
  const otherPath = `${root}/${other.data.milestone.id}`;
  expect(await request(lockPath, owner), 200);
  const independent = await request(`${otherPath}/lock`, teammate);
  expect(independent, 200);
  expect(await request(`${otherPath}/lock`, teammate, { lockToken: independent.data.lockToken }, "DELETE"), 200);
  expect(await request(otherPath, teammate, undefined, "DELETE"), 200);
  assert.equal(check(await admin.from("milestones").select("id").eq("id", mid)).length, 1);
  pass("Independent milestone locks and member deletion");

  expect(await request("/api/profile", null, { displayName: "Owner", avatarColor: "#ef4444" }, "PUT"), 401, "UNAUTHENTICATED");
  expect(await request("/api/profile", owner, { displayName: " ", avatarColor: "#ef4444" }, "PUT"), 400, "VALIDATION_FAILED");
  const profile = await request("/api/profile", owner, { displayName: "Owner profile", avatarColor: "#ef4444", userId: teammate.user.id }, "PUT");
  expect(profile, 200);
  assert.equal(profile.data.profile.userId, owner.user.id);
  assert.equal(check(await admin.from("profiles").select("user_id").eq("user_id", teammate.user.id)).length, 0);
  assert.equal(check(await teammate.client.from("profiles").select("user_id").eq("user_id", owner.user.id)).length, 1);
  assert.equal(check(await outsider.client.from("profiles").select("user_id").eq("user_id", owner.user.id)).length, 0);
  pass("Profile self-write and teammate-only reads");
  console.log("ALL WEEK 2 MILESTONE API TESTS PASSED");
} finally {
  await cleanup();
}
