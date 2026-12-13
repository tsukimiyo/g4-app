"use client";

// 專題外的底部導覽列：任務一覽的紅點＝還沒看過的緊急（紅框）任務數，打開任務一覽才會消失。owner：B
import { useCallback, useEffect, useState } from "react";
import { countNewUrgent } from "@/app/tasks/urgent-seen";
import { getJson } from "@/lib/api-client";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import type { MyTask } from "@/lib/schemas/week2-chat";
import { BottomNav } from "./BottomNav";
import { ChecklistIcon, GridIcon } from "./icons";

export function HomeNav({ tab }: { tab: "tasks" | "projects" }) {
  const [urgent, setUrgent] = useState(0);
  // 人在任務一覽時由 TaskList 讀任務並記成看過，這裡不用再讀一次
  const enabled = tab !== "tasks";
  const reload = useCallback(() => {
    if (!enabled) return;
    return getJson<{ tasks: MyTask[] }>("/api/tasks/mine").then(
      ({ tasks }) => setUrgent(countNewUrgent(tasks)),
      () => setUrgent(0), // 讀不到就不顯示，不要讓導覽列壞掉
    );
  }, [enabled]);
  useEffect(() => void reload(), [reload]);
  useLiveRefresh([{ table: "tasks" }, { table: "task_assignees" }], reload, { enabled });

  return (
    <BottomNav
      label="主選單"
      items={[
        {
          href: "/tasks",
          label: "任務一覽",
          icon: <ChecklistIcon />,
          active: tab === "tasks",
          badge: enabled ? urgent : 0,
          badgeText: "項緊急任務",
        },
        { href: "/projects", label: "專題一覽", icon: <GridIcon />, active: tab === "projects" },
      ]}
    />
  );
}
