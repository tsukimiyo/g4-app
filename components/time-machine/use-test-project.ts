"use client";

// owner: D | 這個專題是不是測試專題、已經快轉多久（時光機面板與頁面上方的提示共用）
import { useCallback, useEffect, useState } from "react";
import { isMilestoneDemo } from "@/components/milestone/milestone-data";
import { createClient } from "@/lib/supabase/client";

export const TIME_TRAVEL_EVENT = "g4:time-travel";

export type TestProjectState = { isTest: boolean; timeShiftMinutes: number };

export function useTestProject(pid: string): TestProjectState | null {
  const [state, setState] = useState<TestProjectState | null>(null);
  const load = useCallback(() => {
    if (isMilestoneDemo(pid)) return;
    void createClient()
      .from("projects")
      .select("is_test, time_shift_minutes")
      .eq("id", pid)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setState({ isTest: data.is_test, timeShiftMinutes: data.time_shift_minutes });
      });
  }, [pid]);
  useEffect(() => {
    load();
    window.addEventListener(TIME_TRAVEL_EVENT, load);
    return () => window.removeEventListener(TIME_TRAVEL_EVENT, load);
  }, [load]);
  return state;
}
