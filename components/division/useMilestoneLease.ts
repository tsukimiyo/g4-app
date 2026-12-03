"use client";

// owner: A | One lease per mounted flow. No token in URL or browser storage.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  acquireMilestoneLease,
  canUseLease,
  errorMessage,
  LEASE_IDLE_MS,
  LEASE_POLL_MS,
  LEASE_RENEW_MS,
  leaseIdleMs,
  releaseMilestoneLease,
  renewMilestoneLease,
  type HeldLease,
} from "./week2-milestone-api";

type LeaseState =
  | { kind: "loading" }
  | { kind: "blocked"; editorName: string }
  | { kind: "held" }
  | { kind: "lost"; message: string }
  | { kind: "error"; message: string }
  | { kind: "finished" };

export function useMilestoneLease(pid: string, mid: string, mock: boolean, mockMemberId: string) {
  const [state, setState] = useState<LeaseState>({ kind: "loading" });
  const controls = useRef<{
    token: () => string | null;
    stop: (finished?: boolean) => void;
  } | null>(null);

  const getToken = useCallback(() => controls.current?.token() ?? null, []);
  const finish = useCallback(() => controls.current?.stop(true), []);

  useEffect(() => {
    const scope = { pid, mid };
    let stopped = false;
    let inFlight = false;
    let lease: HeldLease | null = null;
    let lastActivity = Date.now();
    let nextRequest = 0;

    function release(token: string) {
      if (!mock) void releaseMilestoneLease(scope, token).catch(() => undefined);
    }

    function halt(next?: LeaseState, alreadyActivated = false) {
      if (stopped) return;
      stopped = true;
      if (timer !== undefined) clearInterval(timer);
      const current = lease;
      lease = null;
      if (current && !alreadyActivated) release(current.lockToken);
      if (next) setState(next);
    }

    function token() {
      if (stopped || !lease) return null;
      if (!canUseLease(lease, lastActivity, Date.now())) {
        halt({ kind: "lost", message: "編輯已逾時，請重新進入。" });
        return null;
      }
      return lease.lockToken;
    }

    function activity() {
      // Never let a late click resurrect an expired lease.
      if (token()) lastActivity = Date.now();
    }

    async function tick() {
      if (stopped) return;
      if (lease && !token()) return;
      const now = Date.now();
      if (inFlight || now < nextRequest) return;
      inFlight = true;
      try {
        if (!lease) {
          const result = mock
            ? {
                state: "held" as const,
                milestoneId: mid,
                lockedBy: mockMemberId,
                lockToken: crypto.randomUUID(),
                expiresAt: new Date(now + LEASE_IDLE_MS).toISOString(),
              }
            : await acquireMilestoneLease(scope);
          if (stopped) {
            if (result.state === "held") release(result.lockToken);
            return;
          }
          if (result.state === "blocked") {
            setState({ kind: "blocked", editorName: result.editorName });
            nextRequest = Date.now() + LEASE_POLL_MS;
            return;
          }
          lease = result;
          lastActivity = Date.now();
          if (!token()) return;
          nextRequest = lastActivity + LEASE_RENEW_MS;
          setState({ kind: "held" });
        } else {
          const previous = lease;
          const idle = leaseIdleMs(lastActivity, now);
          if (idle >= LEASE_IDLE_MS) {
            halt({ kind: "lost", message: "2 分鐘未操作，已釋放編輯權。" });
            return;
          }
          const result = mock
            ? {
                ...previous,
                expiresAt: new Date(
                  Math.max(Date.parse(previous.expiresAt), now + LEASE_IDLE_MS - idle),
                ).toISOString(),
              }
            : await renewMilestoneLease(scope, previous, idle);
          if (stopped) return;
          lease = result;
          nextRequest = Date.now() + LEASE_RENEW_MS;
          token();
        }
      } catch (error) {
        if (!stopped) {
          halt(
            lease
              ? { kind: "lost", message: `無法確認編輯權：${errorMessage(error)}` }
              : { kind: "error", message: errorMessage(error) },
          );
        }
      } finally {
        inFlight = false;
      }
    }

    controls.current = {
      token,
      stop: (finished) => halt(finished ? { kind: "finished" } : undefined, Boolean(finished)),
    };
    function pageHide() {
      // A restored bfcache page must acquire a fresh lease.
      halt({ kind: "lost", message: "已離開編輯頁，請重新進入。" });
    }
    function visibilityChanged() {
      if (document.visibilityState === "visible") void tick();
    }
    window.addEventListener("pointerdown", activity);
    window.addEventListener("keydown", activity);
    window.addEventListener("input", activity);
    window.addEventListener("pagehide", pageHide);
    document.addEventListener("visibilitychange", visibilityChanged);
    const timer = setInterval(() => void tick(), 1000);
    // Defer acquisition so Strict Mode's initial setup/cleanup does not take a redundant lease.
    void Promise.resolve().then(tick);
    return () => {
      halt();
      controls.current = null;
      window.removeEventListener("pointerdown", activity);
      window.removeEventListener("keydown", activity);
      window.removeEventListener("input", activity);
      window.removeEventListener("pagehide", pageHide);
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, [pid, mid, mock, mockMemberId]);

  return { state, getToken, finish };
}
