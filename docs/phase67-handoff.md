# Week 3 C — Phase 6 & 7 串接契約

基準：使用原始 Week 3 ZIP + Phase 1–5；未讀取之後的遠端 commits。先 `git pull --rebase origin main`，確認沒有重複的 migration、API 或貢獻寫入，再套用。共用 schema 與增量 migration 是本任務必需的變更。不要覆蓋已存在 migration。

## B、E：貢獻表

`GET /api/projects/[pid]/contributions`：登入且為該專題組員。

```ts
{ members: [{ memberId, displayName, reportCount, reviewCount,
  contributions: [{ id, memberId, kind, content, taskId, eventId, createdAt }] }] }
```

`lib/schemas/week3-contributions.ts` 是共用 Zod 契約。taskId/eventId 供來源連結使用。回報次數含重新回報，檢查次數只計已提交結果的檢查（不提供對應匿名檢查 ID、對象或結果）；低樣本時仍可能由次數推測身份，若組內要求更嚴匿名，應改成僅本人或整組計數。期末 AI 草稿與聊天室更新由 B、E 負責，不能把草稿當作已確認成果。

接受求助記 `help`（接受，不代表完工）；100% 回報記 `owner`（依當時共同負責人，不能推論個人實際完成比例）；紅色採用草稿真的生效才記 `takeover`，依 D 的 `takeovers()` 規則比較原任務舊負責人，新增任務視為拆分候選；協調 `coordination` 由 Phase 4–5 既有 RPC 寫入。去重靠 source_key。不要在 D 重複 insert 這四種紀錄。未對歷史完工資料補記，因為無法證明當時負責人。測試的 `no unearned contribution` 斷言須改成只記 help，見 patch。

## D：助教通知

在 D 的 event-machine 發現紅色超過 24h（`nextEventStep` 回傳 `email_ta`）時：

```ts
import { notifyWeek3Ta } from "@/lib/notifications/ta-email";
const outcome = await notifyWeek3Ta(db, event.id);
```

`sent` / `simulated` / `already_sent`：完成；`failed` / `busy` / `retry_later` / `lease_lost`：後續 tick 再處理；`not_configured` / `manual_review`：需維運確認（不要當成已寄）；`not_due` / `missing`：略過。D 不要自己更新 emailed_at。服務由 trusted cron 呼叫，沒有公開寄信 API。若一次 tick 有多個事件，需限制批次/併發以符合 Vercel maxDuration。

- `projects.is_test=true` 一律模擬，不呼叫外部寄信 API；`emailed_at` 代表 demo 模擬完成。B 應明確標示測試專題的模擬通知。
- 正式寄送需要 `RESEND_API_KEY`、`TA_EMAIL_FROM`（驗證過的寄件地址）、`NEXT_PUBLIC_SITE_URL`（HTTPS 正式站），及既有 `projects.ta_emails`。不修改 .env.local 或 Vercel，不使用真實收件人跑整合測試。
- Outbox 僅 service_role 可讀寫；lease 2 分鐘；失敗 5 分鐘後可重試。固定 payload 及 `Idempotency-Key: g4-ta-event/<id>`。Resend 只保證 24h 的 idempotency，因此 23h 後停止自動嘗試並標記 manual_review；不可盲目重寄。服務收到 provider ID 代表接受寄送，不保證到達信箱。
- 時光機只快轉業務事件時間，不快轉 outbox 的真實 lease、retry、first_attempt_at（避免破壞 provider idempotency）。請讓 D 處理 contributions.created_at 的 demo 顯示策略。
- 信件連結使用既有 `/p/[pid]/events/[eid]`；目前無助教讀取授權頁，非組員依然不能打開。不能放寬 RLS；需另行決定 TA 的登入授權或只做 prototype 展示。
- 請先與組員確認 Resend 是可接受的 provider。正式部署之前由 C/D 完成真實環境設定及受控的測試信驗證；不得以本地 SQL 測試推論已能真的寄信。
