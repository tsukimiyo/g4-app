"use client";

// owner: A | Week 2 personal dashboard. B owns project navigation.
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Banner,
  Button,
  buttonClass,
  Card,
  ProgressBar,
  ProgressChip,
  SectionLabel,
  Tag,
} from "@/components/ui";
import { isMilestoneDemo } from "@/components/milestone/milestone-data";
import { useProjectReadRefresh } from "@/components/milestone/use-project-read-refresh";
import { timeLabel } from "@/lib/format-time";
import { todayInTaipei } from "@/lib/time";
import {
  demoMembers,
  loadDashboard,
  markDashboardRead,
  type DashboardData,
} from "./dashboard-data";
import { deadlineLabel, nextReportLabel, type DashboardTask } from "./dashboard-model";

import {
  readMockQuestions,
  readReviews,
  reviewHref,
  type Review,
} from "@/components/review/mock-review";
import { reportHref } from "@/components/report/report-model";

function TaskCard({
  task,
  today,
  pid,
  memberId,
}: {
  task: DashboardTask;
  today: string;
  pid: string;
  memberId: string;
}) {
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-base font-bold">{task.title}</h3>
          <p className="mt-1 text-sm text-ink-muted">{task.milestoneName}</p>
        </div>
        {task.progress !== 100 && (
          <Link
            className={buttonClass()}
            href={reportHref(
              pid,
              task.id,
              memberId,
              task.reportEveryDays !== null ? "routine" : "free",
            )}
          >
            回報
          </Link>
        )}
      </div>
      {task.progress !== 100 && task.reportEveryDays !== null && (
        <Link
          className="text-xs text-ink-muted underline"
          href={reportHref(pid, task.id, memberId, "free")}
        >
          自由回報
        </Link>
      )}
      <div className="flex items-center gap-2">
        <ProgressBar value={task.progress} className="flex-1" />
        <ProgressChip value={task.progress} />
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
        <span
          className={
            task.progress !== 100 && task.deadline <= today
              ? "font-bold text-danger"
              : "text-ink-muted"
          }
        >
          {deadlineLabel(task, today)}
        </span>
        {task.progress !== 100 && (
          <span className={task.reportOverdue ? "font-bold text-danger" : "text-ink-muted"}>
            {task.reportOverdue ? "回報逾期・" : ""}下次回報 {nextReportLabel(task)}
          </span>
        )}
      </div>
    </Card>
  );
}

export function PersonalDashboard({
  pid,
  initialMemberId = "",
}: {
  pid: string;
  initialMemberId?: string;
}) {
  const demo = isMilestoneDemo(pid);
  const [memberId, setMemberId] = useState(
    demoMembers.some((member) => member.id === initialMemberId)
      ? initialMemberId
      : demoMembers[3]!.id,
  );
  const [manualQuestions, setManualQuestions] = useState<ReturnType<typeof readMockQuestions>>([]);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState("");
  const [reading, setReading] = useState<string | null>(null);
  useProjectReadRefresh(pid, "dashboard", () => setVersion((value) => value + 1));
  useEffect(() => {
    let cancelled = false;
    void loadDashboard(pid, memberId)
      .then((result) => {
        if (!cancelled) {
          setData(result);
          setReviews(demo ? readReviews(pid) : []);
          setManualQuestions(demo ? readMockQuestions(pid) : []);
          setError("");
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setData(null);
          setError(err instanceof Error ? err.message : "讀取失敗。");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pid, memberId, version, demo]);
  const today = todayInTaipei();
  const openTasks = data?.tasks.filter((task) => task.progress !== 100) ?? [];
  const completed = data?.tasks.filter((task) => task.progress === 100) ?? [];
  function refresh() {
    setLoading(true);
    setError("");
    setVersion((value) => value + 1);
  }
  async function markRead(notificationId: string) {
    if (reading) return;
    setReading(notificationId);
    setReadError("");
    try {
      await markDashboardRead(notificationId);
      setVersion((value) => value + 1);
    } catch (err) {
      setReadError(err instanceof Error ? err.message : "標記已讀失敗。");
    } finally {
      setReading(null);
    }
  }
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col bg-surface text-ink">
      <header className="flex items-center gap-3 border-b border-line px-5 py-5">
        <Link href="/" aria-label="返回首頁" className="text-2xl leading-none">
          ‹
        </Link>
        <h1 className="min-w-0 flex-1 break-words text-xl font-bold">{data?.title ?? "個人"}</h1>
        {demo && <Tag>Mock 模式</Tag>}
      </header>
      <div className="space-y-4 px-5 pb-6">
        {loading ? (
          <p role="status" className="py-5 text-sm text-ink-muted">
            讀取中…
          </p>
        ) : error ? (
          <div className="space-y-3 pt-4">
            <Banner tone="danger" title="讀取失敗">
              {error}
            </Banner>
            <Button variant="ghost" block onClick={refresh}>
              重新整理
            </Button>
          </div>
        ) : (
          data && (
            <>
              <section aria-label="待處理" className="space-y-2">
                <SectionLabel>待處理</SectionLabel>
                {demo ? (
                  <>
                    <div className="rounded-card bg-warn-soft p-3">
                      <p className="text-xs font-bold text-warn">分工通知（示意）</p>
                      <p className="mt-1 font-bold">Revised Prototype 分工已更新</p>
                    </div>
                    {openTasks[0] && (
                      <Link
                        href={reportHref(pid, openTasks[0].id, memberId, "routine")}
                        className="flex items-center justify-between gap-2 rounded-card bg-warn-soft p-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-warn">要回報（示意）</p>
                          <p className="break-words font-bold">{openTasks[0].title}</p>
                        </div>
                        <span className="shrink-0 text-sm text-warn">今天 21:00</span>
                      </Link>
                    )}
                    {reviews
                      .filter((r) => r.reviewerId === memberId && r.status === "pending")
                      .map((r) => (
                        <Link
                          key={r.id}
                          href={reviewHref(pid, memberId, "check", r.id)}
                          className="block"
                        >
                          <Card>
                            <p className="text-xs text-ink-muted">匿名檢查</p>
                            <p className="font-bold">
                              {r.round === 2 ? "檢查重新回報" : "檢查一份回報"}
                            </p>
                          </Card>
                        </Link>
                      ))}
                    {reviews
                      .filter((r) => r.memberId === memberId && r.status === "questioned")
                      .map((r) => (
                        <Link
                          key={r.id}
                          href={reviewHref(pid, memberId, "notice", r.id)}
                          className="block rounded-card bg-warn-soft p-3"
                        >
                          <p className="text-xs text-warn">Agent・重新回報</p>
                          <p className="font-bold">
                            {data.tasks.find((t) => t.id === r.taskId)?.title ?? "任務"}
                          </p>
                        </Link>
                      ))}
                    {manualQuestions
                      .filter((q) => q.memberId === memberId && !q.readAt)
                      .map((q) => (
                        <Link
                          className="block"
                          key={q.id}
                          href={reviewHref(pid, memberId, "notice", q.id)}
                        >
                          <Card>
                            <p className="text-xs text-warn">Agent・收到疑問</p>
                            <p className="font-bold">
                              {data.tasks.find((t) => t.id === q.taskId)?.title ?? "任務"}
                            </p>
                          </Card>
                        </Link>
                      ))}
                    {reviews
                      .filter((r) => r.status === "escalated")
                      .map((r) => (
                        <Card key={r.id}>
                          <p className="text-xs text-warn">全組通知（Mock）</p>
                          <p>重新回報仍有疑問</p>
                        </Card>
                      ))}
                  </>
                ) : (
                  <>
                    {readError && (
                      <Banner tone="danger" title="通知操作失敗">
                        {readError}
                      </Banner>
                    )}
                    {data.inbox?.toReview.map((review) => (
                      <Link
                        className="block"
                        key={review.reviewId}
                        href={reviewHref(pid, "", "check", review.reviewId)}
                      >
                        <Card>
                          <p className="text-xs text-ink-muted">
                            {review.round === 2 ? "第二次匿名檢查" : "匿名檢查"}
                          </p>
                          <p className="font-bold">{review.checkin.taskTitle}</p>
                        </Card>
                      </Link>
                    ))}
                    {data.inbox?.questions
                      .filter((q) => !q.rechecked)
                      .map((q) => (
                        <Link
                          className="block"
                          key={q.reviewId}
                          href={reviewHref(pid, "", "notice", q.reviewId)}
                        >
                          <Card>
                            <p className="text-xs text-warn">
                              Agent・{q.recheckDueAt ? "重新回報" : "收到疑問"}
                            </p>
                            <p className="font-bold">{q.taskTitle}</p>
                            <p className="text-sm">{q.question}</p>
                            {q.recheckDueAt && (
                              <p className="text-xs text-ink-muted">
                                期限 {timeLabel(q.recheckDueAt)}
                              </p>
                            )}
                          </Card>
                        </Link>
                      ))}
                    {openTasks
                      .filter((task) => task.reportOverdue)
                      .map((task) => (
                        <Link
                          key={task.id}
                          href={reportHref(pid, task.id, "", "routine")}
                          className="block rounded-card bg-warn-soft p-3"
                        >
                          <p className="text-xs font-bold text-warn">回報逾期</p>
                          <p className="font-bold">{task.title}</p>
                        </Link>
                      ))}
                    {data.notifications
                      ?.filter((n) => !n.readAt)
                      .map((n) => (
                        <Card key={n.id} className="space-y-2">
                          <p className="font-bold">{n.title}</p>
                          {n.body && <p className="text-sm">{n.body}</p>}
                          <p className="text-xs text-ink-muted">{timeLabel(n.createdAt)}</p>
                          <div className="flex items-center justify-between gap-2">
                            {n.kind === "division_activated" &&
                              n.link?.startsWith(`/p/${encodeURIComponent(pid)}/milestones/`) && (
                                <Link className="text-sm underline" href={n.link}>
                                  查看分工
                                </Link>
                              )}
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={reading !== null}
                              onClick={() => void markRead(n.id)}
                            >
                              標記已讀
                            </Button>
                          </div>
                        </Card>
                      ))}
                    {!data.notifications?.some((n) => !n.readAt) &&
                      !data.inbox?.toReview.length &&
                      !data.inbox?.questions.some((q) => !q.rechecked) &&
                      !openTasks.some((task) => task.reportOverdue) && (
                        <p className="py-2 text-sm text-ink-muted">目前沒有待處理事項。</p>
                      )}
                  </>
                )}
              </section>
              <section aria-label="我的任務" className="space-y-2">
                <SectionLabel>我的任務</SectionLabel>
                {data.tasks.length === 0 && (
                  <Card>
                    <p className="text-sm text-ink-muted">目前沒有分配給你的任務。</p>
                  </Card>
                )}
                {openTasks.map((task) => (
                  <TaskCard key={task.id} task={task} today={today} pid={pid} memberId={memberId} />
                ))}
                {completed.length > 0 && (
                  <details className="space-y-2">
                    <summary className="cursor-pointer py-2 text-sm text-ink-muted">
                      已完工（{completed.length} 項）
                    </summary>
                    {completed.map((task) => (
                      <TaskCard
                        key={task.id}
                        task={task}
                        today={today}
                        pid={pid}
                        memberId={memberId}
                      />
                    ))}
                  </details>
                )}
              </section>
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-ink-muted">{demo ? "匿名檢查 Mock" : "匿名檢查"}</p>
                <Button variant="ghost" size="sm" onClick={refresh}>
                  重新整理
                </Button>
              </div>
            </>
          )
        )}
        {demo && (
          <details className="space-y-2 rounded-card border border-line bg-surface-muted p-3">
            <summary className="cursor-pointer text-sm font-medium">Mock 測試工具</summary>
            <label htmlFor="dashboard-member" className="block text-xs">
              目前操作身分
            </label>
            <select
              id="dashboard-member"
              className="w-full rounded-lg border border-line bg-surface p-2 text-sm"
              value={memberId}
              onChange={(event) => {
                setLoading(true);
                setMemberId(event.target.value);
              }}
            >
              {demoMembers.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.displayName}
                </option>
              ))}
            </select>
          </details>
        )}
      </div>
    </main>
  );
}
