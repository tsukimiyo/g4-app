// owner: D | Week 2 transcript import into a milestone (spec-changes #29, #31). Contract for A.
//
// 流程（持有該 Milestone 的編輯鎖時）：
// 1. POST /api/projects/[pid]/imports（multipart）：file ＋ milestoneId ＋ lockToken
//    → ImportResult；autoMapped = true 代表發言者都已確定對應、日期也有，可以直接跳到第 3 步
// 2. PUT /api/imports/[iid]/speakers（同 Week 1；只有上傳的人能改）
// 3. POST /api/imports/[iid]/extract，body = ExtractWeek2Input
//    → Week2DraftWithWarnings：AI 抽出的任務加進目前的 Milestone 草稿（手動與已生效的任務保留；
//      上一份逐字稿抽出、還沒生效的 AI 任務會被取代），前端用回傳的 draft（含新的 updatedAt）取代手上的草稿
//
// 聊天室當來源（spec-changes #35；「現在討論」與「聊天室匯入」）：
// a. 現在討論：POST /api/projects/[pid]/discussions，body = DiscussionInput
//    → DiscussionResult：這個 Milestone 的「{名稱} 討論分工」聊天室（全組、開 AI 讀取；已有就回傳原本那間）
// b. 討論完按「整理成分工」或選「聊天室匯入」：持有編輯鎖時 POST /api/projects/[pid]/imports/chat，
//    body = ChatImportInput → ImportResult（autoMapped 一定是 true，發言者就是組員）
//    只讀這個聊天室「上次整理成分工之後」的訊息；之後直接走上面第 3 步
import { z } from "zod";
import { id } from "./common";

/** multipart 表單中除了 file 以外的欄位；兩個都沒給 = Week 1 舊流程 */
export const ImportWeek2Fields = z.object({ milestoneId: id, lockToken: id });
export type ImportWeek2Fields = z.infer<typeof ImportWeek2Fields>;

export const ExtractWeek2Input = z.object({ lockToken: id }).strict();
export type ExtractWeek2Input = z.infer<typeof ExtractWeek2Input>;

export const DiscussionInput = z.object({ milestoneId: id }).strict();
export type DiscussionInput = z.infer<typeof DiscussionInput>;

export const DiscussionResult = z.object({
  channel: z.object({ id, name: z.string(), milestoneId: id }),
  created: z.boolean(), // false = 這個 Milestone 已經有討論聊天室，回傳原本那間
});
export type DiscussionResult = z.infer<typeof DiscussionResult>;

export const ChatImportInput = z.object({ channelId: id, milestoneId: id, lockToken: id }).strict();
export type ChatImportInput = z.infer<typeof ChatImportInput>;

