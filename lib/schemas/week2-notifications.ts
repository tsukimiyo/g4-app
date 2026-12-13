// owner: D | Week 2 in-app notifications (spec-changes #34). Shared contract for A/B.
import { z } from "zod";
import { id } from "./common";

/**
 * - division_activated：有人送出分工、新版分工生效（全組，送出的人除外）
 * - review_assigned：你被分配到一筆要檢查的回報（只有檢查人）
 * - review_question：你的回報被提出疑問，請在期限內重新回報（只有回報人）
 * - recheck_disputed：重新回報後第二位檢查人仍有疑問（全組）
 * - recheck_missed：被提出疑問後超過期限沒有重新回報（全組）
 * - report_due：今天是回報日（當天 09:00，23:59 前回報；只有負責人）
 * - report_overdue：回報日隔天 09:00 還沒有回報（只有負責人，私下提醒；12/13 從超過 2 小時改）
 * - report_missed：私下提醒後 24 小時仍沒有補回報 → 需要協調（全組）
 * - deadline_missed：任務截止日已過還沒完工 → 需要協調（全組）
 * - frequency_needed：分工生效後，你的新任務已套用建議回報頻率，24 小時內可以修改（只有負責人；12/13 改）
 * - milestone_updated：有人修改了 Milestone 的名稱或日期（全組，修改的人除外）
 * - milestone_deleted：有人刪除了還沒有任務的 Milestone（全組，刪除的人除外）
 */
export const NotificationKind = z.enum([
  "division_activated",
  "frequency_needed",
  "milestone_updated",
  "milestone_deleted",
  "review_assigned",
  "review_question",
  "recheck_disputed",
  "recheck_missed",
  "report_due",
  "report_overdue",
  "report_missed",
  "deadline_missed",
  // Week 3（D，lib/events/machine.ts）：橘色 24 小時沒結束轉紅色；紅色 24 小時沒解決已通知助教
  "event_red",
  "event_emailed",
  // 期末貢獻表確認（D 12/13，lib/contrib/review.ts）：開始確認、全組確認完成
  "contrib_review",
]);
export type NotificationKind = z.infer<typeof NotificationKind>;

export const Notification = z.object({
  id,
  projectId: id,
  kind: NotificationKind,
  title: z.string(),
  body: z.string().nullable(),
  link: z.string().nullable(), // app 內路徑，例如 /p/<pid>/milestones/<mid>
  createdAt: z.string(),
  readAt: z.string().nullable(),
});
export type Notification = z.infer<typeof Notification>;

// GET /api/notifications?projectId=&limit=
export const NotificationList = z.object({
  notifications: z.array(Notification),
  unreadCount: z.number().int().nonnegative(),
});
export type NotificationList = z.infer<typeof NotificationList>;

// POST /api/notifications/read：ids 標記指定的幾則；all = true 標記全部（可限定 projectId）
export const MarkNotificationsReadInput = z.union([
  z.object({ ids: z.array(id).min(1).max(200) }).strict(),
  z.object({ all: z.literal(true), projectId: id.optional() }).strict(),
]);
export type MarkNotificationsReadInput = z.infer<typeof MarkNotificationsReadInput>;
export const MarkNotificationsReadResult = z.object({ updated: z.number().int().nonnegative() });
export type MarkNotificationsReadResult = z.infer<typeof MarkNotificationsReadResult>;
