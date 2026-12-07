// owner: A | Presentation only; scheduling remains owned by D.
import type { MyTask } from "@/lib/schemas/week2-chat";
import type { Notification } from "@/lib/schemas/week2-notifications";
import type { ReviewInbox } from "@/lib/schemas/week2-reviews";
import { shortDate } from "@/lib/format-time";
import { TIME_ZONE, daysBetween, todayInTaipei } from "@/lib/time";

export type DashboardTask = Pick<
  MyTask,
  | "id"
  | "title"
  | "milestoneId"
  | "milestoneName"
  | "deadline"
  | "progress"
  | "reportEveryDays"
  | "nextReportAt"
  | "reportOverdue"
>;

export function projectTasks(tasks: readonly MyTask[], pid: string): MyTask[] {
  return tasks.filter((task) => task.projectId === pid && task.milestoneId !== null);
}

export function sortDashboardTasks<T extends DashboardTask>(tasks: readonly T[]): T[] {
  return [...tasks].sort(
    (a, b) =>
      Number(a.progress === 100) - Number(b.progress === 100) ||
      a.deadline.localeCompare(b.deadline) ||
      a.id.localeCompare(b.id),
  );
}

export function deadlineLabel(task: DashboardTask, today: string): string {
  const date = `${Number(task.deadline.slice(5, 7))}/${Number(task.deadline.slice(8, 10))}`;
  if (task.progress === 100) return `截止 ${date}`;
  const remaining = daysBetween(today, task.deadline);
  if (remaining === 0) return "今天截止";
  if (remaining < 0) return `逾期 ${-remaining} 天`;
  return `截止 ${date}`;
}

export function nextReportLabel(task: DashboardTask, now = new Date()): string {
  if (task.progress === 100) return "已完工";
  if (task.nextReportAt && Number.isFinite(Date.parse(task.nextReportAt))) {
    return dateTimeLabel(task.nextReportAt, now);
  }
  return task.reportEveryDays === null ? "尚未設定" : "待排程";
}

/** 一律帶日期（12/8 決議）："12/8 21:00"；今天、明天加上字樣方便一眼看出 */
export function dateTimeLabel(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const hm = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
  const day = todayInTaipei(date);
  const diff = daysBetween(todayInTaipei(now), day);
  const prefix = diff === 0 ? "今天 " : diff === 1 ? "明天 " : "";
  return `${prefix}${shortDate(day)} ${hm}`;
}

// ---------- 個人頁「需要你處理」（12/8 決議：被質疑＋時間快到＋新分工；顏色＝緊急程度） ----------

/** danger 紅＝已經逾期或被質疑；warn 橘＝快到了；info 藍＝要你做但不急；neutral 灰＝通知 */
export type Urgency = "danger" | "warn" | "info" | "neutral";

export type ActionItem = {
  key: string;
  urgency: Urgency;
  /** 短標籤，例如「被質疑」 */
  label: string;
  title: string;
  /** 已經帶日期的時間文字 */
  when: string | null;
  href: string;
  /** 通知類的項目可以按掉（標記已讀） */
  notificationId?: string;
};

/** 這些通知已經由「需要你處理」或「匿名檢查」的即時項目呈現，不再重複列在「其他通知」 */
export const REPRESENTED_KINDS: readonly Notification["kind"][] = [
  "review_assigned",
  "review_question",
  "report_due",
  "report_overdue",
  "frequency_needed",
  "recheck_disputed",
  "recheck_missed",
];

const RANK: Record<Urgency, number> = { danger: 0, warn: 1, info: 2, neutral: 3 };
const HOUR = 3_600_000;

export function frequencyHref(pid: string, milestoneId: string) {
  return `/p/${encodeURIComponent(pid)}/milestones/${encodeURIComponent(milestoneId)}/division/frequency`;
}

export function actionItems({
  pid,
  tasks,
  inbox,
  notifications,
  links,
  now = new Date(),
}: {
  pid: string;
  tasks: readonly DashboardTask[];
  inbox?: ReviewInbox;
  notifications: readonly Notification[];
  links: { report: (taskId: string) => string; question: (reviewId: string) => string };
  now?: Date;
}): ActionItem[] {
  const today = todayInTaipei(now);
  // at：同一個顏色裡的排序依據（越早越前面）
  const items: (ActionItem & { at: number })[] = [];
  const open = tasks.filter((t) => t.progress < 100);

  for (const q of inbox?.questions ?? []) {
    if (q.rechecked) continue;
    const at = q.recheckDueAt ? Date.parse(q.recheckDueAt) : Date.parse(q.reviewedAt);
    items.push({
      key: `q:${q.reviewId}`,
      urgency: q.recheckDueAt ? "danger" : "warn",
      label: q.recheckDueAt ? "被質疑・請重新回報" : "收到疑問",
      title: q.taskTitle,
      when: q.recheckDueAt ? `期限 ${dateTimeLabel(q.recheckDueAt, now)}` : null,
      href: links.question(q.reviewId),
      at,
    });
  }

  const needFrequency = new Map<string, { name: string; count: number }>();
  for (const t of open) {
    if (t.reportEveryDays === null) {
      if (!t.milestoneId) continue;
      const entry = needFrequency.get(t.milestoneId) ?? { name: t.milestoneName ?? "", count: 0 };
      entry.count += 1;
      needFrequency.set(t.milestoneId, entry);
      continue;
    }
    const deadlineIn = daysBetween(today, t.deadline);
    const next = t.nextReportAt ? Date.parse(t.nextReportAt) : NaN;
    if (t.reportOverdue) {
      items.push({
        key: `overdue:${t.id}`,
        urgency: "danger",
        label: "回報逾期",
        title: t.title,
        when: null,
        href: links.report(t.id),
        at: 0,
      });
    } else if (Number.isFinite(next) && next - now.getTime() <= 24 * HOUR) {
      items.push({
        key: `due:${t.id}`,
        urgency: "warn",
        label: "該回報了",
        title: t.title,
        when: dateTimeLabel(new Date(next).toISOString(), now),
        href: links.report(t.id),
        at: next,
      });
    }
    if (deadlineIn < 0) {
      items.push({
        key: `late:${t.id}`,
        urgency: "danger",
        label: "已過截止日",
        title: t.title,
        when: `截止 ${shortDate(t.deadline)}`,
        href: links.report(t.id),
        at: 0,
      });
    } else if (deadlineIn <= 1) {
      items.push({
        key: `deadline:${t.id}`,
        urgency: "warn",
        label: deadlineIn === 0 ? "今天截止" : "明天截止",
        title: t.title,
        when: `截止 ${shortDate(t.deadline)}`,
        href: links.report(t.id),
        at: Date.parse(`${t.deadline}T23:59:00+08:00`),
      });
    }
  }
  for (const [milestoneId, { name, count }] of needFrequency) {
    items.push({
      key: `freq:${milestoneId}`,
      urgency: "info",
      label: "設定回報頻率",
      title: `${name ? `「${name}」` : ""}${count} 項任務還沒設定，設定後才能回報`,
      when: null,
      href: frequencyHref(pid, milestoneId),
      at: 0,
    });
  }

  for (const n of notifications) {
    if (n.readAt || n.kind !== "division_activated") continue;
    items.push({
      key: `n:${n.id}`,
      urgency: "neutral",
      label: "新分工",
      title: n.title,
      when: dateTimeLabel(n.createdAt, now),
      href: n.link ?? `/p/${encodeURIComponent(pid)}/milestones`,
      notificationId: n.id,
      at: -Date.parse(n.createdAt),
    });
  }

  items.sort(
    (a, b) => RANK[a.urgency] - RANK[b.urgency] || a.at - b.at || a.key.localeCompare(b.key),
  );
  return items.map((item) => ({
    key: item.key,
    urgency: item.urgency,
    label: item.label,
    title: item.title,
    when: item.when,
    href: item.href,
    ...(item.notificationId ? { notificationId: item.notificationId } : {}),
  }));
}

/** 「其他通知」：還沒讀、也沒有在上面以即時項目呈現的通知（新到舊） */
export function otherNotifications(notifications: readonly Notification[]): Notification[] {
  return notifications.filter(
    (n) => !n.readAt && n.kind !== "division_activated" && !REPRESENTED_KINDS.includes(n.kind),
  );
}

// ---------- 「需要協調」倒數（12/8 決議：個人頁最上方，橘色倒數 12 小時 → 紅色） ----------

export type CoordinationStage = { escalated: boolean; label: string };

/** 還沒到期：「剩 11:42:05」；到期：「已超過 3 小時」（不足 1 小時顯示分鐘） */
export function coordinationStage(deadlineAt: string, now: Date = new Date()): CoordinationStage {
  const left = Date.parse(deadlineAt) - now.getTime();
  if (left > 0) {
    const s = Math.floor(left / 1000);
    const pad = (n: number) => String(n).padStart(2, "0");
    return {
      escalated: false,
      label: `剩 ${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`,
    };
  }
  const over = -left;
  const hours = Math.floor(over / 3_600_000);
  return {
    escalated: true,
    label:
      hours >= 1 ? `已超過 ${hours} 小時` : `已超過 ${Math.max(1, Math.floor(over / 60_000))} 分鐘`,
  };
}
