"use client";

// owner：A（W1）
// STEP 15：支援手動草稿與原本 Mock 分工。
// STEP 17：正式自動儲存及送出確認。

import Link from "next/link";
import { use, useEffect, useRef, useState } from "react";

import { DivisionEditor } from "@/components/division/DivisionEditor";

import {
  loadManualProject,
  loadSavedDraft,
  readDemoManualTasks,
  saveManualDraft,
  writeDemoManualTasks,
  type ManualProject,
} from "@/components/division/manual-draft";

import { DraftWithWarnings, type DraftTask } from "@/lib/schemas/division";

import { validateDivision } from "@/lib/rules/validate-division";
import { todayInTaipei } from "@/lib/time";

import mockDraftJson from "@/mocks/division-draft.json";

const initialData = DraftWithWarnings.parse(mockDraftJson);

type LoadedDivision = {
  project: ManualProject;
  tasks: DraftTask[];
  draftId: string | null;
  isDemo: boolean;
  isManual: boolean;
  locked: boolean;
};

async function loadDivision(
  pid: string,
  source: string | undefined,
  draftId: string | undefined,
): Promise<LoadedDivision> {
  if (pid === "demo") {
    const project = await loadManualProject(pid);

    const isManual = source === "manual";

    return {
      project,
      tasks: isManual ? readDemoManualTasks() : initialData.draft.tasks,
      draftId: null,
      isDemo: true,
      isManual,
      locked: false,
    };
  }

  if (!draftId) {
    throw new Error("未指定草稿，請先從初始分工建立草稿。");
  }

  const [project, draft] = await Promise.all([
    loadManualProject(pid),
    loadSavedDraft(pid, draftId),
  ]);

  return {
    project,
    tasks: draft.tasks,
    draftId: draft.id,
    isDemo: false,
    isManual: draft.source === "manual",
    locked: draft.status !== "draft",
  };
}

export default function Page({
  params,
  searchParams,
}: {
  params: Promise<{ pid: string }>;
  searchParams: Promise<{
    source?: string | string[];
    draftId?: string | string[];
  }>;
}) {
  const { pid } = use(params);
  const query = use(searchParams);

  const source = typeof query.source === "string" ? query.source : undefined;

  const draftId = typeof query.draftId === "string" ? query.draftId : undefined;

  return (
    <DivisionLoader
      key={`${pid}:${source ?? ""}:${draftId ?? ""}`}
      pid={pid}
      source={source}
      draftId={draftId}
    />
  );
}

function DivisionLoader({
  pid,
  source,
  draftId,
}: {
  pid: string;
  source: string | undefined;
  draftId: string | undefined;
}) {
  const [data, setData] = useState<LoadedDivision | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadVersion, setLoadVersion] = useState(0);

  const basePath = `/p/${encodeURIComponent(pid)}/division`;

  useEffect(() => {
    let cancelled = false;

    void loadDivision(pid, source, draftId)
      .then((result) => {
        if (cancelled) return;

        setData(result);
        setError("");
      })
      .catch((err: unknown) => {
        if (cancelled) return;

        setError(err instanceof Error ? err.message : "無法讀取分工草稿。");
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [pid, source, draftId, loadVersion]);

  if (loading) {
    return (
      <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5 text-ink">
        <h1 className="text-2xl font-semibold">分工調整</h1>

        <p role="status" className="text-sm text-ink-muted">
          正在載入分工草稿…
        </p>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5 text-ink">
        <h1 className="text-2xl font-semibold">分工調整</h1>

        <section
          role="alert"
          className="space-y-2 rounded-xl border border-danger bg-danger-soft p-4"
        >
          <p className="text-sm font-medium text-danger">{error || "找不到分工草稿。"}</p>

          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setError("");
              setLoadVersion((previous) => previous + 1);
            }}
            className="rounded-lg border border-line bg-surface px-3 py-2 text-sm"
          >
            重新載入
          </button>
        </section>

        <Link
          href={source === "manual" ? `${basePath}/manual` : `${basePath}/import`}
          className="text-sm text-ink-muted underline"
        >
          返回分工來源
        </Link>
      </main>
    );
  }

  return <DivisionPage data={data} pid={pid} />;
}

function DivisionPage({ data, pid }: { data: LoadedDivision; pid: string }) {
  const { project, isDemo, isManual, draftId, locked } = data;

  const members = project.members;
  const finalDeadline = project.finalDeadline;

  const basePath = `/p/${encodeURIComponent(pid)}/division`;

  // 任務資料的唯一狀態來源。
  const [tasks, setTasks] = useState<DraftTask[]>(data.tasks);

  const [savedTasks, setSavedTasks] = useState<DraftTask[]>(data.tasks);

  // Mock 送出確認。
  const [submitted, setSubmitted] = useState(false);

  // 重設 DivisionEditor 內部狀態。
  const [resetVersion, setResetVersion] = useState(0);

  // 正式草稿暫時使用手動儲存。
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saveMessage, setSaveMessage] = useState("");

  const savingRef = useRef(false);

  const dirty = JSON.stringify(tasks) !== JSON.stringify(savedTasks);

  const today = todayInTaipei();

  const warnings = validateDivision({
    tasks,
    members,
    finalDeadline,
    today,
  });

  const canSubmit =
    tasks.length > 0 && members.length > 0 && warnings.length === 0 && !locked && !saving;

  function handleTasksChange(nextTasks: DraftTask[]) {
    if (locked || savingRef.current) return;

    setTasks(nextTasks);
    setSubmitted(false);
    setSaveMessage("");
    setSaveError("");
  }

  function handleSubmit() {
    // STEP 15 保留原本 Mock 送出。
    // 正式 submit API 留在 STEP 17。
    if (!isDemo || !canSubmit || submitted) return;

    const latestWarnings = validateDivision({
      tasks,
      members,
      finalDeadline,
      today: todayInTaipei(),
    });

    if (latestWarnings.length > 0) {
      setTasks([...tasks]);
      return;
    }

    setSubmitted(true);
  }

  async function handleSave() {
    if (locked || savingRef.current || !dirty) return;

    savingRef.current = true;
    setSaving(true);
    setSaveError("");
    setSaveMessage("");

    try {
      if (isDemo && isManual) {
        writeDemoManualTasks(tasks);

        setSavedTasks(tasks);
        setSaveMessage("Mock 手動分工已暫存。");
      } else if (!isDemo && draftId) {
        const result = await saveManualDraft(draftId, tasks);

        setTasks(result.draft.tasks);
        setSavedTasks(result.draft.tasks);
        setSaveMessage("草稿已儲存，尚未送出全組確認。");
      }
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "草稿儲存失敗。");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function handleReset() {
    if (!isDemo || saving) return;

    setTasks(data.tasks);
    setSubmitted(false);
    setSaveError("");
    setSaveMessage("");
    setResetVersion((previous) => previous + 1);
  }

  return (
    <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5 text-ink">
      {/* 頁面標題 */}
      <header className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">分工調整</h1>

          <span className="shrink-0 rounded-md bg-surface-muted px-2 py-1 text-xs text-ink-muted">
            {isDemo ? "Mock 模式" : "正式草稿"}
          </span>
        </div>

        <p className="text-sm text-ink-muted">
          {submitted ? "已模擬送出確認" : locked ? "草稿已鎖定" : "初步分工｜尚未確認"}
        </p>

        {isManual && <p className="text-xs text-ink-muted">來源：手動輸入分工</p>}
      </header>

      <div className="border-t border-line" />

      {isManual && isDemo && (
        <Link
          href={`${basePath}/manual`}
          onClick={(event) => {
            if (saving || (dirty && !window.confirm("尚有未暫存的修改，確定返回？"))) {
              event.preventDefault();
            }
          }}
          className="inline-block text-sm text-ink-muted underline"
        >
          ← 返回手動輸入
        </Link>
      )}

      {/* Agent 開場訊息 */}
      <section aria-label="Agent 分工說明" className="flex items-start gap-2">
        <div
          aria-hidden="true"
          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-ink text-sm font-semibold text-white"
        >
          A
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-sm font-medium">Agent</p>

          <div className="rounded-xl border border-line bg-surface p-3 text-sm leading-relaxed">
            {submitted ? (
              <p>分工已完成模擬送出。正式的全組確認流程將在 API 串接完成後啟用。</p>
            ) : locked ? (
              <p>這份草稿已無法編輯。</p>
            ) : (
              <p>
                已整理出 {tasks.length} 項任務。
                {warnings.length > 0
                  ? "請確認負責人與截止日期，處理所有分工警告後即可送出全組確認。"
                  : "目前分工沒有警告。"}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* 沿用原本分工核心元件 */}
      <DivisionEditor
        key={resetVersion}
        tasks={tasks}
        members={members}
        warnings={warnings}
        onChange={handleTasksChange}
        readOnly={submitted || locked || saving}
      />

      {/* Mock 送出確認結果 */}
      {submitted && (
        <section role="status" className="space-y-2 rounded-xl border border-ok bg-ok/10 p-4">
          <p className="text-sm font-semibold text-ok">✓ Mock 測試：分工已送出確認</p>

          <p className="text-xs leading-relaxed text-ink-muted">
            目前僅模擬前端送出成功，沒有呼叫 API，也沒有將資料寫入 Supabase。
          </p>

          <button
            type="button"
            onClick={() => setSubmitted(false)}
            className="rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium text-ink"
          >
            返回修改分工
          </button>
        </section>
      )}

      {/* 儲存與送出操作 */}
      {!submitted && !locked && (
        <section className="space-y-3 border-t border-line pt-4">
          {!canSubmit && (
            <p aria-live="polite" className="text-center text-xs text-ink-muted">
              {warnings.length > 0
                ? `尚有 ${warnings.length} 則警告，請先完成分工調整。`
                : saving
                  ? "正在儲存草稿。"
                  : "請至少建立一項任務並確認組員資料。"}
            </p>
          )}

          {saveError && (
            <p
              role="alert"
              className="rounded-lg border border-danger bg-danger-soft p-3 text-sm text-danger"
            >
              {saveError}
            </p>
          )}

          {saveMessage && (
            <p role="status" className="rounded-lg border border-ok bg-ok/10 p-3 text-sm text-ok">
              {saveMessage}
            </p>
          )}

          {/* STEP 15 暫時提供手動儲存 */}
          {(!isDemo || isManual) && (
            <>
              <button
                type="button"
                disabled={!dirty || saving}
                onClick={() => void handleSave()}
                className="w-full rounded-xl border border-line bg-surface px-4 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40"
              >
                {saving ? "正在儲存…" : isDemo ? "暫存手動分工" : "儲存草稿"}
              </button>

              <p className="text-center text-xs text-ink-muted">
                {dirty ? "有尚未儲存的修改" : "目前沒有未儲存的修改"}
              </p>
            </>
          )}

          <button
            type="button"
            onClick={handleSubmit}
            disabled={!canSubmit || !isDemo}
            className="w-full rounded-xl bg-ink px-4 py-3 text-sm font-semibold text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
          >
            送出全組確認
          </button>

          {!isDemo && (
            <p className="text-center text-xs text-ink-muted">
              正式送出與自動儲存功能將於 STEP 17 啟用。
            </p>
          )}
        </section>
      )}

      {/* 保留原本 Mock 開發工具 */}
      {isDemo && (
        <section className="space-y-2 rounded-xl border border-dashed border-line bg-surface-muted p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-ink-muted">開發測試工具</p>

            <button
              type="button"
              disabled={saving}
              onClick={handleReset}
              className="rounded-md border border-line bg-surface px-2 py-1 text-xs text-ink"
            >
              {isManual ? "重設手動草稿" : "重設假資料"}
            </button>
          </div>

          <p className="text-xs leading-relaxed text-ink-muted">
            {isManual
              ? "目前使用本機手動分工資料，未寫入 Supabase。"
              : "目前使用本機 Mock JSON，不需要 API Key。重新整理頁面會恢復初始資料。"}
          </p>

          <p className="text-xs text-ink-muted">驗證方式：正式共用 validateDivision()</p>

          <p className="text-xs text-ink-muted">
            任務：{tasks.length} 項 · 組員：{members.length} 位 · 警告：{warnings.length} 則
          </p>

          <p className="text-xs text-ink-muted">專題最終截止日：{finalDeadline}</p>
        </section>
      )}
    </main>
  );
}
