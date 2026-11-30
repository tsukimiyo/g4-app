// POST /api/projects/[pid]/imports — 上傳 .txt 並解析
// owner：D（W1）｜規格：docs/implementation-plan.md「Week 1 Core 的 API」
import { routeId } from "@/app/api/drafts/_shared";
import { projectMembers } from "@/app/api/imports/_shared";
import { requireCreator } from "@/lib/api/auth";
import { ApiError, handle, json, type Ctx } from "@/lib/api/http";
import type { ImportResult } from "@/lib/schemas/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { matchSpeakers } from "@/lib/transcript/match-speakers";
import { parseTxt } from "@/lib/transcript/parse-txt";
import { readUpload } from "@/lib/transcript/read-upload";

/**
 * 1. requireCreator(pid)：只有建立專題的人能匯入逐字稿（spec-changes #26）
 * 2. 讀 multipart 的 file（readUpload）：沒有檔案 → 400 FILE_MISSING；不是 .txt → 415 NOT_TXT；
 *    > 2 MB → 413 FILE_TOO_LARGE；不是 UTF-8 → 400 NOT_UTF8
 * 3. parseTxt()；失敗 → 422 TRANSCRIPT_INVALID（details = TranscriptParseError，前端顯示第幾行有問題）
 *    超過 300 句只保留最後面的（dropped 由前端自己 parseTxt 時取得並提示，不放進 ImportResult）
 * 4. insert transcript_imports（status = 'parsed'）＋ transcript_messages（memberId 先全部 null）
 *    第二步失敗就刪掉第一步建的 import，不留下沒有訊息的空殼
 * 5. matchSpeakers()（套用 speaker_aliases）→ 只是「建議」，要等 PUT speakers 才寫進 member_id
 * 6. 回傳 ImportResult（201）；原始檔不保存
 */
export const POST = handle(async (req: Request, ctx: Ctx<"pid">) => {
  const pid = routeId((await ctx.params).pid);
  const { member } = await requireCreator(pid);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ApiError(400, "FILE_MISSING", "請用表單上傳 .txt 檔案");
  }
  const upload = await readUpload(form.get("file"));
  if (!upload.ok) throw new ApiError(upload.status, upload.code, upload.message);

  const parsed = parseTxt(upload.text);
  if (!parsed.ok) {
    throw new ApiError(422, "TRANSCRIPT_INVALID", "逐字稿格式不正確", parsed.error);
  }
  const { transcript } = parsed;

  const db = createAdminClient();
  const created = await db
    .from("transcript_imports")
    .insert({
      project_id: pid,
      title: transcript.title,
      meeting_date: transcript.meetingDate,
      message_count: transcript.messages.length,
      status: "parsed",
      created_by: member.id,
    })
    .select("id")
    .single();
  if (created.error) throw created.error;
  const importId = (created.data as { id: string }).id;

  const inserted = await db.from("transcript_messages").insert(
    transcript.messages.map((m) => ({
      import_id: importId,
      idx: m.idx,
      time: m.time,
      speaker_raw: m.speakerRaw,
      member_id: null,
      text: m.text,
    })),
  );
  if (inserted.error) {
    await db.from("transcript_imports").delete().eq("id", importId);
    throw inserted.error;
  }

  const [members, aliasRows] = await Promise.all([
    projectMembers(db, pid),
    db.from("speaker_aliases").select("alias, member_id").eq("project_id", pid),
  ]);
  if (aliasRows.error) throw aliasRows.error;
  const aliases = new Map(
    ((aliasRows.data ?? []) as { alias: string; member_id: string | null }[]).map((a) => [
      a.alias,
      a.member_id,
    ]),
  );

  const result: ImportResult = {
    importId,
    messageCount: transcript.messages.length,
    meetingDate: transcript.meetingDate,
    speakers: matchSpeakers(
      transcript.speakers,
      members.map((m) => ({ id: m.id, displayName: m.display_name })),
      aliases,
    ),
  };
  return json(result, 201);
});
