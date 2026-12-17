"use client";

import Link from "next/link";
import { Avatar, ProgressChip, Segmented } from "@/components/ui";
import { reviewHref } from "@/components/review/mock-review";
import type { MilestoneData, MilestoneTask } from "./milestone-data";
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
}: Pick<Props, "pid" | "members" | "today"> & { task: MilestoneTask; showAssignees: boolean }) {
  return (
    <article className="relative space-y-2 border-b border-line py-3 last:border-b-0">
      <Link
        href={reviewHref(pid, "", "view", task.id)}
        aria-label={`查看 ${task.title} 的回報`}
        className="absolute inset-0 z-10 rounded-md focus-visible:outline-2 focus-visible:outline-brand"
      />
      <div className="flex items-start justify-between gap-2">
        <h2 className="min-w-0 break-words text-base font-bold">{task.title}</h2>
        <div className="flex shrink-0 items-center gap-2">
          <span
            className={`text-xs whitespace-nowrap ${task.progress !== 100 && task.deadline <= today ? "font-bold text-danger" : "text-ink-muted"}`}
          >
            {task.progress !== 100 && task.deadline === today
              ? "今天截止"
              : dateLabel(task.deadline)}
          </span>
          <ProgressChip value={task.progress} />
        </div>
      </div>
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
    </article>
  );
}

export function MilestoneTaskList({ pid, tasks, members, meId, today, view, onViewChange }: Props) {
  const renderTask = (task: MilestoneTask) => (
    <TaskRow key={task.id} pid={pid} task={task} members={members} today={today} showAssignees={view === "task"} />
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
