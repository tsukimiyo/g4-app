"use client";

// owner: A（12/8 組上決議改版由 D 實作）| Week 2 personal dashboard. B owns project navigation.
// 區塊：需要協調（有事件才出現）、需要你處理（顏色＝緊急程度，做完才消失）、最新動態（灰底，按「知道了」）、我的任務、匿名檢查。時間一律帶日期。
import { enableMockDeadlineCheck, clearMockDeadlineCheck } from "./mock-deadline-check";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Banner, Button, buttonClass, Card, ProgressBar, ProgressChip, Tag } from "@/components/ui";
import { isMilestoneDemo } from "@/components/milestone/milestone-data";
import { useProjectReadRefresh } from "@/components/milestone/use-project-read-refresh";
import { projectToday, useTimeShift } from "@/components/time-machine/display-time";
import { projectNow } from "@/components/time-machine/project-clock";
import { shiftDashboardData } from "@/components/time-machine/shift-dashboard";
import {
  applyDashboardParts,
  demoMembers,
  loadDashboard,
  loadDashboardParts,
  markDashboardRead,
  type DashboardData,
} from "./dashboard-data";
import { partsToRefresh, type DashboardContext } from "./dashboard-refresh";
import type { LiveChanges } from "@/lib/hooks/refresh-queue";
import {
  REPRESENTED_KINDS,
  actionItems,
  dateTimeLabel,
  deadlineLabel,
  frequencyHref,
  reportStatusLabel,
  updateItems,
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
import { respondHelp, type LiveHelpItem, type DashboardHelp } from "@/components/help/help-data";
import {
  HelpInboxCard,
  HelpStatus,
  LiveHelpInboxCard,
  LiveHelpStatus,
} from "@/components/help/HelpCards";
import {
  readMockHelp,
  mockHelpOutcome,
  mockHelpCoordinationEvents,
  replyMockHelp,
  type MockHelpRequest,
} from "@/components/help/mock-help";
import { joinMockWeek2Task } from "@/components/division/week2-mock-division";

const helpReadStorageKey = "g4-app:help-taken-read:v1";

function readHelpTaken(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(helpReadStorageKey) ?? "[]");
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function HelpTakenCard({ title, onDismiss }: { title: string; onDismiss: () => void }) {
  return (
    <Card className="flex items-center gap-3 p-3">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="break-words text-sm font-bold">{title}</p>
        <p className="text-xs text-ink-muted">已經有人自願幫忙了</p>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        className="shrink-0 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-bold text-ink-muted"
      >
        知道了
      </button>
    </Card>
  );
}

const helpName = (id: string) => demoMembers.find((m) => m.id === id)?.displayName ?? "組員";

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
      <h2 className="mx-0.5 mt-4 mb-1.5 flex items-center gap-1.5 text-lg font-bold text-ink">
        {title}
        {count ? (
          <span className="rounded-full bg-ink px-1.5 text-xs leading-5 text-surface">{count}</span>
        ) : null}
      </h2>
      {children}
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-1 text-sm text-ink-muted">{children}</p>;
}

/** 一列（所有區塊共用）：左邊色條＋標籤＋標題（＋內文）＋時間或補充；動態可以按「知道了」 */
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
        <p className="break-words text-base font-bold">{item.title}</p>
        {item.body && (
          <p className="whitespace-pre-line break-words text-sm text-ink">{item.body}</p>
        )}
        <p className="text-xs text-ink-muted">{item.detail}</p>
      </Link>
      {item.notificationId && (
        <button
          type="button"
          disabled={busy}
          onClick={() => onDismiss(item.notificationId!)}
          className="my-2 mr-2 shrink-0 self-center rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-bold text-ink-muted disabled:opacity-40"
        >
          知道了
        </button>
      )}
    </div>
  );
}

function TaskCard({
  task,
  today,
  now,
  pid,
  memberId,
  helpRequest,
  helpNow = 0,
  liveRequest,
  liveHelp,
}: {
  task: DashboardTask;
  today: string;
  now: Date;
  pid: string;
  memberId: string;
  helpRequest?: MockHelpRequest;
  helpNow?: number;
  liveRequest?: LiveHelpItem;
  liveHelp?: DashboardHelp;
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
        {!open ? (
          <ProgressChip value={task.progress} />
        ) : needsFrequency && task.milestoneId ? (
          <Link
            className="shrink-0 rounded-lg border border-info bg-info-soft px-3 py-2 text-sm font-bold text-info"
            href={frequencyHref(pid, task.milestoneId)}
          >
            設定頻率
          </Link>
        ) : (
          <Link className={buttonClass()} href={reportHref(pid, task.id, memberId, "routine")}>
            回報
          </Link>
        )}
      </div>
      {open && (
        <div className="flex items-center gap-2">
          <ProgressBar value={task.progress} className="flex-1" />
          <ProgressChip value={task.progress} />
        </div>
      )}
      {/* 12/9：任務截止日和回報期限分成兩行 */}
      <div className="space-y-0.5 text-xs">
        <p className={open && task.deadline <= today ? "font-bold text-danger" : "text-ink-muted"}>
          {deadlineLabel(task, today)}
        </p>
        {open && (
          <p
            className={
              needsFrequency
                ? "text-info"
                : task.reportOverdue
                  ? "font-bold text-danger"
                  : task.deadlineCheck
                    ? "font-medium text-warn"
                    : "text-ink-muted"
            }
          >
            {reportStatusLabel(task, now)}
          </p>
        )}
      </div>
      {open && helpRequest && (
        <HelpStatus pid={pid} request={helpRequest} name={helpName} now={helpNow} />
      )}
      {open && liveRequest && liveHelp && <LiveHelpStatus request={liveRequest} help={liveHelp} />}
    </Card>
  );
}

function dashboardContext(data: DashboardData): DashboardContext {
  const help = data.help;
  return {
    myTaskIds: new Set(data.tasks.map((t) => t.id)),
    helpTaskIds: new Set([...(help?.sent ?? []), ...(help?.received ?? [])].map((r) => r.taskId)),
    coordinationTaskIds: new Set((data.coordination ?? []).map((e) => e.taskId)),
    meId: help?.project.meId,
    hasQuestions: (data.source?.inbox?.questions.length ?? 0) > 0,
  };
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
  const [rawData, setData] = useState<DashboardData | null>(null);
  // 時光機（D）：測試專題快轉後，畫面上的時間、日期與「現在／今天」都用專題時間（一般專題不變）
  const shift = useTimeShift(pid);
  const data = useMemo(() => rawData && shiftDashboardData(rawData, shift), [rawData, shift]);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [readError, setReadError] = useState("");
  const [helpRequests, setHelpRequests] = useState<MockHelpRequest[]>([]);
  const [helpBusy, setHelpBusy] = useState(false);
  const helpBusyRef = useRef(false);
  const [helpNow, setHelpNow] = useState(0);
  useEffect(() => {
    if (!demo) return;
    const tick = () => setHelpNow(Date.now());
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [demo]);
  // 按了「已讀」就先從畫面拿掉，不等重新讀取（12/8 決議）
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const [helpTakenRead, setHelpTakenRead] = useState<string[]>([]);
  const autoRead = useRef(new Set<string>());
  // 整頁讀取（第一次、自己操作後）；只更新一部分的要等它讀完，才不會被較舊的整頁資料蓋掉
  const fullLoad = useRef<{ id: number; done: Promise<unknown> }>({
    id: 0,
    done: Promise.resolve(),
  });
  useProjectReadRefresh(pid, "dashboard", refreshChanged);
  /** 只重新讀取和這次變動有關的部分 */
  async function refreshChanged(changes: LiveChanges) {
    await fullLoad.current.done;
    if (demo || !rawData) {
      setVersion((value) => value + 1);
      return;
    }
    const parts = partsToRefresh(changes, dashboardContext(rawData));
    if (parts.length === 0) return;
    const { id } = fullLoad.current;
    try {
      const loaded = await loadDashboardParts(pid, parts);
      // 等待時又整頁讀了一次：那份比較新
      if (fullLoad.current.id !== id) return;
      setData((current) => current && applyDashboardParts(pid, current, loaded));
      setHelpNow(Date.now());
    } catch {
      // 背景更新失敗：保留畫面上的資料，下一次變動或切回分頁時再試
    }
  }
  useEffect(() => {
    let cancelled = false;
    const done = loadDashboard(pid, memberId)
      .then((result) => {
        if (!cancelled) {
          setHelpTakenRead(readHelpTaken());
          setData(result);
          setHelpRequests(demo ? readMockHelp() : []);
          setHelpNow(Date.now());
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
    fullLoad.current = { id: fullLoad.current.id + 1, done };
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
    if (ids.length === 0) return;
    for (const nid of ids) autoRead.current.add(nid);
    void markDashboardRead(ids).catch(() => {
      for (const nid of ids) autoRead.current.delete(nid);
    });
  }, [data, demo]);

  const now = projectNow(shift);
  const today = projectToday(shift);
  const openTasks = data?.tasks.filter((task) => task.progress !== 100) ?? [];
  const completed = data?.tasks.filter((task) => task.progress === 100) ?? [];
  const notifications = (data?.notifications ?? []).filter((n) => !dismissed.has(n.id));
  const baseActions = data
    ? actionItems({
        pid,
        tasks: data.tasks,
        inbox: data.inbox,
        now,
        links: {
          report: (taskId) => reportHref(pid, taskId, demo ? memberId : "", "routine"),
          question: (reviewId) => reviewHref(pid, "", "notice", reviewId),
        },
      })
    : [];
  const updates = updateItems(pid, notifications, now);
  const toReview = data?.inbox?.toReview ?? [];
  const mockActions: ActionItem[] = demo
    ? [
        ...reviews
          .filter((r) => r.memberId === memberId && r.status === "questioned")
          .map((r): ActionItem => ({
            key: `mock-question:${r.id}`,
            urgency: "danger",
            label: "被質疑・請重新回報",
            title: data?.tasks.find((t) => t.id === r.taskId)?.title ?? "任務",
            detail: r.dueAt ? `期限 ${dateTimeLabel(r.dueAt)}` : "請重新回報",
            href: reviewHref(pid, memberId, "notice", r.id),
          })),
        ...manualQuestions
          .filter((q) => q.memberId === memberId && !q.readAt)
          .map((q): ActionItem => ({
            key: `mock-manual:${q.id}`,
            urgency: "warn",
            label: "收到疑問",
            title: data?.tasks.find((t) => t.id === q.taskId)?.title ?? "任務",
            detail: "匿名提問（Mock）",
            href: reviewHref(pid, memberId, "notice", q.id),
          })),
        ...reviews
          .filter((r) => r.status === "escalated")
          .map((r): ActionItem => ({
            key: `mock-escalated:${r.id}`,
            urgency: "danger",
            label: "重新回報仍有疑問（Mock）",
            title: data?.tasks.find((t) => t.id === r.taskId)?.title ?? "任務",
            detail: "需要全組協調",
            href: `/p/${encodeURIComponent(pid)}/milestones`,
          })),
      ]
    : [];
  const actions = [...mockActions, ...baseActions];
  const mockPending = demo
    ? reviews.filter((r) => r.reviewerId === memberId && r.status === "pending")
    : [];
  const helpInbox = helpRequests.filter(
    (r) =>
      mockHelpOutcome(r, helpNow).kind === "waiting" &&
      r.answers.some((a) => a.memberId === memberId && a.answer === "pending"),
  );
  const mockTakenKey = (id: string) => `mock:${pid}:${memberId}:${id}`;
  const helpTaken = helpRequests.filter((r) => {
    const outcome = mockHelpOutcome(r, helpNow);
    return (
      !helpTakenRead.includes(mockTakenKey(r.id)) &&
      outcome.kind === "accepted" &&
      outcome.helperId !== memberId &&
      r.answers.some((a) => a.memberId === memberId && a.answer === "pending")
    );
  });
  const myHelp = (taskId: string) =>
    helpRequests.find((r) => r.taskId === taskId && r.requesterId === memberId);
  const liveHelp = data?.help;
  const liveInbox =
    liveHelp?.received.filter(
      (r) => r.status === "pending" && r.myResponse === "pending" && r.invitationId,
    ) ?? [];
  const liveTakenKey = (request: LiveHelpItem) => `live:${pid}:${request.invitationId}`;
  const liveTaken =
    liveHelp?.received.filter(
      (r) =>
        r.status === "accepted" &&
        r.myResponse !== "accepted" &&
        r.invitationId &&
        !helpTakenRead.includes(liveTakenKey(r)),
    ) ?? [];
  const liveRequestFor = (taskId: string) => liveHelp?.sent.find((r) => r.taskId === taskId);
  const coordination = [
    ...(data?.coordination ?? []),
    ...(demo
      ? mockHelpCoordinationEvents(helpRequests, rawData?.mockHelpTasks ?? [], helpNow, shift)
      : []),
  ];
  const showWelcome =
    data !== null &&
    data.tasks.length === 0 &&
    actions.length === 0 &&
    helpInbox.length === 0 &&
    liveInbox.length === 0 &&
    liveTaken.length === 0 &&
    !data.helpError &&
    helpTaken.length === 0 &&
    updates.length === 0 &&
    toReview.length === 0 &&
    mockPending.length === 0 &&
    coordination.length === 0;

  function dismissHelpTaken(key: string) {
    setReadError("");
    try {
      const next = [...new Set([...readHelpTaken(), ...helpTakenRead, key])];
      localStorage.setItem(helpReadStorageKey, JSON.stringify(next));
      setHelpTakenRead(next);
    } catch {
      setReadError("無法儲存求助通知的已讀狀態。");
    }
  }

  function refresh() {
    setLoading(true);
    setError("");
    setVersion((value) => value + 1);
  }
  function answerHelp(request: MockHelpRequest, answer: "accepted" | "declined") {
    setReadError("");
    try {
      replyMockHelp(request.id, memberId, answer, (r, helperId) =>
        joinMockWeek2Task(r.milestoneId, r.taskId, helperId),
      );
      refresh();
    } catch (err) {
      setReadError(err instanceof Error ? err.message : "無法回覆求助。");
      setHelpRequests(readMockHelp());
    }
  }
  async function answerLiveHelp(request: LiveHelpItem, action: "accept" | "decline") {
    if (!request.invitationId || helpBusyRef.current) return;
    helpBusyRef.current = true;
    setHelpBusy(true);
    setReadError("");
    try {
      await respondHelp(request.invitationId, action);
      refresh();
    } catch (err) {
      setReadError(err instanceof Error ? err.message : "無法回覆求助。");
      setVersion((v) => v + 1);
    } finally {
      helpBusyRef.current = false;
      setHelpBusy(false);
    }
  }
  async function markRead(notificationId: string) {
    setReadError("");
    setDismissed((old) => new Set(old).add(notificationId));
    try {
      await markDashboardRead([notificationId]);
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
        <h1 className="min-w-0 flex-1 break-words text-2xl font-bold">{data?.title ?? "個人"}</h1>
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
        ) : showWelcome ? (
          <div className="space-y-2 py-6 text-sm leading-relaxed text-ink-muted">
            <p>目前還沒有分配給你的任務。</p>
            <p>分工完成後，你可以在這裡設定自己的回報頻率、回報進度，並查看需要處理的事項。</p>
          </div>
        ) : (
          data && (
            <>
              <CoordinationSection
                pid={pid}
                events={coordination}
                shiftMinutes={shift}
                memberNames={
                  new Map(liveHelp?.project.members.map((m) => [m.id, m.displayName]) ?? [])
                }
              />
              <Section
                title="需要你處理"
                count={actions.length + helpInbox.length + liveInbox.length}
              >
                {readError && (
                  <Banner tone="danger" title="通知操作失敗">
                    {readError}
                  </Banner>
                )}
                {data.helpError && (
                  <Banner tone="danger" title="無法讀取求助">
                    {data.helpError}
                  </Banner>
                )}
                {liveInbox.map((request) => (
                  <LiveHelpInboxCard
                    key={request.id}
                    request={request}
                    busy={helpBusy}
                    milestoneName={
                      liveHelp?.project.milestones.find(
                        (m) =>
                          m.id ===
                          liveHelp.project.tasks.find((t) => t.id === request.taskId)?.milestoneId,
                      )?.name ?? ""
                    }
                    onAnswer={(action) => void answerLiveHelp(request, action)}
                  />
                ))}
                {actions.length === 0 &&
                  helpInbox.length === 0 &&
                  liveInbox.length === 0 &&
                  !data.helpError && <Empty>目前沒有要處理的事。</Empty>}
                {helpInbox.map((request) => (
                  <HelpInboxCard
                    key={request.id}
                    request={request}
                    name={helpName}
                    onAnswer={(answer) => answerHelp(request, answer)}
                  />
                ))}
                {actions.map((item) => (
                  <ActionRow key={item.key} item={item} busy={false} onDismiss={markRead} />
                ))}
              </Section>
              <Section
                title="最新動態"
                count={updates.length + helpTaken.length + liveTaken.length}
              >
                {liveTaken.map((request) => (
                  <HelpTakenCard
                    key={request.id}
                    title={request.taskTitle}
                    onDismiss={() => dismissHelpTaken(liveTakenKey(request))}
                  />
                ))}
                {updates.length === 0 && helpTaken.length === 0 && liveTaken.length === 0 && (
                  <Empty>目前沒有新的動態。</Empty>
                )}
                {helpTaken.map((request) => (
                  <HelpTakenCard
                    key={request.id}
                    title={request.taskTitle}
                    onDismiss={() => dismissHelpTaken(mockTakenKey(request.id))}
                  />
                ))}
                {updates.map((item) => (
                  <ActionRow key={item.key} item={item} busy={false} onDismiss={markRead} />
                ))}
              </Section>
              <Section title="我的任務" count={openTasks.length}>
                {data.tasks.length === 0 && <Empty>目前沒有分配給你的任務。</Empty>}
                {openTasks.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    today={today}
                    now={now}
                    pid={pid}
                    memberId={memberId}
                    helpRequest={myHelp(task.id)}
                    helpNow={helpNow}
                    liveRequest={liveRequestFor(task.id)}
                    liveHelp={liveHelp}
                  />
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
                        now={now}
                        pid={pid}
                        memberId={memberId}
                      />
                    ))}
                  </details>
                )}
              </Section>
              <Section title="匿名檢查" count={toReview.length + mockPending.length}>
                {toReview.length + mockPending.length === 0 && (
                  <Empty>目前沒有要檢查的回報。</Empty>
                )}
                {mockPending.map((review) => (
                  <ActionRow
                    key={review.id}
                    busy={false}
                    onDismiss={markRead}
                    item={{
                      key: review.id,
                      urgency: "neutral",
                      label: review.round === 2 ? "第二次檢查（重新回報）" : "檢查一份回報",
                      title: data.tasks.find((t) => t.id === review.taskId)?.title ?? "任務",
                      detail: "匿名檢查（Mock）",
                      href: reviewHref(pid, memberId, "check", review.id),
                    }}
                  />
                ))}
                {toReview.map((review) => (
                  <ActionRow
                    key={review.reviewId}
                    busy={false}
                    onDismiss={markRead}
                    item={{
                      key: review.reviewId,
                      urgency: "neutral",
                      label: review.round === 2 ? "第二次檢查（重新回報）" : "檢查一份回報",
                      title: review.checkin.taskTitle,
                      detail: `分配於 ${dateTimeLabel(review.createdAt, now)}`,
                      href: reviewHref(pid, "", "check", review.reviewId),
                    }}
                  />
                ))}
              </Section>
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
            <Button
              block
              variant="ghost"
              disabled={openTasks.length === 0}
              onClick={() => {
                if (!openTasks[0]) return;
                enableMockDeadlineCheck(openTasks[0].id);
                refresh();
              }}
            >
              模擬第一項未完工任務的截止前檢查
            </Button>
            <Button
              block
              variant="ghost"
              onClick={() => {
                clearMockDeadlineCheck();
                refresh();
              }}
            >
              清除截止前檢查示意
            </Button>
          </details>
        )}
      </div>
    </main>
  );
}
