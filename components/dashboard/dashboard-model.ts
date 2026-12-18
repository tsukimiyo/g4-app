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
  | "deadlineCheck"
  | "noteRequired"
  | "milestoneEnded"
>;

/** 完工的任務在 Milestone 結束之前沒有例外（可以再回報、求助），結束之後才鎖住（12/14 組上決議） */
export function isTaskLocked(task: Pick<DashboardTask, "progress" | "milestoneEnded">): boolean {
  return task.progress === 100 && task.milestoneEnded === true;
}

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

/** 任務的截止日（第一行）。12/9：和回報的期限分開寫，避免看不懂 */
export function deadlineLabel(task: DashboardTask, today: string): string {
  const date = `${Number(task.deadline.slice(5, 7))}/${Number(task.deadline.slice(8, 10))}`;
  if (task.progress === 100) return `任務截止 ${date}`;
  const remaining = daysBetween(today, task.deadline);
  if (remaining < 0) return `任務截止日已過 ${-remaining} 天（${date}）`;
  if (remaining === 0) return `任務今天截止（${date}）`;
  if (remaining === 1) return `任務明天截止（${date}）`;
  return `任務截止 ${date}（還有 ${remaining} 天）`;
}

/** 過了多久：不到 1 小時用分鐘、不到 1 天用小時，否則用天 */
export function elapsedLabel(fromIso: string, now: Date = new Date()): string {
  const ms = Math.max(0, now.getTime() - Date.parse(fromIso));
  if (ms < HOUR) return `${Math.max(1, Math.floor(ms / 60_000))} 分鐘`;
  if (ms < 24 * HOUR) return `${Math.floor(ms / HOUR)} 小時`;
  return `${Math.floor(ms / (24 * HOUR))} 天`;
}

/** 回報的狀態（第二行）：逾期多久、下次什麼時候、或要先設定頻率 */
export function reportStatusLabel(task: DashboardTask, now: Date = new Date()): string {
  if (task.progress === 100) return isTaskLocked(task) ? "已完工" : "已完工，有變動可以再回報";
  if (task.reportEveryDays === null) return "設定回報頻率後才能回報";
  if (!task.nextReportAt || !Number.isFinite(Date.parse(task.nextReportAt)))
    return "回報時間待排程";
  if (task.deadlineCheck) {
    const due = dateTimeLabel(task.nextReportAt, now);
    return task.reportOverdue
      ? `截止前回報已逾期 ${elapsedLabel(task.nextReportAt, now)}（${due}）`
      : `截止前回報 ${due}`;
  }
  if (task.reportOverdue)
    return `回報已逾期 ${elapsedLabel(task.nextReportAt, now)}（應於 ${dateTimeLabel(task.nextReportAt, now)} 回報）`;
  return `下次回報 ${dateTimeLabel(task.nextReportAt, now)}`;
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

// ---------- 個人頁「需要你處理」與「最新動態」（12/8 決議；顏色＝緊急程度） ----------
// 需要你處理：從任務／檢查的「狀態」算出來，做完才會消失，不能按掉。
// 最新動態：發生過的事（新分工、Milestone 修改…），一律灰底，按「知道了」就消失。

/** danger 紅＝已經逾期或被質疑；warn 橘＝快到了；info 藍＝要你做但不急；neutral 灰＝動態 */
export type Urgency = "danger" | "warn" | "info" | "neutral";

export type ActionItem = {
  key: string;
  urgency: Urgency;
  /** 短標籤，例如「被質疑」 */
  label: string;
  title: string;
  /** 通知內文（只有最新動態有） */
  body?: string | null;
  /** 每一列都有的第三行：期限或時間（帶日期），或一句補充 */
  detail: string;
  href: string;
  /** 通知類的項目可以按掉（標記已讀） */
  notificationId?: string;
  /** 被質疑（收到疑問）：個人頁「需要處理」排在求助之後、匿名檢查之前 */
  group?: "question";
};

/** 這些通知已經由「需要協調」「需要你處理」「匿名檢查」的即時項目呈現，不再重複列在「最新動態」 */
export const REPRESENTED_KINDS: readonly Notification["kind"][] = [
  "review_assigned",
  "review_question",
  "report_due",
  "report_overdue",
  "frequency_needed",
  "recheck_disputed",
  "recheck_missed",
  "report_missed",
  "deadline_missed",
  // 12/19 組上決議：事件變化（轉紅色、已寄信給助教）不另外通知，看「需要處理」的卡片就好
  "event_red",
  "event_emailed",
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
  links,
  now = new Date(),
}: {
  pid: string;
  tasks: readonly DashboardTask[];
  inbox?: ReviewInbox;
  links: { report: (taskId: string) => string; question: (reviewId: string) => string };
  now?: Date;
}): ActionItem[] {
  const today = todayInTaipei(now);
  // at：同一個顏色裡的排序依據（越早越前面）
  const items: (ActionItem & { at: number })[] = [];
  const open = tasks.filter((t) => t.progress < 100);

  for (const q of inbox?.questions ?? []) {
    if (q.rechecked || q.closed) continue; // closed：協調事件已結束
    if (q.source === "assigned" && q.round === 2) continue; // 第二次質疑：已經有事件卡，不再個別提醒
    const at = q.recheckDueAt ? Date.parse(q.recheckDueAt) : Date.parse(q.reviewedAt);
    items.push({
      key: `q:${q.reviewId}`,
      urgency: q.recheckDueAt ? "danger" : "warn",
      label: q.recheckDueAt ? "受到疑問・請重新回報" : "收到疑問",
      title: q.taskTitle,
      detail: q.recheckDueAt
        ? `期限 ${dateTimeLabel(q.recheckDueAt, now)}`
        : `提問於 ${dateTimeLabel(q.reviewedAt, now)}`,
      href: links.question(q.reviewId),
      group: "question",
      at,
    });
  }

  const needFrequency = new Map<string, { name: string; count: number }>();
  for (const t of open) {
    const deadlineIn = daysBetween(today, t.deadline);
    const next = t.nextReportAt ? Date.parse(t.nextReportAt) : NaN;
    if (t.reportEveryDays === null) {
      // 沒設頻率：回報相關的提醒換成「設定回報頻率」，但截止日照樣提醒
      if (t.milestoneId) {
        const entry = needFrequency.get(t.milestoneId) ?? { name: t.milestoneName ?? "", count: 0 };
        entry.count += 1;
        needFrequency.set(t.milestoneId, entry);
      }
    } else if (t.reportOverdue) {
      items.push({
        key: `overdue:${t.id}`,
        urgency: "danger",
        label: t.deadlineCheck ? "截止前回報已逾期" : "回報已逾期",
        title: t.title,
        detail: Number.isFinite(next)
          ? `已逾期 ${elapsedLabel(new Date(next).toISOString(), now)}（應於 ${dateTimeLabel(new Date(next).toISOString(), now)} 回報）`
          : "請盡快回報",
        href: links.report(t.id),
        at: 0,
      });
    } else if (Number.isFinite(next) && next - now.getTime() <= 24 * HOUR) {
      items.push({
        key: `due:${t.id}`,
        urgency: "warn",
        label: t.deadlineCheck ? "截止前回報" : "該回報了",
        title: t.title,
        detail: `${dateTimeLabel(new Date(next).toISOString(), now)} 回報`,
        href: links.report(t.id),
        at: next,
      });
    }
    if (deadlineIn < 0) {
      items.push({
        key: `late:${t.id}`,
        urgency: "danger",
        label: "任務截止日已過",
        title: t.title,
        detail: `已過 ${-deadlineIn} 天（${shortDate(t.deadline)} 截止），還沒完工`,
        href: links.report(t.id),
        at: 0,
      });
    } else if (deadlineIn <= 1) {
      items.push({
        key: `deadline:${t.id}`,
        urgency: "warn",
        label: deadlineIn === 0 ? "任務今天截止" : "任務明天截止",
        title: t.title,
        detail: `任務截止 ${shortDate(t.deadline)}`,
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
      title: `${name ? `「${name}」` : ""}${count} 項任務還沒設定回報頻率`,
      detail: "設定後才能回報",
      href: frequencyHref(pid, milestoneId),
      at: 0,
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
    detail: item.detail,
    href: item.href,
    ...(item.group && { group: item.group }),
  }));
}

// ---------- 個人頁區塊順序（12/19 組上決議） ----------

export type DashboardSection = "action" | "tasks" | "updates";

/**
 * 有東西的區塊浮上來、空的沉到下面（但一樣顯示）；順序固定是 需要處理 → 我的任務 → 其他通知。
 * 全部都是空的時候，我的任務在最上面。
 */
export function sectionOrder(counts: Record<DashboardSection, number>): DashboardSection[] {
  const base: DashboardSection[] = ["action", "tasks", "updates"];
  if (base.every((k) => counts[k] === 0)) return ["tasks", "action", "updates"];
  return [...base.filter((k) => counts[k] > 0), ...base.filter((k) => counts[k] === 0)];
}

const UPDATE_LABEL: Partial<Record<Notification["kind"], string>> = {
  division_activated: "新分工",
  milestone_updated: "Milestone 修改",
  milestone_deleted: "Milestone 刪除",
};

/** 「其他通知」（12/19 從「最新動態」改名）：還沒讀、也沒有在上面以即時項目呈現的通知；新到舊，一律灰底、可以按「知道了」 */
export function updateItems(
  pid: string,
  notifications: readonly Notification[],
  now: Date = new Date(),
): ActionItem[] {
  return notifications
    .filter((n) => !n.readAt && !REPRESENTED_KINDS.includes(n.kind))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .map((n) => ({
      key: `n:${n.id}`,
      urgency: "neutral",
      label: UPDATE_LABEL[n.kind] ?? "通知",
      title: n.title,
      body: n.body,
      detail: dateTimeLabel(n.createdAt, now),
      href: n.link ?? `/p/${encodeURIComponent(pid)}/personal`,
      notificationId: n.id,
    }));
}

// ---------- 「需要協調」倒數（12/8 決議：個人頁最上方，橘色倒數 24 小時 → 紅色；Week 3 從 12 小時改） ----------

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

/** Server owns the stage in Week 3; the clock only formats its current deadline. */
export function coordinationDisplayStage(
  event: { deadlineAt: string; severity?: "orange" | "red" },
  now: Date = new Date(),
): CoordinationStage {
  const clock = coordinationStage(event.deadlineAt, now);
  return {
    ...clock,
    escalated: event.severity === undefined ? clock.escalated : event.severity === "red",
  };
}
