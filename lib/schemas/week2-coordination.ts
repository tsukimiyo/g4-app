// owner: D | 「需要協調」事件（12/8 組上決議：先在個人頁最上方顯示，倒數與顏色；按鈕 Week 3 才開放）
// 規格：implementation-plan「第二位仍有疑問 → 需要協調」、情境三「橘色＋24 小時倒數（Week 3 從 12 小時改，spec-changes #44） → Agent 介入（紅色）」
import { z } from "zod";
import { id } from "./common";

/**
 * - disputed：重新回報後，第二位檢查人仍有疑問
 * - missed：被提出疑問後，超過期限沒有重新回報
 * - report_missed：回報日隔天 23:59 還是沒有補回報（截止 + 24 小時；12/13 從 26 小時改）
 * - deadline_passed：任務截止日已過（截止日隔天 00:00 起），還沒完工
 * - check_missed：截止前檢查超過 12 小時還沒有回報（Week 3，spec-changes #44）
 * - help_unanswered：求助 24 小時沒人自願幫忙，或全部婉拒（Week 3，C 的求助 RPC 開的事件）
 */
export const CoordinationReason = z.enum([
  "disputed",
  "missed",
  "report_missed",
  "deadline_passed",
  "check_missed",
  "help_unanswered",
]);
export type CoordinationReason = z.infer<typeof CoordinationReason>;

/** 事件開始後多久沒人協調就轉紅色（Agent 介入） */
export const COORDINATION_WINDOW_HOURS = 24;

export const CoordinationEvent = z.object({
  /** 事件識別：`${reason}:${checkinId}` */
  key: z.string(),
  reason: CoordinationReason,
  taskId: id,
  taskTitle: z.string(),
  milestoneId: id,
  milestoneName: z.string(),
  /** 任務負責人（任務本來就公開；檢查人身分永遠不回傳） */
  assignees: z.array(z.object({ memberId: id, displayName: z.string() })),
  startedAt: z.string(),
  /** 倒數的截止：橘色 = 開始 + 24 小時（之後轉紅色）；紅色 = 轉紅 + 24 小時（之後寄信給助教） */
  deadlineAt: z.string(),
  // Week 3：資料來自 events 表（D 的排程寫入）。eventId 連到 B 的事件頁 /p/[pid]/events/[eventId]
  eventId: id.optional(),
  severity: z.enum(["orange", "red"]).optional(),
  /** 出面協調的組員；還沒有 = null */
  coordinatorId: id.nullable().optional(),
  /** 事件聊天室（有人協調或轉紅色時才開）；還沒有 = null */
  channelId: id.nullable().optional(),
  taEmailStatus: z.enum(["waiting", "sending", "retry", "not_configured", "manual_review"]).optional(),
});
export type CoordinationEvent = z.infer<typeof CoordinationEvent>;

// GET /api/projects/[pid]/coordination（全組都看得到，包含負責人自己）
export const CoordinationList = z.object({ events: z.array(CoordinationEvent) });
export type CoordinationList = z.infer<typeof CoordinationList>;
