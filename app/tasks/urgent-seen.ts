// 哪些緊急（紅框）任務已經在任務一覽看過，記在這台裝置。owner：B
import type { MyTask } from "@/lib/schemas/week2-chat";
import { todayInTaipei } from "@/lib/time";
import { urgentTaskIds } from "./task-groups";

const KEY = "g4-app:tasks:seen-urgent";

function seen(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];
  }
}

export function countNewUrgent(tasks: readonly MyTask[]): number {
  const known = new Set(seen());
  return urgentTaskIds(tasks, todayInTaipei()).filter((id) => !known.has(id)).length;
}

/** 只留目前還緊急的，清單不會一直變長 */
export function rememberUrgentSeen(tasks: readonly MyTask[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(urgentTaskIds(tasks, todayInTaipei())));
  } catch {
    // 存不了就只是紅點不會消失
  }
}
