"use client";
// owner: A | Review identities are never fetched; server enforces permissions.
import Link from "next/link";
import { useProjectReadRefresh } from "@/components/milestone/use-project-read-refresh";
import { getJson } from "@/lib/api-client";
import { NotificationList, type Notification } from "@/lib/schemas/week2-notifications";
import { pendingQuestions } from "./question-read";
import { AiQuestionLabel } from "./AiQuestionLabel";
import { useEffect, useRef, useState } from "react";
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
import { personalHref, reportHref } from "@/components/report/report-model";
import { reviewHref } from "./mock-review";
import {
  askQuestion,
  decideReview,
  loadPublicCheckin,
  loadReviewContext,
  loadReviewInbox,
} from "./review-data";
import { canRecheck } from "./review-model";
import type { ReviewInbox } from "@/lib/schemas/week2-reviews";
const time = (v: string) => new Date(v).toLocaleString("zh-TW", { timeZone: "Asia/Taipei" });
type Loaded = Awaited<ReturnType<typeof loadReviewContext>> & {
  inbox: ReviewInbox;
  checkin: Awaited<ReturnType<typeof loadPublicCheckin>>;
  notifications: Notification[];
};
export function LiveReviewPage({ pid, mode, item }: { pid: string; mode: string; item: string }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const busy = useRef(false);
  const [version, setVersion] = useState(0);
  const editing = asking || saving || done;
  useProjectReadRefresh(
    pid,
    "review",
    () => {
      if (!busy.current && !editing) setVersion((v) => v + 1);
    },
    !editing,
  );
  useEffect(() => {
    if (editing) return;
    let cancelled = false;
    void Promise.all([
      loadReviewContext(pid),
      loadReviewInbox(pid),
      mode === "view" ? loadPublicCheckin(pid, item) : Promise.resolve(null),
      getJson(`/api/notifications?projectId=${encodeURIComponent(pid)}&limit=100`).then(
        (v) => NotificationList.parse(v).notifications,
      ),
    ])
      .then(([context, inbox, checkin, notifications]) => {
        if (!cancelled) {
          setLoaded({ ...context, inbox, checkin, notifications });
          setError("");
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "讀取失敗");
      });
    return () => {
      cancelled = true;
    };
  }, [pid, mode, item, version, editing]);
  const assigned = loaded?.inbox.toReview.find((r) => r.reviewId === item);
  const notice = loaded?.inbox.questions.find((q) => q.reviewId === item);
  const task = loaded?.data.tasks.find((t) => t.id === item);
  const noticeTask = loaded?.data.tasks.find((t) => t.id === notice?.taskId);
  const c = assigned?.checkin;
  const publicRow = loaded?.checkin;
  const row =
    mode === "view"
      ? publicRow && {
          id: publicRow.id,
          memberId: publicRow.member_id,
          taskTitle: task?.title ?? "任務",
          progress: publicRow.progress,
          note: publicRow.note,
          createdAt: publicRow.created_at,
        }
      : c;
  const author = loaded?.data.members.find((m) => m.id === row?.memberId);
  const back =
    mode === "view"
      ? `/p/${encodeURIComponent(pid)}/milestones${task ? `/${encodeURIComponent(task.milestoneId)}` : ""}`
      : personalHref(pid);
  const pending = loaded
    ? pendingQuestions(pid, loaded.userId, loaded.inbox.questions, loaded.notifications)
    : [];
  async function submit(text?: string) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      if (mode === "view" && row && text !== undefined) await askQuestion(row.id, text);
      else if (assigned) await decideReview(assigned.reviewId, text);
      else throw new Error("找不到檢查。");
      setDone(true);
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
        {asking && !done ? (
          // 12/19：按了「有疑問」也可以回去改選「沒問題」
          <button
            type="button"
            aria-label="返回"
            disabled={saving}
            onClick={() => setAsking(false)}
            className="text-2xl"
          >
            ‹
          </button>
        ) : (
          <Link href={back} aria-label="返回" className="text-2xl">
            ‹
          </Link>
        )}
        <div className="flex-1">
          <h1 className="text-2xl font-bold">
            {asking
              ? "提出疑問"
              : mode === "notice"
                ? notice?.source === "manual"
                  ? "收到疑問"
                  : "重新回報"
                : mode === "view"
                  ? "查看回報"
                  : "回報檢查"}
          </h1>
          <p className="text-xs text-ink-muted">{mode === "check" ? "匿名檢查" : ""}</p>
        </div>
        {loaded && <Avatar member={loaded.me} size="lg" labelled />}
      </header>
      <div className="space-y-3 p-5">
        {error && (
          <Banner tone="danger" title="無法完成">
            {error}
          </Banner>
        )}
        {!loaded ? (
          !error && <p>讀取中…</p>
        ) : done ? (
          <>
            <p>已送出。</p>
            <Link className={buttonClass({ block: true })} href={back}>
              返回
            </Link>
          </>
        ) : mode === "inbox" ? (
          <>
            {loaded.inbox.toReview.map((r) => (
              <Link
                className="block"
                key={r.reviewId}
                href={reviewHref(pid, "", "check", r.reviewId)}
              >
                <Card>
                  {r.checkin.taskTitle}・{r.round === 2 ? "第二次檢查" : "匿名檢查"}
                </Card>
              </Link>
            ))}
            {pending.map((q) => (
              <Link
                className="block"
                key={q.reviewId}
                href={reviewHref(pid, "", "notice", q.reviewId)}
              >
                <Card>{q.taskTitle}・收到疑問</Card>
              </Link>
            ))}
            {!loaded.inbox.toReview.length && !pending.length && <p>目前沒有待處理回報。</p>}
          </>
        ) : mode === "notice" && notice ? (
          <>
            <div className="flex items-start gap-2">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand font-bold text-brand-ink">
                A
              </span>
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-sm font-bold">
                  Agent <span className="font-normal text-ink-muted">・僅你可見</span>
                </p>
                <Card className="space-y-3">
                  <p>{notice.taskTitle}的回報收到疑問：</p>
                  <AiQuestionLabel />
                  <p className="break-words rounded-lg bg-surface-muted p-3">{notice.question}</p>
                  {notice.recheckDueAt && (
                    <p className="text-sm">
                      {notice.rechecked
                        ? "已重新回報"
                        : `重新回報期限：${time(notice.recheckDueAt)}`}
                    </p>
                  )}
                </Card>
              </div>
            </div>
            {notice.source === "manual" && (
              <Button block disabled>
                確認已讀（待定）
              </Button>
            )}
            {canRecheck(notice, openedAt) && (
              <Link
                className={buttonClass({ block: true })}
                href={`${reportHref(pid, "")}&review=${encodeURIComponent(notice.reviewId)}`}
              >
                重新回報
              </Link>
            )}
            {notice.taskId && noticeTask && (
              <Link
                className="block w-full rounded-lg bg-violet-700 p-3 text-center text-sm font-bold text-white"
                href={`${reportHref(pid, notice.taskId)}&help=1`}
              >
                我需要協助
              </Link>
            )}
          </>
        ) : row ? (
          <>
            <Card className="space-y-3">
              <div className="flex items-center gap-2">
                {author && <Avatar member={author} />}
                <b>
                  {author?.displayName ?? c?.memberName ?? "已退出的組員"} ｜ {row.taskTitle}
                </b>
              </div>
              <div className="flex justify-between">
                <span className="text-sm">{assigned?.round === 2 ? "重新回報" : "本次回報"}</span>
                <ProgressChip value={row.progress} />
              </div>
              <ProgressBar value={row.progress} />
              <p className="break-words text-sm">{row.note || "未填寫近況"}</p>
              <p className="text-xs text-ink-muted">{time(row.createdAt)}</p>
              {assigned?.previousQuestion && (
                <div className="space-y-1 border-t border-line pt-2">
                  <AiQuestionLabel />
                  <p className="text-sm">先前疑問：{assigned.previousQuestion}</p>
                </div>
              )}
              {!asking &&
                (mode === "view" ? (
                  row.memberId !== loaded.me.id && (
                    <Button block onClick={() => setAsking(true)}>
                      提出疑問
                    </Button>
                  )
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="ghost" loading={saving} onClick={() => void submit()}>
                      沒問題
                    </Button>
                    <Button disabled={saving} onClick={() => setAsking(true)}>
                      {assigned?.round === 2 ? "仍有疑問" : "有疑問"}
                    </Button>
                  </div>
                ))}
            </Card>
            {asking && (
              <>
                <label htmlFor="live-question" className="text-sm">
                  你的疑問
                </label>
                <Textarea
                  id="live-question"
                  rows={3}
                  maxLength={200}
                  value={question}
                  disabled={saving}
                  onChange={(e) => setQuestion(e.target.value)}
                />
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="ghost" disabled={saving} onClick={() => setAsking(false)}>
                    返回
                  </Button>
                  <Button
                    loading={saving}
                    disabled={!question.trim()}
                    onClick={() => void submit(question)}
                  >
                    送出疑問
                  </Button>
                </div>
                <AiQuestionLabel />
              </>
            )}
            <p className="text-xs text-ink-muted">檢查者與提問者身分不會公開。</p>
          </>
        ) : mode === "view" && task ? (
          <Card className="space-y-3">
            <b>{task.title}</b>
            {task.progress === 100 ? (
              <p className="text-sm text-ink-muted">完工</p>
            ) : (
              <>
                <ProgressChip value={task.progress} />
                <ProgressBar value={task.progress} />
              </>
            )}
            <p className="text-sm text-ink-muted">尚無回報紀錄</p>
          </Card>
        ) : (
          <p className="text-sm text-ink-muted">目前沒有可查看的回報。</p>
        )}
      </div>
    </main>
  );
}
