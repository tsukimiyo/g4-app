// owner：D（W2）。Milestone 逐字稿匯入（編輯鎖、autoMapped、抽取併入草稿）＋分工生效通知。
// 只能對本機 Supabase 跑（helpers 會檢查），用法見 README.md。
// 抽取成功情境需要 dev server 以 LLM_USE_CACHE=1 啟動（命中 demo 快取、不花 API 費用）；否則那段跳過。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { admin, base, projectIds, tag, check, pass, account, request, expect, cleanup } from "./helpers/local-auth.mjs";

const put = (path, actor, body) => request(path, actor, body, "PUT");
const get = async (path, actor) => {
  const headers = actor ? { Cookie: [...actor.jar].map(([n, v]) => `${n}=${encodeURIComponent(v)}`).join("; ") } : {};
  const res = await fetch(base + path, { headers, redirect: "manual" });
  return { status: res.status, data: JSON.parse(await res.text()) };
};
const taipei = (days) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + days * 86400000));
const today = taipei(0);
const end = taipei(30);

async function upload(pid, actor, content, fields = {}) {
  const form = new FormData();
  form.append("file", new Blob([content]), "meeting.txt");
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  const headers = actor ? { Cookie: [...actor.jar].map(([n, v]) => `${n}=${encodeURIComponent(v)}`).join("; ") } : {};
  const res = await fetch(`${base}/api/projects/${pid}/imports`, { method: "POST", headers, body: form, redirect: "manual" });
  return { status: res.status, data: JSON.parse(await res.text()) };
}
const importRow = async (iid) => check(await admin.from("transcript_imports").select("*").eq("id", iid).single());
const task = (key, memberId) => ({ key, taskId: null, title: key, assignees: [{ memberId, part: null }], deadline: end, deadlineText: null, evidence: [], confidence: null, reportEveryDays: null, reportTime: "21:00" });

try {
  // 四位組員的名字與 demo 逐字稿的發言者完全相同 → 全部 exact
  const names = ["品妤", "柏翰", "詩涵", "育誠"];
  const actors = [];
  for (const [i] of names.entries()) actors.push(await account(`w2imp-${i}`));
  const outsider = await account("w2imp-outsider");
  const [owner, mate] = actors;
  const created = await request("/api/projects", owner, { course: "HCI", teamName: "W2 import", title: `W2 import ${tag}`, memberCount: 4, finalDeadline: end, displayName: names[0], taEmails: [] });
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
  const lockPath = `/api/projects/${pid}/milestones/${mid}/lock`;
  const demo = readFileSync("eval/transcripts/script-silent-member.txt", "utf8");

  // ---------- 上傳：編輯鎖與欄位 ----------
  expect(await upload(pid, mate, demo, { milestoneId: mid }), 400, "VALIDATION_FAILED");
  expect(await upload(pid, mate, demo, { milestoneId: mid, lockToken: crypto.randomUUID() }), 409, "EDIT_LOCK_LOST");
  expect(await upload(pid, outsider, demo, { milestoneId: mid, lockToken: crypto.randomUUID() }), 403, "NOT_MEMBER");
  expect(await upload(pid, mate, demo), 403, "NOT_CREATOR"); // W1 舊流程仍限建立者
  const lock = await request(lockPath, mate);
  expect(lock, 200);
  const token = lock.data.lockToken;
  expect(await upload(pid, owner, demo, { milestoneId: mid, lockToken: token }), 409, "EDIT_LOCK_LOST");
  const otherMs = await request(`/api/projects/${pid}/milestones`, owner, { name: "期末", startDate: today, endDate: end });
  expect(otherMs, 201);
  expect(await upload(pid, mate, demo, { milestoneId: otherMs.data.milestone.id, lockToken: token }), 409, "EDIT_LOCK_LOST");
  pass("Milestone upload requires the caller's lease on that milestone; legacy path unchanged");

  // ---------- autoMapped ----------
  const auto = await upload(pid, mate, demo, { milestoneId: mid, lockToken: token });
  expect(auto, 201);
  assert.equal(auto.data.autoMapped, true, JSON.stringify(auto.data));
  const iid = auto.data.importId;
  const row = await importRow(iid);
  assert.equal(row.milestone_id, mid);
  assert.equal(row.status, "mapped");
  assert.equal(row.meeting_date, "2026-11-30");
  assert.equal(row.created_by, memberIds[1]);
  const mapped = check(await admin.from("transcript_messages").select("speaker_raw, member_id").eq("import_id", iid));
  for (const m of mapped) assert.equal(m.member_id, memberIds[names.indexOf(m.speaker_raw)]);
  const fuzzy = await upload(pid, mate, "# 2026-12-01 討論\n20:00 品瑜：好\n20:01 路人：嗨", { milestoneId: mid, lockToken: token });
  expect(fuzzy, 201);
  assert.equal(fuzzy.data.autoMapped, false);
  assert.equal((await importRow(fuzzy.data.importId)).status, "parsed");
  pass("All exact speakers + date are mapped automatically; fuzzy or unknown speakers still need confirmation");

  // ---------- 只有上傳的人能繼續 ----------
  const mapping = { meetingDate: "2026-12-01", mappings: [{ speakerRaw: "品瑜", memberId: memberIds[0] }, { speakerRaw: "路人", memberId: null }] };
  expect(await put(`/api/imports/${fuzzy.data.importId}/speakers`, owner, mapping), 403, "NOT_IMPORTER");
  expect(await put(`/api/imports/${fuzzy.data.importId}/speakers`, mate, mapping), 200);
  expect(await request(`/api/imports/${iid}/extract`, owner, { lockToken: token }), 403, "NOT_IMPORTER");
  expect(await request(`/api/imports/${iid}/extract`, mate, {}), 400, "VALIDATION_FAILED");
  expect(await request(`/api/imports/${iid}/extract`, mate, { lockToken: crypto.randomUUID() }), 409, "EDIT_LOCK_LOST");
  assert.equal((await importRow(iid)).status, "mapped", "鎖錯誤不應改變狀態");
  pass("Only the importer may map/extract; extract checks the lease before calling the LLM");

  // ---------- 抽取併入草稿 ----------
  const opened = await request(`/api/projects/${pid}/drafts`, mate, { milestoneId: mid, lockToken: token });
  expect(opened, 201);
  const manual = await request(`/api/drafts/${opened.data.draft.id}`, mate, { lockToken: token, expectedUpdatedAt: opened.data.draft.updatedAt, tasks: [task("手動任務", memberIds[3])] }, "PATCH");
  expect(manual, 200);
  const extracted = await request(`/api/imports/${iid}/extract`, mate, { lockToken: token });
  let draft = manual.data.draft;
  if (extracted.status === 502) {
    assert.equal((await importRow(iid)).status, "failed");
    console.log("SKIP: extract 成功情境（dev server 沒有以 LLM_USE_CACHE=1 啟動）；已確認失敗時 status = failed");
  } else {
    expect(extracted, 201);
    draft = extracted.data.draft;
    assert.equal(draft.id, opened.data.draft.id, "併入同一份草稿");
    assert.equal(draft.milestoneId, mid);
    assert.equal(draft.importId, iid);
    assert.equal(draft.source, "txt");
    assert.equal(draft.tasks[0].title, "手動任務", "既有任務保留在前面");
    assert.ok(draft.tasks.length > 1, "加入 AI 任務");
    assert.ok(draft.tasks.slice(1).some((t) => t.evidence.length > 0), "AI 任務帶有逐字稿依據");
    assert.notEqual(draft.updatedAt, manual.data.draft.updatedAt);
    assert.equal((await importRow(iid)).status, "done");
    pass("Extracted tasks are appended to the open milestone draft (same draft, new revision)");

    // 12/5 bug：前端沒收到回應 → 重送同一份 → 回傳同一份草稿，不再累加
    const aiCount = draft.tasks.length - 1;
    const retried = await request(`/api/imports/${iid}/extract`, mate, { lockToken: token });
    expect(retried, 200);
    assert.equal(retried.data.draft.tasks.length, draft.tasks.length, "重送不重複加入");
    assert.equal(retried.data.draft.updatedAt, draft.updatedAt, "重送不改草稿");
    expect(await request(`/api/imports/${iid}/extract`, mate, { lockToken: crypto.randomUUID() }), 409, "EDIT_LOCK_LOST");
    // 12/5 bug：重新上傳同一份逐字稿再抽取 → 取代上一次的 AI 任務，手動任務保留
    const again = await upload(pid, mate, demo, { milestoneId: mid, lockToken: token });
    expect(again, 201);
    const replaced = await request(`/api/imports/${again.data.importId}/extract`, mate, { lockToken: token });
    expect(replaced, 201);
    const titles = replaced.data.draft.tasks.map((t) => t.title);
    assert.equal(replaced.data.draft.tasks.length, aiCount + 1, JSON.stringify(titles));
    assert.equal(titles[0], "手動任務", "手動任務保留");
    assert.equal(new Set(titles).size, titles.length, "沒有重複的任務名稱");
    assert.ok(!replaced.data.warnings.some((w) => w.code === "DUPLICATE_TITLE"));
    assert.equal(replaced.data.draft.importId, again.data.importId);
    assert.ok(replaced.data.draft.tasks.slice(1).every((t) => t.confidence !== null), "新的 AI 任務");
    draft = replaced.data.draft;
    pass("Retry returns the merged draft; re-extracting replaces previous AI tasks instead of duplicating");
  }

  // ---------- 送出 → 通知全組（送出的人除外） ----------
  const clean = names.map((n, i) => task(`任務-${n}`, memberIds[i]));
  const saved = await request(`/api/drafts/${draft.id}`, mate, { lockToken: token, expectedUpdatedAt: draft.updatedAt, tasks: clean }, "PATCH");
  expect(saved, 200);
  const submitted = await request(`/api/drafts/${draft.id}/submit`, mate, { lockToken: token, expectedUpdatedAt: saved.data.draft.updatedAt });
  expect(submitted, 200);
  const all = check(await admin.from("notifications").select("member_id, kind, title, link").eq("project_id", pid));
  const rows = all.filter((r) => r.kind === "division_activated");
  assert.deepEqual(rows.map((r) => r.member_id).sort(), memberIds.filter((m) => m !== memberIds[1]).sort());
  // 12/8：每位有任務、還沒設定頻率的負責人（包含送出的人）都收到「請設定回報頻率」
  const freq = all.filter((r) => r.kind === "frequency_needed");
  assert.deepEqual(freq.map((r) => r.member_id).sort(), [...memberIds].sort());
  assert.equal(freq[0].link, `/p/${pid}/milestones/${mid}/division/frequency`);
  assert.equal(all.length, rows.length + freq.length);
  for (const r of rows) {
    assert.equal(r.kind, "division_activated");
    assert.ok(r.title.includes("柏翰") && r.title.includes("期中"), r.title);
    assert.equal(r.link, `/p/${pid}/milestones/${mid}`);
  }
  pass("Submit notifies every other member");

  // 12/8：設定好頻率 → 自己的「請設定回報頻率」自動已讀；別人的不受影響
  const mateTask = check(await admin.from("task_assignees").select("task_id, tasks!inner(milestone_id)").eq("member_id", memberIds[1]).eq("tasks.milestone_id", mid))[0].task_id;
  expect(await request(`/api/tasks/${mateTask}/frequency`, mate, { reportEveryDays: 7, reportTime: "21:00" }, "PUT"), 200);
  const freqAfter = check(await admin.from("notifications").select("member_id, read_at").eq("project_id", pid).eq("kind", "frequency_needed"));
  for (const r of freqAfter) assert.equal(r.read_at !== null, r.member_id === memberIds[1], JSON.stringify(r));
  pass("Setting the frequency marks that member's frequency reminder as read");

  // ---------- 讀取、RLS、已讀 ----------
  const mine = await get(`/api/notifications?projectId=${pid}`, owner);
  expect(mine, 200);
  assert.equal(mine.data.notifications.length, 2); // 分工通知＋請設定回報頻率
  assert.equal(mine.data.unreadCount, 2);
  assert.equal((await get("/api/notifications", mate)).data.notifications.length, 1); // 自己的頻率提醒（已讀）
  expect(await get(`/api/notifications?projectId=${pid}`, outsider), 403, "NOT_MEMBER");
  expect(await get("/api/notifications", null), 401, "UNAUTHENTICATED");
  const direct = check(await owner.client.from("notifications").select("member_id"));
  assert.deepEqual(direct.map((r) => r.member_id), [memberIds[0], memberIds[0]], "RLS 只回自己的通知");
  const anonInsert = await owner.client.from("notifications").insert({ project_id: pid, member_id: memberIds[0], kind: "report_due", title: "x" });
  assert.ok(anonInsert.error, "前端不能直接寫通知");
  // 別人的通知 id 不會被標成已讀
  const othersId = rows.length && check(await admin.from("notifications").select("id").eq("member_id", memberIds[2]).eq("kind", "division_activated").single()).id;
  expect(await request("/api/notifications/read", owner, { ids: [othersId] }), 200);
  assert.equal(check(await admin.from("notifications").select("read_at").eq("id", othersId).single()).read_at, null);
  expect(await request("/api/notifications/read", owner, { ids: [] }), 400, "VALIDATION_FAILED");
  const read = await request("/api/notifications/read", owner, { all: true, projectId: pid });
  expect(read, 200);
  assert.equal(read.data.updated, 2);
  assert.equal((await get(`/api/notifications?projectId=${pid}`, owner)).data.unreadCount, 0);
  pass("List/unread count via RLS; mark-read only touches the caller's rows");

  console.log("ALL WEEK 2 IMPORT + NOTIFICATION TESTS PASSED");
} finally {
  await cleanup();
}
