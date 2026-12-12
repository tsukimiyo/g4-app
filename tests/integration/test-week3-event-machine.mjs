// owner：D（Week 3，spec-changes #44、#45）。需要協調寫進 events 表＋排程：
// 新開事件、自動結束（沒人協調時）、有人協調不自動結束、橘轉紅（開事件聊天室、通知）、紅色寄信給助教（測試專題模擬）、
// 求助 24 小時沒人接 → 需要協調。用測試專題的時光機快轉。
// 只能對本機 Supabase 跑（helpers 會檢查），用法見 README.md。
import assert from "node:assert/strict";
import { admin, base, projectIds, tag, check, pass, account, request, expect, cleanup } from "./helpers/local-auth.mjs";

const DAY = 86400000;
const MIN = 60000;
const taipei = (ms) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
const get = async (path, actor) => {
  const res = await fetch(base + path, { headers: { Cookie: [...actor.jar].map(([n, v]) => `${n}=${encodeURIComponent(v)}`).join("; ") } });
  return { status: res.status, data: await res.json() };
};

try {
  const A = await account("em-a");
  const B = await account("em-b");
  const created = await request("/api/projects", A, { course: "HCI", teamName: "EM", title: `EM ${tag}`, memberCount: 3, finalDeadline: taipei(Date.now() + 60 * DAY), displayName: "阿明", taEmails: ["ta@example.com"], isTest: true });
  expect(created, 201);
  const pid = created.data.project.id;
  projectIds.push(pid);
  const a = created.data.member.id;
  const invite = await request(`/api/projects/${pid}/invites`, A);
  const b = (await request(`/api/join/${invite.data.code}`, B, { displayName: "小華" })).data.member.id;

  // 四項任務都給小華：流程圖、簡報、報告（等一下改成昨天截止），海報（拿來求助）
  const ms = await request(`/api/projects/${pid}/milestones`, A, { name: "期中", startDate: taipei(Date.now()), endDate: taipei(Date.now() + 20 * DAY) });
  const mid = ms.data.milestone.id;
  const token = (await request(`/api/projects/${pid}/milestones/${mid}/lock`, A)).data.lockToken;
  const opened = await request(`/api/projects/${pid}/drafts`, A, { milestoneId: mid, lockToken: token });
  const task = (title) => ({ key: crypto.randomUUID(), taskId: null, title, assignees: [{ memberId: b, part: null }], deadline: taipei(Date.now() + 10 * DAY), deadlineText: null, evidence: [], confidence: null, reportEveryDays: null, reportTime: "21:00" });
  const saved = await request(`/api/drafts/${opened.data.draft.id}`, A, { lockToken: token, expectedUpdatedAt: opened.data.draft.updatedAt, tasks: ["流程圖", "簡報", "報告", "海報"].map(task) }, "PATCH");
  expect(saved, 200);
  expect(await request(`/api/drafts/${saved.data.draft.id}/submit`, A, { lockToken: token, expectedUpdatedAt: saved.data.draft.updatedAt }), 200);
  const tasks = Object.fromEntries(check(await admin.from("tasks").select("id, title").eq("milestone_id", mid)).map((t) => [t.title, t.id]));
  for (const title of ["流程圖", "簡報"]) expect(await request(`/api/tasks/${tasks[title]}/frequency`, B, { reportEveryDays: 1, reportTime: "21:00" }, "PUT"), 200);
  check(await admin.from("tasks").update({ deadline: taipei(Date.now() - DAY) }).in("id", [tasks["流程圖"], tasks["簡報"], tasks["報告"]]));
  const help = await request(`/api/tasks/${tasks["海報"]}/help-requests`, B, { content: "海報的插圖來不及，誰可以幫忙？" });
  expect(help, 200);

  const travel = async (minutes) => {
    const r = await request(`/api/projects/${pid}/time-travel`, A, { minutes });
    expect(r, 200);
    return r.data.events;
  };
  const eventOf = async (title) => check(await admin.from("events").select("*").eq("task_id", tasks[title]).order("started_at", { ascending: false }).limit(1).maybeSingle());
  const coordination = async () => (await get(`/api/projects/${pid}/coordination`, A)).data.events;

  // ---------- 截止日已過 → 開事件（同步寫進 events 表） ----------
  const first = await travel(1);
  assert.equal(first.created, 3, JSON.stringify(first));
  let list = await coordination();
  assert.deepEqual(list.map((e) => e.taskTitle).sort(), ["報告", "流程圖", "簡報"]);
  assert.ok(list.every((e) => e.reason === "deadline_passed" && e.severity === "orange" && e.eventId && e.coordinatorId === null));
  const report = await eventOf("報告");
  assert.equal(report.source_key, `deadline_passed:${tasks["報告"]}`);
  assert.deepEqual(report.involved_member_ids, [b]);
  assert.ok(Date.now() - Date.parse(report.started_at) <= 60 * MIN + 2 * MIN, "開始時間最多往前算 1 小時");
  const apiEvents = (await get(`/api/projects/${pid}/events`, B)).data.events;
  assert.ok(list.every((e) => apiEvents.some((x) => x.id === e.eventId)), "和 C 的事件 API 是同一張表");
  assert.equal((await travel(1)).created, 0, "同一件事不重複開");
  pass("Passed deadlines open one event each in the events table; the personal page and the event API agree");

  // ---------- 情況消失：沒人協調 → 自動結束；有人協調 → 不動 ----------
  const claimed = await eventOf("簡報");
  expect(await request(`/api/projects/${pid}/events/${claimed.id}`, A, { action: "claim" }), 200);
  for (const title of ["流程圖", "簡報"]) expect(await request("/api/checkins", B, { taskId: tasks[title], kind: "routine", progress: 100 }), 201);
  list = await coordination();
  assert.deepEqual(list.map((e) => e.taskTitle).sort(), ["報告", "簡報"]);
  assert.ok((await eventOf("流程圖")).resolved_at, "完工、沒人協調 → 自動結束");
  assert.equal((await eventOf("簡報")).resolved_at, null, "有人協調中 → 交給協調結束投票");
  assert.equal(list.find((e) => e.taskTitle === "簡報").coordinatorId, a);
  pass("A cleared problem ends its event only while nobody is coordinating");

  // ---------- 橘色 24 小時 → 紅色：事件聊天室、通知全組 ----------
  const started = Date.parse((await eventOf("報告")).started_at);
  const toAlmost = Math.ceil((started + DAY - Date.now()) / MIN) - 5;
  assert.equal((await travel(toAlmost)).turnedRed, 0, "還差 5 分鐘");
  assert.equal((await eventOf("報告")).red_at, null);
  const red = await travel(10);
  assert.ok(red.turnedRed >= 2, JSON.stringify(red));
  const reportRed = await eventOf("報告");
  assert.equal(Date.parse(reportRed.red_at), Date.parse(reportRed.started_at) + DAY, "red_at = 開始 + 24 小時");
  const channel = check(await admin.from("channels").select("id, is_private").eq("event_id", reportRed.id).single());
  assert.equal(channel.is_private, false);
  const redNotes = check(await admin.from("notifications").select("member_id, title, link").eq("project_id", pid).eq("kind", "event_red").like("title", "%報告%"));
  assert.deepEqual(redNotes.map((n) => n.member_id).sort(), [a, b].sort());
  assert.equal(redNotes[0].link, `/p/${pid}/events/${reportRed.id}`);
  const redItem = (await coordination()).find((e) => e.taskTitle === "報告");
  assert.equal(redItem.severity, "red");
  assert.equal(Date.parse(redItem.deadlineAt), Date.parse(reportRed.red_at) + DAY, "紅色倒數到寄信");
  assert.equal((await travel(1)).turnedRed, 0, "重跑不會再轉一次");
  pass("Orange for 24 hours turns red: red_at = start + 24h, event chat opened, everyone notified once");

  // ---------- 紅色 24 小時 → 寄信給助教（測試專題只模擬） ----------
  const mail = await travel(24 * 60);
  assert.ok(mail.emailed >= 2, JSON.stringify(mail));
  const reportMailed = await eventOf("報告");
  assert.ok(reportMailed.emailed_at, "emailed_at 由 C 的寄信服務設定");
  const mailNotes = check(await admin.from("notifications").select("member_id, title").eq("project_id", pid).eq("kind", "event_emailed").like("title", "%報告%"));
  assert.deepEqual(mailNotes.map((n) => n.member_id).sort(), [a, b].sort());
  assert.ok(mailNotes.every((n) => n.title.includes("模擬")), "測試專題標示模擬");
  assert.ok(!(await coordination()).some((e) => e.taskTitle === "報告"), "寄信後不再顯示在個人頁");
  assert.equal((await travel(1)).emailed, 0, "不會重寄");
  pass("Red for 24 hours emails the TA once (simulated for test projects) and notifies everyone");

  // ---------- 求助 24 小時沒人接 → 需要協調（C 的 RPC 開事件；求助是一開始送出的，到這裡累計快轉超過 24 小時） ----------
  const group = check(await admin.from("help_request_groups").select("status, event_id").eq("task_id", tasks["海報"]).single());
  assert.equal(group.status, "coordinated");
  const helpEvent = check(await admin.from("events").select("reason, type").eq("id", group.event_id).single());
  assert.equal(helpEvent.reason, "help_unanswered");
  pass("A help request nobody accepts within 24 hours becomes a coordination event");

  console.log("ALL WEEK 3 EVENT MACHINE TESTS PASSED");
} finally {
  await cleanup();
}
