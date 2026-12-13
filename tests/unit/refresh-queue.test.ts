import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_WAIT_MS,
  UNKNOWN_DURATION_MS,
  createRefreshQueue,
  type LiveChange,
  type LiveChanges,
} from "@/lib/hooks/refresh-queue";

const change = (table: LiveChange["table"]): LiveChange => ({ table, event: "UPDATE", row: {} });

function setup(result: () => unknown) {
  const runs: LiveChanges[] = [];
  const state = { hidden: false };
  const queue = createRefreshQueue({
    delayMs: 300,
    isHidden: () => state.hidden,
    run: (changes) => {
      runs.push(changes);
      return result();
    },
  });
  return { runs, state, queue };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("createRefreshQueue", () => {
  it("merges a burst into one reload and reports every change", async () => {
    const { runs, queue } = setup(() => Promise.resolve());
    queue.push(change("tasks"));
    queue.push(change("checkins"));
    await vi.advanceTimersByTimeAsync(300);
    expect(runs.map((r) => r?.map((c) => c.table))).toEqual([["tasks", "checkins"]]);
  });

  it("never overlaps reloads and follows up once", async () => {
    let finish = () => {};
    const { runs, queue } = setup(() => new Promise<void>((resolve) => (finish = resolve)));
    queue.push(change("tasks"));
    await vi.advanceTimersByTimeAsync(300);
    for (let i = 0; i < 5; i++) {
      queue.push(change("messages"));
      await vi.advanceTimersByTimeAsync(400);
    }
    expect(runs).toHaveLength(1);
    finish();
    await vi.advanceTimersByTimeAsync(300);
    expect(runs).toHaveLength(2);
    expect(runs[1]).toHaveLength(5);
  });

  it("keeps updating after a failed or stuck reload", async () => {
    const results = [() => Promise.reject(new Error("x")), () => new Promise(() => {}), () => {}];
    const { runs, queue } = setup(() => results.shift()?.());
    queue.push(change("tasks"));
    await vi.advanceTimersByTimeAsync(300);
    queue.push(change("tasks"));
    await vi.advanceTimersByTimeAsync(300);
    expect(runs).toHaveLength(2);
    queue.push(change("tasks"));
    await vi.advanceTimersByTimeAsync(MAX_WAIT_MS + 300);
    expect(runs).toHaveLength(3);
  });

  it("spaces out reloads whose duration is unknown", async () => {
    const { runs, queue } = setup(() => undefined);
    queue.push(change("tasks"));
    await vi.advanceTimersByTimeAsync(300);
    queue.push(change("tasks"));
    await vi.advanceTimersByTimeAsync(UNKNOWN_DURATION_MS);
    expect(runs).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(300);
    expect(runs).toHaveLength(2);
  });

  it("does nothing while hidden, then catches up once", async () => {
    const { runs, state, queue } = setup(() => Promise.resolve());
    state.hidden = true;
    queue.push(change("tasks"));
    queue.push(change("events"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(runs).toHaveLength(0);
    state.hidden = false;
    queue.resume();
    await vi.advanceTimersByTimeAsync(300);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toHaveLength(2);
    queue.resume();
    await vi.advanceTimersByTimeAsync(5000);
    expect(runs).toHaveLength(1);
  });

  it("reloads everything after a reconnect, and stops after unmount", async () => {
    const { runs, queue } = setup(() => Promise.resolve());
    queue.push(change("tasks"));
    queue.push(null);
    await vi.advanceTimersByTimeAsync(300);
    expect(runs).toEqual([null]);
    queue.push(null);
    queue.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(runs).toHaveLength(1);
  });
});
