// owner：D（W2）。聊天室當分工來源：「現在討論」聊天室＋「整理成分工／聊天室匯入」（spec-changes #35）。
// 只能對本機 Supabase 跑（helpers 會檢查），用法見 README.md。
// 不需要 LLM：抽取那一步只確認聊天室匯入能進入抽取流程；LLM 失敗（502）或成功（201）都接受。
import assert from "node:assert/strict";
import { admin, projectIds, tag, check, pass, account, request, expect, cleanup } from "./helpers/local-auth.mjs";

const taipei = (days) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + days * 86400000));
const today = taipei(0);
const end = taipei(30);
const importRow = async (iid) => check(await admin.from("transcript_imports").select("*").eq("id", iid).single());
const lines = async (iid) => check(await admin.from("transcript_messages").select("*").eq("import_id", iid).order("idx"));

try {
  const names = ["阿明", "小華", "小美"];
  const actors = [];
  for (const [i] of names.entries()) actors.push(await account(`w2chat-${i}`));
  const outsider = await account("w2chat-outsider");
  const [owner, mate, third] = actors;
  const created = await request("/api/projects", owner, { course: "HCI", teamName: "W2 chat", title: `W2 chat ${tag}`, memberCount: 3, finalDeadline: end, displayName: names[0], taEmails: [] });
  expect(created, 201);
  const pid = created.data.project.id;
  projectIds.push(pid);
  const memberIds = [created.data.member.id];
  for (let i = 1; i < names.length; i++) {
    const invite = await request(`/api/projects/${pid}/invites`, owner);
    expect(invite, 201);
    const joined = await request(`/api/join/${invite.data.code}`, actors[i], { displayName: names[i] });
    expect(joined, 200);
    memberIds.push(joined.data.member.id);
  }
  const ms = await request(`/api/projects/${pid}/milestones`, owner, { name: "期中", startDate: today, endDate: end });
  expect(ms, 201);
  const mid = ms.data.milestone.id;

  // ---------- 現在討論：每個 Milestone 一間討論分工聊天室 ----------
  expect(await request(`/api/projects/${pid}/discussions`, outsider, { milestoneId: mid }), 403, "NOT_MEMBER");
  expect(await request(`/api/projects/${pid}/discussions`, mate, { milestoneId: crypto.randomUUID() }), 404, "MILESTONE_NOT_FOUND");
  expect(await request(`/api/projects/${pid}/discussions`, mate, {}), 400, "VALIDATION_FAILED");
  const opened = await request(`/api/projects/${pid}/discussions`, mate, { milestoneId: mid });
  expect(opened, 201);
  assert.equal(opened.data.created, true);
  assert.equal(opened.data.channel.name, "期中 討論分工");
  assert.equal(opened.data.channel.milestoneId, mid);
  const cid = opened.data.channel.id;
  const again = await request(`/api/projects/${pid}/discussions`, owner, { milestoneId: mid });
  expect(again, 200);
  assert.deepEqual(again.data, { ...opened.data, created: false });
  const channel = check(await admin.from("channels").select("*").eq("id", cid).single());
  assert.equal(channel.allow_ai, true);
  assert.equal(channel.is_private, false);
  assert.equal(channel.milestone_id, mid);
  assert.equal(check(await admin.from("channel_members").select("member_id").eq("channel_id", cid)).length, 3, "全組都在聊天室");
  pass("Discussion channel: one per milestone, whole group, AI reading on; opening twice returns the same room");

  // ---------- 整理成分工：權限 ----------
  const chat = (actor, body) => request(`/api/projects/${pid}/imports/chat`, actor, body);
  expect(await chat(mate, { channelId: cid, milestoneId: mid, lockToken: crypto.randomUUID() }), 409, "EDIT_LOCK_LOST");
  expect(await chat(outsider, { channelId: cid, milestoneId: mid, lockToken: crypto.randomUUID() }), 403, "NOT_MEMBER");
  const lock = await request(`/api/projects/${pid}/milestones/${mid}/lock`, mate);
  expect(lock, 200);
  const token = lock.data.lockToken;
  const body = { channelId: cid, milestoneId: mid, lockToken: token };
  expect(await chat(mate, body), 409, "NO_NEW_MESSAGES");
  expect(await chat(mate, { ...body, extra: 1 }), 400, "VALIDATION_FAILED");
  expect(await chat(mate, { ...body, channelId: crypto.randomUUID() }), 404, "CHANNEL_NOT_FOUND");
  const noAi = await request(`/api/projects/${pid}/channels`, owner, { name: "閒聊", isPrivate: false, memberIds: [], allowAi: false });
  expect(noAi, 201);
  expect(await chat(mate, { ...body, channelId: noAi.data.channel.id }), 403, "AI_NOT_ALLOWED");
  const secret = await request(`/api/projects/${pid}/channels`, owner, { name: "私下", isPrivate: true, memberIds: [memberIds[2]], allowAi: true });
  expect(secret, 201);
  expect(await chat(mate, { ...body, channelId: secret.data.channel.id }), 404, "CHANNEL_NOT_FOUND");
  pass("Chat import needs the milestone lease, a visible channel and AI reading turned on");

  // ---------- 跨天的訊息：每句帶自己的日期 ----------
  // 兩天前 23:30（台北）與昨天 09:00（台北），再加一則現在用 API 送出的
  const ago = (days, hm) => new Date(`${taipei(-days)}T${hm}:00+08:00`).toISOString();
  check(await admin.from("messages").insert([
    { channel_id: cid, project_id: pid, sender_id: memberIds[0], content: "我們分一下期中要做的事", created_at: ago(2, "23:30") },
    { channel_id: cid, project_id: pid, sender_id: memberIds[2], content: "我明天開始做簡報", created_at: ago(1, "09:00") },
  ]));
  expect(await request(`/api/projects/${pid}/channels/${cid}/messages`, mate, { content: "我負責 prototype，週五前" }), 201);
  const first = await chat(mate, body);
  expect(first, 201);
  assert.equal(first.data.autoMapped, true);
  assert.equal(first.data.messageCount, 3);
  assert.equal(first.data.meetingDate, today);
  assert.deepEqual(first.data.speakers, [
    { speakerRaw: "阿明", suggestedMemberId: memberIds[0], matchedBy: "exact" },
    { speakerRaw: "小美", suggestedMemberId: memberIds[2], matchedBy: "exact" },
    { speakerRaw: "小華", suggestedMemberId: memberIds[1], matchedBy: "exact" },
  ]);
  const firstLines = await lines(first.data.importId);
  assert.deepEqual(firstLines.map((l) => [l.idx, l.date, l.time, l.member_id]), [
    [0, taipei(-2), "23:30", memberIds[0]],
    [1, taipei(-1), "09:00", memberIds[2]],
    [2, today, firstLines[2].time, memberIds[1]],
  ]);
  const row = await importRow(first.data.importId);
  assert.equal(row.status, "mapped");
  assert.equal(row.channel_id, cid);
  assert.equal(row.milestone_id, mid);
  assert.equal(row.title, "期中 討論分工");
  assert.ok(row.messages_until);
  pass("Chat import keeps each message's own Taipei date/time and maps speakers to members directly");

  // ---------- 只讀上次「送出的分工」之後的訊息（Week 3 修正，spec-changes #44） ----------
  const retry = await chat(mate, body);
  expect(retry, 201);
  assert.equal(retry.data.messageCount, 3, "上一份還沒整理完成（不是 done）→ 不推進");
  check(await admin.from("transcript_imports").update({ status: "done" }).eq("id", retry.data.importId));
  const notSubmitted = await chat(mate, body);
  expect(notSubmitted, 201);
  assert.equal(notSubmitted.data.messageCount, 3, "整理了但分工沒送出 → 下次還讀得到");
  // 那次整理出的草稿送出生效（之後被新版取代，所以是 superseded）
  check(await admin.from("division_drafts").insert({ project_id: pid, milestone_id: mid, version: 900, source: "txt", import_id: retry.data.importId, status: "superseded", tasks: [], open_questions: [], created_by: memberIds[1] }));
  expect(await chat(mate, body), 409, "NO_NEW_MESSAGES");
  expect(await request(`/api/projects/${pid}/channels/${cid}/messages`, third, { content: "我補一下：報告我來寫" }), 201);
  const next = await chat(mate, body);
  expect(next, 201);
  assert.equal(next.data.messageCount, 1);
  assert.equal((await lines(next.data.importId))[0].text, "我補一下：報告我來寫");
  pass("Only messages after the last submitted division are read; an unsubmitted import is read again");

  // ---------- 接上既有的抽取流程 ----------
  const extracted = await request(`/api/imports/${next.data.importId}/extract`, mate, { lockToken: token });
  if (extracted.status === 502) {
    assert.equal((await importRow(next.data.importId)).status, "failed");
    console.log("SKIP: 抽取成功情境（本機沒有可用的 LLM）；已確認聊天室匯入能進入抽取流程，失敗時 status = failed");
  } else {
    expect(extracted, 201);
    assert.equal(extracted.data.draft.importId, next.data.importId);
  }
  expect(await request(`/api/imports/${next.data.importId}/extract`, owner, { lockToken: token }), 403, "NOT_IMPORTER");
  pass("Chat imports go through the existing extract route (importer + lease checks unchanged)");

  // ---------- Milestone 刪掉 → 聊天室留下，變成一般聊天室 ----------
  check(await admin.from("milestones").delete().eq("id", mid));
  const kept = check(await admin.from("channels").select("id, milestone_id, project_id").eq("id", cid).single());
  assert.equal(kept.milestone_id, null);
  assert.equal(kept.project_id, pid);
  pass("Deleting the milestone keeps its discussion channel as an ordinary chat");

  console.log("ALL WEEK 2 CHAT IMPORT TESTS PASSED");
} finally {
  await cleanup();
}
