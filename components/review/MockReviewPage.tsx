"use client";
// owner: A | Review demo only; server-backed review actions intentionally unavailable.
import Link from "next/link";
import { useProjectReadRefresh } from "@/components/milestone/use-project-read-refresh";
import { useEffect, useState } from "react";
import {
  Avatar,
  Banner,
  Button,
  buttonClass,
  Card,
  ProgressBar,
  ProgressChip,
  Textarea,
} from "@/components/ui";
import { demoMembers } from "@/components/dashboard/dashboard-data";
import { AiQuestionLabel } from "./AiQuestionLabel";
import {
  isMilestoneDemo,
  loadMilestones,
  type MilestoneData,
} from "@/components/milestone/milestone-data";
import { personalHref, reportHref } from "@/components/report/report-model";
import {
  askMockQuestion,
  finishReview,
  readMockQuestions,
  readReviews,
  reviewHref,
  type Review,
} from "./mock-review";
export function MockReviewPage({
  pid,
  member,
  mode,
  item,
}: {
  pid: string;
  member: string;
  mode: string;
  item: string;
}) {
  const [rows, setRows] = useState<Review[]>([]);
  const [data, setData] = useState<MilestoneData | null>(null);
  const [error, setError] = useState("");
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const [viewer, setViewer] = useState(member);
  const demo = isMilestoneDemo(pid);
  const [version, setVersion] = useState(0);
  useProjectReadRefresh(pid, "review", () => setVersion((v) => v + 1), demo && !asking && !done);
  useEffect(() => {
    if (!demo || asking || done) return;
    let cancelled = false;
    void loadMilestones(pid)
      .then((d) => {
        if (!cancelled) {
          setData(d);
          setRows(readReviews(pid));
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "讀取失敗");
      });
    return () => {
      cancelled = true;
    };
  }, [pid, demo, version, asking, done]);
  const me = demoMembers.find((m) => m.id === viewer);
  const viewedTask = mode === "view" ? data?.tasks.find((t) => t.id === item) : undefined;
  const back =
    mode === "view"
      ? `/p/${encodeURIComponent(pid)}/milestones${viewedTask ? `/${encodeURIComponent(viewedTask.milestoneId)}` : ""}`
      : personalHref(pid, viewer);
  const manual =
    demo && data && mode === "notice"
      ? readMockQuestions(pid).find((q) => q.id === item && q.memberId === viewer)
      : undefined;
  const row = rows.find(
    (r) =>
      r.id === item &&
      (mode === "notice"
        ? r.memberId === viewer && r.status === "questioned"
        : r.reviewerId === viewer && r.status === "pending"),
  );
  const latest = mode === "view" ? [...rows].reverse().find((r) => r.taskId === item) : undefined;
  const shown = mode === "view" ? latest : row;
  const title = (id: string) => data?.tasks.find((t) => t.id === id)?.title ?? "任務";
  const author = demoMembers.find((m) => m.id === shown?.memberId);
  function submit(text: string) {
    if (done) return;
    if (mode === "view" && latest) {
      try {
        askMockQuestion(pid, latest.id, viewer, text);
        setDone(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : "送出失敗");
      }
      return;
    }
    if (!row) return;
    try {
      finishReview(pid, row.id, viewer, text);
      setRows(readReviews(pid));
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "送出失敗");
    }
  }
  return (
    <main className="mx-auto min-h-dvh max-w-[480px] bg-surface text-ink">
      <header className="flex items-center gap-3 border-b border-line px-5 py-4">
        <Link
          href={back}
          aria-label={mode === "view" ? "返回 Milestone" : "返回個人頁"}
          className="text-2xl"
        >
          ‹
        </Link>
        <div className="flex-1">
          <h1 className="text-2xl font-bold">
            {mode === "notice"
              ? manual
                ? "收到疑問"
                : "重新回報"
              : mode === "view"
                ? "查看回報"
                : asking
                  ? "提出疑問"
                  : "回報檢查"}
          </h1>
          <p className="text-xs text-ink-muted">{demo ? "Mock 模式" : "尚未開放"}</p>
        </div>
        {me && <Avatar member={me} size="lg" labelled />}
      </header>
      <div className="space-y-3 p-5">
        {error && (
          <Banner tone="danger" title="無法完成">
            {error}
          </Banner>
        )}
        {!demo ? (
          <p>正式回報檢查功能待 API 串接。</p>
        ) : !data ? (
          <p>讀取中…</p>
        ) : done ? (
          <>
            <p>{mode === "view" ? "已送出疑問。" : "已完成檢查。"}</p>
            <Link className={buttonClass({ block: true })} href={back}>
              {mode === "view" ? "返回 Milestone" : "返回個人頁"}
            </Link>
          </>
        ) : mode === "inbox" ? (
          <>
            {rows
              .filter((r) => r.reviewerId === viewer && r.status === "pending")
              .map((r) => (
                <Link key={r.id} href={reviewHref(pid, viewer, "check", r.id)} className="block">
                  <Card>
                    {title(r.taskId)}
                    <p className="text-xs text-ink-muted">
                      {r.round === 2 ? "重新回報" : "匿名檢查"}
                    </p>
                  </Card>
                </Link>
              ))}
            {!rows.some((r) => r.reviewerId === viewer && r.status === "pending") && (
              <p className="text-sm text-ink-muted">目前沒有待檢查回報。</p>
            )}
          </>
        ) : manual ? (
          <>
            <div className="flex items-start gap-2">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand font-bold text-brand-ink">
                A
              </span>
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-sm font-bold">Agent・僅你可見（Mock）</p>
                <Card className="space-y-3">
                  <p>有組員對你的回報提出疑問：</p>
                  <AiQuestionLabel mock />
                  <p className="break-words rounded-lg bg-surface-muted p-3">{manual.question}</p>
                  <p className="text-xs text-ink-muted">主動提問，不要求重新回報。</p>
                </Card>
              </div>
            </div>
            <Button block disabled>
              確認已讀（待定）
            </Button>
          </>
        ) : mode === "notice" && row ? (
          <>
            <div className="flex items-start gap-2">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand font-bold text-brand-ink">
                A
              </span>
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-sm font-bold">
                  Agent <span className="font-normal text-ink-muted">・僅你可見（Mock）</span>
                </p>
                <Card className="space-y-3">
                  <p>有組員對你的回報提出疑問：</p>
                  <AiQuestionLabel mock />
                  <p className="break-words rounded-lg bg-surface-muted p-3">{row.question}</p>
                  <p className="text-sm">
                    請於{" "}
                    {row.dueAt
                      ? new Date(row.dueAt).toLocaleString("zh-TW", {
                          timeZone: "Asia/Taipei",
                          hour12: false,
                        })
                      : "期限內"}{" "}
                    前重新回報。
                  </p>
                </Card>
              </div>
            </div>
            {row.dueAt && Date.parse(row.dueAt) > openedAt && (
              <Link
                href={`${reportHref(pid, row.taskId, viewer)}&review=${encodeURIComponent(row.id)}`}
                className={buttonClass({ block: true })}
              >
                重新回報
              </Link>
            )}
            <button
              disabled
              className="w-full rounded-lg bg-violet-700/70 p-3 text-sm font-bold text-white"
            >
              我需要幫忙（即將開放）
            </button>
          </>
        ) : shown ? (
          <>
            <Card className="space-y-3">
              <div className="flex items-center gap-2">
                {author && <Avatar member={author} />}
                <b>
                  {author?.displayName} ｜ {title(shown.taskId)}
                </b>
              </div>
              <div className="flex justify-between">
                <span className="text-sm">{shown.round === 2 ? "重新回報" : "本次回報"}</span>
                <ProgressChip value={shown.progress} />
              </div>
              <ProgressBar value={shown.progress} />
              <p className="break-words text-sm">{shown.note || "未填寫近況"}</p>
              {shown.previousQuestion && (
                <div className="space-y-1 border-t border-line pt-2">
                  <AiQuestionLabel mock />
                  <p className="text-sm text-ink-muted">先前疑問：{shown.previousQuestion}</p>
                </div>
              )}
              {mode === "view" ? (
                <p className="text-xs text-ink-muted">
                  {new Date(shown.createdAt).toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })}
                </p>
              ) : (
                !asking && (
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="ghost" onClick={() => submit("")}>
                      沒問題
                    </Button>
                    <Button onClick={() => setAsking(true)}>
                      {shown.round === 2 ? "仍有疑問" : "有疑問"}
                    </Button>
                  </div>
                )
              )}
            </Card>
            {mode === "view" && !asking && viewer && shown.memberId !== viewer && (
              <Button block onClick={() => setAsking(true)}>
                提出疑問
              </Button>
            )}
            {asking && (
              <>
                <label htmlFor="review-question" className="text-sm">
                  你的疑問
                </label>
                <Textarea
                  id="review-question"
                  rows={3}
                  maxLength={200}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                />
                <Button block disabled={!question.trim()} onClick={() => submit(question)}>
                  送出疑問
                </Button>
                <AiQuestionLabel mock />
              </>
            )}
            <p className="text-xs text-ink-muted">
              {mode === "view"
                ? "匿名提問示意，不要求重新回報。"
                : "匿名流程示意；Mock 未進行 Agent 中性改寫。"}
            </p>
          </>
        ) : mode === "view" && viewedTask ? (
          <Card className="space-y-3">
            <h2 className="font-bold">{viewedTask.title}</h2>
            <div className="flex flex-wrap gap-2">
              {viewedTask.assigneeIds.map((id) => {
                const m = data.members.find((member) => member.id === id);
                return m ? (
                  <span key={id} className="flex items-center gap-1 text-xs">
                    <Avatar member={m} size="xs" />
                    {m.displayName}
                  </span>
                ) : null;
              })}
            </div>
            {viewedTask.progress === 100 ? (
              <p className="text-sm text-ink-muted">完工</p>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-sm">目前進度</span>
                  <ProgressChip value={viewedTask.progress} />
                </div>
                <ProgressBar value={viewedTask.progress} />
              </>
            )}
            <p className="text-xs text-ink-muted">截止 {viewedTask.deadline}</p>
            <p className="border-t border-line pt-3 text-sm text-ink-muted">尚無回報紀錄</p>
          </Card>
        ) : (
          <p className="text-sm text-ink-muted">目前沒有可查看的回報。</p>
        )}
        {demo && mode === "view" && (
          <label className="block text-xs">
            Mock 操作身分
            <select
              className="block w-full border border-line p-2"
              value={viewer}
              onChange={(e) => {
                setViewer(e.target.value);
                setAsking(false);
                setQuestion("");
              }}
            >
              <option value="">選擇組員</option>
              {demoMembers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </main>
  );
}
