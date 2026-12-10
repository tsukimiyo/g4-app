// owner：D（Week 3，spec-changes #44）。整理成分工修正：聊天室的分工狀態（正在分工／還沒送出的草稿／新訊息）、
// 已有分工時把 AI 修改後的整份任務寫回草稿（revise_week2_extract）。
// 只能對本機 Supabase 跑（helpers 會檢查），用法見 README.md。不需要 LLM：抽取那一步接受 502。
import assert from "node:assert/strict";
import { admin, base, projectIds, tag, check, pass, account, request, expect, cleanup } from "./helpers/local-auth.mjs";

const taipei = (days) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + days * 86400000));
const get = async (path, actor) => {
  const res = await fetch(base + path, { headers: { Cookie: [...actor.jar].map(([n, v]) => `${n}=${encodeURIComponent(v)}`).join("; ") } });
  return { status: res.status, data: await res.json() };
};

try {
  const owner = await account("w3div-a");
  const mate = await account("w3div-b");
  const outsider = await account("w3div-x");
  const created = await request("/api/projects", owner, { course: "HCI", teamName: "W3 div", title: `W3 div ${tag}`, memberCount: 3, finalDeadline: taipei(40), displayName: "阿明", taEmails: [] });
  expect(created, 201);
  const pid = created.data.project.id;
  projectIds.push(pid);
  const a = created.data.member.id;
  const invite = await request(`/api/projects/${pid}/invites`, owner);
  const b = (await request(`/api/join/${invite.data.code}`, mate, { displayName: "小華" })).data.member.id;
  const ms = await request(`/api/projects/${pid}/milestones`, owner, { name: "期中", startDate: taipei(0), endDate: taipei(30) });
  const mid = ms.data.milestone.id;
  const cid = (await request(`/api/projects/${pid}/discussions`, mate, { milestoneId: mid })).data.channel.id;
  const status = (actor, query = "") => get(`/api/projects/${pid}/channels/${cid}/division${query}`, actor);

  // ---------- 權限與 Milestone ----------
  expect(await status(outsider), 403, "NOT_MEMBER");
  const general = await request(`/api/projects/${pid}/channels`, owner, { name: "閒聊", isPrivate: false, memberIds: [], allowAi: true });
  const generalStatus = (query = "") => get(`/api/projects/${pid}/channels/${general.data.channel.id}/division${query}`, owner);
  expect(await generalStatus(), 400, "MILESTONE_REQUIRED");
  expect(await generalStatus("?milestoneId=abc"), 400, "VALIDATION_FAILED");
  expect(await generalStatus(`?milestoneId=${crypto.randomUUID()}`), 404, "MILESTONE_NOT_FOUND");
  expect(await generalStatus(`?milestoneId=${mid}`), 200);
  const secret = await request(`/api/projects/${pid}/channels`, owner, { name: "私下", isPrivate: true, memberIds: [], allowAi: true });
  expect(await get(`/api/projects/${pid}/channels/${secret.data.channel.id}/division?milestoneId=${mid}`, mate), 404, "CHANNEL_NOT_FOUND");
  pass("Division status: members only; a discussion channel uses its milestone, others must name one");

  // ---------- 一開始：沒人在分工、沒有草稿、新訊息照算 ----------
  expect(await request(`/api/projects/${pid}/channels/${cid}/messages`, owner, { content: "我負責簡報，下週三前" }), 201);
  expect(await request(`/api/projects/${pid}/channels/${cid}/messages`, mate, { content: "那我做 prototype" }), 201);
  let s = await status(owner);
  expect(s, 200);
  assert.deepEqual(s.data, { milestoneId: mid, editing: null, openDraft: null, lastSubmittedUntil: null, newMessages: 2 });

  // 小華拿到編輯鎖、按了整理成分工（匯入），但還沒送出
  const lock = await request(`/api/projects/${pid}/milestones/${mid}/lock`, mate);
  const token = lock.data.lockToken;
  s = await status(owner);
  assert.equal(s.data.editing?.memberId, b);
  assert.equal(s.data.editing?.displayName, "小華");
  assert.equal(s.data.editing?.isMe, false, "別人看到「小華 正在分工」");
  assert.equal((await status(mate)).data.editing?.isMe, true);
  const imported = await request(`/api/projects/${pid}/imports/chat`, mate, { channelId: cid, milestoneId: mid, lockToken: token });
  expect(imported, 201);
  const iid = imported.data.importId;
  const opened = await request(`/api/projects/${pid}/drafts`, mate, { milestoneId: mid, lockToken: token });
  expect(opened, 201);
  s = await status(owner);
  assert.equal(s.data.openDraft?.id, opened.data.draft.id);
  assert.equal(s.data.openDraft?.fromThisChat, false, "還沒有從這個聊天室整理進來");
  // 模擬整理完成（本機沒有 LLM）：這份匯入併進草稿
  check(await admin.from("transcript_imports").update({ status: "done" }).eq("id", iid));
  check(await admin.from("division_drafts").update({ import_id: iid, source: "txt" }).eq("id", opened.data.draft.id));
  s = await status(owner);
  assert.equal(s.data.openDraft?.fromThisChat, true, "→ 按整理成分工時要先問「去看草稿／全部重新整理」");
  assert.equal(s.data.lastSubmittedUntil, null, "還沒送出");
  assert.equal(s.data.newMessages, 2, "沒送出的整理不算");
  pass("Status shows who is dividing, and an unsubmitted draft that came from this chat");

  // ---------- 送出 → 從送出的分工之後算新訊息 ----------
  const draft = check(await admin.from("division_drafts").select("updated_at").eq("id", opened.data.draft.id).single());
  const task = { key: crypto.randomUUID(), taskId: null, title: "做簡報", assignees: [{ memberId: a, part: null }], deadline: taipei(7), deadlineText: null, evidence: [], confidence: null, reportEveryDays: null, reportTime: "21:00" };
  const saved = await request(`/api/drafts/${opened.data.draft.id}`, mate, { lockToken: token, expectedUpdatedAt: draft.updated_at, tasks: [task] }, "PATCH");
  expect(saved, 200);
  expect(await request(`/api/drafts/${opened.data.draft.id}/submit`, mate, { lockToken: token, expectedUpdatedAt: saved.data.draft.updatedAt }), 200);
  const until = check(await admin.from("transcript_imports").select("messages_until").eq("id", iid).single()).messages_until;
  s = await status(owner);
  assert.equal(s.data.editing, null, "送出後編輯鎖釋放");
  assert.equal(s.data.openDraft, null);
  assert.equal(Date.parse(s.data.lastSubmittedUntil), Date.parse(until));
  assert.equal(s.data.newMessages, 0);
  expect(await request(`/api/projects/${pid}/channels/${cid}/messages`, owner, { content: "簡報改成週四" }), 201);
  assert.equal((await status(mate)).data.newMessages, 1);
  pass("After submitting, only messages after that division count as new");

  // ---------- 已有分工：整理成分工改走修改（AI 失敗時不留下重複任務） ----------
  const lock2 = (await request(`/api/projects/${pid}/milestones/${mid}/lock`, mate)).data.lockToken;
  const next = await request(`/api/projects/${pid}/imports/chat`, mate, { channelId: cid, milestoneId: mid, lockToken: lock2 });
  expect(next, 201);
  assert.equal(next.data.messageCount, 1, "只讀送出之後的那一則");
  const extracted = await request(`/api/imports/${next.data.importId}/extract`, mate, { lockToken: lock2 });
  const open = check(await admin.from("division_drafts").select("*").eq("milestone_id", mid).eq("status", "draft").single());
  if (extracted.status === 502) {
    assert.equal(open.tasks.length, 1, "AI 失敗：草稿還是原本那一項，沒有重複新增");
    console.log("SKIP: AI 修改成功情境（本機沒有可用的 LLM）");
  } else {
    expect(extracted, 201);
    assert.equal(extracted.data.draft.tasks.filter((t) => t.title === "做簡報").length, 1, "修改原本的任務，不重複新增");
  }
  pass("With an existing division, chat import goes through the revise path");

  // ---------- revise_week2_extract：整份寫回、檢查草稿沒被改過與編輯鎖 ----------
  const revise = (over) => admin.rpc("revise_week2_extract", { p_draft_id: open.id, p_import_id: next.data.importId, p_member_id: b, p_lock_token: lock2, p_expected_updated_at: open.updated_at, p_tasks: [{ ...open.tasks[0], deadline: taipei(8), evidence: [0] }], p_open_questions: ["誰負責報告？"], ...over });
  assert.equal((await revise({ p_expected_updated_at: new Date(Date.parse(open.updated_at) - 1000).toISOString() })).error?.message, "DRAFT_CHANGED");
  assert.equal((await revise({ p_lock_token: crypto.randomUUID() })).error?.message, "EDIT_LOCK_LOST");
  assert.equal((await revise({ p_tasks: {} })).error?.message, "DRAFT_INVALID");
  assert.equal((await revise({ p_import_id: crypto.randomUUID() })).error?.message, "IMPORT_NOT_FOUND");
  const written = check(await revise({}));
  assert.equal(written.import_id, next.data.importId);
  assert.equal(written.source, "txt");
  assert.deepEqual(written.open_questions, ["誰負責報告？"]);
  assert.equal(written.tasks.length, 1);
  assert.equal(written.tasks[0].deadline, taipei(8));
  assert.equal(written.tasks[0].taskId, open.tasks[0].taskId, "還是同一個生效中的任務");
  assert.ok(Date.parse(written.updated_at) > Date.parse(open.updated_at));
  pass("revise_week2_extract replaces the draft's task list, guarded by lease and updated_at");

  console.log("ALL WEEK 3 CHAT DIVISION TESTS PASSED");
} finally {
  await cleanup();
}
