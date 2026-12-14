// 12/14 組上決議：完工的任務在 Milestone 結束前沒有例外、兩次質疑的事件卡、改專題資訊、@AI 通知。
// 只能對本機 Supabase 跑（helpers 會檢查），用法見 README.md。
// 疑問改寫與 @AI 會用 dev server 的 LLM 設定；沒有 LLM 也會過（疑問 = null、@AI 通知換成失敗那句）。
import assert from "node:assert/strict";
import { admin, base, projectIds, tag, check, pass, account, request, expect, cleanup } from "./helpers/local-auth.mjs";

const DAY = 86400_000;
const taipei = (ms) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
const get = async (path, actor) => {
  const res = await fetch(base + path, { headers: { Cookie: [...actor.jar].map(([n, v]) => `${n}=${encodeURIComponent(v)}`).join("; ") }, redirect: "manual" });
  return { status: res.status, data: JSON.parse(await res.text()) };
};
async function until(run, what, ms = 90_000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 500))) {
    const value = await run();
    if (value) return value;
  }
  assert.fail(`逾時：${what}`);
}

try {
  const names = ["阿明", "小華", "小美"];
  const actors = [await account("nx-a"), await account("nx-b"), await account("nx-c")];
  const [A, B] = actors;
  const outsider = await account("nx-x");
  // ---------- 不用設定人數；「其他」頁改名稱與助教信箱 ----------
  const created = await request("/api/projects", A, { course: "HCI", teamName: "NX", title: `NX ${tag}`, finalDeadline: taipei(Date.now() + 60 * DAY), displayName: names[0], taEmails: [] });
  expect(created, 201);
  const pid = created.data.project.id;
  projectIds.push(pid);
  const ids = [created.data.member.id];
  for (const i of [1, 2]) {
    const invite = await request(`/api/projects/${pid}/invites`, A);
    ids.push((await request(`/api/join/${invite.data.code}`, actors[i], { displayName: names[i] })).data.member.id);
  }
  const path = `/api/projects/${pid}`;
  expect(await request(path, outsider, { title: "x", taEmails: [] }, "PATCH"), 403, "NOT_MEMBER");
  expect(await request(path, B, { title: "  ", taEmails: [] }, "PATCH"), 400, "VALIDATION_FAILED");
  expect(await request(path, B, { title: "x", taEmails: ["not-an-email"] }, "PATCH"), 400, "VALIDATION_FAILED");
  expect(await request(path, B, { title: " 新名稱 ", taEmails: ["ta@example.com", "ta@example.com"] }, "PATCH"), 200);
  assert.deepEqual(check(await admin.from("projects").select("title, ta_emails").eq("id", pid).single()), { title: "新名稱", ta_emails: ["ta@example.com"] });
  pass("No head count; any member can edit the title and TA emails");

  // ---------- 完工後再回報 ----------
  const ms = await request(`${path}/milestones`, A, { name: "期中", startDate: taipei(Date.now() - DAY), endDate: taipei(Date.now() + 10 * DAY) });
  const mid = ms.data.milestone.id;
  const token = (await request(`${path}/milestones/${mid}/lock`, A)).data.lockToken;
  const opened = await request(`${path}/drafts`, A, { milestoneId: mid, lockToken: token });
  const t = (title, memberId) => ({ key: title, taskId: null, title, assignees: [{ memberId, part: null }], deadline: taipei(Date.now() + 5 * DAY), deadlineText: null, evidence: [], confidence: null, reportEveryDays: null, reportTime: "21:00" });
  const saved = await request(`/api/drafts/${opened.data.draft.id}`, A, { lockToken: token, expectedUpdatedAt: opened.data.draft.updatedAt, tasks: ["整理問卷", "畫流程圖", "寫報告"].map((x, i) => t(x, ids[i])) }, "PATCH");
  expect(saved, 200);
  expect(await request(`/api/drafts/${saved.data.draft.id}/submit`, A, { lockToken: token, expectedUpdatedAt: saved.data.draft.updatedAt }), 200);
  const tid = check(await admin.from("tasks").select("id").eq("milestone_id", mid).eq("title", "整理問卷").single()).id;
  check(await admin.from("tasks").update({ report_every_days: 3, report_anchor_at: new Date().toISOString() }).eq("id", tid));
  const report = (progress, note) => request("/api/checkins", A, { taskId: tid, kind: "routine", progress, note });
  expect(await report(100, "都整理完了"), 201);
  const first = await report(100, "都整理完了，放在雲端");
  expect(first, 201);
  const mine = (await get("/api/tasks/mine", A)).data.tasks.find((x) => x.id === tid);
  assert.equal(mine.progress, 100);
  assert.equal(mine.milestoneEnded, false);
  assert.equal(mine.nextReportAt, null, "完工不催");
  pass("A completed task can be reported again and is not nagged");

  // ---------- 完工的回報被質疑兩次 → 事件卡有回報與疑問 ----------
  const ask = async (checkinId, question) => {
    const review = await until(async () => check(await admin.from("reviews").select("id, reviewer_id").eq("checkin_id", checkinId).eq("kind", "assigned").maybeSingle()), "分配檢查人");
    expect(await request(`/api/reviews/${review.id}`, actors[ids.indexOf(review.reviewer_id)], { result: "question", question }), 200);
    return review.reviewer_id;
  };
  const r1 = await ask(first.data.checkin.id, "你寫完了？雲端根本是空的欸");
  const again = await request(`/api/checkins/${first.data.checkin.id}/recheck`, A, { progress: 100, note: "連結貼在群組了" });
  expect(again, 201);
  const r2 = await ask(again.data.checkin.id, "點進去還是沒東西啊");
  assert.notEqual(r1, r2);
  const ev = (await until(async () => {
    const r = await get(`${path}/coordination`, B);
    return r.data.events.some((e) => e.reason === "disputed") && r.data.events;
  }, "開事件", 30_000)).find((e) => e.reason === "disputed");
  assert.equal(ev.taskId, tid, "完工的任務也會開事件");
  assert.deepEqual(ev.dispute.map((e) => e.kind), ["report", "question", "rereport", "question"]);
  assert.equal(ev.dispute[0].note, "都整理完了，放在雲端");
  assert.equal(ev.dispute[2].note, "連結貼在群組了");
  const text = JSON.stringify(ev.dispute);
  assert.ok(!text.includes("根本是空的欸") && !text.includes(r1) && !text.includes(r2), "不能有疑問原文與檢查人");
  const detail = await get(`${path}/events/${ev.eventId}`, B);
  assert.deepEqual(detail.data.dispute, ev.dispute);
  const notes = check(await admin.from("notifications").select("member_id, kind").eq("project_id", pid).in("kind", ["review_question", "recheck_disputed"]));
  assert.equal(notes.filter((n) => n.member_id === ids[0]).length, 1, "被質疑的人只收到第一次的通知");
  assert.equal(notes.filter((n) => n.kind === "recheck_disputed").length, 2, "其他兩人知道需要協調");
  pass("Two questions on a completed report open an event that shows both reports and neutral questions");

  // ---------- 紅色事件的 @AI：開始與結果都在聊天室通知全組 ----------
  check(await admin.from("events").update({ started_at: new Date(Date.now() - 25 * 3600_000).toISOString() }).eq("id", ev.eventId));
  check(await admin.from("events").update({ red_at: new Date().toISOString() }).eq("id", ev.eventId));
  check(await admin.rpc("week3_event_channel", { p_event_id: ev.eventId }));
  const channel = await until(async () => check(await admin.from("channels").select("id").eq("event_id", ev.eventId).maybeSingle()), "事件聊天室");
  expect(await request(`${path}/channels/${channel.id}/messages`, B, { content: "@AI 請小華一起整理" }), 201);
  const contents = async () => check(await admin.from("messages").select("content").eq("channel_id", channel.id).order("created_at")).map((m) => m.content);
  await until(async () => (await contents()).some((c) => c.startsWith("（AI 正在")), "AI 開始的通知", 20_000);
  const all = await until(async () => { const c = await contents(); return c.some((x) => /^（AI (已經|這次沒有)/.test(x)) && c; }, "AI 結果的通知");
  console.log(all);
  pass("@AI announces the start and the result in the event chat");

  // ---------- Milestone 結束之後維持鎖定 ----------
  check(await admin.from("milestones").update({ start_date: taipei(Date.now() - 20 * DAY), end_date: taipei(Date.now() - DAY) }).eq("id", mid));
  assert.equal((await get("/api/tasks/mine", A)).data.tasks.find((x) => x.id === tid).milestoneEnded, true);
  pass("After the milestone ends the task is marked as locked");
} finally {
  await cleanup();
}
