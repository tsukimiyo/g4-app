"use client";

// owner：A（W1）
// STEP 18：全組確認、提出修改及確認結果顯示。

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useRef, useState } from "react";

import { Avatar } from "@/components/ui/Avatar";
import { Banner } from "@/components/ui/Banner";
import { Button, buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Tag } from "@/components/ui/Tag";
import { writeDemoFrequencySnapshot } from "@/components/division/frequency";

import {
  applyDemoConfirmation,
  confirmDivisionDraft,
  getConfirmationProgress,
  getMemberConfirmation,
  loadConfirmationData,
  loadDemoConfirmationData,
  type ConfirmationData,
  type MemberConfirmationResult,
} from "@/components/division/confirm-draft";

import type { ConfirmInput } from "@/lib/schemas/api";
import type { DraftTask } from "@/lib/schemas/division";

// ======================================================
// 型別
// ======================================================

type PageProps = {
  params: Promise<{
    pid: string;
  }>;
  searchParams: Promise<{
    draftId?: string | string[];
    source?: string | string[];
  }>;
};

type ConfirmationPageProps = {
  pid: string;
  draftId?: string;
  source?: string;
};

type TaskListProps = {
  tasks: DraftTask[];
  data: ConfirmationData;
  personal?: boolean;
};

// ======================================================
// 共用工具
// ======================================================

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "發生未知錯誤，請稍後再試。";
}

function ConfirmationTag({ result }: { result: MemberConfirmationResult }) {
  switch (result) {
    case "confirmed":
      return <Tag tone="ok">已確認</Tag>;

    case "change_requested":
      return <Tag tone="warn">提出修改</Tag>;

    default:
      return <Tag tone="pending">等待確認</Tag>;
  }
}

// ======================================================
// 任務清單
// ======================================================

function TaskList({ tasks, data, personal = false }: TaskListProps) {
  if (tasks.length === 0) {
    return (
      <p className="py-3 text-sm text-ink-muted">
        {personal ? "目前沒有分配給你的任務。" : "目前沒有分工任務。"}
      </p>
    );
  }

  return (
    <div className="divide-y divide-line">
      {tasks.map((task) => {
        const assignees = personal
          ? task.assignees.filter((assignee) => assignee.memberId === data.currentMemberId)
          : task.assignees;

        return (
          <div key={task.key} className="space-y-2 py-3 first:pt-0 last:pb-0">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-bold">{task.title}</p>

                <p className="mt-1 text-xs text-ink-muted">
                  截止：
                  {task.deadline ?? "尚未設定"}
                </p>
              </div>

              {task.assignees.length > 1 && <Tag>共同負責</Tag>}
            </div>

            {assignees.length === 0 ? (
              <p className="text-xs text-warn">尚未指派負責人</p>
            ) : (
              <div className="space-y-1.5">
                {assignees.map((assignee) => {
                  const member = data.project.members.find((item) => item.id === assignee.memberId);

                  return (
                    <div
                      key={assignee.memberId}
                      className="flex items-center justify-between gap-3"
                    >
                      <span className="min-w-0 flex-1 break-words text-xs text-ink-muted">
                        {assignee.part || (personal ? "負責此項任務" : "")}
                      </span>

                      <div className="flex min-w-0 items-center justify-end gap-1.5">
                        {member && <Avatar member={member} size="xs" />}

                        <span className="break-words text-right text-xs font-medium">
                          {member?.displayName ?? "未知組員"}

                          {assignee.memberId === data.currentMemberId && "（我）"}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ======================================================
// 頁面入口
// ======================================================

export default function Page({ params, searchParams }: PageProps) {
  const { pid } = use(params);
  const query = use(searchParams);

  const draftId = typeof query.draftId === "string" ? query.draftId : undefined;

  const source = typeof query.source === "string" ? query.source : undefined;

  return (
    <ConfirmationPage
      key={`${pid}:${draftId ?? ""}:${source ?? ""}`}
      pid={pid}
      draftId={draftId}
      source={source}
    />
  );
}

// ======================================================
// 全組確認頁
// ======================================================

function ConfirmationPage({ pid, draftId, source }: ConfirmationPageProps) {
  const router = useRouter();

  const [data, setData] = useState<ConfirmationData | null>(null);

  const [loading, setLoading] = useState(true);

  const [loadError, setLoadError] = useState("");

  const [actionError, setActionError] = useState("");

  const [notice, setNotice] = useState("");

  const [loadVersion, setLoadVersion] = useState(0);

  const [submitting, setSubmitting] = useState(false);

  const [showChangeForm, setShowChangeForm] = useState(false);

  const [comment, setComment] = useState("");

  const [showAllTasks, setShowAllTasks] = useState(false);

  const [reloadRequired, setReloadRequired] = useState(false);

  const submittingRef = useRef(false);

  const basePath = `/p/${encodeURIComponent(pid)}/division`;

  const projectPath = `/p/${encodeURIComponent(pid)}`;

  // ====================================================
  // 初始資料讀取
  // ====================================================

  useEffect(() => {
    let cancelled = false;

    const request =
      pid === "demo"
        ? loadDemoConfirmationData(source, draftId)
        : loadConfirmationData(pid, draftId);

    void request
      .then((result) => {
        if (cancelled) {
          return;
        }

        setData(result);
        setLoadError("");
        setReloadRequired(false);
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }

        setData(null);
        setLoadError(getErrorMessage(error));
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

  // ====================================================
  // 重新載入
  // ====================================================

  function handleRefresh() {
    if (submittingRef.current) {
      return;
    }

    if (comment.trim() && !window.confirm("尚未送出修改原因，確定重新載入？")) {
      return;
    }

    setComment("");
    setShowChangeForm(false);
    setActionError("");
    setLoadError("");
    setNotice("");
    setLoading(true);

    setLoadVersion((previous) => previous + 1);
  }

  // ====================================================
  // 確認及提出修改
  // ====================================================

  async function handleConfirmation(input: ConfirmInput) {
    if (!data || data.draft.status !== "pending" || submittingRef.current || reloadRequired) {
      return;
    }

    const currentConfirmation = getMemberConfirmation(data, data.currentMemberId);

    if (input.result === "confirmed" && currentConfirmation.result === "confirmed") {
      return;
    }

    if (input.result === "change_requested") {
      const reason = input.comment.trim();

      if (reason.length === 0 || reason.length > 200) {
        setActionError("請填寫 1～200 字的修改原因。");

        return;
      }
    }

    const accepted = window.confirm(
      input.result === "confirmed"
        ? "確定同意目前的分工內容？"
        : "確定提出修改？草稿將退回編輯，原有確認票將重新計算。",
    );

    if (!accepted) {
      return;
    }

    submittingRef.current = true;

    setSubmitting(true);
    setActionError("");
    setNotice("");

    try {
      // Mock 模式只更新目前頁面的模擬資料，
      // 不呼叫正式 API。
      if (data.isDemo) {
        const nextData = applyDemoConfirmation(data, input);

        if (nextData.draft.status === "active") {
          writeDemoFrequencySnapshot(nextData);
        }

        setData(nextData);

        setNotice(
          nextData.draft.status === "active"
            ? "全組已完成模擬確認，可以設定回報頻率。"
            : input.result === "confirmed"
              ? "已完成模擬確認。"
              : "已提出修改，草稿已退回。",
        );

        setComment("");
        setShowChangeForm(false);

        return;
      }

      // 正式模式：所有寫入透過 C 的 API。
      const result = await confirmDivisionDraft(data.draft.id, input);

      // API 已成功回傳，再重新讀取完整確認紀錄。
      try {
        const latestData = await loadConfirmationData(pid, data.draft.id);

        setData(latestData);

        setNotice(
          latestData.draft.status === "active"
            ? "全組已完成確認，分工正式生效。"
            : input.result === "confirmed"
              ? "已完成分工確認。"
              : "已提出修改，草稿已退回。",
        );

        // 以重新讀取的最新狀態為準。
        // 只有正式生效才前往回報頻率設定。
        if (latestData.draft.status === "active") {
          router.push(`${basePath}/frequency?draftId=${encodeURIComponent(latestData.draft.id)}`);
        }
      } catch {
        // 寫入成功但重新讀取失敗，
        // 不允許直接重複送出。
        setReloadRequired(true);

        setNotice(
          result.status === "active"
            ? "分工已正式生效。"
            : result.status === "draft"
              ? "修改要求已送出。"
              : "確認操作已成功。",
        );

        setActionError("操作已成功，但無法重新讀取最新狀態，請重新整理。");
      }

      setComment("");
      setShowChangeForm(false);
    } catch (error: unknown) {
      setActionError(getErrorMessage(error));

      // 若發生網路中斷、草稿狀態變更等情況，
      // 先重新取得資料，避免重複送出。
      if (!data.isDemo) {
        setReloadRequired(true);
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  // ====================================================
  // Mock 組員身分切換
  // ====================================================

  function handleDemoMemberChange(memberId: string) {
    if (!data?.isDemo || submittingRef.current) {
      return;
    }

    if (!data.project.members.some((member) => member.id === memberId)) {
      return;
    }

    if (comment.trim() && !window.confirm("尚未送出修改原因，確定切換組員？")) {
      return;
    }

    setData({
      ...data,
      currentMemberId: memberId,
    });

    setComment("");
    setShowChangeForm(false);
    setActionError("");
    setNotice("");
  }

  // ====================================================
  // Loading
  // ====================================================

  if (loading) {
    return (
      <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5">
        <h1 className="text-xl font-bold">全組確認</h1>

        <Card>
          <div
            role="status"
            className="flex items-center justify-center gap-2 py-8 text-sm text-ink-muted"
          >
            <span
              aria-hidden="true"
              className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent"
            />
            正在讀取分工確認資料…
          </div>
        </Card>
      </main>
    );
  }

  // ====================================================
  // 讀取失敗
  // ====================================================

  if (loadError || !data) {
    return (
      <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5">
        <h1 className="text-xl font-bold">全組確認</h1>

        <Banner tone="danger" title="無法讀取確認資料">
          {loadError || "找不到可查看的分工草稿。"}
        </Banner>

        <Button block onClick={handleRefresh}>
          重新載入
        </Button>

        <Link
          href={`${basePath}/import`}
          className={buttonClass({
            variant: "ghost",
            block: true,
          })}
        >
          返回初始分工
        </Link>

        <Link href={projectPath} className="block text-center text-sm text-ink-muted underline">
          返回專題首頁
        </Link>
      </main>
    );
  }

  // ====================================================
  // 顯示資料
  // ====================================================

  const { project, draft, isDemo } = data;

  const currentMember = project.members.find((member) => member.id === data.currentMemberId);

  const currentConfirmation = getMemberConfirmation(data, data.currentMemberId);

  const progress = getConfirmationProgress(data);

  const personalTasks = draft.tasks.filter((task) =>
    task.assignees.some((assignee) => assignee.memberId === data.currentMemberId),
  );

  const changeRequests = data.confirmations.filter(
    (confirmation) => confirmation.result === "change_requested",
  );

  const isPending = draft.status === "pending";

  const isActive = draft.status === "active";

  const isDraft = draft.status === "draft";

  const isSuperseded = draft.status === "superseded";

  const canConfirm =
    isPending && !submitting && !reloadRequired && currentConfirmation.result !== "confirmed";

  const canRequestChange = isPending && !submitting && !reloadRequired;

  const editQuery = new URLSearchParams();

  if (!isDemo) {
    editQuery.set("draftId", draft.id);
  } else {
    if (source) {
      editQuery.set("source", source);
    }

    if (draftId) {
      editQuery.set("draftId", draftId);
    }
  }

  const editPath = editQuery.size ? `${basePath}/edit?${editQuery.toString()}` : `${basePath}/edit`;

  const frequencyPath = isDemo
    ? `${basePath}/frequency`
    : `${basePath}/frequency?draftId=${encodeURIComponent(draft.id)}`;

  // ====================================================
  // UI
  // ====================================================

  return (
    <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5">
      {/* 標題 */}
      <header className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-xl font-bold">全組確認</h1>

          {isDemo && <Tag tone="neutral">Mock 模式</Tag>}
        </div>

        <p className="text-sm text-ink-muted">
          {project.teamName} · 分工版本 {draft.version}
        </p>

        <p className="text-xs text-ink-muted">
          請確認自己的負責項目及截止日期， 所有組員確認後，分工才會正式生效。
        </p>

        <div className="flex items-center justify-between gap-2">
          <Link href={projectPath} className="text-sm text-ink-muted underline">
            返回專題首頁
          </Link>

          <Button variant="ghost" size="sm" disabled={submitting} onClick={handleRefresh}>
            重新整理
          </Button>
        </div>
      </header>

      {/* 草稿狀態 */}
      {isPending && (
        <Banner tone="warn" title="等待全組確認">
          每位組員都確認後，分工才會正式生效。
        </Banner>
      )}

      {isActive && (
        <Banner tone="ok" title="全組已完成確認">
          分工已正式生效，可以開始設定回報頻率。
        </Banner>
      )}

      {isDraft && (
        <Banner
          tone="warn"
          title={changeRequests.length > 0 ? "草稿已退回修改" : "草稿尚未送出確認"}
        >
          請返回分工調整頁，完成修改後重新送出。
        </Banner>
      )}

      {isSuperseded && (
        <Banner tone="warn" title="此分工版本已被取代">
          目前顯示的是舊版本，請返回專題查看最新分工。
        </Banner>
      )}

      {/* 確認進度 */}
      <Card className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-bold">確認進度</h2>

          <span className="text-xs text-ink-muted">{progress.percentage}%</span>
        </div>

        <div className="flex items-end justify-between">
          <p className="text-2xl font-bold">
            {progress.confirmed}
            <span className="text-base font-medium text-ink-muted">/{progress.total}</span>
          </p>

          <p className="text-xs text-ink-muted">已確認人數</p>
        </div>

        <div
          role="progressbar"
          aria-label="全組確認進度"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress.percentage}
          className="h-2.5 overflow-hidden rounded-full bg-surface-muted"
        >
          <div
            className="h-full rounded-full bg-ok transition-all"
            style={{
              width: `${progress.percentage}%`,
            }}
          />
        </div>

        {isPending && (
          <p className="text-xs text-ink-muted">尚有 {progress.remaining} 位組員 尚未確認。</p>
        )}

        <div className="divide-y divide-line">
          {project.members.map((member) => {
            const confirmation = getMemberConfirmation(data, member.id);

            const isMe = member.id === data.currentMemberId;

            return (
              <div
                key={member.id}
                className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar member={member} ring={isMe} />

                  <span className="break-words text-sm font-medium">
                    {member.displayName}

                    {isMe && <span className="ml-1 text-xs text-ink-muted">（我）</span>}
                  </span>
                </div>

                <ConfirmationTag result={confirmation.result} />
              </div>
            );
          })}
        </div>
      </Card>

      {/* 修改要求 */}
      {changeRequests.length > 0 && (
        <Card className="space-y-3">
          <h2 className="text-sm font-bold text-warn">組員提出的修改</h2>

          {changeRequests.map((confirmation) => {
            const member = project.members.find((item) => item.id === confirmation.memberId);

            return (
              <div key={confirmation.memberId} className="space-y-2 rounded-lg bg-warn-soft p-3">
                <div className="flex items-center gap-2">
                  {member && <Avatar member={member} size="sm" />}

                  <span className="text-sm font-bold">{member?.displayName ?? "組員"}</span>
                </div>

                <p className="whitespace-pre-wrap break-words text-sm">
                  {confirmation.comment || "未提供修改原因。"}
                </p>
              </div>
            );
          })}
        </Card>
      )}

      {/* 我的任務 */}
      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-bold">我的負責項目</h2>

          <Tag>{personalTasks.length} 項</Tag>
        </div>

        {currentMember && (
          <div className="flex items-center gap-2">
            <Avatar member={currentMember} size="sm" />

            <span className="text-xs text-ink-muted">{currentMember.displayName}</span>
          </div>
        )}

        <TaskList tasks={personalTasks} data={data} personal />
      </Card>

      {/* 全組分工 */}
      <Card className="space-y-3">
        <button
          type="button"
          aria-expanded={showAllTasks}
          className="flex w-full cursor-pointer items-center justify-between gap-3 text-left"
          onClick={() => setShowAllTasks((previous) => !previous)}
        >
          <span className="text-sm font-bold">
            查看全組分工
            <span className="ml-2 text-xs font-normal text-ink-muted">{draft.tasks.length} 項</span>
          </span>

          <span aria-hidden="true" className="text-sm text-ink-muted">
            {showAllTasks ? "▲" : "▼"}
          </span>
        </button>

        {showAllTasks && <TaskList tasks={draft.tasks} data={data} />}
      </Card>

      {/* 操作結果 */}
      {notice && <Banner tone="ok" title={notice} />}

      {actionError && (
        <Banner tone="danger" title="確認操作異常">
          {actionError}
        </Banner>
      )}

      {reloadRequired && (
        <Button block variant="ghost" onClick={handleRefresh} disabled={submitting}>
          重新載入最新確認狀態
        </Button>
      )}

      {/* 確認操作 */}
      {isPending && (
        <Card className="space-y-3">
          {currentConfirmation.result === "confirmed" ? (
            <Banner tone="ok" title="你已完成確認">
              等待其他組員確認，或在有需要時提出修改。
            </Banner>
          ) : (
            <>
              <h2 className="text-sm font-bold">確認我的分工</h2>

              <p className="text-xs text-ink-muted">請確認負責項目、截止日及共同負責的內容。</p>

              <Button
                block
                disabled={!canConfirm || showChangeForm}
                loading={submitting}
                onClick={() =>
                  void handleConfirmation({
                    result: "confirmed",
                  })
                }
              >
                確認分工
              </Button>
            </>
          )}

          {!showChangeForm && (
            <Button
              block
              variant="ghost"
              disabled={!canRequestChange}
              onClick={() => {
                setActionError("");
                setShowChangeForm(true);
              }}
            >
              提出修改
            </Button>
          )}

          {showChangeForm && (
            <div className="space-y-3 border-t border-line pt-3">
              <label htmlFor="change-comment" className="block text-sm font-bold">
                修改原因
              </label>

              <p className="text-xs text-ink-muted">請說明希望調整的任務、負責人或截止日期。</p>

              <textarea
                id="change-comment"
                value={comment}
                maxLength={200}
                rows={4}
                disabled={submitting}
                placeholder="請輸入修改原因…"
                onChange={(event) => setComment(event.target.value)}
                className="w-full resize-y rounded-lg border border-line bg-surface p-3 text-sm outline-none focus:border-brand"
              />

              <p className="text-right text-xs text-ink-muted">{comment.length}/200</p>

              <Banner tone="warn" title="提出修改後須重新確認">
                草稿將退回分工調整階段， 原先的確認票將失效。
              </Banner>

              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant="ghost"
                  disabled={submitting}
                  onClick={() => {
                    setComment("");
                    setShowChangeForm(false);
                    setActionError("");
                  }}
                >
                  取消
                </Button>

                <Button
                  disabled={!canRequestChange || !comment.trim()}
                  loading={submitting}
                  onClick={() =>
                    void handleConfirmation({
                      result: "change_requested",
                      comment: comment.trim(),
                    })
                  }
                >
                  送出修改
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* 草稿退回 */}
      {isDraft && (
        <Link
          href={editPath}
          className={buttonClass({
            block: true,
          })}
        >
          返回分工調整
        </Link>
      )}

      {/* 正式生效 */}
      {isActive && (
        <Link
          href={frequencyPath}
          className={buttonClass({
            block: true,
          })}
        >
          前往回報頻率設定
        </Link>
      )}

      {/* 舊版本 */}
      {isSuperseded && (
        <Link
          href={`${basePath}/confirm`}
          className={buttonClass({
            block: true,
          })}
        >
          查看最新分工版本
        </Link>
      )}

      {/* Mock 測試工具 */}
      {isDemo && (
        <Card className="space-y-3 border-dashed bg-surface-muted">
          <h2 className="text-sm font-bold">Mock 測試工具</h2>

          <p className="text-xs text-ink-muted">
            可切換組員身分，模擬不同組員的確認操作。 正式環境不會顯示此區塊。
          </p>

          <label htmlFor="demo-member" className="block text-xs font-medium">
            目前操作身分
          </label>

          <select
            id="demo-member"
            value={data.currentMemberId}
            disabled={submitting}
            onChange={(event) => handleDemoMemberChange(event.target.value)}
            className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
          >
            {project.members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.displayName}
              </option>
            ))}
          </select>

          <Button block variant="ghost" disabled={submitting} onClick={handleRefresh}>
            重置 Mock 確認狀態
          </Button>

          <p className="text-xs text-ink-muted">
            Mock 確認紀錄只保留於目前頁面， 重新整理會恢復初始狀態。
          </p>
        </Card>
      )}
    </main>
  );
}
