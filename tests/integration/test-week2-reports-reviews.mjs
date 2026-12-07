// owner：D（W2）。回報期次、匿名檢查分配、提問、重新回報、提醒排程（spec-changes #37）。
// 只能對本機 Supabase 跑（helpers 會檢查），用法見 README.md。
// /api/cron/tick 的測試需要 dev server 與本腳本使用同一個 CRON_SECRET（同一份 env 檔）。
import assert from "node:assert/strict";
import { admin, base, projectIds, tag, check, pass, account, request, expect, cleanup } from "./helpers/local-auth.mjs";

const DAY = 86400_000;
const get = async (path, actor) => {
  const headers = actor ? { Cookie: [...actor.jar].map(([n, v]) => `${n}=${encodeURIComponent(v)}`).join("; ") } : {};
  const res = await fetch(base + path, { headers, redirect: "manual" });
  return { status: res.status, data: JSON.parse(await res.text()) };
};
const taipei = (ms) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
const end = taipei(Date.now() + 30 * DAY);
/** 第 1 期截止（與 lib/rules/report-schedule.ts 相同算法） */
const firstDue = (anchorIso, days, hm = "21:00") => {
  const local = new Date(Date.parse(anchorIso) + 8 * 3600_000);
  const [h, m] = hm.split(":").map(Number);
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + days, h, m) - 8 * 3600_000;
};
const notes = async (pid, kind) => check(await admin.from("notifications").select("member_id, title, body, link, dedupe_key").eq("project_id", pid).eq("kind", kind));
const report = (actor, taskId, kind, progress = 25, note) => request("/api/checkins", actor, { taskId, kind, progress, ...(note ? { note } : {}) });
const assignedFor = async (triggerId) => check(await admin.from("reviews").select("*").eq("trigger_checkin_id", triggerId).maybeSingle());

try {
  // ---------- 三位組員、四項任務（含共同負責）----------
  const names = ["阿明", "小華", "小美"];
  const [A, B, C] = [await account("rv-a"), await account("rv-b"), await account("rv-c")];
  const outsider = await account("rv-outsider");
  const created = await request("/api/projects", A, { course: "HCI", teamName: "W2 review", title: `W2 review ${tag}`, memberCount: 3, finalDeadline: end, displayName: names[0], taEmails: [] });
  expect(created, 201);
  const pid = created.data.project.id;
  projectIds.push(pid);
  const ids = [created.data.member.id];
  for (const [i, actor] of [[1, B], [2, C]]) {
    const invite = await request(`/api/projects/${pid}/invites`, A);
    const joined = await request(`/api/join/${invite.data.code}`, actor, { displayName: names[i] });
    expect(joined, 200);
    ids.push(joined.data.member.id);
  }
  const [a, b, c] = ids;
  const ms = await request(`/api/projects/${pid}/milestones`, A, { name: "期中", startDate: taipei(Date.now()), endDate: end });
  const mid = ms.data.milestone.id;
  const lock = await request(`/api/projects/${pid}/milestones/${mid}/lock`, A);
  const token = lock.data.lockToken;
  const opened = await request(`/api/projects/${pid}/drafts`, A, { milestoneId: mid, lockToken: token });
  const t = (key, members) => ({ key, taskId: null, title: key, assignees: members.map((memberId) => ({ memberId, part: null })), deadline: end, deadlineText: null, evidence: [], confidence: null, reportEveryDays: null, reportTime: "21:00" });
  const saved = await request(`/api/drafts/${opened.data.draft.id}`, A, { lockToken: token, expectedUpdatedAt: opened.data.draft.updatedAt, tasks: [t("TA", [a]), t("TB", [b]), t("TC", [c]), t("TAB", [a, b])] }, "PATCH");
  expect(saved, 200);
  expect(await request(`/api/drafts/${saved.data.draft.id}/submit`, A, { lockToken: token, expectedUpdatedAt: saved.data.draft.updatedAt }), 200);
  const tasks = Object.fromEntries(check(await admin.from("tasks").select("id, title").eq("milestone_id", mid)).map((x) => [x.title, x.id]));

  // ---------- 期次 ----------
  expect(await request(`/api/tasks/${tasks.TA}/frequency`, A, { reportEveryDays: 3, reportTime: "21:00" }, "PUT"), 200);
  const ta = check(await admin.from("tasks").select("report_anchor_at").eq("id", tasks.TA).single());
  assert.ok(ta.report_anchor_at, "設定頻率時記下 anchor");
  const a1 = await report(A, tasks.TA, "routine", 10);
  expect(a1, 201);
  assert.equal(Date.parse(a1.data.checkin.period), firstDue(ta.report_anchor_at, 3), "第 1 期之前回報 → 第 1 期");
  expect(await report(A, tasks.TA, "routine", 10), 409, "ROUTINE_ALREADY_REPORTED");
  // TB：把 anchor 調到 4 天前 → 第 1 期已過、沒人回報 → 補第 1 期；再回報 → 第 2 期；再一次 → 409
  expect(await request(`/api/tasks/${tasks.TB}/frequency`, B, { reportEveryDays: 3, reportTime: "21:00" }, "PUT"), 200);
  const past = new Date(Date.now() - 4 * DAY).toISOString();
  check(await admin.from("tasks").update({ report_anchor_at: past }).eq("id", tasks.TB));
  const b1 = await report(B, tasks.TB, "routine", 10);
  const b2 = await report(B, tasks.TB, "routine", 25);
  expect(b1, 201);
  expect(b2, 201);
  assert.equal(Date.parse(b1.data.checkin.period), firstDue(past, 3), "遲交補上一期");
  assert.equal(Date.parse(b2.data.checkin.period), firstDue(past, 3) + 3 * DAY, "再回報算下一期");
  expect(await report(B, tasks.TB, "routine", 25), 409, "ROUTINE_ALREADY_REPORTED");
  pass("Routine periods: early fills the upcoming period, late fills the missed one, a third is rejected");

  // ---------- 分配 ----------
  // 目前：a1（A, TA）→ A 送出時沒有別人的回報 → 不分配；b1 → B 檢查 a1；b2 → 沒有可檢查的（a1 已分配、b1 是自己的）
  assert.equal(await assignedFor(a1.data.checkin.id), null);
  const rB = await assignedFor(b1.data.checkin.id);
  assert.equal(rB.checkin_id, a1.data.checkin.id);
  assert.equal(rB.reviewer_id, b);
  assert.equal(await assignedFor(b2.data.checkin.id), null);
  assert.equal(check(await admin.from("checkin_review_jobs").select("processed_at").in("checkin_id", [a1.data.checkin.id, b1.data.checkin.id, b2.data.checkin.id])).filter((j) => !j.processed_at).length, 0);
  // C 的自由回報 → 從 b1、b2 中挑一筆（自由回報也分配）
  // 12/8 決議：沒設頻率不能回報（自由回報也一樣）
  expect(await report(C, tasks.TC, "free", 50, "畫面完成一半"), 409, "FREQUENCY_NOT_SET");
  for (const [actor, tid] of [[C, tasks.TC], [A, tasks.TAB]])
    expect(await request(`/api/tasks/${tid}/frequency`, actor, { reportEveryDays: 7, reportTime: "21:00" }, "PUT"), 200);
  const c1 = await report(C, tasks.TC, "free", 50, "畫面完成一半");
  expect(c1, 201);
  const rC = await assignedFor(c1.data.checkin.id);
  assert.ok([b1.data.checkin.id, b2.data.checkin.id].includes(rC.checkin_id));
  assert.equal(rC.reviewer_id, c);
  // 共同負責：A 回報 TAB；之後 B 送出時不能被分到 TAB（B 也是負責人）
  const ab = await report(A, tasks.TAB, "free", 25);
  expect(ab, 201);
  const otherB = [b1, b2].find((x) => x.data.checkin.id !== rC.checkin_id);
  const rAB = await assignedFor(ab.data.checkin.id);
  assert.ok([c1.data.checkin.id, otherB.data.checkin.id].includes(rAB.checkin_id), "A 檢查別人的");
  const b3 = await report(B, tasks.TB, "free", 50);
  const rB3 = await assignedFor(b3.data.checkin.id);
  assert.notEqual(rB3?.checkin_id, ab.data.checkin.id, "共同負責人不能檢查");
  const assignedNotes = await notes(pid, "review_assigned");
  assert.ok(assignedNotes.some((n) => n.member_id === b && n.link === `/p/${pid}/review`));
  pass("Dispatch: submitter reviews someone else's report; free reports included; joint assignees excluded");

  // ---------- 檢查人收件匣與送出結果 ----------
  const inboxB = await get(`/api/projects/${pid}/reviews`, B);
  expect(inboxB, 200);
  const item = inboxB.data.toReview.find((x) => x.reviewId === rB.id);
  assert.equal(item.checkin.id, a1.data.checkin.id);
  assert.equal(item.checkin.memberName, names[0]);
  assert.equal(item.checkin.taskTitle, "TA");
  assert.equal(item.checkin.previousProgress, null);
  expect(await get(`/api/projects/${pid}/reviews`, outsider), 403, "NOT_MEMBER");
  expect(await request(`/api/reviews/${rB.id}`, C, { result: "ok" }), 404, "REVIEW_NOT_FOUND");
  expect(await request(`/api/reviews/${rB.id}`, A, { result: "ok" }), 404, "REVIEW_NOT_FOUND");
  expect(await request(`/api/reviews/${rB.id}`, B, { result: "question" }), 400, "VALIDATION_FAILED");
  expect(await request(`/api/reviews/${rB.id}`, B, { result: "question", question: "進度和上次一樣嗎？" }), 200);
  expect(await request(`/api/reviews/${rB.id}`, B, { result: "ok" }), 409, "ALREADY_REVIEWED");
  const stored = check(await admin.from("reviews").select("recheck_due_at, question").eq("id", rB.id).single());
  assert.ok(Math.abs(Date.parse(stored.recheck_due_at) - (Date.now() + 2 * DAY)) < 60_000, "2 天內重新回報");
  // 回報人看得到疑問，但看不到檢查人
  const inboxA = await get(`/api/projects/${pid}/reviews`, A);
  const q = inboxA.data.questions.find((x) => x.reviewId === rB.id);
  assert.equal(q.question, "進度和上次一樣嗎？");
  assert.equal(q.source, "assigned");
  assert.equal(q.rechecked, false);
  // 只看「收到的疑問」：A 自己也可能被隨機分到檢查 B 的回報，那時 toReview 裡的 B 是回報人、不是檢查人
  assert.ok(!JSON.stringify(inboxA.data.questions).includes(b), "回報人收到的疑問不能出現檢查人 id");
  const direct = await A.client.from("reviews").select("*");
  assert.ok(direct.error || direct.data.length === 0, "reviews 不能被前端直接讀");
  const qNote = (await notes(pid, "review_question")).find((n) => n.member_id === a);
  assert.ok(qNote && qNote.body.includes("進度和上次一樣嗎？") && !qNote.body.includes(names[1]));
  pass("Reviewer inbox and result; reporter sees the question anonymously and must re-report within 2 days");

  // ---------- 重新回報 ----------
  expect(await request(`/api/checkins/${a1.data.checkin.id}/recheck`, C, { progress: 25, note: "x" }), 403, "NOT_REPORTER");
  expect(await request(`/api/checkins/${c1.data.checkin.id}/recheck`, C, { progress: 75, note: "x" }), 409, "RECHECK_NOT_ALLOWED");
  expect(await request(`/api/checkins/${a1.data.checkin.id}/recheck`, A, { progress: 25 }), 400, "VALIDATION_FAILED");
  expect(await request(`/api/checkins/${a1.data.checkin.id}/recheck`, A, { progress: 25, note: "   " }), 400, "VALIDATION_FAILED");
  const re = await request(`/api/checkins/${a1.data.checkin.id}/recheck`, A, { progress: 25, note: "補上進度" });
  expect(re, 201);
  assert.equal(re.data.checkin.kind, "recheck");
  assert.equal(re.data.checkin.round, 2);
  assert.equal(check(await admin.from("tasks").select("progress").eq("id", tasks.TA).single()).progress, 25);
  expect(await request(`/api/checkins/${a1.data.checkin.id}/recheck`, A, { progress: 25, note: "再一次" }), 409, "RECHECK_EXISTS");
  // 第二輪不能給 B（第一輪檢查人）；B 送出時不會拿到它，C 送出時優先拿到
  const b4 = await report(B, tasks.TB, "free", 75);
  assert.notEqual((await assignedFor(b4.data.checkin.id))?.checkin_id, re.data.checkin.id);
  const c2 = await report(C, tasks.TC, "free", 75);
  const r2 = await assignedFor(c2.data.checkin.id);
  assert.equal(r2.checkin_id, re.data.checkin.id, "重新回報優先分配給另一位");
  assert.equal(r2.round, 2);
  const second = (await get(`/api/projects/${pid}/reviews`, C)).data.toReview.find((x) => x.reviewId === r2.id);
  assert.equal(second.previousQuestion, "進度和上次一樣嗎？", "第二輪看得到第一輪的疑問");
  assert.equal(second.checkin.note, "補上進度", "以及重新回報的說明");
  assert.ok(!JSON.stringify(second).includes(b), "看不到第一位檢查人");
  expect(await request(`/api/reviews/${r2.id}`, C, { result: "question", question: "還是看不出差別" }), 200);
  assert.equal(check(await admin.from("reviews").select("recheck_due_at").eq("id", r2.id).single()).recheck_due_at, null);
  const disputed = await notes(pid, "recheck_disputed");
  assert.deepEqual(disputed.map((n) => n.member_id).sort(), [b, c].sort(), "第二輪仍有疑問 → 通知全組（回報人另收疑問通知）");
  assert.equal((await get(`/api/projects/${pid}/reviews`, A)).data.questions.find((x) => x.reviewId === rB.id).rechecked, true);
  assert.ok(disputed.every((n) => n.title.startsWith("需要協調：") && n.link === `/p/${pid}/personal`));
  // 12/8：個人頁最上方「需要協調」—全組（包含負責人）都看得到，12 小時倒數；不透露檢查人
  const coordA = await get(`/api/projects/${pid}/coordination`, A);
  expect(coordA, 200);
  const ev = coordA.data.events.find((e) => e.reason === "disputed");
  assert.ok(ev, JSON.stringify(coordA.data));
  assert.equal(ev.taskId, check(await admin.from("checkins").select("task_id").eq("id", re.data.checkin.id).single()).task_id);
  assert.equal(Date.parse(ev.deadlineAt) - Date.parse(ev.startedAt), 12 * 3600_000);
  assert.deepEqual((await get(`/api/projects/${pid}/coordination`, B)).data, coordA.data);
  const withoutOwners = coordA.data.events.map((e) => ({ ...e, assignees: [] }));
  for (const reviewer of [b, c]) assert.ok(!JSON.stringify(withoutOwners).includes(reviewer), "不透露檢查人");
  expect(await get(`/api/projects/${pid}/coordination`, outsider), 403, "NOT_MEMBER");
  pass("Re-report goes to a different reviewer; a second question notifies everyone and opens a coordination event");

  // ---------- 匿名提問 ----------
  expect(await request(`/api/checkins/${c1.data.checkin.id}/questions`, A, { question: "需要幫忙嗎？" }), 201);
  expect(await request(`/api/checkins/${c1.data.checkin.id}/questions`, A, { question: "再問一次" }), 409, "ALREADY_ASKED");
  expect(await request(`/api/checkins/${c1.data.checkin.id}/questions`, C, { question: "自己問自己" }), 400, "OWN_CHECKIN");
  expect(await request(`/api/checkins/${c1.data.checkin.id}/questions`, outsider, { question: "x" }), 403, "NOT_MEMBER");
  const inboxC = await get(`/api/projects/${pid}/reviews`, C);
  const manual = inboxC.data.questions.find((x) => x.source === "manual");
  assert.equal(manual.recheckDueAt, null);
  assert.ok(!JSON.stringify(inboxC.data).includes(a));
  pass("Anyone can ask anonymously once per report; no re-report required");

  // ---------- 提醒（測試模式）----------
  expect(await request(`/api/tasks/${tasks.TC}/frequency`, C, { reportEveryDays: 3, reportTime: "21:00" }, "PUT"), 200);
  check(await admin.from("tasks").update({ report_anchor_at: past }).eq("id", tasks.TC));
  const due = firstDue(past, 3);
  const minutesUntilOverdue = Math.max(0, Math.ceil((due + 2 * 3600_000 - Date.now()) / 60_000));
  const run1 = await request(`/api/projects/${pid}/reminders/test`, C, { advanceMinutes: minutesUntilOverdue });
  expect(run1, 200);
  const dueNotes = (await notes(pid, "report_due")).filter((n) => n.dedupe_key.includes(tasks.TC));
  const overdueNotes = (await notes(pid, "report_overdue")).filter((n) => n.dedupe_key.includes(tasks.TC));
  assert.deepEqual(dueNotes.map((n) => n.member_id), [c]);
  assert.deepEqual(overdueNotes.map((n) => n.member_id), [c], "逾時 2 小時私下提醒負責人");
  assert.equal((await notes(pid, "report_due")).filter((n) => n.dedupe_key.includes(tasks.TA)).length, 0, "已回報的期次不提醒");
  const run2 = await request(`/api/projects/${pid}/reminders/test`, C, { advanceMinutes: minutesUntilOverdue });
  assert.equal(run2.data.reportReminders, 0, "同一期不重複提醒");
  expect(await request(`/api/projects/${pid}/reminders/test`, outsider, {}), 403, "NOT_MEMBER");
  // 錯過重新回報：C 對 b 的回報（rC）提出疑問後，模擬 2 天後
  expect(await request(`/api/reviews/${rC.id}`, C, { result: "question", question: "這期做了什麼？" }), 200);
  const run3 = await request(`/api/projects/${pid}/reminders/test`, A, { advanceMinutes: 2 * 24 * 60 + 5 });
  expect(run3, 200);
  const missed = await notes(pid, "recheck_missed");
  assert.deepEqual(missed.map((n) => n.member_id).sort(), [a, b, c].sort());
  // 需要協調以真實時間判斷：把期限調到 1 小時前
  check(await admin.from("reviews").update({ recheck_due_at: new Date(Date.now() - 3600_000).toISOString() }).eq("id", rC.id));
  const missedEvent = (await get(`/api/projects/${pid}/coordination`, C)).data.events.find((e) => e.reason === "missed");
  assert.equal(missedEvent?.key, `missed:${rC.checkin_id}`);
  pass("Test-mode reminders: due + 2h overdue to assignees only, deduplicated; missed re-report notifies everyone");

  // ---------- 下次回報時間 ----------
  const mineC = await get("/api/tasks/mine", C);
  expect(mineC, 200);
  const tc = mineC.data.tasks.find((x) => x.id === tasks.TC);
  assert.equal(Date.parse(tc.nextReportAt), due);
  assert.equal(tc.reportOverdue, true);
  const ta2 = (await get("/api/tasks/mine", A)).data.tasks.find((x) => x.id === tasks.TA);
  assert.equal(Date.parse(ta2.nextReportAt), firstDue(ta.report_anchor_at, 3) + 3 * DAY, "第 1 期已提早回報 → 顯示第 2 期");
  assert.equal(ta2.reportOverdue, false);
  pass("nextReportAt / reportOverdue on /api/tasks/mine");

  // ---------- cron ----------
  const noAuth = await fetch(`${base}/api/cron/tick`, { method: "POST" });
  assert.equal(noAuth.status, 401);
  const tick = await fetch(`${base}/api/cron/tick`, { method: "POST", headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } });
  assert.equal(tick.status, 200, await tick.clone().text());
  const tickBody = await tick.json();
  assert.equal(tickBody.ok, true);
  pass("Cron tick requires the secret and runs the pass");

  console.log("ALL WEEK 2 REPORT + REVIEW TESTS PASSED");
} finally {
  await cleanup();
}
