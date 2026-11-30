// owner：D。POST /api/projects/[pid]/imports、PUT /api/imports/[iid]/speakers、POST /api/imports/[iid]/extract
// 只能對本機 Supabase 跑（helpers 會檢查），用法見 README.md。
// extract 的成功情境用 eval/transcripts/script-silent-member.txt ＋ 討論日期 2026-11-30，
// 要讓 dev server 以 LLM_USE_CACHE=1 啟動才會命中 demo 快取、不花 API 費用；否則那段會回 502 並跳過。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { admin, base, projectIds, tag, check, pass, account, request, expect, cleanup } from "./helpers/local-auth.mjs";

const post = request;
const put = (path, actor, body) => request(path, actor, body, "PUT");
const deadline = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + 30 * 86400000));

/** multipart 上傳（helpers 的 request 只會送 JSON） */
async function upload(pid, actor, content, name = "meeting.txt", field = "file") {
  const form = new FormData();
  if (content !== undefined) form.append(field, new Blob([content]), name);
  const headers = {};
  if (actor) headers.Cookie = [...actor.jar].map(([n, v]) => `${n}=${encodeURIComponent(v)}`).join("; ");
  const res = await fetch(`${base}/api/projects/${pid}/imports`, { method: "POST", headers, body: form, redirect: "manual" });
  return { status: res.status, data: JSON.parse(await res.text()) };
}
async function importRow(iid) { return check(await admin.from("transcript_imports").select("*").eq("id", iid).single()); }
async function messages(iid) { return check(await admin.from("transcript_messages").select("*").eq("import_id", iid).order("idx")); }

try {
  const owner = await account("imp-owner");
  const a = await account("imp-a");
  const outsider = await account("imp-outsider");
  const created = await post("/api/projects", owner, { course: "HCI", teamName: "Import test", title: `Import ${tag}`, memberCount: 2, finalDeadline: deadline, displayName: "品妤", taEmails: [] });
  expect(created, 201);
  const pid = created.data.project.id;
  projectIds.push(pid);
  const ownerMember = created.data.member.id;
  const invite = await post(`/api/projects/${pid}/invites`, owner);
  expect(invite, 201);
  const joined = await post(`/api/join/${invite.data.code}`, a, { displayName: "柏翰" });
  expect(joined, 200);
  const aMember = joined.data.member.id;

  // ---------- 上傳：權限與檔案檢查 ----------
  const sample = "# 2026-11-16 分工\n13:05 品妤：簡報我做\n13:06 柏翰：好，我寫報告\n第二行\n13:07 教授：加油";
  expect(await upload(pid, null, sample), 401, "UNAUTHENTICATED");
  expect(await upload(pid, outsider, sample), 403, "NOT_MEMBER");
  expect(await upload(pid, a, sample), 403, "NOT_CREATOR"); // 只有建立者能分工（spec-changes #26）
  expect(await upload(pid, owner, undefined), 400, "FILE_MISSING");
  expect(await upload(pid, owner, sample, "x.txt", "other"), 400, "FILE_MISSING");
  expect(await upload(pid, owner, sample, "meeting.docx"), 415, "NOT_TXT");
  expect(await upload(pid, owner, new Uint8Array(2 * 1024 * 1024 + 1).fill(0x61)), 413, "FILE_TOO_LARGE");
  expect(await upload(pid, owner, new Uint8Array([0xab, 0x7e, 0xa9, 0x40])), 400, "NOT_UTF8");
  const invalid = await upload(pid, owner, "今天的會議記錄\n品妤：好");
  expect(invalid, 422, "TRANSCRIPT_INVALID");
  assert.deepEqual(invalid.data.error.details, { line: 1, reason: "NO_MESSAGE_BEFORE_LINE", content: "今天的會議記錄" });
  const before = check(await admin.from("transcript_imports").select("id").eq("project_id", pid));
  assert.equal(before.length, 0, "失敗的上傳不應留下 import");
  pass("upload auth and file validation");

  // ---------- 上傳成功 ----------
  const up = await upload(pid, owner, sample);
  expect(up, 201);
  const iid = up.data.importId;
  assert.equal(up.data.messageCount, 3);
  assert.equal(up.data.meetingDate, "2026-11-16");
  assert.deepEqual(up.data.speakers, [
    { speakerRaw: "品妤", suggestedMemberId: ownerMember, matchedBy: "exact" },
    { speakerRaw: "柏翰", suggestedMemberId: aMember, matchedBy: "exact" },
    { speakerRaw: "教授", suggestedMemberId: null, matchedBy: "none" },
  ]);
  const row = await importRow(iid);
  assert.equal(row.status, "parsed");
  assert.equal(row.title, "分工");
  assert.equal(row.created_by, ownerMember);
  const msgs = await messages(iid);
  assert.deepEqual(msgs.map((m) => [m.idx, m.time, m.speaker_raw, m.member_id, m.text]), [
    [0, "13:05", "品妤", null, "簡報我做"],
    [1, "13:06", "柏翰", null, "好，我寫報告\n第二行"],
    [2, "13:07", "教授", null, "加油"],
  ]);
  // 前端（authenticated + RLS）讀得到自己專題的 import，外人讀不到
  assert.equal(check(await a.client.from("transcript_imports").select("id").eq("id", iid)).length, 1);
  assert.equal(check(await outsider.client.from("transcript_messages").select("idx").eq("import_id", iid)).length, 0);
  pass("upload stores import and messages, suggests speakers");

  // ---------- 發言者對應 ----------
  const sp = `/api/imports/${iid}/speakers`;
  const mapping = {
    meetingDate: "2026-11-17",
    mappings: [
      { speakerRaw: "品妤", memberId: ownerMember },
      { speakerRaw: "柏翰", memberId: aMember },
      { speakerRaw: "教授", memberId: null },
    ],
  };
  expect(await post(`/api/imports/${iid}/extract`, owner), 409, "SPEAKERS_NOT_MAPPED");
  expect(await put(sp, null, mapping), 401, "UNAUTHENTICATED");
  expect(await put(sp, outsider, mapping), 403, "NOT_MEMBER");
  expect(await put(`/api/imports/${crypto.randomUUID()}/speakers`, owner, mapping), 404, "IMPORT_NOT_FOUND");
  expect(await put(sp, owner, { ...mapping, mappings: mapping.mappings.slice(0, 2) }), 400, "VALIDATION_FAILED");
  expect(await put(sp, owner, { ...mapping, meetingDate: "2026-02-30" }), 400, "VALIDATION_FAILED");
  expect(await put(sp, owner, { ...mapping, mappings: [...mapping.mappings.slice(0, 2), { speakerRaw: "教授", memberId: crypto.randomUUID() }] }), 400, "VALIDATION_FAILED");
  assert.equal((await importRow(iid)).status, "parsed", "驗證失敗不應改狀態");
  expect(await put(sp, a, mapping), 403, "NOT_CREATOR");
  expect(await post(`/api/imports/${iid}/extract`, a), 403, "NOT_CREATOR");
  const mapped = await put(sp, owner, mapping);
  expect(mapped, 200);
  assert.deepEqual(mapped.data, { ok: true });
  const afterMap = await importRow(iid);
  assert.equal(afterMap.status, "mapped");
  assert.equal(afterMap.meeting_date, "2026-11-17");
  assert.deepEqual((await messages(iid)).map((m) => m.member_id), [ownerMember, aMember, null]);
  const aliases = check(await admin.from("speaker_aliases").select("alias, member_id").eq("project_id", pid));
  assert.deepEqual(new Map(aliases.map((x) => [x.alias, x.member_id])), new Map([["品妤", ownerMember], ["柏翰", aMember], ["教授", null]]));
  expect(await put(sp, owner, mapping), 200); // mapped 狀態可以重新確認
  pass("speaker mapping validation, member ids, aliases");

  // ---------- 下次上傳套用 alias ----------
  const second = await upload(pid, owner, "教授：大家好\n品妤：好");
  expect(second, 201);
  assert.equal(second.data.meetingDate, null);
  assert.deepEqual(second.data.speakers, [
    { speakerRaw: "教授", suggestedMemberId: null, matchedBy: "alias" },
    { speakerRaw: "品妤", suggestedMemberId: ownerMember, matchedBy: "alias" },
  ]);
  pass("aliases applied on the next upload");

  // ---------- 抽取分工 ----------
  const demo = await upload(pid, owner, readFileSync("eval/transcripts/script-silent-member.txt", "utf8"), "demo.txt");
  expect(demo, 201);
  const did = demo.data.importId;
  expect(await put(`/api/imports/${did}/speakers`, owner, {
    meetingDate: "2026-11-30",
    mappings: demo.data.speakers.map((s) => ({ speakerRaw: s.speakerRaw, memberId: s.suggestedMemberId })),
  }), 200);
  expect(await post(`/api/imports/${did}/extract`, outsider), 403, "NOT_MEMBER");
  const runs = await Promise.all([post(`/api/imports/${did}/extract`, owner), post(`/api/imports/${did}/extract`, owner)]);
  const ok = runs.filter((r) => r.status === 201);
  if (runs.some((r) => r.status === 502)) {
    assert.equal((await importRow(did)).status, "failed");
    console.log("SKIP: extract 成功情境（dev server 沒有以 LLM_USE_CACHE=1 啟動或沒有 API key）；已確認失敗時 status = failed");
  } else {
    assert.equal(ok.length, 1, JSON.stringify(runs.map((r) => [r.status, r.data.error?.code])));
    const other = runs.find((r) => r.status !== 201);
    assert.equal(other.status, 409, JSON.stringify(other));
    assert.ok(["EXTRACT_IN_PROGRESS", "ALREADY_EXTRACTED"].includes(other.data.error.code));
    const { draft, warnings } = ok[0].data;
    assert.equal(draft.source, "txt");
    assert.equal(draft.importId, did);
    assert.equal(draft.status, "draft");
    assert.ok(Array.isArray(warnings));
    const memberIds = new Set([ownerMember, aMember]);
    for (const t of draft.tasks) for (const x of t.assignees) assert.ok(memberIds.has(x.memberId));
    const stored = check(await admin.from("division_drafts").select("version, llm_raw, created_by").eq("id", draft.id).single());
    assert.ok(stored.llm_raw);
    assert.equal((await importRow(did)).status, "done");
    expect(await post(`/api/imports/${did}/extract`, owner), 409, "ALREADY_EXTRACTED");
    expect(await put(`/api/imports/${did}/speakers`, owner, { meetingDate: "2026-11-30", mappings: [] }), 409, "IMPORT_LOCKED");
    pass("extract creates one txt draft, concurrent extract rejected");
  }

  // ---------- 刪除專題（DELETE /api/projects/[pid]，spec-changes #28）----------
  const del = (actor) => request(`/api/projects/${pid}`, actor, undefined, "DELETE");
  expect(await del(null), 401, "UNAUTHENTICATED");
  expect(await del(outsider), 403, "NOT_MEMBER");
  expect(await del(a), 403, "NOT_CREATOR");
  expect(await request(`/api/projects/${crypto.randomUUID()}`, owner, undefined, "DELETE"), 403, "NOT_MEMBER");
  assert.equal(check(await admin.from("projects").select("id").eq("id", pid)).length, 1, "被拒絕時不應刪除");
  const deleted = await del(owner);
  expect(deleted, 200);
  assert.deepEqual(deleted.data, { ok: true });
  for (const table of ["projects", "members", "transcript_imports", "division_drafts", "speaker_aliases"]) {
    const column = table === "projects" ? "id" : "project_id";
    assert.equal(check(await admin.from(table).select(column).eq(column, pid)).length, 0, table);
  }
  assert.equal(check(await admin.from("transcript_messages").select("idx").eq("import_id", iid)).length, 0);
  pass("only the creator can delete a project; everything cascades");
} finally {
  // transcript_messages.member_id 指向 members 但沒有 on delete（C 的 migration），
  // 直接刪專題會失敗，所以先刪這個 suite 建的草稿與 import
  if (!process.argv.includes("--keep")) {
    for (const pid of projectIds) {
      const drafts = await admin.from("division_drafts").delete().eq("project_id", pid);
      const imports = await admin.from("transcript_imports").delete().eq("project_id", pid);
      for (const r of [drafts, imports]) if (r.error) console.warn("Cleanup imports:", r.error.message);
    }
  }
  await cleanup();
}
