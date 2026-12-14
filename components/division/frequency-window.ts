// owner: A | Pure helpers for the Milestone Mock frequency window.
// Real deadlines must eventually come from a server-owned transaction, not this clock.
import { DEFAULT_REPORT_TIME, suggestFrequency } from "@/lib/rules/suggest-frequency";
import type { DraftTask } from "@/lib/schemas/division";
import { todayInTaipei } from "@/lib/time";

export const FREQUENCY_WINDOW_MS = 24 * 60 * 60 * 1000;

export type FrequencyWindow = {
  expiresAt: number;
  suggestedDays: number;
  autoApplied: boolean;
};

export function createFrequencyWindow(deadline: string, activatedAt: number): FrequencyWindow {
  return {
    expiresAt: activatedAt + FREQUENCY_WINDOW_MS,
    suggestedDays: suggestFrequency(deadline, todayInTaipei(new Date(activatedAt))).reportEveryDays,
    autoApplied: false,
  };
}

export function frequencyWindowLocked(window: FrequencyWindow | undefined, now: number): boolean {
  return window !== undefined && now >= window.expiresAt;
}

/** 「23 小時 59 分」；只到分鐘（12/14 組上決議），不滿一分鐘算一分鐘 */
export function formatFrequencyRemaining(expiresAt: number, now: number): string {
  const minutes = Math.max(0, Math.ceil((expiresAt - now) / 60_000));
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours} 小時 ${minutes % 60} 分` : `${minutes} 分`;
}

// Evidence/AI confidence changes do not reopen a task. Reordering assignees does not either.
export function frequencyTaskChanged(previous: DraftTask, next: DraftTask): boolean {
  const owners = (task: DraftTask) =>
    JSON.stringify(
      task.assignees
        .map(({ memberId, part }) => ({ memberId, part }))
        .sort((a, b) => a.memberId.localeCompare(b.memberId)),
    );
  return (
    previous.title !== next.title ||
    previous.deadline !== next.deadline ||
    owners(previous) !== owners(next)
  );
}

export function resolveMockFrequency<T extends Pick<DraftTask, "reportEveryDays" | "reportTime">>(
  task: T,
  window: FrequencyWindow,
  now: number,
): { task: T; window: FrequencyWindow } {
  if (!frequencyWindowLocked(window, now) || task.reportEveryDays !== null) {
    return { task, window };
  }
  return {
    task: { ...task, reportEveryDays: window.suggestedDays, reportTime: DEFAULT_REPORT_TIME },
    window: { ...window, autoApplied: true },
  };
}
