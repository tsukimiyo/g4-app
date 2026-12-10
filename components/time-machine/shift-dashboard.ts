// owner: D | 個人頁資料的時光機轉換（見 display-time.ts）：所有時間點與日期加上快轉量
import type { DashboardData } from "@/components/dashboard/dashboard-data";
import { shiftDate, shiftIso, shiftIsoOrNull } from "./display-time";

export function shiftDashboardData(data: DashboardData, shiftMinutes: number): DashboardData {
  if (!shiftMinutes) return data;
  const at = (iso: string) => shiftIso(iso, shiftMinutes);
  return {
    ...data,
    tasks: data.tasks.map((t) => ({
      ...t,
      deadline: shiftDate(t.deadline, shiftMinutes),
      nextReportAt: shiftIsoOrNull(t.nextReportAt, shiftMinutes),
    })),
    notifications: data.notifications?.map((n) => ({
      ...n,
      createdAt: at(n.createdAt),
      readAt: shiftIsoOrNull(n.readAt, shiftMinutes),
    })),
    inbox: data.inbox && {
      toReview: data.inbox.toReview.map((r) => ({
        ...r,
        createdAt: at(r.createdAt),
        checkin: { ...r.checkin, createdAt: at(r.checkin.createdAt) },
      })),
      questions: data.inbox.questions.map((q) => ({
        ...q,
        reviewedAt: at(q.reviewedAt),
        recheckDueAt: shiftIsoOrNull(q.recheckDueAt, shiftMinutes),
      })),
    },
    coordination: data.coordination?.map((e) => ({
      ...e,
      startedAt: at(e.startedAt),
      deadlineAt: at(e.deadlineAt),
    })),
  };
}
