"use client";

// owner: A（12/8 組上決議改版由 D 實作）| Week 2 personal dashboard. B owns project navigation.
// 區塊：需要協調（有事件才出現，最上方）、需要你處理（顏色＝緊急程度）、我的任務、匿名檢查、其他通知。時間一律帶日期。
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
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
import { todayInTaipei } from "@/lib/time";
import {
  demoMembers,
  loadDashboard,
  markDashboardRead,
  type DashboardData,
} from "./dashboard-data";
import {
  REPRESENTED_KINDS,
  actionItems,
  dateTimeLabel,
  deadlineLabel,
  frequencyHref,
  nextReportLabel,
  otherNotifications,
  type ActionItem,
  type DashboardTask,
  type Urgency,
} from "./dashboard-model";

import {
  readMockQuestions,
  readReviews,
  reviewHref,
  type Review,
} from "@/components/review/mock-review";
import { reportHref } from "@/components/report/report-model";
import { CoordinationSection } from "./CoordinationSection";

const urgencyStyle: Record<Urgency, { row: string; label: string }> = {
  danger: { row: "border-l-danger bg-danger-soft", label: "text-danger" },
  warn: { row: "border-l-warn bg-warn-soft", label: "text-warn" },
  info: { row: "border-l-info bg-info-soft", label: "text-info" },
  neutral: { row: "border-l-line bg-surface-muted", label: "text-ink-muted" },
};

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="space-y-2">
      <SectionLabel className="flex items-center gap-1.5 text-sm font-bold text-ink">
        {title}
        {count ? (
          <span className="rounded-full bg-ink px-1.5 text-xs leading-5 text-surface">{count}</span>
        ) : null}
      </SectionLabel>
      {children}
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-1 text-sm text-ink-muted">{children}</p>;
}

/** 一列：左邊色條＋短標籤＋標題（＋時間）；通知類可以按 ✕ 標記已讀 */
function ActionRow({
  item,
  busy,
  onDismiss,
}: {
  item: ActionItem;
  busy: boolean;
  onDismiss: (id: string) => void;
}) {
  const style = urgencyStyle[item.urgency];
  return (
    <div className={`flex items-stretch rounded-card border-l-4 ${style.row}`}>
      <Link href={item.href} className="min-w-0 flex-1 px-3 py-2.5">
        <p className={`text-xs font-bold ${style.label}`}>{item.label}</p>
        <p className="break-words text-sm font-bold">{item.title}</p>
        {item.when && <p className="text-xs text-ink-muted">{item.when}</p>}
      </Link>
      {item.notificationId && (
        <button
          type="button"
          aria-label="標記已讀"
          disabled={busy}
          onClick={() => onDismiss(item.notificationId!)}
          className="shrink-0 px-3 text-lg text-ink-muted disabled:opacity-40"
        >
          ×
        </button>
      )}
    </div>
  );
}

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
  const open = task.progress !== 100;
  const needsFrequency = open && task.reportEveryDays === null;
  return (
    <Card className="space-y-2 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-base font-bold">{task.title}</h3>
          <p className="text-xs text-ink-muted">{task.milestoneName}</p>
        </div>
        {needsFrequency && task.milestoneId ? (
          <Link
            className="shrink-0 rounded-lg border border-info bg-info-soft px-3 py-2 text-sm font-bold text-info"
            href={frequencyHref(pid, task.milestoneId)}
          >
            設定頻率
          </Link>
        ) : (
          open && (
            <Link className={buttonClass()} href={reportHref(pid, task.id, memberId, "routine")}>
              回報
            </Link>
          )
        )}
      </div>
      <div className="flex items-center gap-2">
        <ProgressBar value={task.progress} className="flex-1" />
        <ProgressChip value={task.progress} />
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span
          className={open && task.deadline <= today ? "font-bold text-danger" : "text-ink-muted"}
        >
          {deadlineLabel(task, today)}
        </span>
        {open && !needsFrequency && (
          <span className={task.reportOverdue ? "font-bold text-danger" : "text-ink-muted"}>
            {task.reportOverdue ? "回報逾期・" : ""}下次回報 {nextReportLabel(task)}
          </span>
        )}
        {needsFrequency && <span className="text-info">設定回報頻率後才能回報</span>}
        {open && !needsFrequency && (
          <Link
            className="ml-auto text-ink-muted underline"
            href={reportHref(pid, task.id, memberId, "free")}
          >
            自由回報
          </Link>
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
  // 按了「已讀」就先從畫面拿掉，不等重新讀取（12/8 決議）
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const autoRead = useRef(new Set<string>());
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

  // 已經在「需要你處理」或「匿名檢查」以即時項目呈現的通知，看到就算讀過（導覽列的未讀數才會消失）
  useEffect(() => {
    if (demo || !data?.notifications) return;
    const ids = data.notifications
      .filter((n) => !n.readAt && REPRESENTED_KINDS.includes(n.kind) && !autoRead.current.has(n.id))
      .map((n) => n.id);
    for (const nid of ids) {
      autoRead.current.add(nid);
      void markDashboardRead(nid).catch(() => autoRead.current.delete(nid));
    }
  }, [data, demo]);

  const today = todayInTaipei();
  const openTasks = data?.tasks.filter((task) => task.progress !== 100) ?? [];
  const completed = data?.tasks.filter((task) => task.progress === 100) ?? [];
  const notifications = (data?.notifications ?? []).filter((n) => !dismissed.has(n.id));
  const actions = data
    ? actionItems({
        pid,
        tasks: data.tasks,
        inbox: data.inbox,
        notifications,
        links: {
          report: (taskId) => reportHref(pid, taskId, "", "routine"),
          question: (reviewId) => reviewHref(pid, "", "notice", reviewId),
        },
      })
    : [];
  const others = otherNotifications(notifications);
  const toReview = data?.inbox?.toReview ?? [];

  function refresh() {
    setLoading(true);
    setError("");
    setVersion((value) => value + 1);
  }
  async function markRead(notificationId: string) {
    setReadError("");
    setDismissed((old) => new Set(old).add(notificationId));
    try {
      await markDashboardRead(notificationId);
    } catch (err) {
      setDismissed((old) => {
        const next = new Set(old);
        next.delete(notificationId);
        return next;
      });
      setReadError(err instanceof Error ? err.message : "標記已讀失敗。");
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
      <div className="space-y-5 px-5 pb-6">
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
              {demo ? (
                <Section title="需要你處理">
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
                </Section>
              ) : (
                <>
                  <CoordinationSection pid={pid} events={data.coordination ?? []} />
                  <Section title="需要你處理" count={actions.length}>
                    {readError && (
                      <Banner tone="danger" title="通知操作失敗">
                        {readError}
                      </Banner>
                    )}
                    {actions.length === 0 && <Empty>目前沒有要處理的事。</Empty>}
                    {actions.map((item) => (
                      <ActionRow key={item.key} item={item} busy={false} onDismiss={markRead} />
                    ))}
                  </Section>
                </>
              )}
              <Section title="我的任務" count={openTasks.length}>
                {data.tasks.length === 0 && <Empty>目前沒有分配給你的任務。</Empty>}
                {openTasks.map((task) => (
                  <TaskCard key={task.id} task={task} today={today} pid={pid} memberId={memberId} />
                ))}
                {completed.length > 0 && (
                  <details className="space-y-2">
                    <summary className="cursor-pointer py-1 text-sm text-ink-muted">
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
              </Section>
              {!demo && (
                <>
                  <Section title="匿名檢查" count={toReview.length}>
                    {toReview.length === 0 && <Empty>目前沒有要檢查的回報。</Empty>}
                    {toReview.map((review) => (
                      <Link
                        key={review.reviewId}
                        href={reviewHref(pid, "", "check", review.reviewId)}
                        className="flex items-center justify-between gap-3 rounded-card border border-line px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="text-xs text-ink-muted">
                            {review.round === 2 ? "第二次檢查（重新回報）" : "檢查一份回報"}
                          </p>
                          <p className="break-words text-sm font-bold">
                            {review.checkin.taskTitle}
                          </p>
                        </div>
                        <span className="shrink-0 text-xs text-ink-muted">
                          {dateTimeLabel(review.createdAt)}
                        </span>
                      </Link>
                    ))}
                  </Section>
                  {others.length > 0 && (
                    <Section title="其他通知" count={others.length}>
                      {others.map((n) => (
                        <div
                          key={n.id}
                          className="flex items-center gap-2 border-b border-line py-2 last:border-b-0"
                        >
                          <div className="min-w-0 flex-1">
                            {n.link ? (
                              <Link href={n.link} className="break-words text-sm">
                                {n.title}
                              </Link>
                            ) : (
                              <p className="break-words text-sm">{n.title}</p>
                            )}
                            <p className="text-xs text-ink-muted">{dateTimeLabel(n.createdAt)}</p>
                          </div>
                          <button
                            type="button"
                            aria-label="標記已讀"
                            onClick={() => void markRead(n.id)}
                            className="shrink-0 px-2 text-lg text-ink-muted"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </Section>
                  )}
                </>
              )}
              <div className="flex justify-end">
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
