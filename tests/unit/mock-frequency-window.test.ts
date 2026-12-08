import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  activateMockWeek2Draft,
  expireMockWeek2FrequencyWindows,
  loadMockWeek2Active,
  openMockWeek2Draft,
  saveMockWeek2Draft,
  saveMockWeek2Frequency,
} from "@/components/division/week2-mock-division";
import { FREQUENCY_WINDOW_MS } from "@/components/division/frequency-window";

const mid = "bddfe7a1-59cb-4c44-ae9c-237ec282bdd9";
const now = Date.parse("2026-11-20T02:00:00Z");

beforeEach(() => {
  const map = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => map.set(key, value),
    removeItem: (key: string) => map.delete(key),
  });
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  vi.useFakeTimers();
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Mock milestone frequency persistence", () => {
  it("does not reset the 24-hour window when loading or saving", () => {
    const active = loadMockWeek2Active(mid);
    const task = active.draft.tasks[0]!;
    const expiresAt = active.frequencyWindows![task.key]!.expiresAt;
    vi.setSystemTime(now + 60_000);
    saveMockWeek2Frequency(mid, task.key, task.assignees[0]!.memberId, {
      reportEveryDays: 5,
      reportTime: "19:30",
    });
    expect(loadMockWeek2Active(mid).frequencyWindows![task.key]!.expiresAt).toBe(expiresAt);
    vi.setSystemTime(now + FREQUENCY_WINDOW_MS);
    const expired = loadMockWeek2Active(mid);
    expect(expired.draft.tasks[0]!.reportEveryDays).toBe(5);
    expect(expired.frequencyWindows![task.key]!.autoApplied).toBe(false);
    expect(() =>
      saveMockWeek2Frequency(mid, task.key, task.assignees[0]!.memberId, {
        reportEveryDays: 1,
        reportTime: "21:00",
      }),
    ).toThrow("設定期限已過");
  });
  it("auto-applies the frozen suggestion and persists the automatic state", () => {
    const initial = loadMockWeek2Active(mid);
    const task = initial.draft.tasks[0]!;
    const suggested = initial.frequencyWindows![task.key]!.suggestedDays;
    expireMockWeek2FrequencyWindows(mid);
    const expired = loadMockWeek2Active(mid);
    expect(expired.draft.tasks[0]!.reportEveryDays).toBe(suggested);
    expect(expired.frequencyWindows![task.key]!.autoApplied).toBe(true);
  });
  it("only reopens changed tasks on redivision", () => {
    const before = expireMockWeek2FrequencyWindows(mid);
    const first = before.draft.tasks[0]!;
    const second = before.draft.tasks[1]!;
    vi.setSystemTime(now + 1000);
    const draft = openMockWeek2Draft(mid);
    const saved = saveMockWeek2Draft(
      draft,
      draft.tasks.map((task) =>
        task.key === first.key ? { ...task, title: "更新後的任務" } : task,
      ),
    );
    activateMockWeek2Draft(saved);
    const after = loadMockWeek2Active(mid);
    expect(after.frequencyWindows![first.key]!.expiresAt).toBe(now + 1000 + FREQUENCY_WINDOW_MS);
    expect(after.frequencyWindows![second.key]).toEqual(before.frequencyWindows![second.key]);
    expect(after.draft.tasks[0]!.reportEveryDays).toBe(first.reportEveryDays);
  });
});
