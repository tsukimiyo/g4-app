// owner：D（Week 3，docs/ai-usage.md #6、#7）。紅色事件的 AI 方案與採用：
// 轉紅色 → AI 提出 3 個方案（讀 E 的 demo 快取，不呼叫 LLM）→ 事件聊天室打 @AI 重新提出（投票清空）→
// 過半採用 → 自動建分工草稿並綁到事件 → 送出 → 事件結束。
// 需要 dev server 用 LLM_USE_CACHE=1（用法見 README.md）；情境與 E 的 eval/proposals-demo/demo-absent-text.json 相同。
import assert from "node:assert/strict";
import { admin, projectIds, tag, check, pass, account, request, expect, cleanup } from "./helpers/local-auth.mjs";

const DAY = 86400000;
const MIN = 60000;
const taipei = (ms) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  const names = ["品妤", "柏翰", "詩涵", "育誠", "冠廷"];
  const actors = [];
  for (const [i] of names.entries()) actors.push(await account(`agent-${i}`));
  const created = await request("/api/projects", actors[0], { course: "HCI", teamName: "AG", title: `AG ${tag}`, memberCount: 5, finalDeadline: taipei(Date.now() + 60 * DAY), displayName: names[0], taEmails: [], isTest: true });
  expect(created, 201);
  const pid = created.data.project.id;
  projectIds.push(pid);
  const ids = [created.data.member.id];
  for (let i = 1; i < names.length; i++) {
    const invite = await request(`/api/projects/${pid}/invites`, actors[0]);
    ids.push((await request(`/api/join/${invite.data.code}`, actors[i], { displayName: names[i] })).data.member.id);
  }
  const who = Object.fromEntries(names.map((n, i) => [n, ids[i]]));

  // 和 demo 情境相同的五項任務；「撰寫說明文字」（育誠）等一下改成昨天截止
  const ms = await request(`/api/projects/${pid}/milestones`, actors[0], { name: "期末專題", startDate: taipei(Date.now() - 14 * DAY), endDate: taipei(Date.now() + 12 * DAY) });
  const mid = ms.data.milestone.id;
  const token = (await request(`/api/projects/${pid}/milestones/${mid}/lock`, actors[0])).data.lockToken;
  const opened = await request(`/api/projects/${pid}/drafts`, actors[0], { milestoneId: mid, lockToken: token });
  const task = (title, owner, days) => ({ key: crypto.randomUUID(), taskId: null, title, assignees: [{ memberId: who[owner], part: null }], deadline: taipei(Date.now() + days * DAY), deadlineText: null, evidence: [], confidence: null, reportEveryDays: null, reportTime: "21:00" });
  const plan = [["整理教授 feedback", "品妤", 3], ["修改流程圖", "柏翰", 4], ["製作 prototype 畫面", "詩涵", 5], ["撰寫說明文字", "育誠", 5], ["錄製影片", "冠廷", 8]];
  const saved = await request(`/api/drafts/${opened.data.draft.id}`, actors[0], { lockToken: token, expectedUpdatedAt: opened.data.draft.updatedAt, tasks: plan.map(([t, o, d]) => task(t, o, d)) }, "PATCH");
  expect(saved, 200);
  expect(await request(`/api/drafts/${saved.data.draft.id}/submit`, actors[0], { lockToken: token, expectedUpdatedAt: saved.data.draft.updatedAt }), 200);
  const problem = check(await admin.from("tasks").select("id").eq("milestone_id", mid).eq("title", "撰寫說明文字").single()).id;
  check(await admin.from("tasks").update({ deadline: taipei(Date.now() - DAY) }).eq("id", problem));

  const travel = async (minutes) => {
    const r = await request(`/api/projects/${pid}/time-travel`, actors[0], { minutes });
    expect(r, 200);
    return r.data.events;
  };
  const event = async () => check(await admin.from("events").select("*").eq("task_id", problem).single());

  // ---------- 轉紅色 → AI 提出 3 個方案 ----------
  await travel(1);
  const started = Date.parse((await event()).started_at);
  const red = await travel(Math.ceil((started + DAY - Date.now()) / MIN) + 1);
  assert.equal(red.turnedRed, 1, JSON.stringify(red));
  // 12/14：時光機不等 AI，方案在回應之後（after）才提出
  assert.equal(red.proposals, 0, "時光機回應不等 AI");
  let e = await event();
  for (let i = 0; i < 50 && e.proposal_version === 0; i++) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    e = await event();
  }
  assert.equal(e.proposal_version, 1);
  assert.equal(e.ai_proposals.length, 3);
  assert.ok(e.ai_proposals.every((p) => p.id && p.title && p.changes.length > 0), JSON.stringify(e.ai_proposals));
  await travel(1);
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.equal((await event()).proposal_version, 1, "已經有方案就不再提");
  pass("Turning red publishes the AI's 3 proposals once");

  // ---------- 事件聊天室打 @AI → 重新提出（舊票清空） ----------
  const eid = e.id;
  const cid = check(await admin.from("channels").select("id").eq("event_id", eid).single()).id;
  const vote = (i, choice, version) => request(`/api/projects/${pid}/events/${eid}`, actors[i], { action: "vote_proposal", choice, version });
  expect(await vote(1, e.ai_proposals[1].id, 1), 200);
  expect(await request(`/api/projects/${pid}/channels/${cid}/messages`, actors[2], { content: "我覺得還可以再想想" }), 201);
  assert.equal((await event()).proposal_version, 1, "一般訊息不會觸發");
  expect(await request(`/api/projects/${pid}/channels/${cid}/messages`, actors[2], { content: "@AI" }), 201);
  for (let i = 0; i < 40 && (await event()).proposal_version < 2; i++) await sleep(250);
  e = await event();
  assert.equal(e.proposal_version, 2, "@AI 在回應送出後重新提出方案");
  assert.equal(check(await admin.from("event_votes").select("id").eq("event_id", eid).eq("vote_type", "proposal")).length, 0, "舊票清空");
  pass("@AI in the event chat republishes the proposals and clears old votes");

  // ---------- 過半採用 → 自動建分工草稿並綁到事件 → 送出 → 事件結束 ----------
  const chosen = e.ai_proposals[0];
  expect(await vote(0, chosen.id, 2), 200);
  expect(await vote(1, chosen.id, 2), 200);
  const decided = await vote(2, chosen.id, 2);
  expect(decided, 200);
  assert.equal(decided.data.event.adoptedProposalId, chosen.id);
  assert.ok(decided.data.event.adoptedDraftId, JSON.stringify(decided.data.event));
  assert.equal(decided.data.canSubmit, true, "沒有協調者 → 任何人都可以送出");
  const draft = check(await admin.from("division_drafts").select("*").eq("id", decided.data.event.adoptedDraftId).single());
  assert.equal(draft.status, "draft");
  assert.equal(draft.milestone_id, mid);
  for (const c of chosen.changes.filter((c) => c.taskId)) {
    const t = draft.tasks.find((x) => x.taskId === c.taskId);
    if (c.assignees) assert.deepEqual(t.assignees.map((a) => a.memberId).sort(), c.assignees.map((a) => a.memberId).sort());
    if (c.deadline) assert.equal(t.deadline, c.deadline);
  }
  assert.equal(check(await admin.from("milestone_locks").select("milestone_id").eq("milestone_id", mid)).length, 0, "建完草稿就放開編輯鎖");
  const lock = (await request(`/api/projects/${pid}/milestones/${mid}/lock`, actors[3])).data.lockToken;
  const submit = await request(`/api/drafts/${draft.id}/submit`, actors[3], { lockToken: lock, expectedUpdatedAt: draft.updated_at });
  expect(submit, 200);
  e = await event();
  assert.ok(e.resolved_at, "送出採用的分工 → 紅色事件結束");
  pass("A majority adopts a proposal; the draft is built and linked automatically; submitting it resolves the event");

  console.log("ALL WEEK 3 EVENT AGENT TESTS PASSED");
} finally {
  await cleanup();
}
