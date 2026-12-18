// owner：D（12/13 組上需求；12/19 組上決議修改）。期末貢獻表確認與互評：截止日到了開聊天室（不發通知）、AI 整理（這裡不打 AI）、
// 同意／拒絕過半定案後不能再改、互評只有自己看得到、全部完成或 3 天到了寄一次給助教。
// 只能對本機 Supabase 跑（helpers 會檢查），用法見 README.md。dev server 的 LLM 連不到也沒關係（只測失敗路徑）。
import assert from "node:assert/strict";
import { admin, base, projectIds, tag, check, pass, account, request, expect, cleanup } from "./helpers/local-auth.mjs";

const DAY = 86400000;
const taipei = (ms) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
const get = async (path, actor) => {
  const res = await fetch(base + path, { headers: { Cookie: [...actor.jar].map(([n, v]) => `${n}=${encodeURIComponent(v)}`).join("; ") } });
  return { status: res.status, data: await res.json() };
};

try {
  const A = await account("cr-a");
  const B = await account("cr-b");
  const C = await account("cr-c");
  const outsider = await account("cr-x");
  const created = await request("/api/projects", A, { course: "HCI", teamName: "CR", title: `CR ${tag}`, memberCount: 3, finalDeadline: taipei(Date.now() + DAY), displayName: "阿明", taEmails: [], isTest: true });
  expect(created, 201);
  const pid = created.data.project.id;
  projectIds.push(pid);
  const a = created.data.member.id;
  const ids = [a];
  for (const [actor, name] of [[B, "小華"], [C, "小美"]]) {
    const invite = await request(`/api/projects/${pid}/invites`, A);
    ids.push((await request(`/api/join/${invite.data.code}`, actor, { displayName: name })).data.member.id);
  }
  const [, b, c] = ids;
  const path = `/api/projects/${pid}/contribution-review`;

  // ---------- 截止日還沒到 ----------
  let r = await get(path, A); expect(r, 200); assert.equal(r.data.review, null);
  expect(await request(`${path}/vote`, A, { version: 1, choice: "accept" }), 404, "CONTRIB_REVIEW_NOT_OPEN");
  expect(await get(path, outsider), 403, "NOT_MEMBER");
  const peerPath = `/api/projects/${pid}/peer-review`;
  r = await get(peerPath, A); expect(r, 200); assert.equal(r.data.peerReview.status, "not_open");
  const scores = (n) => ids.map((id, i) => ({ revieweeId: id, score: n + i, comment: i === 0 ? `評語 ${n}` : null }));
  expect(await request(peerPath, A, { items: scores(5) }), 404, "PEER_REVIEW_NOT_OPEN");

  // ---------- 時光機快轉到截止日 → 開聊天室（12/19：不發通知，個人頁有卡片；重跑不會再開） ----------
  expect(await request(`/api/projects/${pid}/time-travel`, A, { minutes: 1441 }), 200);
  r = await get(path, B); expect(r, 200);
  const review = r.data.review;
  assert.ok(review, "截止日到了就開始確認");
  assert.equal(review.version, 0); assert.equal(review.draft, null); assert.equal(review.allowAi, true);
  assert.deepEqual(review.votes, { accepts: 0, rejects: 0, needed: 2, mine: null });
  assert.deepEqual(review.peer, { submitted: false, submittedCount: 0, memberCount: 3 });
  assert.equal(review.closedAt, null);
  assert.ok(Date.parse(review.deadlineAt) > Date.now() + 2 * DAY, "3 天內完成（已加上快轉量）");
  const channel = check(await admin.from("channels").select("name, is_private, allow_ai").eq("id", review.channelId).single());
  assert.deepEqual(channel, { name: "貢獻表確認", is_private: false, allow_ai: true });
  const notes = async () => check(await admin.from("notifications").select("member_id, title, body, link").eq("project_id", pid).eq("kind", "contrib_review"));
  assert.equal((await notes()).length, 0, "不發「專題截止」通知");
  expect(await request(`/api/projects/${pid}/time-travel`, A, { minutes: 60 }), 200);
  assert.equal(check(await admin.from("contribution_reviews").select("channel_id").eq("project_id", pid)).length, 1);
  pass("Opens once on the final deadline day: public AI-readable chat room, no notification");

  // ---------- AI 整理：關掉 AI 讀取不行；AI 失敗不會改版本 ----------
  expect(await request(`/api/projects/${pid}/channels/${review.channelId}`, A, { allowAi: false }, "PATCH"), 200);
  expect(await request(`${path}/update`, A, { expectedVersion: 0 }), 403, "AI_NOT_ALLOWED");
  expect(await request(`/api/projects/${pid}/channels/${review.channelId}`, A, { allowAi: true }, "PATCH"), 200);
  expect(await request(`${path}/update`, A, { expectedVersion: 3 }), 409, "STALE_CONTRIB_VERSION");
  const failed = await request(`${path}/update`, A, { expectedVersion: 0 });
  if (failed.status === 200) console.log("（dev server 有可用的 LLM，這次真的整理了）");
  else expect(failed, 502, "LLM_FAILED");
  pass("AI update needs AI reading on and the current version; a failed AI call changes nothing");

  // ---------- 存一版草稿（模擬 AI 整理的結果）→ 同意／拒絕 ----------
  const v0 = check(await admin.from("contribution_reviews").select("version").eq("project_id", pid).single()).version;
  const draft1 = ids.map((id, i) => ({ key: `k${i}`, kind: "owner", title: `第一版 ${i}`, taskId: null, done: true, people: [{ memberId: id, part: null }] }));
  check(await admin.rpc("save_week3_contribution_draft", { p_project_id: pid, p_member_id: a, p_expected_version: v0, p_draft: draft1, p_until: new Date().toISOString() }));
  assert.equal((await admin.rpc("save_week3_contribution_draft", { p_project_id: pid, p_member_id: a, p_expected_version: v0, p_draft: draft1, p_until: null })).error?.message, "STALE_CONTRIB_VERSION");
  const v1 = v0 + 1;
  expect(await request(`${path}/update`, B, { expectedVersion: v1 }), 409, "NO_NEW_MESSAGES");
  expect(await request(`${path}/vote`, A, { version: v1 + 1, choice: "accept" }), 409, "STALE_CONTRIB_VERSION");
  expect(await request(`${path}/vote`, A, { version: v1, choice: "maybe" }), 400);
  r = await request(`${path}/vote`, A, { version: v1, choice: "reject" }); expect(r, 200);
  assert.deepEqual(r.data.review.votes, { accepts: 0, rejects: 1, needed: 2, mine: "reject" });
  r = await request(`${path}/vote`, B, { version: v1, choice: "accept" }); expect(r, 200);
  assert.deepEqual(r.data.review.votes, { accepts: 1, rejects: 1, needed: 2, mine: "accept" }, "只有人數，看不到是誰");
  r = await request(`${path}/vote`, B, { version: v1, choice: "accept" }); expect(r, 200); assert.equal(r.data.review.votes.accepts, 1, "同一人不重複計票");
  expect(await request(`${path}/vote`, outsider, { version: v1, choice: "accept" }), 403, "NOT_MEMBER");
  assert.equal(r.data.review.confirmed, null);
  r = await request(`${path}/vote`, A, { version: v1, choice: "accept" }); expect(r, 200);
  assert.deepEqual(r.data.review.votes, { accepts: 2, rejects: 0, needed: 2, mine: "accept" }, "可以改票");
  assert.deepEqual(r.data.review.confirmed, draft1);
  assert.equal(r.data.review.closedAt, null, "互評還沒完成，先不寄");
  const confirmedNote = (await notes()).find((n) => n.title === "貢獻表已確認");
  assert.ok(confirmedNote && !/第 ?\d+ ?版|助教/.test(confirmedNote.body), "通知不寫版本、不寫寄給助教");
  pass("Accept/reject votes: majority accept finalizes, votes can change, only counts are shown");

  // ---------- 定案後不能再改 ----------
  expect(await request(`${path}/vote`, C, { version: v1, choice: "reject" }), 409, "CONTRIB_ALREADY_CONFIRMED");
  expect(await request(`/api/projects/${pid}/channels/${review.channelId}/messages`, C, { content: "小美也有做簡報" }), 201);
  expect(await request(`${path}/update`, C, { expectedVersion: v1 }), 409, "CONTRIB_ALREADY_CONFIRMED");
  assert.equal((await admin.rpc("save_week3_contribution_draft", { p_project_id: pid, p_member_id: c, p_expected_version: v1, p_draft: draft1, p_until: null })).error?.message, "CONTRIB_ALREADY_CONFIRMED");
  pass("A confirmed table can no longer be updated");

  // ---------- 互評：每人都要評、只看得到自己的；全部完成 → 寄一次 ----------
  expect(await request(peerPath, A, { items: scores(5).slice(0, 2) }), 400, "PEER_REVIEW_INCOMPLETE");
  expect(await request(peerPath, A, { items: [...scores(5).slice(0, 2), { revieweeId: crypto.randomUUID(), score: 3, comment: null }] }), 400, "PEER_REVIEW_INCOMPLETE");
  expect(await request(peerPath, A, { items: scores(5).map((x) => ({ ...x, score: 11 })) }), 400);
  r = await request(peerPath, A, { items: scores(5) }); expect(r, 200);
  assert.equal(r.data.peerReview.mine.length, 3);
  r = await request(peerPath, A, { items: scores(6) }); expect(r, 200); // 期限前可以重交
  assert.deepEqual(r.data.peerReview.mine.map((x) => x.score).sort(), [6, 7, 8]);
  r = await get(peerPath, B); expect(r, 200); assert.equal(r.data.peerReview.mine, null, "看不到別人的互評");
  assert.ok(!JSON.stringify(r.data).includes("評語 6"));
  const peerRows = await B.client.from("peer_reviews").select("*").eq("project_id", pid);
  assert.ok(peerRows.error || peerRows.data.length === 0, "前端直接讀資料表也讀不到");
  assert.ok((await B.client.rpc("submit_peer_reviews", { p_project_id: pid, p_reviewer_id: b, p_items: scores(1) })).error);
  r = await get(path, A); assert.deepEqual(r.data.review.peer, { submitted: true, submittedCount: 1, memberCount: 3 });
  expect(await request(peerPath, B, { items: scores(4) }), 200);
  r = await request(peerPath, C, { items: scores(3) }); expect(r, 200);
  assert.equal(r.data.peerReview.status, "closed", "全部完成就寄出");
  r = await get(path, A);
  assert.ok(r.data.review.closedAt); assert.equal(r.data.review.finalKind, "confirmed");
  assert.equal(r.data.review.taEmail, "no_ta", "沒填助教信箱就不寄");
  assert.deepEqual(r.data.review.final, draft1);
  const closedNotes = (await notes()).filter((n) => n.title === "期末貢獻表與互評都完成了");
  assert.equal(closedNotes.length, 3, "通知全組一次");
  expect(await request(peerPath, A, { items: scores(1) }), 409, "PEER_REVIEW_CLOSED");
  expect(await request(`/api/projects/${pid}/time-travel`, A, { minutes: 60 }), 200);
  assert.equal((await notes()).filter((n) => n.title.startsWith("期末貢獻表與互評")).length, 3, "不會再寄、再通知");
  const taPath = r.data.review.taPath;
  const ta = await fetch(base + taPath);
  const html = await ta.text();
  assert.equal(ta.status, 200, "助教不用登入"); assert.ok(html.includes("第一版 0") && html.includes("阿明"));
  assert.ok(!html.includes("評語 6"), "網頁版不放互評");
  assert.equal((await fetch(`${base}${taPath.slice(0, -2)}xx`)).status, 404, "改過的連結無效");
  pass("Peer reviews are private and required for everyone; the TA gets one email when everything is done");

  // ---------- 3 天到了還沒完成：照現況寄出 ----------
  const late = await request("/api/projects", A, { course: "HCI", teamName: "CR2", title: `CR2 ${tag}`, memberCount: 2, finalDeadline: taipei(Date.now() + DAY), displayName: "阿明", taEmails: [], isTest: true });
  expect(late, 201);
  const lid = late.data.project.id;
  projectIds.push(lid);
  expect(await request(`/api/projects/${lid}/time-travel`, A, { minutes: 1441 }), 200);
  expect(await request(`/api/projects/${lid}/peer-review`, A, { items: [{ revieweeId: late.data.member.id, score: 9, comment: null }] }), 200);
  r = await get(`/api/projects/${lid}/contribution-review`, A);
  assert.equal(r.data.review.closedAt, null, "只有自己一個人、貢獻表還沒定案 → 不會提早寄");
  expect(await request(`/api/projects/${lid}/time-travel`, A, { minutes: 3 * 1440 }), 200);
  r = await get(`/api/projects/${lid}/contribution-review`, A);
  assert.ok(r.data.review.closedAt, "3 天到了就寄出");
  assert.equal(r.data.review.finalKind, "timeout");
  assert.deepEqual(r.data.review.final, [], "沒有草稿就用系統整理的清單（這裡沒有分工）");
  const lateNote = check(await admin.from("notifications").select("title").eq("project_id", lid).eq("kind", "contrib_review"));
  assert.deepEqual(lateNote.map((n) => n.title), ["期末貢獻表與互評的期限到了"]);
  pass("After 3 days the latest table is sent anyway");

  // ---------- 權限：組員只能讀，不能直接呼叫 RPC ----------
  assert.equal((await B.client.from("contribution_reviews").select("project_id").eq("project_id", pid)).data.length, 1);
  assert.equal((await outsider.client.from("contribution_reviews").select("project_id").eq("project_id", pid)).data.length, 0);
  assert.ok((await B.client.rpc("vote_week3_contribution_review", { p_project_id: pid, p_member_id: b, p_version: v1, p_choice: "accept" })).error);
  assert.ok((await B.client.from("contribution_review_votes").insert({ project_id: pid, member_id: b, version: 9 })).error);
  pass("Members read via RLS; writes only through the API");

  console.log("ALL WEEK 3 CONTRIBUTION REVIEW TESTS PASSED");
} finally {
  await cleanup();
}
