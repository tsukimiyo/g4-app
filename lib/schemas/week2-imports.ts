// owner: D | Week 2 transcript import into a milestone (spec-changes #29, #31). Contract for A.
//
// 流程（持有該 Milestone 的編輯鎖時）：
// 1. POST /api/projects/[pid]/imports（multipart）：file ＋ milestoneId ＋ lockToken
//    → ImportResult；autoMapped = true 代表發言者都已確定對應、日期也有，可以直接跳到第 3 步
// 2. PUT /api/imports/[iid]/speakers（同 Week 1；只有上傳的人能改）
// 3. POST /api/imports/[iid]/extract，body = ExtractWeek2Input
//    → Week2DraftWithWarnings：AI 抽出的任務「加在」目前的 Milestone 草稿後面（既有任務保留），
//      前端用回傳的 draft（含新的 updatedAt）取代手上的草稿
import { z } from "zod";
import { id } from "./common";

/** multipart 表單中除了 file 以外的欄位；兩個都沒給 = Week 1 舊流程 */
export const ImportWeek2Fields = z.object({ milestoneId: id, lockToken: id });
export type ImportWeek2Fields = z.infer<typeof ImportWeek2Fields>;

export const ExtractWeek2Input = z.object({ lockToken: id }).strict();
export type ExtractWeek2Input = z.infer<typeof ExtractWeek2Input>;
