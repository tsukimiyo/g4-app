// POST /api/projects/[pid]/imports — 上傳 .txt 並解析
// owner：D（W1、W2）｜規格：docs/implementation-plan.md「Week 1 Core 的 API」、spec-changes #29 #31
import { routeId } from "@/app/api/drafts/_shared";
import {
  applySpeakerMappings,
  assertMilestoneLock,
  projectMembers,
} from "@/app/api/imports/_shared";
import { requireCreator, requireMember } from "@/lib/api/auth";
import { ApiError, handle, json, type Ctx } from "@/lib/api/http";
import type { ImportResult } from "@/lib/schemas/api";
import { ImportWeek2Fields } from "@/lib/schemas/week2-imports";
import { createAdminClient } from "@/lib/supabase/admin";
import { autoMappings } from "@/lib/transcript/auto-mappings";
import { matchSpeakers } from "@/lib/transcript/match-speakers";
import { parseTxt } from "@/lib/transcript/parse-txt";
import { readUpload } from "@/lib/transcript/read-upload";

/**
 * 1. 權限
 *    - W2（表單有 milestoneId ＋ lockToken）：組員都能匯入，但要持有該 Milestone 的編輯鎖（#31）
 *    - W1（兩個欄位都沒有）：只有建立專題的人能匯入（spec-changes #26）
 *    - 只給其中一個、或格式不對 → 400 VALIDATION_FAILED
 * 2. 讀 multipart 的 file（readUpload）：沒有檔案 → 400 FILE_MISSING；不是 .txt → 415 NOT_TXT；
 *    > 2 MB → 413 FILE_TOO_LARGE；不是 UTF-8 → 400 NOT_UTF8
 * 3. parseTxt()；失敗 → 422 TRANSCRIPT_INVALID（details = TranscriptParseError，前端顯示第幾行有問題）
 *    超過 300 句只保留最後面的（dropped 由前端自己 parseTxt 時取得並提示，不放進 ImportResult）
 * 4. insert transcript_imports（status = 'parsed'）＋ transcript_messages（memberId 先全部 null）
 *    第二步失敗就刪掉第一步建的 import，不留下沒有訊息的空殼
 * 5. matchSpeakers()（套用 speaker_aliases）→ 只是「建議」，要等 PUT speakers 才寫進 member_id
 * 6. W2：發言者全部確定（alias／完全相同）且有日期 → 直接寫入對應、autoMapped = true
 * 7. 回傳 ImportResult（201）；原始檔不保存
 */
export const POST = handle(async (req: Request, ctx: Ctx<"pid">) => {
  const pid = routeId((await ctx.params).pid);
  const { user, member } = await requireMember(pid);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ApiError(400, "FILE_MISSING", "請用表單上傳 .txt 檔案");
  }

  const db = createAdminClient();
  const week2 = readWeek2Fields(form);
  if (week2) {
    await assertMilestoneLock(db, {
      projectId: pid,
      milestoneId: week2.milestoneId,
      memberId: member.id,
      lockToken: week2.lockToken,
    });
  } else {
    await requireCreator(pid, user);
  }
  const upload = await readUpload(form.get("file"));
  if (!upload.ok) throw new ApiError(upload.status, upload.code, upload.message);

  const parsed = parseTxt(upload.text);
  if (!parsed.ok) {
    throw new ApiError(422, "TRANSCRIPT_INVALID", "逐字稿格式不正確", parsed.error);
  }
  const { transcript } = parsed;

  const created = await db
    .from("transcript_imports")
    .insert({
      project_id: pid,
      title: transcript.title,
      meeting_date: transcript.meetingDate,
      message_count: transcript.messages.length,
      status: "parsed",
      created_by: member.id,
      milestone_id: week2?.milestoneId ?? null,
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

  const speakers = matchSpeakers(
    transcript.speakers,
    members.map((m) => ({ id: m.id, displayName: m.display_name })),
    aliases,
  );

  let autoMapped = false;
  const certain = week2 ? autoMappings(speakers, transcript.meetingDate) : null;
  if (certain && transcript.meetingDate) {
    await applySpeakerMappings(db, {
      importId,
      projectId: pid,
      meetingDate: transcript.meetingDate,
      mappings: certain,
      editable: ["parsed"],
    });
    autoMapped = true;
  }

  const result: ImportResult = {
    importId,
    messageCount: transcript.messages.length,
    meetingDate: transcript.meetingDate,
    speakers,
    autoMapped,
  };
  return json(result, 201);
});

/** 兩個欄位都沒有 → null（W1 流程）；只有一個或格式不對 → 400 */
function readWeek2Fields(form: FormData): ImportWeek2Fields | null {
  const milestoneId = form.get("milestoneId");
  const lockToken = form.get("lockToken");
  if (milestoneId === null && lockToken === null) return null;
  const parsed = ImportWeek2Fields.safeParse({ milestoneId, lockToken });
  if (!parsed.success) {
    throw new ApiError(
      400,
      "VALIDATION_FAILED",
      "Milestone 或編輯權資料不正確",
      parsed.error.issues,
    );
  }
  return parsed.data;
}
