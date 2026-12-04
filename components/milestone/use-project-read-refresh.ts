"use client";
// owner: A | B's production hook plus session-only A mock events.
import { useEffect, useEffectEvent } from "react";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import { MOCK_WEEK2_CHANGED } from "@/components/division/week2-mock-division";
import { projectReadSources } from "./project-live-sources";

export function useProjectReadRefresh(
  pid: string,
  view: Parameters<typeof projectReadSources>[1],
  refresh: () => void,
  enabled = true,
) {
  const demo = pid === "demo" && process.env.NODE_ENV !== "production";
  useLiveRefresh(projectReadSources(pid, view), refresh, { enabled: enabled && !demo });
  const onMock = useEffectEvent(refresh);
  useEffect(() => {
    if (!demo || !enabled) return;
    const listener = () => onMock();
    window.addEventListener(MOCK_WEEK2_CHANGED, listener);
    return () => window.removeEventListener(MOCK_WEEK2_CHANGED, listener);
  }, [demo, enabled]);
}
