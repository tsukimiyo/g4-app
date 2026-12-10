// POST /api/imports/[iid]/extract — 呼叫 LLM 產生分工草稿
// owner：D（W1、W2）｜規格：docs/implementation-plan.md「Week 1 Core 的 API」、spec-changes #29 #31
import { draftFromRow, draftResponse, projectContext, routeId } from "@/app/api/drafts/_shared";
import { failWeek2Draft, week2Context, week2DraftResponse } from "@/app/api/drafts/_week2";
import {
  assertMilestoneLock,
  loadImport,
  projectMembers,
  type Db,
  type ImportRow,
} from "@/app/api/imports/_shared";
import { extractDivision, type ExtractDivisionResult } from "@/lib/agent/extract-division";
import { reviseDivision, type ReviseDivisionResult } from "@/lib/agent/revise-division";
import { ApiError, handle, json, parseBody, type Ctx } from "@/lib/api/http";
import { clearStaleEvidence, revisionBase } from "@/lib/rules/revision-base";
import type { TranscriptMessage } from "@/lib/schemas/transcript";
import { ExtractWeek2Input } from "@/lib/schemas/week2-imports";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/lib/supabase/types";

/** LLM 可能要跑幾十秒；Vercel 預設的時間上限可能不夠 */
export const maxDuration = 120;

type DraftRow = Database["public"]["Tables"]["division_drafts"]["Row"];

/** 失敗原因存進 transcript_imports.error 的長度上限 */
const ERROR_PREVIEW = 500;

/**
 * 1. 查 import → requireMember
 *    - meeting_date 為 null → 409 MEETING_DATE_MISSING（要先 PUT speakers 補日期）
 *    - status 必須是 mapped（或上次失敗的 failed，可直接重試）；
 *      extracting → 409 EXTRACT_IN_PROGRESS；done → 409 ALREADY_EXTRACTED；parsed → 409 SPEAKERS_NOT_MAPPED
 * 2. 用「條件式 update」把 status 改成 extracting：同時按兩次只有一次會成功（另一次 409）
 * 3. extractDivision()（lib/agent，E 負責）
 *    失敗 → status = 'failed'、error = 原因；回 502 LLM_FAILED（前端提示改走手動分配）
 * 4. insert division_drafts（source = 'txt'、version = 該專題最大版本 + 1、status = 'draft'、llm_raw）
 *    版本號撞到（同時有人建草稿）→ 重試，最多 3 次
 * 5. status = 'done'；回傳 DraftWithWarnings（validateDivision 的警告，201）
 *
 * W2（import 有 milestone_id，spec-changes #29 #31）：
 * - body = ExtractWeek2Input（lockToken）；呼叫 LLM 前先確認持有編輯鎖，免得白花 API 費用
 * - AI 的截止日上限用 Milestone 的結束日
 * - 第 4 步改成 merge_week2_extract：把任務加進這個 Milestone 目前的草稿
 *   （沒有開著的草稿就先複製生效中的任務），同一個 transaction 再檢查一次編輯鎖
 *   - 草稿裡上一份逐字稿的 AI 任務（還沒生效的）會被這次的結果「取代」，不會重複累加；
 *     手動新增的任務與已生效的任務保留（一份草稿只對應一份逐字稿的依據）
 * - 回傳 Week2DraftWithWarnings（201）
 * - 重送（前端沒收到回應）：status = done 且已併入開著的草稿 → 直接回傳那份草稿（200），不再呼叫 LLM
 *
 * W3（整理成分工修正，spec-changes #44）：Milestone 已經有分工（草稿裡有手動或已生效的任務，
 * 見 lib/rules/revision-base.ts）→ 改用 E 的 reviseDivision() 修改現有任務，整份寫回
 * （revise_week2_extract，草稿在 LLM 執行期間被改過 → 409 DRAFT_CHANGED），不再重複新增。
 * 沒有分工時照舊 extractDivision() ＋ merge_week2_extract。
 *
 * 已知限制：函式在 LLM 執行中被平台強制中止（超過 maxDuration）時，status 會停在 extracting，
 * 這份 import 就不能再 extract，要重新上傳。
 */
export const POST = handle(async (req: Request, ctx: Ctx<"iid">) => {
  const iid = routeId((await ctx.params).iid);
  const db = createAdminClient();
  const { row, member } = await loadImport(db, iid);

  let lockToken: string | null = null;
  if (row.milestone_id !== null) {
    lockToken = (await parseBody(req, ExtractWeek2Input)).lockToken;
  }

  if (row.meeting_date === null) {
    throw new ApiError(409, "MEETING_DATE_MISSING", "請先在發言者對應頁補上討論日期");
  }

  if (row.milestone_id !== null && lockToken !== null) {
    await assertMilestoneLock(db, {
      projectId: row.project_id,
      milestoneId: row.milestone_id,
      memberId: member.id,
      lockToken,
    });
    // 前端沒收到上一次的回應（逾時、斷線）而重送：已經併進開著的草稿 → 直接回傳那份草稿（200）
    if (row.status === "done") {
      const merged = await mergedDraft(db, row.id, row.milestone_id);
      if (merged) {
        const context = await week2Context(db, row.project_id, row.milestone_id);
        return json(week2DraftResponse(merged, context));
      }
    }
  }
  assertExtractable(row.status);

  const claimed = await db
    .from("transcript_imports")
    .update({ status: "extracting", error: null })
    .eq("id", iid)
    .in("status", ["mapped", "failed"])
    .select("id");
  if (claimed.error) throw claimed.error;
  if ((claimed.data ?? []).length === 0) {
    throw new ApiError(409, "EXTRACT_IN_PROGRESS", "這份逐字稿正在產生分工草稿，請稍候");
  }

  const setStatus = async (status: "failed" | "done", error: string | null = null) => {
    const r = await db.from("transcript_imports").update({ status, error }).eq("id", iid);
    if (r.error) console.error("更新 transcript_imports.status 失敗", r.error);
  };

  try {
    if (row.milestone_id !== null && lockToken !== null) {
      const response = await extractIntoMilestone(db, {
        row,
        milestoneId: row.milestone_id,
        meetingDate: row.meeting_date,
        memberId: member.id,
        lockToken,
        onLlmFailure: (err) => setStatus("failed", errorText(err)),
      });
      await setStatus("done");
      return json(response, 201);
    }

    const [messages, members, context] = await Promise.all([
      loadMessages(db, iid),
      projectMembers(db, row.project_id),
      projectContext(db, row.project_id),
    ]);

    let result: ExtractDivisionResult;
    try {
      result = await extractDivision({
        messages,
        members: members.map((m) => ({ id: m.id, name: m.display_name })),
        finalDeadline: context.project.final_deadline,
        meetingDate: row.meeting_date,
      });
    } catch (err) {
      console.error("extractDivision 失敗", err);
      await setStatus("failed", errorText(err));
      throw new ApiError(502, "LLM_FAILED", "AI 產生分工草稿失敗，請稍後再試或改用手動分配");
    }

    const draft = await insertDraft(db, {
      projectId: row.project_id,
      importId: iid,
      memberId: member.id,
      result,
    });
    await setStatus("done");
    return json(draftResponse(draft, context), 201);
  } catch (err) {
    // LLM 以外的失敗（讀資料、寫草稿）也不要讓狀態卡在 extracting
    if (!(err instanceof ApiError && err.code === "LLM_FAILED")) {
      await setStatus("failed", errorText(err));
    }
    throw err;
  }
});

/** W2：抽取後併入 Milestone 草稿（見檔頭說明） */
async function extractIntoMilestone(
  db: Db,
  {
    row,
    milestoneId,
    meetingDate,
    memberId,
    lockToken,
    onLlmFailure,
  }: {
    row: ImportRow;
    milestoneId: string;
    meetingDate: string;
    memberId: string;
    lockToken: string;
    onLlmFailure: (err: unknown) => Promise<void>;
  },
) {
  const [messages, members, context] = await Promise.all([
    loadMessages(db, row.id),
    projectMembers(db, row.project_id),
    week2Context(db, row.project_id, milestoneId),
  ]);

  const milestone = {
    name: context.milestone.name,
    startDate: context.milestone.start_date,
    endDate: context.milestone.end_date,
  };
  const llmMembers = members.map((m) => ({ id: m.id, name: m.display_name }));
  const llmFailed = async (err: unknown): Promise<never> => {
    console.error("整理成分工的 AI 呼叫失敗", err);
    await onLlmFailure(err);
    throw new ApiError(502, "LLM_FAILED", "AI 產生分工草稿失敗，請稍後再試或改用手動輸入");
  };

  // 目前的草稿（沒有就複製生效中的任務）；同時確認編輯鎖
  const opened = await db.rpc("open_week2_draft", {
    p_project_id: row.project_id,
    p_milestone_id: milestoneId,
    p_member_id: memberId,
    p_lock_token: lockToken,
  });
  if (opened.error) failWeek2Draft(opened.error);
  const draftRow = opened.data as DraftRow;
  const current = draftFromRow(draftRow);
  const base = revisionBase({
    tasks: current.tasks,
    openQuestions: current.openQuestions,
    importId: draftRow.import_id,
  });

  if (base.tasks.length > 0) {
    let revised: ReviseDivisionResult;
    try {
      revised = await reviseDivision({
        current: base,
        messages,
        members: llmMembers,
        finalDeadline: context.milestone.end_date,
        meetingDate,
        milestone,
      });
    } catch (err) {
      return llmFailed(err);
    }
    const { data, error } = await db.rpc("revise_week2_extract", {
      p_draft_id: draftRow.id,
      p_import_id: row.id,
      p_member_id: memberId,
      p_lock_token: lockToken,
      p_expected_updated_at: draftRow.updated_at,
      p_tasks: clearStaleEvidence(revised.tasks, [
        ...revised.changedKeys,
        ...revised.addedKeys,
      ]) as unknown as Json,
      p_open_questions: revised.openQuestions,
    });
    if (error) {
      if (error.message === "IMPORT_NOT_FOUND") {
        throw new ApiError(404, "IMPORT_NOT_FOUND", "找不到這份逐字稿");
      }
      failWeek2Draft(error);
    }
    return week2DraftResponse(data as DraftRow, context);
  }

  let result: ExtractDivisionResult;
  try {
    result = await extractDivision({
      messages,
      members: llmMembers,
      finalDeadline: context.milestone.end_date,
      milestone,
      meetingDate,
    });
  } catch (err) {
    return llmFailed(err);
  }

  const { data, error } = await db.rpc("merge_week2_extract", {
    p_import_id: row.id,
    p_member_id: memberId,
    p_lock_token: lockToken,
    p_tasks: result.tasks as unknown as Json,
    p_open_questions: result.openQuestions,
  });
  if (error) {
    if (error.message === "IMPORT_NOT_FOUND") {
      throw new ApiError(404, "IMPORT_NOT_FOUND", "找不到這份逐字稿");
    }
    failWeek2Draft(error);
  }
  return week2DraftResponse(data as DraftRow, context);
}

/** 這份逐字稿已經併入、仍在編輯中的 Milestone 草稿；沒有 = null */
async function mergedDraft(db: Db, importId: string, milestoneId: string) {
  const { data, error } = await db
    .from("division_drafts")
    .select("*")
    .eq("milestone_id", milestoneId)
    .eq("import_id", importId)
    .eq("status", "draft")
    .maybeSingle();
  if (error) throw error;
  return data;
}

function assertExtractable(status: string) {
  switch (status) {
    case "mapped":
    case "failed":
      return;
    case "parsed":
      throw new ApiError(409, "SPEAKERS_NOT_MAPPED", "請先確認發言者對應");
    case "extracting":
      throw new ApiError(409, "EXTRACT_IN_PROGRESS", "這份逐字稿正在產生分工草稿，請稍候");
    default:
      throw new ApiError(409, "ALREADY_EXTRACTED", "這份逐字稿已經產生過分工草稿");
  }
}

async function loadMessages(db: Db, iid: string): Promise<TranscriptMessage[]> {
  const { data, error } = await db
    .from("transcript_messages")
    .select("idx, time, speaker_raw, member_id, text, date")
    .eq("import_id", iid)
    .order("idx");
  if (error) throw error;
  return (
    (data ?? []) as {
      idx: number;
      time: string | null;
      speaker_raw: string;
      member_id: string | null;
      text: string;
      date: string | null;
    }[]
  ).map((m) => ({
    idx: m.idx,
    time: m.time,
    speakerRaw: m.speaker_raw,
    memberId: m.member_id,
    text: m.text,
    // 只有聊天室匯入有；逐字稿上傳沒有這個欄位，送給 AI 的內容與以前完全相同
    ...(m.date ? { date: m.date } : {}),
  }));
}

async function insertDraft(
  db: Db,
  {
    projectId,
    importId,
    memberId,
    result,
  }: { projectId: string; importId: string; memberId: string; result: ExtractDivisionResult },
): Promise<DraftRow> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const latest = await db
      .from("division_drafts")
      .select("version")
      .eq("project_id", projectId)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (latest.error) throw latest.error;
    const version = ((latest.data as { version: number } | null)?.version ?? 0) + 1;

    const { data, error } = await db
      .from("division_drafts")
      .insert({
        project_id: projectId,
        version,
        source: "txt",
        import_id: importId,
        status: "draft",
        tasks: result.tasks as unknown as Json[],
        open_questions: result.openQuestions,
        llm_raw: result.llmRaw as Json,
        created_by: memberId,
      })
      .select("*")
      .single();
    if (error?.code === "23505") continue; // unique (project_id, version) 撞到 → 重新取版本號
    if (error) throw error;
    return data as DraftRow;
  }
  throw new ApiError(409, "DRAFT_CHANGED", "草稿版本同時變更，請再試一次");
}

function errorText(err: unknown): string {
  const text = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  return text.slice(0, ERROR_PREVIEW);
}
