// owner: C | Week 2 chat writes and cross-project task list.
import { z } from "zod";
import { id, hm, ymd } from "./common";

export const CreateChannelInput = z
  .object({
    name: z.string().trim().min(1).max(100),
    isPrivate: z.boolean().default(false),
    memberIds: z.array(id).max(10).default([]),
    allowAi: z.boolean().default(false),
  })
  .refine((v) => v.isPrivate || v.memberIds.length === 0, {
    message: "公開聊天室自動包含全組組員",
    path: ["memberIds"],
  });
export const SendMessageInput = z.object({ content: z.string().trim().min(1).max(4000) });
/** PATCH /api/projects/[pid]/channels/[cid]：聊天室成員隨時開關 AI 讀取（D 12/13，組上回饋） */
export const ChannelSettingsInput = z.object({ allowAi: z.boolean() }).strict();
export const MyTask = z.object({
  id,
  projectId: id,
  projectTitle: z.string(),
  course: z.string(),
  milestoneId: id.nullable(),
  milestoneName: z.string().nullable(),
  draftId: id,
  title: z.string(),
  deadline: ymd,
  progress: z.number(),
  reportEveryDays: z.number().int().nullable(),
  reportTime: hm,
  createdAt: z.string(),
  part: z.string().nullable(),
  // D (spec-changes #37), always set by GET /api/tasks/mine: next routine report time;
  // null = no frequency or completed.
  // reportOverdue = the latest period passed and nobody reported it yet.
  nextReportAt: z.string().nullable().optional(),
  reportOverdue: z.boolean().optional(),
  // D (Week 3, spec-changes #44): nextReportAt is the pre-deadline check (task card shows
  // 「截止前檢查」). noteRequired = a report submitted now is the first one for that check, so
  // the note is required (the API answers 400 CHECK_NOTE_REQUIRED without it).
  deadlineCheck: z.boolean().optional(),
  noteRequired: z.boolean().optional(),
  // 12/14：任務的 Milestone 已經結束（台北日期晚於結束日）。完工的任務到這時才鎖住
  milestoneEnded: z.boolean().optional(),
});
export const MyTasksResult = z.object({ tasks: z.array(MyTask) });
export type MyTask = z.infer<typeof MyTask>;
