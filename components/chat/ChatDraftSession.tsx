"use client";

// 聊天室裡展開的分工草稿：全組都能同時改，改完自動儲存並和其他人的修改合併；也負責跑 AI 整理與提交。
// 同步方式見 chat-draft-sync.ts。任務列用 A 的 DivisionEditor。
// owner：E（Week 3 聊天室 agent，設計見 Chat room prototype canvas「Version 2」）
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Avatar, Banner, Button } from "@/components/ui";
import { DivisionEditor } from "@/components/division/DivisionEditor";
import { importMilestoneChat } from "@/components/division/milestone-chat-import";
import { classifyMilestoneWarnings } from "@/components/division/milestone-deadline-warnings";
import {
  canDeleteMilestoneTask,
  isMilestoneEnded,
  isMilestoneTaskReadOnly,
  preserveCompletedDeadlines,
} from "@/components/division/milestone-task-permissions";
import {
  assertImportScope,
  extractMilestoneTranscript,
} from "@/components/division/milestone-transcript";
import {
  activateMilestoneDraft,
  errorMessage,
  openMilestoneDraft,
  saveMilestoneDraft,
  Week2ApiError,
} from "@/components/division/week2-milestone-api";
import { useLiveRefresh } from "@/lib/hooks/use-live-refresh";
import { validateDivision } from "@/lib/rules/validate-division";
import type { DraftTask } from "@/lib/schemas/division";
import type { Week2Draft, Week2DraftWarning } from "@/lib/schemas/week2-division";
import { todayInTaipei } from "@/lib/time";
import { loadEvidence, readSeenDraft, writeSeenDraft, type DraftMember } from "./chat-draft-data";
import {
  initialEdits,
  markConfirmed,
  mergeDrafts,
  mergeVisible,
  observeEdits,
  originalValues,
  reapplyEdits,
  removedTasks,
  sameTasks,
  taskKind,
  type ActiveTask,
  type EditedFields,
  type PickerMilestone,
  type TaskKind,
} from "./chat-draft-model";
import {
  DraftClosedError,
  fetchOpenDraft,
  LeaseCancelledError,
  withMilestoneLease,
} from "./chat-draft-sync";
import { useDraftPresence } from "./use-draft-presence";

type Props = {
  pid: string;
  cid: string;
  milestone: PickerMilestone;
  members: DraftMember[];
  meId: string | null;
  active: ActiveTask[];
  /** 其他組員正在用 AI 整理這份草稿；沒有 = null */
  integratingName: string | null;
  /** 打開後要不要整理聊天室（第一次按、或按「更新草稿」） */
  wantGenerate: boolean;
  /** 開始整理了（父層把 wantGenerate 收回） */
  onGenerateStart: () => void;
  /** 整理結束；message = 失敗或沒有新內容的說明 */
  onGenerateEnd: (message: string | null) => void;
  onBusyChange: (busy: boolean) => void;
  onUnsavedChange: (unsaved: boolean) => void;
  onSubmitted: (draftId: string) => void;
  /** 別人把這份草稿提交了 */
  onClosed: () => void;
  onCollapse: () => void;
};

/** server = 上次從伺服器拿到的草稿；tasks = 畫面上的（可能有還沒存的修改） */
type View = { server: Week2Draft | null; tasks: DraftTask[] };

const SAVE_DELAY_MS = 800;
const RETRY_DELAY_MS = 3000;
const NO_NEW = "沒有新訊息可以整理。";

const KIND_LABEL: Record<TaskKind, { text: string; className: string }> = {
  add: { text: "新增", className: "bg-ok-soft text-ok" },
  edit: { text: "修改", className: "bg-changed text-ink" },
};

export function ChatDraftSession({
  pid,
  cid,
  milestone,
  members,
  meId,
  active,
  integratingName,
  wantGenerate,
  onGenerateStart,
  onGenerateEnd,
  onBusyChange,
  onUnsavedChange,
  onSubmitted,
  onClosed,
  onCollapse,
}: Props) {
  const scope = useMemo(() => ({ pid, mid: milestone.id }), [pid, milestone.id]);
  const activeById = useMemo(() => new Map(active.map((t) => [t.id, t])), [active]);

  const [view, setView] = useState<View>({ server: null, tasks: [] });
  const [job, setJob] = useState<"save" | "generate" | "submit" | null>(null);
  const [blockedBy, setBlockedBy] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [retries, setRetries] = useState(0);
  const [editorPending, setEditorPending] = useState(false);
  const [restPending, setRestPending] = useState(false);
  const [showRest, setShowRest] = useState(false);
  /** 在「沒變的任務」裡剛改過的：先留在原位，不要改到一半跳到上面 */
  const [touchedInRest, setTouchedInRest] = useState<ReadonlySet<string>>(new Set());
  const [evidence, setEvidence] = useState<Awaited<ReturnType<typeof loadEvidence>>>();

  // 非同步流程要讀到最新的值，所以另外放 ref；每次都透過 commit 一起更新
  const current = useRef<View>(view);
  const edited = useRef<EditedFields>({});
  const activeRef = useRef(active);
  const jobRef = useRef<typeof job>(null);
  const gone = useRef(false);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  const commit = useCallback((next: View) => {
    current.current = next;
    setView(next);
  }, []);

  /** 記下組員改過哪些欄位（「更新草稿」時不覆蓋） */
  const trackEdits = useCallback((next: Week2Draft) => {
    const before = current.current.server;
    if (before?.id === next.id) {
      edited.current =
        before.importId === next.importId
          ? observeEdits(before.tasks, next.tasks, edited.current)
          : observeEdits([], next.tasks, edited.current); // AI 整理過：只留下還在的任務
    } else {
      const seen = readSeenDraft(next.id);
      const guess = initialEdits(next.tasks, new Map(activeRef.current.map((t) => [t.id, t])));
      edited.current = !seen
        ? guess
        : seen.importId === next.importId
          ? observeEdits(seen.tasks, next.tasks, seen.edited)
          : { ...guess, ...observeEdits([], next.tasks, seen.edited) };
    }
    writeSeenDraft(next.id, {
      importId: next.importId,
      tasks: next.tasks,
      edited: edited.current,
    });
  }, []);

  /** 伺服器有新版本：跟還沒存的修改合併。local = 這個版本已經包含到哪裡的修改（預設上次的伺服器版本） */
  const receive = useCallback(
    (server: Week2Draft, included?: readonly DraftTask[]) => {
      const { server: before, tasks } = current.current;
      if (before?.id === server.id) {
        const older = Date.parse(server.updatedAt) < Date.parse(before.updatedAt);
        if (older || (server.updatedAt === before.updatedAt && !included)) return;
      }
      trackEdits(server);
      commit({
        server,
        tasks:
          before?.id === server.id
            ? mergeDrafts(included ?? before.tasks, tasks, server.tasks)
            : preserveCompletedDeadlines(
                server.tasks,
                activeRef.current,
                isMilestoneEnded(milestone.endDate, todayInTaipei()),
              ),
      });
    },
    [commit, trackEdits, milestone.endDate],
  );

  // ---------- 讀取：打開時、以及其他人存檔時 ----------
  const refresh = useCallback(async () => {
    try {
      const server = await fetchOpenDraft(scope);
      // 整理／提交中由那邊處理最新版本；儲存中（可能在等編輯權）照樣顯示別人的修改，合併是安全的
      if (gone.current || jobRef.current === "generate" || jobRef.current === "submit") return;
      const known = current.current.server;
      if (server && (!known || known.id === server.id)) receive(server);
      else if (known) onClosed();
      setLoadError("");
    } catch (cause) {
      if (!gone.current) setLoadError(errorMessage(cause));
    }
  }, [scope, receive, onClosed]);
  useEffect(() => {
    void Promise.resolve().then(refresh);
  }, [refresh]);
  useLiveRefresh(
    [{ table: "division_drafts", filter: `milestone_id=eq.${milestone.id}` }],
    () => void refresh(),
  );

  // ---------- 寫入：同一時間只做一件事 ----------
  const start = useCallback((next: NonNullable<typeof job>) => {
    if (jobRef.current !== null) return false;
    jobRef.current = next;
    setJob(next);
    setError("");
    return true;
  }, []);
  const end = useCallback(() => {
    jobRef.current = null;
    if (gone.current) return;
    setJob(null);
    setBlockedBy(null);
  }, []);
  const lease = useMemo(
    () => ({
      onBlocked: (name: string | null) => {
        if (!gone.current) setBlockedBy(name);
      },
      cancelled: () => gone.current,
    }),
    [],
  );

  /** 持有編輯權時：把還沒存的修改併進最新草稿並存起來 */
  const flush = useCallback(
    async (latest: Week2Draft, token: string) => {
      const { server: base, tasks: mine } = current.current;
      if (!base || base.id !== latest.id) {
        receive(latest);
        return latest;
      }
      const merged = mergeDrafts(base.tasks, mine, latest.tasks);
      const saved = sameTasks(merged, latest.tasks)
        ? latest
        : (await saveMilestoneDraft(scope, latest, merged, token)).draft;
      receive(saved, mine);
      return saved;
    },
    [receive, scope],
  );

  const save = useCallback(async () => {
    if (!start("save")) return;
    try {
      await withMilestoneLease(
        scope,
        async (token) => {
          const latest = await fetchOpenDraft(scope);
          if (!latest || latest.id !== current.current.server?.id) throw new DraftClosedError();
          await flush(latest, token);
        },
        lease,
      );
    } catch (cause) {
      if (cause instanceof LeaseCancelledError || gone.current) return;
      if (cause instanceof DraftClosedError) onClosed();
      else {
        setError(`${errorMessage(cause)} 會自動重試。`);
        setRetries((n) => n + 1); // 合併後重存是安全的：已經存進去的修改不會重複
      }
    } finally {
      end();
    }
  }, [start, end, scope, flush, lease, onClosed]);

  const dirty = view.server !== null && !sameTasks(view.tasks, view.server.tasks);
  useEffect(() => {
    if (!dirty || job !== null || integratingName) return;
    const timer = setTimeout(() => void save(), retries > 0 ? RETRY_DELAY_MS : SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [dirty, job, integratingName, retries, save, view.tasks]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const generate = useCallback(async () => {
    if (!start("generate")) return;
    onGenerateStart();
    onBusyChange(true);
    let message: string | null = null;
    try {
      await withMilestoneLease(
        scope,
        async (token) => {
          // 沒有開著的草稿就從生效中的分工複製一份；有的話先把自己的修改存進去
          const before = await flush((await openMilestoneDraft(scope, token)).draft, token);
          const imported = await importMilestoneChat(pid, milestone.id, cid, token);
          const extracted = (await extractMilestoneTranscript(imported.importId, token)).draft;
          const after = assertImportScope(before, extracted, imported.importId);
          // 組員改過的欄位改回組員的版本（AI 只補沒改過的）
          const merged = reapplyEdits(before.tasks, after.tasks, edited.current);
          receive(after);
          if (!sameTasks(merged, after.tasks))
            receive((await saveMilestoneDraft(scope, after, merged, token)).draft);
        },
        lease,
      );
    } catch (cause) {
      if (cause instanceof LeaseCancelledError) return;
      message =
        cause instanceof Week2ApiError && cause.code === "NO_NEW_MESSAGES"
          ? NO_NEW
          : errorMessage(cause);
    } finally {
      end();
      onBusyChange(false);
      if (!gone.current) onGenerateEnd(message);
    }
    if (message) void refresh();
  }, [
    start,
    end,
    onGenerateStart,
    onGenerateEnd,
    onBusyChange,
    scope,
    flush,
    receive,
    refresh,
    pid,
    cid,
    milestone.id,
    lease,
  ]);
  useEffect(() => {
    if (!wantGenerate || job !== null || integratingName) return;
    void Promise.resolve().then(generate);
  }, [wantGenerate, job, integratingName, generate]);

  // ---------- 依據（逐字稿原文） ----------
  const importId = view.server?.importId ?? null;
  const evidenceKey = [...new Set(view.tasks.flatMap((t) => t.evidence))]
    .sort((a, b) => a - b)
    .join();
  useEffect(() => {
    if (!importId || !evidenceKey) return;
    let cancelled = false;
    loadEvidence(importId, evidenceKey.split(",").map(Number))
      .then((map) => {
        if (!cancelled) setEvidence(map);
      })
      .catch(() => undefined); // 依據讀不到不影響編輯，展開時只是看不到原文
    return () => {
      cancelled = true;
    };
  }, [importId, evidenceKey]);

  // ---------- 畫面 ----------
  const tasks = view.tasks;
  const kinds = new Map(tasks.map((t) => [t.key, taskKind(t, activeById)]));
  const rest = tasks.filter((t) => !kinds.get(t.key) || touchedInRest.has(t.key));
  const restKeys = new Set(rest.map((t) => t.key));
  const changed = tasks.filter((t) => !restKeys.has(t.key));
  const removed = removedTasks(tasks, active);
  const count = tasks.filter((t) => kinds.get(t.key)).length + removed.length;

  const today = todayInTaipei();
  const milestoneEnded = isMilestoneEnded(milestone.endDate, today);
  const raw: Week2DraftWarning[] = validateDivision({
    tasks,
    members,
    finalDeadline: milestone.endDate,
    today,
  });
  for (const task of tasks)
    if (task.deadline && task.deadline < milestone.startDate)
      raw.push({ code: "DEADLINE_BEFORE_MILESTONE", taskKey: task.key });
  const { warnings, overdue } = classifyMilestoneWarnings(tasks, active, raw);
  const blocking = warnings.filter((w) => w.code !== "MEMBER_NO_TASK");
  const restWarnings = warnings.filter((w) => w.taskKey && restKeys.has(w.taskKey));
  // 沒變的任務有會擋住提交的問題：一定要讓組員看得到
  const restOpen = showRest || restWarnings.some((w) => blocking.includes(w));

  const others = useDraftPresence(milestone.id, meId);
  const here = members.filter((m) => others.includes(m.id));

  const generating = job === "generate" && blockedBy === null;
  const working = generating || integratingName !== null;
  const readOnly =
    !view.server || job === "generate" || job === "submit" || integratingName !== null;
  const unsaved = dirty || editorPending || restPending;
  useEffect(() => {
    onUnsavedChange(unsaved);
  }, [unsaved, onUnsavedChange]);
  useEffect(() => () => onUnsavedChange(false), [onUnsavedChange]);

  function change(shown: ReadonlySet<string>, next: DraftTask[], inRest: boolean) {
    if (readOnly) return;
    const before = current.current;
    const full = mergeVisible(before.tasks, shown, next);
    const deleted = before.tasks.filter((t) => !full.some((n) => n.key === t.key));
    if (deleted.some((t) => !canDeleteMilestoneTask(t, active))) return;
    const locked = new Map(
      before.tasks
        .filter(
          (t) =>
            t.taskId !== null &&
            isMilestoneTaskReadOnly(activeById.get(t.taskId)?.progress, milestoneEnded),
        )
        .map((t) => [t.key, t]),
    );
    const guarded = preserveCompletedDeadlines(
      full.map((t) => locked.get(t.key) ?? t),
      active,
      milestoneEnded,
    );
    if (inRest) {
      const keys = guarded.filter((t) => shown.has(t.key)).map((t) => t.key);
      const old = new Map(before.tasks.map((t) => [t.key, t]));
      setTouchedInRest(
        (s) =>
          new Set([...s, ...keys.filter((k) => guarded.find((t) => t.key === k) !== old.get(k))]),
      );
    }
    setRetries(0);
    commit({ ...before, tasks: markConfirmed(before.tasks, guarded) });
  }

  async function submit() {
    if (readOnly || unsaved || job !== null || !tasks.length || blocking.length) return;
    if (!window.confirm(`提交後「${milestone.name}」的分工會立即生效，確定嗎？`)) return;
    if (!start("submit")) return;
    try {
      const draftId = await withMilestoneLease(
        scope,
        async (token) => {
          const latest = await fetchOpenDraft(scope);
          const seen = current.current.server;
          if (!latest || latest.id !== seen?.id) throw new DraftClosedError();
          if (!sameTasks(latest.tasks, seen.tasks)) {
            receive(latest);
            return null; // 按下去的同時有人改了：先讓組員看到新的內容
          }
          return (await activateMilestoneDraft(scope, latest, token)).draftId;
        },
        lease,
      );
      if (draftId === null) {
        setError("有人剛改過草稿，確認後再提交。");
      } else {
        writeSeenDraft(draftId, null);
        onSubmitted(draftId);
      }
    } catch (cause) {
      if (cause instanceof LeaseCancelledError) return;
      if (cause instanceof DraftClosedError) onClosed();
      else if (cause instanceof Week2ApiError && cause.code === "DRAFT_HAS_WARNINGS")
        setError("請先處理上方的提醒。");
      else setError(`${errorMessage(cause)} 請先看分工表是否已更新，再重試。`);
    } finally {
      end();
    }
  }

  const editor = {
    coverageTasks: tasks,
    members,
    messagesByIdx: evidence,
    milestoneScoped: true,
    milestoneEnded,
    deadlineRange: {
      min: today > milestone.startDate ? today : milestone.startDate,
      max: milestone.endDate,
    },
    getMilestoneTaskProgress: (task: DraftTask) =>
      task.taskId === null ? 0 : activeById.get(task.taskId)?.progress,
    canDeleteMilestoneTask: (task: DraftTask) => canDeleteMilestoneTask(task, active),
    readOnly,
    taskNote: (task: DraftTask) => {
      const kind = kinds.get(task.key);
      if (!kind) return null;
      const label = KIND_LABEL[kind];
      const before = task.taskId === null ? undefined : activeById.get(task.taskId);
      const old = before ? originalValues(task, before) : {};
      const nameOf = (id: string) => members.find((m) => m.id === id)?.displayName ?? "未知組員";
      return (
        <>
          <span
            className={`mt-1 inline-block rounded-full px-1.5 text-[11px] font-bold ${label.className}`}
          >
            {label.text}
          </span>
          {Object.keys(old).length > 0 && (
            <div className="mt-1 text-xs break-words text-ink-muted">
              {old.title !== undefined && <p>原本名稱：{old.title}</p>}
              {old.assigneeIds !== undefined && (
                <p>原本負責人：{old.assigneeIds.map(nameOf).join("、") || "未指派"}</p>
              )}
              {old.deadline !== undefined && <p>原本截止：{old.deadline}</p>}
            </div>
          )}
        </>
      );
    },
  };

  return (
    <div className="space-y-3">
      {here.length > 0 && (
        <div className="flex items-center gap-2 text-xs text-ink-muted">
          <span className="flex -space-x-1.5">
            {here.map((m) => (
              <Avatar key={m.id} member={m} size="xs" />
            ))}
          </span>
          {here.map((m) => m.displayName).join("、")} 也在看
        </div>
      )}
      {(generating || integratingName) && (
        <p role="status" className="rounded-lg bg-info-soft px-3 py-2 text-sm text-info">
          {generating ? "AI 整理中…" : `${integratingName} 正在用 AI 整理…`}
        </p>
      )}
      {blockedBy && (
        <p role="status" className="rounded-lg bg-warn-soft px-3 py-2 text-sm">
          {blockedBy} 正在編輯，結束後會自動
          {job === "generate" ? "整理" : job === "submit" ? "提交" : "儲存"}。
        </p>
      )}
      {loadError && <Banner tone="danger" title={loadError} />}
      {overdue.length > 0 && (
        <Banner tone="warn" title="既有任務已逾期（不影響送出）">
          {overdue.map((t) => t.title).join("、")}
        </Banner>
      )}
      {!view.server ? (
        !loadError &&
        !generating && (
          <p role="status" className="text-sm text-ink-muted">
            正在打開草稿…
          </p>
        )
      ) : (
        <>
          {changed.length === 0 && !working && tasks.length > 0 && (
            <p className="text-sm text-ink-muted">沒有變動</p>
          )}
          {/* AI 還沒整理完時不要顯示空的清單，看起來會像整理完卻沒有結果 */}
          {(changed.length > 0 || (tasks.length === 0 && !working)) && (
            <div className="rounded-xl bg-surface px-3 pt-3">
              <DivisionEditor
                {...editor}
                tasks={changed}
                warnings={warnings.filter((w) => !restWarnings.includes(w))}
                onPendingChange={setEditorPending}
                onChange={(next) => change(new Set(changed.map((t) => t.key)), next, false)}
              />
            </div>
          )}
          {rest.length > 0 && (
            <>
              <button
                type="button"
                aria-expanded={restOpen}
                className="text-xs font-medium text-ink-muted"
                onClick={() => {
                  setTouchedInRest(new Set());
                  setShowRest(!restOpen);
                }}
              >
                {restOpen ? "▾" : "▸"} 沒變的 {rest.length} 項任務
              </button>
              {restOpen && (
                <div className="rounded-xl bg-surface px-3 pt-3">
                  <DivisionEditor
                    {...editor}
                    tasks={rest}
                    warnings={restWarnings}
                    onPendingChange={setRestPending}
                    onChange={(next) => change(restKeys, next, true)}
                  />
                </div>
              )}
            </>
          )}
          {removed.length > 0 && (
            <p className="text-xs text-ink-muted">
              提交後會刪除：{removed.map((t) => t.title).join("、")}
            </p>
          )}
        </>
      )}
      {error && (
        <Banner tone="danger" title="操作未完成">
          {error}
        </Banner>
      )}
      {view.server && !working && (
        <p role="status" className="text-xs text-ink-muted">
          {job === "save" && !blockedBy ? "儲存中…" : dirty ? "還沒儲存" : "已儲存"}
        </p>
      )}
      <div className="flex gap-2">
        <Button variant="ghost" disabled={generating || job === "submit"} onClick={onCollapse}>
          收起
        </Button>
        <Button
          className="flex-1"
          loading={job === "submit"}
          disabled={
            readOnly ||
            unsaved ||
            job !== null ||
            !tasks.length ||
            blocking.length > 0 ||
            count === 0
          }
          onClick={() => void submit()}
        >
          提交到分工表（{count} 項）
        </Button>
      </div>
    </div>
  );
}
