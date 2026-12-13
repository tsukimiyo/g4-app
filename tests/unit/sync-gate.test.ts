import { describe, expect, it } from "vitest";
import { createSyncGate } from "@/lib/events/sync-gate";

function setup() {
  const clock = { now: 0 };
  const calls: { pid: string; resolve: () => void; reject: (e: Error) => void }[] = [];
  const gate = createSyncGate(
    (pid) => new Promise<void>((resolve, reject) => calls.push({ pid, resolve, reject })),
    { ttlMs: 15_000, now: () => clock.now },
  );
  return { clock, calls, gate };
}

describe("createSyncGate", () => {
  it("shares one run between simultaneous readers, per project", async () => {
    const { calls, gate } = setup();
    const readers = [gate.ensureFresh("a"), gate.ensureFresh("a"), gate.ensureFresh("b")];
    expect(calls.map((c) => c.pid)).toEqual(["a", "b"]);
    calls.forEach((c) => c.resolve());
    await Promise.all(readers);
  });

  it("reuses a recent run and reruns after the ttl", async () => {
    const { clock, calls, gate } = setup();
    const first = gate.ensureFresh("a");
    calls[0]!.resolve();
    await first;
    clock.now = 14_999;
    await gate.ensureFresh("a");
    expect(calls).toHaveLength(1);
    clock.now = 15_000;
    void gate.ensureFresh("a");
    expect(calls).toHaveLength(2);
  });

  it("a write always gets a run that started after it, and readers wait for that run", async () => {
    const { calls, gate } = setup();
    void gate.ensureFresh("a");
    const write = gate.request("a");
    const secondWrite = gate.request("a");
    let read = false;
    const reader = gate.ensureFresh("a").then(() => (read = true));
    calls[0]!.resolve();
    await new Promise((r) => setTimeout(r));
    expect(calls).toHaveLength(2);
    expect(read).toBe(false);
    calls[1]!.resolve();
    await Promise.all([write, secondWrite, reader]);
    expect(calls).toHaveLength(2);
  });

  it("retries after a failure", async () => {
    const { calls, gate } = setup();
    const failed = gate.ensureFresh("a");
    calls[0]!.reject(new Error("db"));
    await expect(failed).rejects.toThrow("db");
    void gate.ensureFresh("a");
    expect(calls).toHaveLength(2);
  });
});
