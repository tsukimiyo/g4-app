# AI 使用清單（給 A：「AI 整理」標籤）

owner：E｜依據：Week 3 分工文件決策 #9「所有用到 AI 的地方都要標出來」｜2026-12-12

標籤一律用 `components/ui/AiLabel.tsx`（「AI 整理」；測試專題的示意資料顯示「AI 整理（示意）」）。
AI 產生的東西一定先是草稿或建議，要組員確認、投票或送出才生效。

## 用到 AI 的地方

| # | 功能 | 組員在哪裡看到 AI 寫的內容 | AI 函式（`lib/agent/`） | 標籤 | 誰接 |
| --- | --- | --- | --- | --- | --- |
| 1 | 逐字稿／聊天室整理成分工 | 分工匯入結果、分工草稿 | `extract-division.ts` | ✓ 已標（`ImportAiLabel`） | A |
| 2 | 已有分工時修改原本的任務（延期、換人、新增） | 同上（整理成分工） | `revise-division.ts` | ✓ 已標（同上） | A、D |
| 3 | 「有疑問」改寫成中立語氣 | 回報頁、匿名檢查頁的疑問 | `neutral-question.ts` | ✓ 已標（`AiQuestionLabel`） | A、D |
| 4 | 聊天室 agent「幫我更新分工」 | agent 面板 → 分工草稿 | 同 #1、#2 | 待做：面板與草稿都要標 | E（原本 B） |
| 5 | 協調摘要（問題、討論出的做法、還沒決定的事） | 事件頁（`events.ai_summary`） | `coordination-summary.ts` | 待做 | B（畫面）、D（呼叫） |
| 6 | 紅色事件的 3 個方案、@AI 更新方案（會讀到回報、疑問的中立改寫版、求助內容、聊天室） | 事件聊天室的方案卡（轉紅色時的第一則） | `event-proposals.ts` | 待做：每張方案卡都要標 | B（方案卡）、D（呼叫） |
| 7 | 方案通過後轉成的分工草稿 | 分工草稿 | `clean-event-proposals.ts` 的 `applyEventProposal()`（照採用的 AI 方案改） | 待做：草稿標「AI 整理」 | D、A |
| 8 | 期末貢獻整理、「幫我更新貢獻表」 | 貢獻表每人一段的草稿 | `contribution-summary.ts` | 待做 | B（畫面）、D（呼叫） |

#5、#6 在事件頁也要清楚標示：方案由 AI 提出，由全組投票決定，AI 不會自動決定。

## 不是 AI（不要標）

這些是規則算出來的，標成 AI 反而會誤導：

- 「比較有空」的排序（`lib/rules/availability.ts`）
- 需要協調、橘轉紅、寄信給助教、截止前檢查的時間（`lib/rules/`、`lib/events/`）
- 過半與投票結果、誰可以協調
- 分工的橘色警告（`validateDivision`）、匿名檢查抽人
- 貢獻表的紀錄本身（負責、幫忙、接手、協調）；只有 #8 的文字整理是 AI

## demo 快取

`LLM_USE_CACHE=1` 時 #1 與 #6 會讀 `eval/cache-demo/` 存好的 AI 回應（沒有 API key 也能 demo），內容一樣是 AI 產生的，照樣標「AI 整理」。
