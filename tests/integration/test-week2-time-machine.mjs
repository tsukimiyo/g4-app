// owner：D（12/8 組上決議）。時光機：只有測試專題能用；快轉後回報逾期、提醒、日期都照實前進。
// 只能對本機 Supabase 跑（helpers 會檢查），用法見 README.md。
import assert from "node:assert/strict";
import { admin, base, projectIds, tag, check, pass, account, request, expect, cleanup } from "./helpers/local-auth.mjs";

const DAY = 86400000;
const MIN = 60000;
const taipei = (ms) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
const minusDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) - n * DAY).toISOString().slice(0, 10);
const get = async (path, actor) => {
  const res = await fetch(base + path, { headers: { Cookie: [...actor.jar].map(([n, v]) => `${n}=${encodeURIComponent(v)}`).join("; ") } });
  return { status: res.status, data: await res.json() };
};
const project = async (actor, name, isTest) => {
  const r = await request("/api/projects", actor, { course: "HCI", teamName: "TM", title: `${name} ${tag}`, memberCount: 3, finalDeadline: taipei(Date.now() + 60 * DAY), displayName: "阿明", taEmails: [], ...(isTest === undefined ? {} : { isTest }) });
  expect(r, 201);
  projectIds.push(r.data.project.id);
  return r.data;
};

try {
  const A = await account("tm-a");
  const B = await account("tm-b");
  const outsider = await account("tm-x");

  // ---------- 一般專題不能用 ----------
  const normal = await project(A, "TM normal");
  assert.equal(normal.project.isTest, false);
  expect(await request(`/api/projects/${normal.project.id}/time-travel`, A, { minutes: 60 }), 403, "NOT_TEST_PROJECT");
  assert.equal(check(await admin.from("projects").select("time_shift_minutes").eq("id", normal.project.id).single()).time_shift_minutes, 0);

  // ---------- 測試專題 ----------
  const created = await project(A, "TM test", true);
  assert.equal(created.project.isTest, true);
  const pid = created.project.id;
  const a = created.member.id;
  const invite = await request(`/api/projects/${pid}/invites`, A);
  const b = (await request(`/api/join/${invite.data.code}`, B, { displayName: "小華" })).data.member.id;
  expect(await request(`/api/projects/${pid}/time-travel`, outsider, { minutes: 60 }), 403, "NOT_MEMBER");
  expect(await request(`/api/projects/${pid}/time-travel`, A, { minutes: 0 }), 400, "VALIDATION_FAILED");
  expect(await request(`/api/projects/${pid}/time-travel`, A, { minutes: 7 * 1440 + 1 }), 400, "VALIDATION_FAILED");
  pass("Only members of a test project can time travel; normal projects are rejected");

  // Milestone＋一項給小華的任務，每天回報，回報時間設在 3 小時後（台北時間）
  const endDate = taipei(Date.now() + 20 * DAY);
  const ms = await request(`/api/projects/${pid}/milestones`, A, { name: "期中", startDate: taipei(Date.now()), endDate });
  const mid = ms.data.milestone.id;
  const lock = await request(`/api/projects/${pid}/milestones/${mid}/lock`, A);
  const token = lock.data.lockToken;
  const opened = await request(`/api/projects/${pid}/drafts`, A, { milestoneId: mid, lockToken: token });
  const taskInput = { key: crypto.randomUUID(), taskId: null, title: "畫流程圖", assignees: [{ memberId: b, part: null }], deadline: taipei(Date.now() + 10 * DAY), deadlineText: null, evidence: [], confidence: null, reportEveryDays: null, reportTime: "21:00" };
  const saved = await request(`/api/drafts/${opened.data.draft.id}`, A, { lockToken: token, expectedUpdatedAt: opened.data.draft.updatedAt, tasks: [taskInput, { ...taskInput, key: crypto.randomUUID(), title: "整理需求", assignees: [{ memberId: a, part: null }] }] }, "PATCH");
  expect(saved, 200);
  expect(await request(`/api/drafts/${saved.data.draft.id}/submit`, A, { lockToken: token, expectedUpdatedAt: saved.data.draft.updatedAt }), 200);
  const tid = check(await admin.from("tasks").select("id").eq("milestone_id", mid).eq("title", "畫流程圖").single()).id;
  // 12/13：回報時間一律 23:59。設定頻率 → 第 1 期 = 設定那天的隔天 23:59；
  // 回報日當天 09:00 提醒「今天要回報」，隔天 09:00 還沒回報再私下提醒
  expect(await request(`/api/tasks/${tid}/frequency`, B, { reportEveryDays: 1 }, "PUT"), 200);
  const hmOf = (ms) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Taipei", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));

  const mine = async () => (await get("/api/tasks/mine", B)).data.tasks.find((t) => t.id === tid);
  const before = await mine();
  assert.equal(before.reportOverdue, false);
  const due = Date.parse(before.nextReportAt);
  assert.equal(hmOf(due), "23:59", before.nextReportAt);
  assert.ok(due - Date.now() > 0 && due - Date.now() <= 2 * DAY, before.nextReportAt);
  const morning = due - (14 * 60 + 59) * MIN; // 回報日 09:00（台北）
  const reportNotes = async (kind) => check(await admin.from("notifications").select("dedupe_key").eq("project_id", pid).eq("member_id", b).eq("kind", kind));
  let shift = 0; // 累計快轉的分鐘數；資料裡的時間都往前推了 shift
  const travel = async (actor, minutes) => {
    const r = await request(`/api/projects/${pid}/time-travel`, actor, { minutes });
    expect(r, 200);
    shift += minutes;
    assert.equal(r.data.timeShiftMinutes, shift);
    return r;
  };
  const untilShifted = (at) => Math.ceil((at - shift * MIN - Date.now()) / MIN);

  // ---------- 快轉到回報日 09:05：今天要回報 ----------
  const t1 = await travel(B, untilShifted(morning) + 5);
  assert.equal(t1.data.shiftedDays, Math.floor(shift / 1440));
  assert.equal(t1.data.reminders.reportReminders, 1, "回報日早上提醒今天要回報");
  const after1 = await mine();
  assert.equal(after1.reportOverdue, false, "還沒到 23:59");
  assert.equal(Date.parse(after1.nextReportAt), due - shift * MIN, "期次跟著往前推");
  assert.equal((await reportNotes("report_due")).length, 1);
  assert.equal((await reportNotes("report_overdue")).length, 0);
  pass("Fast-forward to 09:00 on the report day: reminder sent, period moves with the shift");

  // ---------- 過了 23:59：逾期，但還不私下提醒 ----------
  const t2 = await travel(A, untilShifted(due) + 10);
  assert.equal(t2.data.reminders.reportReminders, 0, "隔天早上才私下提醒");
  assert.equal((await mine()).reportOverdue, true, "已過回報時間 → 逾期");
  assert.equal((await reportNotes("report_due")).length, 1, "同一期不重複提醒（dedupe key 跟著移）");

  // ---------- 隔天 09:05：私下提醒＋下一期的今天要回報 ----------
  const t3a = await travel(A, untilShifted(morning + DAY) + 5);
  assert.equal(t3a.data.reminders.reportReminders, 2, "昨天沒回報（私下）＋今天要回報（下一期）");
  assert.equal((await reportNotes("report_overdue")).length, 1);
  const dueKeys = (await reportNotes("report_due")).map((n) => n.dedupe_key).sort();
  assert.deepEqual(dueKeys, [
    `report_due:${tid}:${new Date(due - shift * MIN).toISOString()}`,
    `report_due:${tid}:${new Date(due + DAY - shift * MIN).toISOString()}`,
  ].sort());

  // 補回報 → 填進逾期的那一期，不再逾期
  const report = await request("/api/checkins", B, { taskId: tid, progress: 25, kind: "routine" });
  expect(report, 201);
  assert.equal(Date.parse(report.data.checkin.period), due - shift * MIN);
  assert.equal((await mine()).reportOverdue, false);
  pass("Next morning: private overdue reminder, no duplicate; a late routine report fills that period");

  // ---------- 累計滿 24 小時：日期往前一天 ----------
  const dates = async () => ({
    project: check(await admin.from("projects").select("final_deadline, time_shift_minutes").eq("id", pid).single()),
    milestone: check(await admin.from("milestones").select("start_date, end_date").eq("id", mid).single()),
    task: check(await admin.from("tasks").select("deadline").eq("id", tid).single()).deadline,
    draft: check(await admin.from("division_drafts").select("tasks").eq("milestone_id", mid).eq("status", "active").single()).tasks,
  });
  const d0 = await dates();
  const toDay = (Math.floor(d0.project.time_shift_minutes / 1440) + 1) * 1440 - d0.project.time_shift_minutes + 1;
  const t3 = await request(`/api/projects/${pid}/time-travel`, A, { minutes: toDay });
  expect(t3, 200);
  assert.equal(t3.data.shiftedDays, 1);
  const d1 = await dates();
  assert.equal(d1.project.time_shift_minutes, d0.project.time_shift_minutes + toDay);
  assert.equal(d1.project.final_deadline, minusDays(d0.project.final_deadline, 1));
  assert.deepEqual(d1.milestone, { start_date: minusDays(d0.milestone.start_date, 1), end_date: minusDays(d0.milestone.end_date, 1) });
  assert.equal(d1.task, minusDays(d0.task, 1));
  assert.deepEqual(d1.draft.map((t) => t.deadline), d0.draft.map((t) => minusDays(t.deadline, 1)), "生效中的分工 JSON 也同步");
  const checkin = check(await admin.from("checkins").select("created_at").eq("id", report.data.checkin.id).single());
  // 這筆回報是前兩次快轉之後才送的，所以只被往前推了這一次的分鐘數
  const age = Date.now() - Date.parse(checkin.created_at);
  assert.ok(age >= toDay * MIN && age < (toDay + 5) * MIN, `回報時間也往前推：${age / MIN} 分鐘`);
  pass("Every full 24 hours moves dates back one day (project, milestone, tasks, active draft)");

  // ---------- 一直沒補回報 → 需要協調（截止 + 24 小時，12/13 從 26 小時改） ----------
  const coordination = async (actor) => (await get(`/api/projects/${pid}/coordination`, actor)).data.events.filter((e) => e.reason === "report_missed" && e.taskId === tid);
  const next = Date.parse((await mine()).nextReportAt);
  const toAlmost = Math.ceil((next + 23 * 3600_000 - Date.now()) / MIN);
  expect(await request(`/api/projects/${pid}/time-travel`, A, { minutes: toAlmost }), 200);
  assert.equal((await coordination(A)).length, 0, "截止 + 23 小時：還沒到");
  const t4 = await request(`/api/projects/${pid}/time-travel`, A, { minutes: 70 });
  expect(t4, 200);
  // 12/13 起另一項任務也自動套用了建議頻率，可能同時沒回報，所以只看這項任務的通知
  assert.ok(t4.data.reminders.reportMissed >= 2, "通知全組（兩位組員）");
  const [ev] = await coordination(A);
  assert.equal(ev?.taskId, tid);
  assert.ok(Date.now() - Date.parse(ev.startedAt) < 15 * MIN, "從截止 + 24 小時開始倒數");
  assert.deepEqual(await coordination(B), await coordination(A), "負責人自己也看得到");
  const missedNotes = check(await admin.from("notifications").select("member_id, title, link").eq("project_id", pid).eq("kind", "report_missed").like("dedupe_key", `report_missed:${tid}:%`));
  assert.deepEqual(missedNotes.map((n) => n.member_id).sort(), [a, b].sort());
  assert.ok(missedNotes.every((n) => n.title.startsWith("需要協調：") && n.link === `/p/${pid}/personal`));
  expect(await request(`/api/projects/${pid}/time-travel`, A, { minutes: 1440 }), 200);
  assert.equal(check(await admin.from("notifications").select("id").eq("project_id", pid).eq("kind", "report_missed").like("dedupe_key", `report_missed:${tid}:%`)).length, 2, "同一件事不重複通知");
  // 快轉 24 小時＝開始時間往前推 24 小時（沒有重新計時；重新計時會變成剛剛才開始）
  assert.equal(Date.parse((await coordination(A))[0].startedAt), Date.parse(ev.startedAt) - DAY, "倒數不會每天重新開始");
  // 補一次回報（自由回報也算）→ 事件結束
  expect(await request("/api/checkins", B, { taskId: tid, progress: 50, kind: "free" }), 201);
  assert.equal((await coordination(A)).length, 0);
  pass("No report by 23:59 the next day → coordination for everyone; one notice; any report ends it");

  // ---------- 12/9：任務截止日已過還沒完工 → 需要協調 ----------
  const passedEvents = async () => (await get(`/api/projects/${pid}/coordination`, A)).data.events.filter((e) => e.reason === "deadline_passed");
  assert.equal((await passedEvents()).length, 0);
  const yesterday = taipei(Date.now() - DAY);
  check(await admin.from("tasks").update({ deadline: yesterday }).eq("id", tid));
  const t5 = await request(`/api/projects/${pid}/time-travel`, A, { minutes: 1 });
  expect(t5, 200);
  assert.equal(t5.data.reminders.deadlineMissed, 2, "通知全組");
  const [late] = await passedEvents();
  assert.equal(late?.taskId, tid);
  // 從截止日隔天 00:00 開始倒數，但最多往前算 1 小時（Week 3：事件寫進 events 表，lib/rules/event-sync.ts）
  const deadlineEnd = Date.parse(`${taipei(Date.now() - DAY - MIN)}T00:00:00+08:00`) + DAY;
  assert.ok(Date.now() - Date.parse(late.startedAt) <= 62 * MIN, "最多往前算 1 小時");
  assert.ok(Date.parse(late.startedAt) >= deadlineEnd, "從截止日隔天 00:00 之後開始");
  expect(await request(`/api/projects/${pid}/time-travel`, A, { minutes: 60 }), 200);
  assert.equal(check(await admin.from("notifications").select("id").eq("project_id", pid).eq("kind", "deadline_missed")).length, 2, "同一件事不重複通知");
  expect(await request("/api/checkins", B, { taskId: tid, progress: 100, kind: "free" }), 201);
  assert.equal((await passedEvents()).length, 0, "完工就結束");
  pass("Task deadline passed without finishing → coordination for everyone; finishing ends it");

  console.log("ALL WEEK 2 TIME MACHINE TESTS PASSED");
} finally {
  await cleanup();
}
