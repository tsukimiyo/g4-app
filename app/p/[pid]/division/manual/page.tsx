"use client";

// owner：A（W1）
// STEP 15：手動輸入分工及建立草稿。
// STEP 15.11：增加重複任務名稱檢查。

import { BackToProject } from "@/components/division/BackToProject";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useRef, useState } from "react";

import {
  assertUniqueTaskTitle,
  assertUniqueTaskTitles,
  buildManualTask,
  createManualDraft,
  loadManualProject,
  readDemoManualTasks,
  saveManualDraft,
  writeDemoManualTasks,
  type ManualProject,
} from "@/components/division/manual-draft";

import type { DraftTask } from "@/lib/schemas/division";
import { todayInTaipei } from "@/lib/time";

export default function Page({ params }: { params: Promise<{ pid: string }> }) {
  const { pid } = use(params);

  return <ManualPage key={pid} pid={pid} />;
}

function ManualPage({ pid }: { pid: string }) {
  const router = useRouter();

  const basePath = `/p/${encodeURIComponent(pid)}/division`;
  const isDemo = pid === "demo";

  const [project, setProject] = useState<ManualProject | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [loadVersion, setLoadVersion] = useState(0);

  const [tasks, setTasks] = useState<DraftTask[]>([]);

  const [title, setTitle] = useState("");
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [deadline, setDeadline] = useState("");

  const [editingKey, setEditingKey] = useState<string | null>(null);

  const [formError, setFormError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);

  const draftIdRef = useRef<string | null>(null);
  const savingRef = useRef(false);

  const [draftId, setDraftId] = useState<string | null>(null);

  const titleRef = useRef<HTMLInputElement>(null);

  const today = todayInTaipei();

  const hasPendingInput =
    title.trim().length > 0 || memberIds.length > 0 || deadline !== "" || editingKey !== null;

  // 檢查目前清單是否存在重複名稱。
  // 用於恢復舊暫存資料的情況。
  const titleCounts = new Map<string, number>();

  for (const task of tasks) {
    const normalizedTitle = task.title.trim();

    titleCounts.set(normalizedTitle, (titleCounts.get(normalizedTitle) ?? 0) + 1);
  }

  const duplicateTitles = [...titleCounts.entries()]
    .filter(([, count]) => count > 1)
    .map(([taskTitle]) => taskTitle);

  const hasDuplicateTitles = duplicateTitles.length > 0;

  useEffect(() => {
    let cancelled = false;

    void loadManualProject(pid)
      .then((result) => {
        if (cancelled) return;

        setProject(result);
        setLoadError("");
      })
      .catch((error: unknown) => {
        if (cancelled) return;

        setLoadError(error instanceof Error ? error.message : "無法載入專題資料。");
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [pid, loadVersion]);

  function resetForm() {
    setTitle("");
    setMemberIds([]);
    setDeadline("");
    setEditingKey(null);
    setFormError("");
  }

  function toggleMember(memberId: string) {
    setMemberIds((previous) =>
      previous.includes(memberId)
        ? previous.filter((item) => item !== memberId)
        : [...previous, memberId],
    );

    setFormError("");
  }

  function handleAddTask() {
    if (!project || saving) return;

    setFormError("");
    setSaveError("");

    try {
      const task = buildManualTask(
        {
          title,
          memberIds,
          deadline,
        },
        project.members,
        project.finalDeadline,
        todayInTaipei(),
        editingKey ?? undefined,
      );

      // 新增時檢查全部任務。
      // 修改時排除正在修改的任務。
      assertUniqueTaskTitle(task.title, tasks, editingKey);

      if (editingKey !== null) {
        setTasks((previous) => previous.map((item) => (item.key === editingKey ? task : item)));
      } else {
        setTasks((previous) => [...previous, task]);
      }

      resetForm();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "無法建立任務。");
    }
  }

  function handleEditTask(task: DraftTask) {
    if (saving) return;

    if (hasPendingInput) {
      setFormError("請先加入或取消目前輸入的任務，再修改其他任務。");
      return;
    }

    setEditingKey(task.key);
    setTitle(task.title);
    setMemberIds(task.assignees.map((assignee) => assignee.memberId));
    setDeadline(task.deadline ?? "");
    setFormError("");
    setSaveError("");

    titleRef.current?.focus();
    titleRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }

  function handleRemoveTask(taskKey: string) {
    if (saving) return;

    setTasks((previous) => previous.filter((task) => task.key !== taskKey));

    if (editingKey === taskKey) {
      resetForm();
    }

    setFormError("");
    setSaveError("");
  }

  function handleRetryLoad() {
    setLoading(true);
    setLoadError("");
    setLoadVersion((previous) => previous + 1);
  }

  function handleRestoreDemo() {
    try {
      const saved = readDemoManualTasks();

      // 舊資料即使有重複名稱，也允許恢復，
      // 但必須修正才能繼續。
      setTasks(saved);
      resetForm();
      setSaveError("");
    } catch {
      setSaveError("目前沒有可恢復的手動分工資料。");
    }
  }

  async function handleContinue() {
    if (!project || tasks.length === 0 || hasPendingInput || savingRef.current) {
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setSaveError("");

    try {
      // 最終檢查整份任務清單，防止重複名稱流入下一頁。
      assertUniqueTaskTitles(tasks);

      const validatedTasks = tasks.map((task) =>
        buildManualTask(
          {
            title: task.title,
            memberIds: task.assignees.map((assignee) => assignee.memberId),
            deadline: task.deadline ?? "",
          },
          project.members,
          project.finalDeadline,
          todayInTaipei(),
          task.key,
        ),
      );

      if (isDemo) {
        writeDemoManualTasks(validatedTasks);

        router.push(`${basePath}/edit?source=manual`);
        return;
      }

      let did = draftIdRef.current;

      if (!did) {
        const result = await createManualDraft(pid);

        did = result.draft.id;

        draftIdRef.current = did;
        setDraftId(did);
      }

      await saveManualDraft(did, validatedTasks);

      router.push(`${basePath}/edit?draftId=${encodeURIComponent(did)}`);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "草稿儲存失敗，請稍後再試。");

      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5 text-ink">
      <BackToProject
        pid={pid}
        disabled={saving}
        canLeave={() =>
          !(tasks.length > 0 || hasPendingInput) ||
          window.confirm("返回後，目前尚未儲存的輸入內容將會消失。確定返回？")
        }
      />
      {/* 頁首 */}
      <header className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">手動輸入分工</h1>

          {isDemo && (
            <span className="shrink-0 rounded-md bg-surface-muted px-2 py-1 text-xs text-ink-muted">
              Mock 模式
            </span>
          )}
        </div>

        <p className="text-sm text-ink-muted">{project?.teamName ?? "載入專題資料"}</p>
      </header>

      <div className="border-t border-line" />

      <Link
        href={`${basePath}/import`}
        aria-disabled={saving}
        onClick={(event) => {
          if (saving) {
            event.preventDefault();
            return;
          }

          if (
            (tasks.length > 0 || hasPendingInput) &&
            !window.confirm("返回後，目前尚未儲存的輸入內容將會消失。確定返回？")
          ) {
            event.preventDefault();
          }
        }}
        className="inline-block text-sm font-medium text-ink-muted"
      >
        ← 返回來源選擇
      </Link>

      {loading && (
        <section role="status" className="rounded-xl border border-line p-4 text-sm text-ink-muted">
          正在載入專題及組員資料…
        </section>
      )}

      {loadError && (
        <section
          role="alert"
          className="space-y-3 rounded-xl border border-danger bg-danger-soft p-4"
        >
          <p className="text-sm font-medium text-danger">{loadError}</p>

          <button
            type="button"
            onClick={handleRetryLoad}
            className="rounded-lg border border-line bg-surface px-3 py-2 text-sm"
          >
            重新載入
          </button>
        </section>
      )}

      {!loading && project && !loadError && (
        <>
          {/* 任務輸入表單 */}
          <form
            className="space-y-4 rounded-xl border border-line bg-surface p-4"
            onSubmit={(event) => {
              event.preventDefault();
              handleAddTask();
            }}
          >
            {editingKey !== null && (
              <p className="rounded-lg bg-surface-muted p-2 text-sm font-medium">正在修改任務</p>
            )}

            {/* 任務名稱 */}
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="manual-title" className="text-sm text-ink-muted">
                  任務名稱
                </label>

                <span className="text-xs text-ink-muted">{title.length}/40</span>
              </div>

              <input
                ref={titleRef}
                id="manual-title"
                type="text"
                maxLength={40}
                value={title}
                disabled={saving}
                placeholder="例如：錄 demo 影片"
                onChange={(event) => {
                  setTitle(event.target.value);
                  setFormError("");
                }}
                className="w-full rounded-lg border border-line bg-surface px-3 py-3 text-base outline-none focus:border-ink disabled:opacity-40"
              />

              <p className="text-xs text-ink-muted">任務名稱不可與已輸入的任務重複。</p>
            </div>

            {/* 負責人 */}
            <fieldset disabled={saving} className="space-y-2">
              <legend className="text-sm text-ink-muted">負責人</legend>

              <div className="flex flex-wrap gap-2">
                {project.members.map((member) => {
                  const selected = memberIds.includes(member.id);

                  return (
                    <button
                      key={member.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleMember(member.id)}
                      className={`min-h-9 break-all rounded-md border px-3 py-2 text-sm font-medium transition-colors ${
                        selected
                          ? "border-ink bg-ink text-white"
                          : "border-line bg-surface text-ink"
                      }`}
                    >
                      {member.displayName}
                    </button>
                  );
                })}
              </div>

              <p className="text-xs text-ink-muted">
                可選擇多位負責人，目前已選 {memberIds.length} 位。
              </p>
            </fieldset>

            {/* 截止日 */}
            <div className="space-y-1">
              <label htmlFor="manual-deadline" className="block text-sm text-ink-muted">
                截止日
              </label>

              <input
                id="manual-deadline"
                type="date"
                value={deadline}
                min={today}
                max={project.finalDeadline}
                disabled={saving}
                onChange={(event) => {
                  setDeadline(event.target.value);
                  setFormError("");
                }}
                className="block w-full min-w-0 rounded-lg border border-line bg-surface px-3 py-3 text-base outline-none focus:border-ink"
              />

              <p className="text-xs text-ink-muted">專題最終截止日：{project.finalDeadline}</p>
            </div>

            {formError && (
              <p
                role="alert"
                className="break-all rounded-lg border border-danger bg-danger-soft p-3 text-sm text-danger"
              >
                {formError}
              </p>
            )}

            {/* 表單操作 */}
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium disabled:opacity-40"
              >
                {editingKey !== null ? "儲存修改" : "＋ 加入"}
              </button>

              {hasPendingInput && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={resetForm}
                  className="rounded-lg border border-line px-3 py-2 text-sm text-ink-muted disabled:opacity-40"
                >
                  {editingKey !== null ? "取消修改" : "清除輸入"}
                </button>
              )}
            </div>
          </form>

          {/* 已輸入清單 */}
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm text-ink-muted">已輸入 {tasks.length} 項</h2>

              {isDemo && tasks.length === 0 && !hasPendingInput && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleRestoreDemo}
                  className="text-xs text-ink-muted underline"
                >
                  恢復上次 Mock 分工
                </button>
              )}
            </div>

            {/* 舊暫存資料的重複名稱提醒 */}
            {hasDuplicateTitles && (
              <section
                role="alert"
                className="space-y-2 rounded-xl border border-danger bg-danger-soft p-3"
              >
                <p className="text-sm font-semibold text-danger">任務名稱重複</p>

                <p className="text-sm text-ink">請先修改或刪除下列重複任務：</p>

                <ul className="list-disc space-y-1 pl-5 text-sm text-danger">
                  {duplicateTitles.map((taskTitle) => (
                    <li key={taskTitle} className="break-all">
                      {taskTitle}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {tasks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-line p-5 text-center text-sm text-ink-muted">
                尚未加入任務，請使用上方表單新增。
              </div>
            ) : (
              <div className="divide-y divide-dashed divide-line rounded-xl border border-line bg-surface px-3">
                {tasks.map((task) => (
                  <article key={task.key} className="space-y-2 py-3">
                    <div className="flex items-start justify-between gap-3">
                      {/* 任務名稱及日期：左側 */}
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="break-all text-sm font-semibold">{task.title}</p>

                        <p className="text-xs text-ink-muted">截止 {task.deadline ?? "尚未設定"}</p>

                        {duplicateTitles.includes(task.title.trim()) && (
                          <p className="text-xs font-medium text-danger">名稱重複</p>
                        )}
                      </div>

                      {/* 負責人：右側，每兩人換行 */}
                      <div className="grid max-w-[56%] shrink-0 grid-cols-2 justify-items-end gap-x-2 gap-y-1">
                        {task.assignees.map((assignee, index) => {
                          const member = project.members.find(
                            (item) => item.id === assignee.memberId,
                          );

                          const lastOdd =
                            task.assignees.length % 2 === 1 && index === task.assignees.length - 1;

                          return (
                            <span
                              key={assignee.memberId}
                              className={`flex min-w-0 items-center justify-end gap-1 ${
                                lastOdd ? "col-span-2" : ""
                              }`}
                            >
                              <span
                                aria-hidden="true"
                                style={{
                                  backgroundColor: member?.color,
                                }}
                                className="flex size-5 shrink-0 items-center justify-center rounded-full bg-surface-muted text-[10px] font-medium text-white"
                              >
                                {member?.displayName.slice(0, 1) ?? "?"}
                              </span>

                              <span className="min-w-0 break-all text-right text-xs font-medium">
                                {member?.displayName ?? "未知組員"}
                              </span>
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleEditTask(task)}
                        className="rounded-md border border-line px-3 py-1.5 text-xs disabled:opacity-40"
                      >
                        修改
                      </button>

                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleRemoveTask(task.key)}
                        className="rounded-md border border-line px-3 py-1.5 text-xs text-danger disabled:opacity-40"
                      >
                        刪除
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          {/* 儲存及跳轉 */}
          <section className="space-y-3 border-t border-line pt-4">
            {saveError && (
              <div
                role="alert"
                className="space-y-1 rounded-lg border border-danger bg-danger-soft p-3"
              >
                <p className="text-sm font-medium text-danger">{saveError}</p>

                {draftId ? (
                  <p className="text-xs text-ink-muted">草稿已建立，重新操作會使用同一份草稿。</p>
                ) : (
                  !isDemo && (
                    <p className="text-xs text-ink-muted">
                      若建立草稿時網路中斷，請先確認伺服器是否已建立草稿。
                    </p>
                  )
                )}
              </div>
            )}

            {hasPendingInput && (
              <p className="text-center text-xs text-ink-muted">請先完成或清除目前的任務輸入。</p>
            )}

            {hasDuplicateTitles && (
              <p className="text-center text-xs font-medium text-danger">
                請先處理所有重複任務名稱。
              </p>
            )}

            {tasks.length === 0 && !hasPendingInput && (
              <p className="text-center text-xs text-ink-muted">請至少加入一項任務。</p>
            )}

            <button
              type="button"
              disabled={tasks.length === 0 || hasPendingInput || hasDuplicateTitles || saving}
              onClick={() => void handleContinue()}
              className="w-full rounded-xl bg-ink px-4 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? "正在儲存分工…" : "完成，進入分工調整"}
            </button>

            <p className="text-center text-xs leading-relaxed text-ink-muted">
              {isDemo
                ? "Mock 模式：僅暫存於目前瀏覽器分頁，不會寫入資料庫。"
                : "將建立並儲存正式草稿，尚未送出全組確認。"}
            </p>
          </section>
        </>
      )}
    </main>
  );
}
