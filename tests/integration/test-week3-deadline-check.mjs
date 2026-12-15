// owner：D（Week 3，spec-changes #44）。截止前檢查：SQL 算的期次與 /api/tasks/mine 一致、要寫說明、沒做 12 小時就需要協調。
// 只能對本機 Supabase 跑（helpers 會檢查），用法見 README.md。
import assert from "node:assert/strict";
import { admin, base, projectIds, tag, check, pass, account, request, expect, cleanup } from "./helpers/local-auth.mjs";

const DAY = 86400000;
const MIN = 60000;
const HOUR = 3600000;
const taipei = (ms) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
const plusDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const at = (ymd, hm) => Date.parse(`${ymd}T${hm}:00+08:00`);
const get = async (path, actor) => {
  const res = await fetch(base + path, { headers: { Cookie: [...actor.jar].map(([n, v]) => `${n}=${encodeURIComponent(v)}`).join("; ") } });
  return { status: res.status, data: await res.json() };
};

try {
  const A = await account("dc-a");
  const B = await account("dc-b");
  const created = await request("/api/projects", A, { course: "HCI", teamName: "DC", title: `DC ${tag}`, memberCount: 3, finalDeadline: taipei(Date.now() + 60 * DAY), displayName: "阿明", taEmails: [], isTest: true });
  expect(created, 201);
  const pid = created.data.project.id;
  projectIds.push(pid);
  const a = created.data.member.id;
  const invite = await request(`/api/projects/${pid}/invites`, A);
  const b = (await request(`/api/join/${invite.data.code}`, B, { displayName: "小華" })).data.member.id;

  // 12/15 起 N = 里程碑總日數 ÷ 4（取整數、至少 1 天）：里程碑今天到 +12 天（含頭尾 13 天）→ N = 3
  // 今天生效：「畫流程圖」給小華，截止 +12 天 → 第 9 天；「整理需求」給阿明，截止 +6 天 → 第 3 天
  const today = taipei(Date.now());
  const ms = await request(`/api/projects/${pid}/milestones`, A, { name: "期中", startDate: today, endDate: plusDays(today, 12) });
  const mid = ms.data.milestone.id;
  const lock = await request(`/api/projects/${pid}/milestones/${mid}/lock`, A);
  const token = lock.data.lockToken;
  const opened = await request(`/api/projects/${pid}/drafts`, A, { milestoneId: mid, lockToken: token });
  const task = (title, memberId, deadline) => ({ key: crypto.randomUUID(), taskId: null, title, assignees: [{ memberId, part: null }], deadline, deadlineText: null, evidence: [], confidence: null, reportEveryDays: null, reportTime: "21:00" });
  const saved = await request(`/api/drafts/${opened.data.draft.id}`, A, { lockToken: token, expectedUpdatedAt: opened.data.draft.updatedAt, tasks: [task("畫流程圖", b, plusDays(today, 12)), task("整理需求", a, plusDays(today, 6))] }, "PATCH");
  expect(saved, 200);
  expect(await request(`/api/drafts/${saved.data.draft.id}/submit`, A, { lockToken: token, expectedUpdatedAt: saved.data.draft.updatedAt }), 200);
  const tid = async (title) => check(await admin.from("tasks").select("id").eq("milestone_id", mid).eq("title", title).single()).id;
  const flow = await tid("畫流程圖");
  const spec = await tid("整理需求");
  // 都是每 7 天（12/13 起回報時間一律 23:59）
  expect(await request(`/api/tasks/${flow}/frequency`, B, { reportEveryDays: 7, reportTime: "21:00" }, "PUT"), 200);
  expect(await request(`/api/tasks/${spec}/frequency`, A, { reportEveryDays: 7, reportTime: "21:00" }, "PUT"), 200);
  const mine = async (actor, id) => (await get("/api/tasks/mine", actor)).data.tasks.find((t) => t.id === id);

  // ---------- 加在時間表裡：第 7 天一般回報 → 第 9 天截止前檢查 → 第 14 天 ----------
  const week1 = at(plusDays(today, 7), "23:59");
  const checkAt = at(plusDays(today, 9), "23:59");
  let m = await mine(B, flow);
  assert.equal(Date.parse(m.nextReportAt), week1);
  assert.equal(m.deadlineCheck, false);
  assert.equal(m.noteRequired, false);
  const first = await request("/api/checkins", B, { taskId: flow, kind: "routine", progress: 10 });
  expect(first, 201);
  assert.equal(Date.parse(first.data.checkin.period), week1, "提早回報第 7 天那一期，不用寫說明");

  m = await mine(B, flow);
  assert.equal(Date.parse(m.nextReportAt), checkAt, "下一期是截止前檢查");
  assert.equal(m.deadlineCheck, true);
  assert.equal(m.noteRequired, false, "第 7 天那期還沒過，現在回報還算那一期");
  pass("Pre-deadline check is an extra period between routine ones; the card can show it ahead of time");

  // ---------- 沒做截止前檢查：提醒文字不同，12 小時就需要協調 ----------
  const specCheck = at(plusDays(today, 3), "23:59"); // 第一期一般回報在第 7 天，檢查排在它前面
  assert.equal(Date.parse((await mine(A, spec)).nextReportAt), specCheck);
  assert.equal((await mine(A, spec)).deadlineCheck, true);
  const events = async () => (await get(`/api/projects/${pid}/coordination`, A)).data.events.filter((e) => e.taskId === spec);
  // 12/13：檢查那天 09:00 提醒、隔天 09:00 私下提醒；截止 + 12 小時（隔天 11:59）需要協調
  const toMorning = Math.ceil((specCheck - (14 * 60 + 59) * MIN + 5 * MIN - Date.now()) / MIN);
  expect(await request(`/api/projects/${pid}/time-travel`, A, { minutes: toMorning }), 200);
  const notes = async (kind) => check(await admin.from("notifications").select("member_id, title").eq("project_id", pid).eq("kind", kind).like("title", "%整理需求%"));
  assert.deepEqual((await notes("report_due")).map((n) => n.title), ["「整理需求」今天要做截止前檢查"]);
  assert.deepEqual((await notes("report_overdue")).map((n) => n.title), []);
  expect(await request(`/api/projects/${pid}/time-travel`, A, { minutes: 24 * 60 }), 200); // 隔天 09:05＝截止 + 9 小時 6 分
  assert.deepEqual((await notes("report_overdue")).map((n) => n.title), ["「整理需求」昨天沒有做截止前檢查"]);
  expect(await request(`/api/projects/${pid}/time-travel`, A, { minutes: 2 * 60 + 44 }), 200);
  assert.equal((await events()).length, 0, "截止 + 11 小時 50 分：還沒到");
  const t = await request(`/api/projects/${pid}/time-travel`, A, { minutes: 20 });
  expect(t, 200);
  const [ev] = await events();
  assert.equal(ev?.reason, "check_missed");
  assert.ok(Date.now() - Date.parse(ev.startedAt) < 15 * MIN, "從截止 + 12 小時開始");
  const missed = await notes("report_missed");
  assert.deepEqual(missed.map((n) => n.member_id).sort(), [a, b].sort(), "通知全組");
  assert.ok(missed.every((n) => n.title === "需要協調：「整理需求」沒有做截止前檢查"));
  // 補上（要寫說明）→ 事件結束
  expect(await request("/api/checkins", A, { taskId: spec, kind: "routine", progress: 50 }), 400, "CHECK_NOTE_REQUIRED");
  expect(await request("/api/checkins", A, { taskId: spec, kind: "routine", progress: 50, note: "週末補完" }), 201);
  assert.equal((await events()).length, 0);
  pass("Missed pre-deadline check: its own reminders, coordination after 12h for everyone, a report with a note ends it");

  // ---------- 第 7 天過了：現在回報就是截止前檢查，要寫說明 ----------
  const shiftMs = async () => check(await admin.from("projects").select("time_shift_minutes").eq("id", pid).single()).time_shift_minutes * MIN;
  const toWeek1 = Math.ceil((week1 + HOUR - (Date.now() + (await shiftMs()))) / MIN);
  expect(await request(`/api/projects/${pid}/time-travel`, A, { minutes: toWeek1 }), 200);
  const shift = await shiftMs();
  m = await mine(B, flow);
  assert.equal(Date.parse(m.nextReportAt), checkAt - shift, "期次跟著時光機往前");
  assert.equal(m.deadlineCheck, true);
  assert.equal(m.noteRequired, true);
  expect(await request("/api/checkins", B, { taskId: flow, kind: "routine", progress: 25 }), 400, "CHECK_NOTE_REQUIRED");
  expect(await request("/api/checkins", B, { taskId: flow, kind: "routine", progress: 25, note: "   " }), 400, "CHECK_NOTE_REQUIRED");
  const checked = await request("/api/checkins", B, { taskId: flow, kind: "routine", progress: 25, note: "還差最後兩頁，週六可以完成" });
  expect(checked, 201);
  assert.equal(Date.parse(checked.data.checkin.period), checkAt - shift, "SQL 算的期次與 /api/tasks/mine 一致（含時光機）");
  m = await mine(B, flow);
  assert.equal(Date.parse(m.nextReportAt), at(plusDays(today, 14), "23:59") - shift, "檢查之後回到每 7 天");
  assert.equal(m.deadlineCheck, false);
  assert.equal(m.noteRequired, false, "同一期的補充回報不用再寫說明");
  const extra = await request("/api/checkins", B, { taskId: flow, kind: "routine", progress: 50 });
  expect(extra, 201);
  assert.equal(Date.parse(extra.data.checkin.period), checkAt - shift, "還算截止前檢查那一期");
  pass("After the routine period passes, the next report is the check: a note is required; SQL and API agree");

  console.log("ALL WEEK 3 DEADLINE CHECK TESTS PASSED");
} finally {
  await cleanup();
}
