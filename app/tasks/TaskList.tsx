"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { SectionLabel } from "@/components/nav/labels";
import { Banner, Button, cx } from "@/components/ui";
import { getJson } from "@/lib/api-client";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import { MOCK_MODE, MOCK_PROJECT_ID } from "@/lib/mock-mode";
import type { MyTask } from "@/lib/schemas/week2-chat";
import { todayInTaipei } from "@/lib/time";
import { deadlineLabel, deadlineUrgency, groupOpenTasks, type TaskGroup } from "./task-groups";
import { rememberUrgentSeen } from "./urgent-seen";

const URGENCY = {
  danger: { border: "border-2 border-danger", text: "font-bold text-danger" },
  // token 的 warn 是深橘褐色，和 danger 太像；這裡用亮橘色，文字維持黑色才看得清楚
  warn: { border: "border-2 border-[oklch(0.78_0.17_70)]", text: "font-bold text-ink" },
  none: { border: "border border-line bg-surface-muted", text: "text-ink-muted" },
};

export function TaskList() {
  const [groups, setGroups] = useState<TaskGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(
    () =>
      getJson<{ tasks: MyTask[] }>("/api/tasks/mine").then(
        ({ tasks }) => {
          setGroups(groupOpenTasks(tasks));
          rememberUrgentSeen(tasks);
          setError(null);
        },
        (e: unknown) => setError(e instanceof Error ? e.message : "讀取任務失敗"),
      ),
    [],
  );
  useEffect(() => {
    void reload();
  }, [reload]);
  useLiveRefresh([{ table: "tasks" }, { table: "task_assignees" }], reload);

  const today = todayInTaipei();
  return (
    <>
      {error && (
        <div className="space-y-3">
          <Banner tone="danger" title={error} />
          <Button variant="ghost" block onClick={() => void reload()}>
            重新整理
          </Button>
        </div>
      )}
      {!groups && !error && (
        <p role="status" className="text-sm text-ink-muted">
          讀取中…
        </p>
      )}
      {groups?.length === 0 && <p className="text-sm text-ink-muted">目前沒有要做的任務。</p>}
      {groups?.map((g) => (
        <section key={g.projectId} className="mb-4">
          <SectionLabel>{g.projectTitle}</SectionLabel>
          <ul className="space-y-2">
            {g.tasks.map((t) => {
              const style = URGENCY[deadlineUrgency(t.deadline, today) ?? "none"];
              return (
                <li key={t.id}>
                  <Link
                    href={`/p/${MOCK_MODE ? MOCK_PROJECT_ID : t.projectId}/personal`}
                    className={cx(
                      "flex items-center justify-between gap-3 rounded-card px-3 py-4",
                      style.border,
                    )}
                  >
                    <span className="min-w-0 text-sm font-bold break-words">{t.title}</span>
                    <span className={cx("flex-none text-xs", style.text)}>
                      {deadlineLabel(t.deadline, today)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}
