// owner：D（12/8 組上決議）。Milestone 修改／刪除規則、「全組」預設允許 AI 讀取。
// 只能對本機 Supabase 跑（helpers 會檢查），用法見 README.md。
import assert from "node:assert/strict";
import { admin, projectIds, tag, check, pass, account, request, expect, cleanup } from "./helpers/local-auth.mjs";

const DAY = 86400000;
const taipei = (days) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + days * DAY));
const notes = async (pid, kind) => check(await admin.from("notifications").select("member_id, title, body, link").eq("project_id", pid).eq("kind", kind));

try {
  const A = await account("w2ms-a");
  const B = await account("w2ms-b");
  const created = await request("/api/projects", A, { course: "HCI", teamName: "W2 ms", title: `W2 ms ${tag}`, memberCount: 2, finalDeadline: taipei(60), displayName: "阿明", taEmails: [] });
  expect(created, 201);
  const pid = created.data.project.id;
  projectIds.push(pid);
  const a = created.data.member.id;
  const invite = await request(`/api/projects/${pid}/invites`, A);
  const b = (await request(`/api/join/${invite.data.code}`, B, { displayName: "小華" })).data.member.id;

  // ---------- 全組聊天室預設允許 AI 讀取 ----------
  const general = check(await admin.from("channels").select("allow_ai").eq("project_id", pid).eq("is_default", true).single());
  assert.equal(general.allow_ai, true);
  pass("The default group chat allows AI reading");

  // ---------- 刪除：沒有任務才可以 ----------
  const empty = await request(`/api/projects/${pid}/milestones`, A, { name: "空的", startDate: taipei(0), endDate: taipei(10) });
  expect(empty, 201);
  const emptyId = empty.data.milestone.id;
  const lockEmpty = await request(`/api/projects/${pid}/milestones/${emptyId}/lock`, A);
  expect(lockEmpty, 200);
  expect(await request(`/api/projects/${pid}/milestones/${emptyId}`, B, undefined, "DELETE"), 409, "MILESTONE_EDITING");
  expect(await request(`/api/projects/${pid}/milestones/${emptyId}/lock`, A, { lockToken: lockEmpty.data.lockToken }, "DELETE"), 200);
  expect(await request(`/api/projects/${pid}/milestones/${emptyId}`, B, undefined, "DELETE"), 200);
  assert.equal(check(await admin.from("milestones").select("id").eq("id", emptyId)).length, 0);
  const deleted = await notes(pid, "milestone_deleted");
  assert.deepEqual(deleted.map((n) => n.member_id), [a], "通知全組（刪除的人除外）");
  assert.ok(deleted[0].title.includes("小華") && deleted[0].title.includes("空的"));

  const endDate = taipei(30);
  const ms = await request(`/api/projects/${pid}/milestones`, A, { name: "期中", startDate: taipei(0), endDate });
  const mid = ms.data.milestone.id;
  const lock = await request(`/api/projects/${pid}/milestones/${mid}/lock`, A);
  const token = lock.data.lockToken;
  const opened = await request(`/api/projects/${pid}/drafts`, A, { milestoneId: mid, lockToken: token });
  const t = (title, deadline, memberId) => ({ key: crypto.randomUUID(), taskId: null, title, assignees: [{ memberId, part: null }], deadline, deadlineText: null, evidence: [], confidence: null, reportEveryDays: null, reportTime: "21:00" });
  const saved = await request(`/api/drafts/${opened.data.draft.id}`, A, { lockToken: token, expectedUpdatedAt: opened.data.draft.updatedAt, tasks: [t("早", taipei(5), a), t("中", taipei(20), b), t("晚", endDate, b)] }, "PATCH");
  expect(saved, 200);
  expect(await request(`/api/drafts/${saved.data.draft.id}/submit`, A, { lockToken: token, expectedUpdatedAt: saved.data.draft.updatedAt }), 200);
  // 最新動態：分工通知寫出「你」多了哪些任務（送出的人 A 不收）
  const division = await notes(pid, "division_activated");
  assert.deepEqual(division.map((n) => [n.member_id, n.body]), [[b, "你有 2 項新任務：「中」「晚」。"]]);
  // 送出分工時編輯權已釋放
  expect(await request(`/api/projects/${pid}/milestones/${mid}`, B, undefined, "DELETE"), 409, "MILESTONE_HAS_TASKS");
  assert.equal(check(await admin.from("milestones").select("id").eq("id", mid)).length, 1);
  pass("Only milestones without tasks can be deleted; the group is notified");

  // ---------- 修改：名稱、延後、提前 ----------
  const patch = (actor, body) => request(`/api/projects/${pid}/milestones/${mid}`, actor, body, "PATCH");
  const deadlines = async () => Object.fromEntries(check(await admin.from("tasks").select("title, deadline").eq("milestone_id", mid)).map((x) => [x.title, x.deadline]));
  const before = await deadlines();
  const renamed = await patch(B, { name: "期中報告" });
  expect(renamed, 200);
  assert.equal(renamed.data.milestone.name, "期中報告");
  assert.equal(renamed.data.clampedTasks, 0);
  const later = await patch(B, { endDate: taipei(40) });
  expect(later, 200);
  assert.equal(later.data.clampedTasks, 0);
  assert.deepEqual(await deadlines(), before, "往後延：任務不動");
  const earlier = await patch(B, { endDate: taipei(10) });
  expect(earlier, 200);
  assert.equal(earlier.data.clampedTasks, 2);
  assert.deepEqual(await deadlines(), { 早: taipei(5), 中: taipei(10), 晚: taipei(10) }, "提前：超出的任務改成新的截止日");
  const active = check(await admin.from("division_drafts").select("tasks").eq("milestone_id", mid).eq("status", "active").single());
  assert.deepEqual(active.tasks.map((x) => x.deadline), [taipei(5), taipei(10), taipei(10)], "生效中的分工也同步");
  const updated = await notes(pid, "milestone_updated");
  assert.equal(updated.length, 3);
  assert.ok(updated.every((n) => n.member_id === a), "通知全組（修改的人除外）");
  assert.ok(updated.some((n) => n.body?.includes("2 項任務的截止日跟著提前")));
  // 被改到的人看到自己的任務（A 改，B 收）
  expect(await request(`/api/projects/${pid}/milestones/${mid}`, A, { endDate: taipei(8) }, "PATCH"), 200);
  const mine = (await notes(pid, "milestone_updated")).filter((n) => n.member_id === b);
  assert.equal(mine.length, 1);
  assert.ok(mine[0].body.startsWith(`你負責的「中」「晚」截止日改成 ${Number(taipei(8).slice(5, 7))}/${Number(taipei(8).slice(8))}。`), mine[0].body);
  pass("Edit name/dates: later end keeps tasks, earlier end pulls task deadlines back; group notified, affected members see their tasks");

  expect(await patch(B, { startDate: taipei(20) }), 400, "VALIDATION_FAILED"); // 開始日晚於截止日
  expect(await patch(B, {}), 400, "VALIDATION_FAILED");
  const relock = await request(`/api/projects/${pid}/milestones/${mid}/lock`, A);
  expect(relock, 200);
  expect(await patch(B, { name: "x" }), 409, "MILESTONE_EDITING");
  expect(await request(`/api/projects/${pid}/milestones/${crypto.randomUUID()}`, B, { name: "x" }, "PATCH"), 404, "MILESTONE_NOT_FOUND");
  pass("Edit is rejected while someone is editing the division, or with invalid dates");

  console.log("ALL WEEK 2 MILESTONE RULE TESTS PASSED");
} finally {
  await cleanup();
}
