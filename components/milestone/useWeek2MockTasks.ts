"use client";

import { useSyncExternalStore } from "react";
import {
  getSavedMockWeek2Tasks,
  MOCK_WEEK2_CHANGED,
} from "@/components/division/week2-mock-division";

type MockTask = NonNullable<ReturnType<typeof getSavedMockWeek2Tasks>>[number];
function subscribe(callback: () => void) {
  window.addEventListener(MOCK_WEEK2_CHANGED, callback);
  return () => window.removeEventListener(MOCK_WEEK2_CHANGED, callback);
}
const empty = () => "null";
export function useWeek2MockTasks(mid: string, mock: boolean): MockTask[] | null {
  const raw = useSyncExternalStore(
    subscribe,
    () => (mock ? JSON.stringify(getSavedMockWeek2Tasks(mid)) : "null"),
    empty,
  );
  return JSON.parse(raw) as MockTask[] | null;
}
