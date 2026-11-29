// PUT /api/imports/[iid]/speakers — 確認發言者對應與討論日期
// owner：D（W1）｜規格：docs/implementation-plan.md「Week 1 Core 的 API」
import { routeId } from "@/app/api/drafts/_shared";
import { loadImport, projectMembers } from "@/app/api/imports/_shared";
import { ApiError, handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { SpeakerMappingInput } from "@/lib/schemas/api";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkMappings } from "@/lib/transcript/check-mappings";

/** 這些狀態可以（重新）確認對應；extracting / done 之後就不能改了 */
const EDITABLE = new Set(["parsed", "mapped", "failed"]);

/**
 * 1. 查 import → requireMember(import.project_id)；狀態不是 parsed / mapped / failed → 409 IMPORT_LOCKED
 * 2. checkMappings：每位發言者剛好一次、memberId 是本專題組員、日期存在；不符 → 400 VALIDATION_FAILED
 * 3. 更新 transcript_messages.member_id（每位發言者一次 update）；upsert speaker_aliases
 *    （下次匯入直接套用；null = 標為非組員也會記住）
 * 4. 最後才更新 transcript_imports.meeting_date、status = 'mapped'：
 *    中途失敗時狀態不變，重送一次就好（每一步都可以重做）
 * 5. 回傳 { ok: true }
 */
export const PUT = handle(async (req: Request, ctx: Ctx<"iid">) => {
  const iid = routeId((await ctx.params).iid);
  const db = createAdminClient();
  const { row } = await loadImport(db, iid);
  const input = await parseBody(req, SpeakerMappingInput);

  if (!EDITABLE.has(row.status)) {
    throw new ApiError(
      409,
      "IMPORT_LOCKED",
      "這份逐字稿已經在產生或已產生分工草稿，不能再修改對應",
    );
  }

  const [messages, members] = await Promise.all([
    db.from("transcript_messages").select("speaker_raw").eq("import_id", iid).order("idx"),
    projectMembers(db, row.project_id),
  ]);
  if (messages.error) throw messages.error;
  const speakers = [
    ...new Set(((messages.data ?? []) as { speaker_raw: string }[]).map((m) => m.speaker_raw)),
  ];

  const problem = checkMappings(
    input,
    speakers,
    members.map((m) => m.id),
  );
  if (problem) throw new ApiError(400, "VALIDATION_FAILED", problem);

  for (const { speakerRaw, memberId } of input.mappings) {
    const updated = await db
      .from("transcript_messages")
      .update({ member_id: memberId })
      .eq("import_id", iid)
      .eq("speaker_raw", speakerRaw);
    if (updated.error) throw updated.error;
  }

  const aliases = await db.from("speaker_aliases").upsert(
    input.mappings.map((m) => ({
      project_id: row.project_id,
      alias: m.speakerRaw,
      member_id: m.memberId,
    })),
    { onConflict: "project_id,alias" },
  );
  if (aliases.error) throw aliases.error;

  const done = await db
    .from("transcript_imports")
    .update({ meeting_date: input.meetingDate, status: "mapped", error: null })
    .eq("id", iid)
    .in("status", [...EDITABLE]);
  if (done.error) throw done.error;

  return json({ ok: true });
});
