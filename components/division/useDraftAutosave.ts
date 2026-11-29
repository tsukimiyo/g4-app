"use client";

// owner：A（W1）
// STEP 17：分工草稿自動儲存。

import { useCallback, useEffect, useRef, useState } from "react";

import type { DraftTask } from "@/lib/schemas/division";

export const AUTOSAVE_DELAY = 800;

export type AutosaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

type AutosaveOptions = {
  tasks: DraftTask[];
  initialTasks: DraftTask[];
  enabled: boolean;
  save: (tasks: DraftTask[]) => Promise<DraftTask[]>;
  delay?: number;
};

function serialize(tasks: DraftTask[]) {
  return JSON.stringify(tasks);
}

export function useDraftAutosave({
  tasks,
  initialTasks,
  enabled,
  save,
  delay = AUTOSAVE_DELAY,
}: AutosaveOptions) {
  // 最後一次成功儲存的資料。

  const [savedTasks, setSavedTasks] = useState<DraftTask[]>(initialTasks);

  const savedRef = useRef<DraftTask[]>(initialTasks);

  // 目前最新的編輯內容。

  const latestRef = useRef<DraftTask[]>(tasks);

  const saveRef = useRef(save);

  const enabledRef = useRef(enabled);

  const mountedRef = useRef(false);

  const runningRef = useRef(false);

  const failedRef = useRef(false);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [saving, setSaving] = useState(false);

  const [error, setError] = useState("");

  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);

  const dirty = serialize(tasks) !== serialize(savedTasks);

  // ====================================================
  // 清除尚未執行的計時器
  // ====================================================

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);

      timerRef.current = null;
    }
  }, []);

  // ====================================================
  // 同步最新參數
  // ====================================================

  useEffect(() => {
    latestRef.current = tasks;
  }, [tasks]);

  useEffect(() => {
    saveRef.current = save;
  }, [save]);

  useEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);

  // ====================================================
  // 掛載與卸載
  // ====================================================

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;

      clearTimer();
    };
  }, [clearTimer]);

  // ====================================================
  // 實際儲存
  //
  // 同一時間只允許一個儲存操作。
  // 儲存期間仍可繼續編輯。
  // 新修改會在下一輪儲存。
  // ====================================================

  const saveNow = useCallback(async (): Promise<boolean> => {
    clearTimer();

    if (!mountedRef.current || !enabledRef.current || runningRef.current) {
      return false;
    }

    const snapshot = latestRef.current;

    const unchanged = serialize(snapshot) === serialize(savedRef.current);

    // 若上一輪儲存失敗，
    // 伺服器狀態可能無法確認，
    // 即使內容相同也允許重新儲存。

    if (unchanged && !failedRef.current) {
      setError("");

      return true;
    }

    runningRef.current = true;

    setSaving(true);

    setError("");

    try {
      await saveRef.current(snapshot);

      // 使用實際送出的資料快照，
      // 不以 API 回應覆蓋最新編輯內容。

      savedRef.current = snapshot;

      failedRef.current = false;

      if (mountedRef.current) {
        setSavedTasks(snapshot);

        setLastSavedAt(Date.now());
      }

      return true;
    } catch (err) {
      failedRef.current = true;

      if (mountedRef.current) {
        setError(err instanceof Error ? err.message : "草稿儲存失敗，請重新嘗試。");
      }

      return false;
    } finally {
      runningRef.current = false;

      if (mountedRef.current) {
        setSaving(false);
      }
    }
  }, [clearTimer]);

  // ====================================================
  // Debounce 自動儲存
  // ====================================================

  useEffect(() => {
    clearTimer();

    if (!enabled || !dirty || saving || runningRef.current || failedRef.current) {
      return;
    }

    timerRef.current = setTimeout(() => {
      timerRef.current = null;

      void saveNow();
    }, delay);

    return clearTimer;
  }, [tasks, enabled, dirty, saving, delay, clearTimer, saveNow]);

  // ====================================================
  // 手動重試
  // ====================================================

  const retry = useCallback(async (): Promise<boolean> => {
    return saveNow();
  }, [saveNow]);

  // ====================================================
  // 尚未完成儲存時，
  // 重新整理或離開網站前顯示提醒。
  // ====================================================

  const hasUnsavedChanges = dirty || saving || Boolean(error);

  useEffect(() => {
    if (!enabled || !hasUnsavedChanges) {
      return;
    }

    function handleBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();

      event.returnValue = "";
    }

    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [enabled, hasUnsavedChanges]);

  // ====================================================
  // 目前儲存狀態
  // ====================================================

  const status: AutosaveStatus = !enabled
    ? "idle"
    : saving
      ? "saving"
      : error
        ? "error"
        : dirty
          ? "pending"
          : lastSavedAt !== null
            ? "saved"
            : "idle";

  return {
    status,
    dirty,
    saving,
    error,
    savedTasks,
    lastSavedAt,
    hasUnsavedChanges,
    saveNow,
    retry,
  };
}
