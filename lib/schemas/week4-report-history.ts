// owner: D | 12/19 組上決議：任務的回報紀錄頁、分工表的「下次回報」
// API：GET /api/tasks/[tid]/history（一個任務的全部回報）、GET /api/projects/[pid]/report-schedule（每個任務的下次回報）
// 時間都已經加回時光機快轉量（測試專題），畫面直接顯示就好；一般專題不受影響。
import { z } from "zod";
import { id, ymd } from "./common";

export const ReportHistoryEntry = z.object({
  id,
  memberId: id,
  memberName: z.string(),
  memberColor: z.string(),
  progress: z.number().int(),
  note: z.string().nullable(),
  /** routine／free = 一般回報；recheck = 被提出疑問後的重新回報 */
  kind: z.enum(["routine", "free", "recheck"]),
  createdAt: z.string(),
  /** 這次回報收到的疑問：只有 AI 改寫過的中立版本，不含原文與提問人 */
  questions: z.array(z.string()),
});
export type ReportHistoryEntry = z.infer<typeof ReportHistoryEntry>;

export const TaskReportHistory = z.object({
  task: z.object({
    id,
    title: z.string(),
    deadline: ymd,
    progress: z.number().int(),
    milestoneId: id.nullable(),
    reportEveryDays: z.number().int().nullable(),
  }),
  assignees: z.array(z.object({ memberId: id, displayName: z.string(), color: z.string() })),
  /** 下次要回報的時間；沒設定頻率或已完工 = null */
  nextReportAt: z.string().nullable(),
  /** 最近一期已過還沒人回報 */
  reportOverdue: z.boolean(),
  /** 新的在前 */
  reports: z.array(ReportHistoryEntry),
});
export type TaskReportHistory = z.infer<typeof TaskReportHistory>;

export const ReportScheduleItem = z.object({
  taskId: id,
  nextReportAt: z.string().nullable(),
  reportOverdue: z.boolean(),
});
export type ReportScheduleItem = z.infer<typeof ReportScheduleItem>;

export const ReportScheduleList = z.object({ tasks: z.array(ReportScheduleItem) });
export type ReportScheduleList = z.infer<typeof ReportScheduleList>;
