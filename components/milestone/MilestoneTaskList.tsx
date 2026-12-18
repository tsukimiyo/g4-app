"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Avatar, ProgressChip, Segmented } from "@/components/ui";
import { getJson } from "@/lib/api-client";
import {
  ReportScheduleList,
  type ReportScheduleItem,
} from "@/lib/schemas/week4-report-history";
import { reviewHref } from "@/components/review/mock-review";
import { isMilestoneDemo, type MilestoneData, type MilestoneTask } from "./milestone-data";
import { dateLabel, groupMilestoneTasks } from "./milestone-summary";

export type TaskView = "task" | "member";

type Props = {
  pid: string;
  tasks: MilestoneTask[];
  members: MilestoneData["members"];
  meId?: string;
  today: string;
  view: TaskView;
  onViewChange: (view: TaskView) => void;
};

function TaskRow({
  pid,
  task,
  members,
  today,
  showAssignees,
  next,
}: Pick<Props, "pid" | "members" | "today"> & {
  task: MilestoneTask;
  showAssignees: boolean;
  next: ReportScheduleItem | undefined;
}) {
  return (
    <article className="space-y-2 border-b border-line py-3 last:border-b-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <h2 className="break-words text-base font-bold">{task.title}</h2>
          <p
            className={`text-xs ${task.progress !== 100 && task.deadline <= today ? "font-bold text-danger" : "text-ink-muted"}`}
          >
            {task.progress !== 100 && task.deadline === today
              ? "今天截止"
              : `截止 ${dateLabel(task.deadline)}`}
          </p>
          {/* 12/19：下次回報；完工的任務不用再回報，就不顯示 */}
          {task.progress < 100 && (
            <p
              className={`text-xs ${next?.reportOverdue ? "font-bold text-danger" : "text-ink-muted"}`}
            >
              下次回報：{nextReportLabel(task, next)}
            </p>
          )}
          {showAssignees && (
            <div className="flex min-w-0 flex-wrap gap-x-2 gap-y-1">
              {task.assigneeIds.length === 0 && (
                <span className="text-xs text-ink-muted">未指派</span>
              )}
              {task.assigneeIds.map((assignee) => {
                const member = members.find((item) => item.id === assignee);
                return member ? (
                  <span key={assignee} className="flex items-center gap-1 text-xs text-ink-muted">
                    <Avatar member={member} size="xs" />
                    {member.displayName}
                  </span>
                ) : (
                  <span key={assignee} className="text-xs text-ink-muted">
                    未知組員
                  </span>
                );
              })}
            </div>
          )}
        </div>
        {/* 12/19：回報狀態下面放「查看回報紀錄」 */}
        <div className="flex shrink-0 flex-col items-end gap-2">
          <ProgressChip value={task.progress} />
          <Link
            href={reviewHref(pid, "", "view", task.id)}
            className="rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium"
          >
            查看回報紀錄
          </Link>
        </div>
      </div>
    </article>
  );
}

function nextReportLabel(task: MilestoneTask, next: ReportScheduleItem | undefined): string {
  if (task.reportEveryDays === null) return "還沒設定頻率";
  if (!next?.nextReportAt) return "—";
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(
    new Date(next.nextReportAt),
  );
  return next.reportOverdue ? `${dateLabel(ymd)}（已逾期）` : dateLabel(ymd);
}

/** 每個任務的下次回報；任務有變動（重新讀取）時跟著重讀。Mock 模式沒有 */
function useReportSchedule(pid: string, tasks: MilestoneTask[]) {
  const [items, setItems] = useState<Map<string, ReportScheduleItem>>(new Map());
  const key = tasks.map((t) => `${t.id}:${t.progress}:${t.reportEveryDays ?? ""}`).join(",");
  useEffect(() => {
    if (isMilestoneDemo(pid) || !key) return;
    let cancelled = false;
    getJson(`/api/projects/${encodeURIComponent(pid)}/report-schedule`)
      .then((v) => {
        if (!cancelled)
          setItems(new Map(ReportScheduleList.parse(v).tasks.map((t) => [t.taskId, t])));
      })
      .catch(() => undefined); // 讀不到就顯示「—」，不擋分工表
    return () => {
      cancelled = true;
    };
  }, [pid, key]);
  return items;
}

export function MilestoneTaskList({ pid, tasks, members, meId, today, view, onViewChange }: Props) {
  const schedule = useReportSchedule(pid, tasks);
  const renderTask = (task: MilestoneTask) => (
    <TaskRow
      key={task.id}
      pid={pid}
      task={task}
      members={members}
      today={today}
      showAssignees={view === "task"}
      next={schedule.get(task.id)}
    />
  );
  const groups = groupMilestoneTasks(tasks, members, meId);
  return (
    <div className="flex-1 px-5 py-3">
      <Segmented<TaskView>
        label="任務檢視方式"
        options={[
          { value: "task", label: "依任務" },
          { value: "member", label: "依成員" },
        ]}
        value={view}
        onChange={onViewChange}
        className="mb-3"
      />
      {view === "task" ? (
        tasks.length ? tasks.map(renderTask) : <p className="py-5 text-sm text-ink-muted">尚未新增任務</p>
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <section key={group.key} aria-label={group.label} className="rounded-card border border-line">
              <div className="flex items-center gap-2 rounded-t-card bg-surface-muted px-3 py-2">
                {group.member && <Avatar member={group.member} size="sm" />}
                <h2 className="min-w-0 flex-1 break-words text-sm font-bold">
                  {group.label}
                  {group.member && group.member.id === meId && "（我）"}
                </h2>
                <span className="shrink-0 text-xs text-ink-muted">{group.tasks.length} 項任務</span>
              </div>
              <div className="px-3">
                {group.tasks.length ? group.tasks.map(renderTask) : <p className="py-3 text-sm text-ink-muted">尚無任務</p>}
              </div>
            </section>
          ))}
          {groups.length === 0 && <p className="py-5 text-sm text-ink-muted">尚未新增任務</p>}
        </div>
      )}
    </div>
  );
}
