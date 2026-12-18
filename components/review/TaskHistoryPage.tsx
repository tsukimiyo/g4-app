"use client";

// 任務的回報紀錄（12/19 組上決議）：分工表的「查看回報紀錄」、需要協調卡的「查看任務」都連到這裡。owner：D
// 上面是任務資訊（狀態、截止、下次回報），下面是全部回報，越上面越新；疑問只顯示 AI 改寫的中立版本。
// 最新一筆別人的回報可以匿名提出疑問（跟原本的「查看回報」一樣）。
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useProjectReadRefresh } from "@/components/milestone/use-project-read-refresh";
import {
  Avatar,
  Banner,
  Button,
  buttonClass,
  Card,
  ProgressBar,
  ProgressChip,
  Tag,
  Textarea,
} from "@/components/ui";
import { getJson } from "@/lib/api-client";
import { shortDate, timeLabel } from "@/lib/format-time";
import { TaskReportHistory } from "@/lib/schemas/week4-report-history";
import { AiQuestionLabel } from "./AiQuestionLabel";
import { askQuestion, loadReviewContext } from "./review-data";

type Loaded = { history: TaskReportHistory; meId: string };

export function TaskHistoryPage({ pid, tid }: { pid: string; tid: string }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState("");
  const [saving, setSaving] = useState(false);
  const [sent, setSent] = useState(false);
  const [version, setVersion] = useState(0);
  const busy = useRef(false);

  const refresh = useCallback(() => {
    if (!busy.current) setVersion((v) => v + 1);
  }, []);
  useProjectReadRefresh(pid, "review", refresh, !asking);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      getJson(`/api/tasks/${encodeURIComponent(tid)}/history`).then((v) =>
        TaskReportHistory.parse(v),
      ),
      loadReviewContext(pid),
    ])
      .then(([history, context]) => {
        if (cancelled) return;
        setLoaded({ history, meId: context.me.id });
        setError("");
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "讀取失敗");
      });
    return () => {
      cancelled = true;
    };
  }, [pid, tid, version]);

  const history = loaded?.history;
  const back = history?.task.milestoneId
    ? `/p/${encodeURIComponent(pid)}/milestones/${encodeURIComponent(history.task.milestoneId)}`
    : `/p/${encodeURIComponent(pid)}/milestones`;
  const latest = history?.reports[0];
  const canAsk = latest && loaded && latest.memberId !== loaded.meId;

  async function submit() {
    if (busy.current || !latest) return;
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      await askQuestion(latest.id, question);
      setSent(true);
      setAsking(false);
      setQuestion("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "送出失敗");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto min-h-dvh max-w-[480px] bg-surface text-ink">
      <header className="flex items-center gap-3 border-b border-line px-5 py-4">
        <Link href={back} aria-label="返回" className="text-2xl">
          ‹
        </Link>
        <h1 className="flex-1 text-2xl font-bold">回報紀錄</h1>
      </header>
      <div className="space-y-4 p-5">
        {error && (
          <Banner tone="danger" title="無法完成">
            {error}
          </Banner>
        )}
        {!history ? (
          !error && <p className="text-sm text-ink-muted">讀取中…</p>
        ) : (
          <>
            <section aria-label="任務資訊" className="space-y-3">
              <h2 className="text-xl font-bold break-words">{history.task.title}</h2>
              <div className="flex items-center gap-3">
                <ProgressChip value={history.reports.length ? history.task.progress : null} />
                <ProgressBar value={history.task.progress} className="flex-1" />
              </div>
              <dl className="space-y-1 text-sm">
                <div className="flex gap-2">
                  <dt className="w-16 flex-none text-ink-muted">負責人</dt>
                  <dd className="flex flex-wrap gap-x-3 gap-y-1">
                    {history.assignees.length === 0 && "未指派"}
                    {history.assignees.map((a) => (
                      <span key={a.memberId} className="flex items-center gap-1">
                        <Avatar
                          member={{ displayName: a.displayName, color: a.color }}
                          size="xs"
                        />
                        {a.displayName}
                      </span>
                    ))}
                  </dd>
                </div>
                <div className="flex gap-2">
                  <dt className="w-16 flex-none text-ink-muted">截止</dt>
                  <dd>{shortDate(history.task.deadline)}</dd>
                </div>
                <div className="flex gap-2">
                  <dt className="w-16 flex-none text-ink-muted">下次回報</dt>
                  <dd className={history.reportOverdue ? "font-bold text-danger" : undefined}>
                    {nextReportText(history)}
                  </dd>
                </div>
              </dl>
            </section>

            <section aria-label="回報紀錄" className="space-y-3">
              <h2 className="text-base font-bold">全部回報（{history.reports.length}）</h2>
              {history.reports.length === 0 && (
                <p className="text-sm text-ink-muted">還沒有回報。</p>
              )}
              {history.reports.map((r, i) => (
                <Card key={r.id} className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Avatar member={{ displayName: r.memberName, color: r.memberColor }} />
                    <b className="min-w-0 flex-1 break-words">{r.memberName}</b>
                    {r.kind === "recheck" && <Tag tone="warn">重新回報</Tag>}
                    <ProgressChip value={r.progress} />
                  </div>
                  <p className="text-sm break-words whitespace-pre-wrap">
                    {r.note || "未填寫近況"}
                  </p>
                  <p className="text-xs text-ink-muted">{timeLabel(r.createdAt)}</p>
                  {r.questions.map((q, j) => (
                    <div key={j} className="space-y-1 border-t border-line pt-2">
                      <AiQuestionLabel />
                      <p className="text-sm break-words">疑問：{q}</p>
                    </div>
                  ))}
                  {i === 0 && canAsk && !asking && !sent && (
                    <Button block variant="ghost" onClick={() => setAsking(true)}>
                      對這次回報提出疑問
                    </Button>
                  )}
                  {i === 0 && sent && (
                    <p className="text-sm text-ok">已送出疑問，會匿名轉達給負責人。</p>
                  )}
                  {i === 0 && asking && (
                    <div className="space-y-2 border-t border-line pt-2">
                      <label htmlFor="history-question" className="text-sm">
                        你的疑問
                      </label>
                      <Textarea
                        id="history-question"
                        rows={3}
                        maxLength={200}
                        value={question}
                        disabled={saving}
                        onChange={(e) => setQuestion(e.target.value)}
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          variant="ghost"
                          disabled={saving}
                          onClick={() => {
                            setAsking(false);
                            setQuestion("");
                          }}
                        >
                          取消
                        </Button>
                        <Button
                          loading={saving}
                          disabled={!question.trim()}
                          onClick={() => void submit()}
                        >
                          送出疑問
                        </Button>
                      </div>
                      <AiQuestionLabel />
                      <p className="text-xs text-ink-muted">提問者身分不會公開。</p>
                    </div>
                  )}
                </Card>
              ))}
            </section>
            <Link href={back} className={buttonClass({ block: true, variant: "ghost" })}>
              返回 Milestone
            </Link>
          </>
        )}
      </div>
    </main>
  );
}

function nextReportText(h: TaskReportHistory): string {
  if (h.task.progress >= 100) return "已完工";
  if (h.task.reportEveryDays === null) return "還沒設定回報頻率";
  if (!h.nextReportAt) return "—";
  const day = shortDate(
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(new Date(h.nextReportAt)),
  );
  return h.reportOverdue ? `${day}（已逾期）` : `${day} 23:59 前`;
}
