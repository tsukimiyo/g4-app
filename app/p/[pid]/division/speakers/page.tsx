"use client";

// owner：A（W1）
// STEP 16：發言者對應與討論日期。

import { BackToProject } from "@/components/division/BackToProject";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useRef, useState } from "react";

import { Banner, Button, Card, Field, Input, Note, buttonClass, inputClass } from "@/components/ui";

import { loadManualProject, type ManualProject } from "@/components/division/manual-draft";

import {
  IGNORE_SPEAKER,
  buildMockTranscriptTasks,
  buildSpeakerMapping,
  readSpeakerSession,
  sanitizeSpeakerChoices,
  submitSpeakerMapping,
  writeDemoTranscriptTasks,
  writeSpeakerSession,
  type SpeakerSession,
} from "@/components/division/speaker-mapping";

import type { ImportResult } from "@/lib/schemas/api";

// ======================================================
// 配對方式顯示文字
// ======================================================

const MATCH_LABELS: Record<ImportResult["speakers"][number]["matchedBy"], string> = {
  alias: "歷史對應紀錄",
  exact: "名稱完全相同",
  contains: "名稱包含配對",
  edit_distance: "相似名稱配對",
  none: "需要人工確認",
};

type LoadedData = {
  project: ManualProject;
  session: SpeakerSession;
};

// ======================================================
// 頁面入口
// ======================================================

export default function Page({
  params,
  searchParams,
}: {
  params: Promise<{ pid: string }>;

  searchParams: Promise<{
    importId?: string | string[];
  }>;
}) {
  const { pid } = use(params);
  const query = use(searchParams);

  const importId = typeof query.importId === "string" ? query.importId : undefined;

  return <SpeakerPage key={`${pid}:${importId ?? ""}`} pid={pid} importId={importId} />;
}

// ======================================================
// 發言者對應頁
// ======================================================

function SpeakerPage({ pid, importId }: { pid: string; importId: string | undefined }) {
  const router = useRouter();

  const basePath = `/p/${encodeURIComponent(pid)}/division`;

  const isDemo = pid === "demo";

  const [data, setData] = useState<LoadedData | null>(null);

  const [loading, setLoading] = useState(true);

  const [busy, setBusy] = useState(false);

  const [error, setError] = useState("");

  const [loadError, setLoadError] = useState("");

  const busyRef = useRef(false);

  // ====================================================
  // 載入匯入資料及專題組員
  // ====================================================

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        if (!importId) {
          throw new Error("未指定匯入資料，請先選擇逐字稿。");
        }

        const saved = readSpeakerSession(pid, importId);

        const project = await loadManualProject(pid);

        if (cancelled) {
          return;
        }

        const session = saved.draftId ? saved : sanitizeSpeakerChoices(saved, project.members);

        setData({
          project,
          session,
        });
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "無法讀取發言者資料。");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [pid, importId]);

  // ====================================================
  // 更新並暫存發言者資料
  // ====================================================

  function updateSession(next: SpeakerSession) {
    if (!data || busyRef.current || data.session.draftId) {
      return;
    }

    try {
      writeSpeakerSession(next);

      setData({
        ...data,
        session: next,
      });

      setError("");
    } catch {
      setError("無法暫存資料，請確認瀏覽器允許工作階段儲存。");
    }
  }

  function changeSpeaker(index: number, choice: string) {
    if (!data) {
      return;
    }

    const choices = [...data.session.choices];

    choices[index] = choice;

    updateSession({
      ...data.session,
      choices,
    });
  }

  function changeMeetingDate(meetingDate: string) {
    if (!data) {
      return;
    }

    updateSession({
      ...data.session,
      meetingDate,
    });
  }

  // ====================================================
  // 前往分工調整頁
  // ====================================================

  function goToDraft(draftId: string) {
    const query = new URLSearchParams({
      draftId,
    });

    if (isDemo) {
      query.set("source", "txt");
    }

    router.push(`${basePath}/edit?${query.toString()}`);
  }

  // ====================================================
  // 確認對應及產生草稿
  // ====================================================

  async function handleContinue() {
    if (!data || busyRef.current) {
      return;
    }

    const { project, session } = data;

    // 已產生草稿時，不重複抽取。
    if (session.draftId) {
      goToDraft(session.draftId);
      return;
    }

    busyRef.current = true;

    setBusy(true);
    setError("");

    try {
      const input = buildSpeakerMapping(session, project.members);

      writeSpeakerSession(session);

      let draftId: string;

      if (isDemo) {
        // Mock 模式不呼叫 AI，
        // 也不寫入 Supabase。
        const tasks = buildMockTranscriptTasks(input);

        draftId = session.importResult.importId;

        writeDemoTranscriptTasks(draftId, tasks);
      } else {
        // 正式模式：
        // PUT speakers → POST extract。
        const result = await submitSpeakerMapping(pid, session.importResult.importId, input);

        draftId = result.draft.id;
      }

      const completed: SpeakerSession = {
        ...session,
        draftId,
      };

      setData({
        project,
        session: completed,
      });

      try {
        writeSpeakerSession(completed);
      } catch {
        setError("草稿已產生，但無法暫存續接資料。請按前往分工調整。");

        return;
      }

      goToDraft(draftId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "無法產生分工草稿，請稍後再試。");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  // ====================================================
  // Loading 畫面
  // ====================================================

  if (loading) {
    return (
      <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5 text-ink">
        <h1 className="text-2xl font-semibold">發言者對應</h1>

        <Card>
          <p role="status" className="text-sm text-ink-muted">
            正在載入發言者及組員資料…
          </p>
        </Card>
      </main>
    );
  }

  // ====================================================
  // 無資料或載入失敗
  // ====================================================

  if (loadError || !data) {
    return (
      <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5 text-ink">
        <h1 className="text-2xl font-semibold">發言者對應</h1>

        <Banner tone="danger" title="無法讀取匯入資料">
          {loadError || "找不到發言者資料。"}
        </Banner>

        <Link
          href={`${basePath}/import`}
          className={buttonClass({
            variant: "ghost",
            block: true,
          })}
        >
          返回逐字稿匯入
        </Link>

        <Link
          href={`${basePath}/manual`}
          className={buttonClass({
            block: true,
          })}
        >
          改用手動輸入分工
        </Link>
      </main>
    );
  }

  // ====================================================
  // 計算對應統計及驗證結果
  // ====================================================

  const { project, session } = data;

  const { members } = project;

  const speakers = session.importResult.speakers;

  const completed = session.draftId !== null;

  const pendingCount = session.choices.filter((choice) => choice === "").length;

  const ignoredCount = session.choices.filter((choice) => choice === IGNORE_SPEAKER).length;

  const mappedCount = speakers.length - pendingCount - ignoredCount;

  let validationError = "";

  if (!completed) {
    try {
      buildSpeakerMapping(session, members);
    } catch (err) {
      validationError = err instanceof Error ? err.message : "請確認發言者對應資料。";
    }
  }

  // ====================================================
  // 正式頁面
  // ====================================================

  return (
    <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5 text-ink">
      <BackToProject pid={pid} disabled={busy} />
      {/* 標題 */}

      <header className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">發言者對應</h1>

          {isDemo && (
            <span className="shrink-0 rounded-lg bg-surface-muted px-2 py-1 text-xs text-ink-muted">
              Mock 模式
            </span>
          )}
        </div>

        <p className="text-sm text-ink-muted">確認逐字稿中的發言者分別是哪位組員。</p>
      </header>

      <div className="border-t border-line" />

      {/* 返回匯入頁 */}

      <Link
        href={`${basePath}/import`}
        aria-disabled={busy}
        onClick={(event) => {
          if (busy) {
            event.preventDefault();
          }
        }}
        className={`inline-block text-sm text-ink-muted underline ${busy ? "opacity-40" : ""}`}
      >
        ← 返回逐字稿匯入
      </Link>

      {/* 匯入資料摘要 */}

      <Card title="匯入資料">
        <dl className="mt-2 space-y-2 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="shrink-0 text-ink-muted">檔案</dt>

            <dd className="min-w-0 break-all text-right font-medium">{session.fileName}</dd>
          </div>

          <div className="flex justify-between gap-3">
            <dt className="text-ink-muted">有效訊息</dt>

            <dd className="font-medium">{session.importResult.messageCount} 句</dd>
          </div>

          <div className="flex justify-between gap-3">
            <dt className="text-ink-muted">發言者</dt>

            <dd className="font-medium">{speakers.length} 位</dd>
          </div>

          <div className="flex justify-between gap-3">
            <dt className="text-ink-muted">專題組員</dt>

            <dd className="font-medium">{members.length} 位</dd>
          </div>
        </dl>
      </Card>

      {/* 略過訊息提醒 */}

      {session.dropped > 0 && (
        <Banner tone="warn" title="部分訊息已略過">
          已略過前面 {session.dropped}
          句訊息。
        </Banner>
      )}

      {/* 對應狀態 */}

      {completed ? (
        <Banner tone="ok" title="分工草稿已產生">
          可直接前往分工調整，不需要再次抽取。
        </Banner>
      ) : pendingCount > 0 ? (
        <Banner tone="warn" title="尚有發言者需要確認">
          還有 {pendingCount}
          位發言者尚未完成對應。
        </Banner>
      ) : (
        <Banner tone="ok" title="所有發言者皆已確認">
          請再次確認組員及討論日期是否正確。
        </Banner>
      )}

      {/* 統計卡片 */}

      <section aria-label="發言者對應統計" className="grid grid-cols-3 gap-2">
        <Card className="min-w-0 text-center">
          <p className="text-lg font-bold text-ok">{mappedCount}</p>

          <p className="text-xs text-ink-muted">已對應</p>
        </Card>

        <Card className="min-w-0 text-center">
          <p className="text-lg font-bold text-warn">{pendingCount}</p>

          <p className="text-xs text-ink-muted">待確認</p>
        </Card>

        <Card className="min-w-0 text-center">
          <p className="text-lg font-bold text-ink-muted">{ignoredCount}</p>

          <p className="text-xs text-ink-muted">非組員</p>
        </Card>
      </section>

      {/* 發言者對應名單 */}

      <section aria-label="發言者對應名單" className="space-y-2">
        <h2 className="text-sm font-semibold">逐字稿名稱 → 專題組員</h2>

        {speakers.map((speaker, index) => {
          const choice = session.choices[index] ?? "";

          const selectedMember = members.find((member) => member.id === choice);

          return (
            <Card key={speaker.speakerRaw} className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-all text-sm font-semibold">{speaker.speakerRaw}</p>

                  <p className="text-xs text-ink-muted">
                    初始建議：
                    {MATCH_LABELS[speaker.matchedBy]}
                  </p>
                </div>

                {choice === "" ? (
                  <span className="shrink-0 text-xs font-medium text-warn">待確認</span>
                ) : choice === IGNORE_SPEAKER ? (
                  <span className="shrink-0 text-xs text-ink-muted">非組員</span>
                ) : (
                  <span className="shrink-0 text-xs font-medium text-ok">已對應</span>
                )}
              </div>

              <Field label="對應組員" htmlFor={`speaker-${index}`} className="mb-0">
                <select
                  id={`speaker-${index}`}
                  aria-label={`${speaker.speakerRaw} 對應組員`}
                  className={`${inputClass} min-w-0`}
                  value={choice}
                  disabled={busy || completed}
                  onChange={(event) => changeSpeaker(index, event.currentTarget.value)}
                >
                  <option value="">請選擇組員</option>

                  {members.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.displayName}
                    </option>
                  ))}

                  <option value={IGNORE_SPEAKER}>非組員／忽略對應</option>
                </select>
              </Field>

              {selectedMember && (
                <p className="break-all text-xs text-ink-muted">
                  目前對應：
                  {selectedMember.displayName}
                </p>
              )}

              {choice === IGNORE_SPEAKER && (
                <p className="text-xs text-ink-muted">不將這位發言者視為專題組員。</p>
              )}
            </Card>
          );
        })}
      </section>

      <Note>若同一位組員使用不同暱稱，可以將多個發言者對應至同一位組員。</Note>

      {/* 討論日期 */}

      <Card title="討論日期">
        <Field
          label="日期"
          htmlFor="meeting-date"
          className="mt-2 mb-0"
          hint="AI 會依據討論日期換算「下週五」等相對日期。"
        >
          <Input
            id="meeting-date"
            type="date"
            className="min-w-0"
            value={session.meetingDate}
            disabled={busy || completed}
            onChange={(event) => changeMeetingDate(event.currentTarget.value)}
          />
        </Field>

        {!session.importResult.meetingDate && !session.meetingDate && (
          <p className="mt-2 text-xs text-warn">原始逐字稿未提供討論日期，請手動補填。</p>
        )}
      </Card>

      {/* Mock 提示 */}

      {isDemo && (
        <Banner tone="warn" title="目前為 Mock 測試">
          下一步會產生模擬任務，不會實際呼叫 AI 或寫入 Supabase。
        </Banner>
      )}

      {/* 錯誤訊息 */}

      {error && (
        <div role="alert">
          <Banner tone="danger" title="無法繼續">
            {error}
          </Banner>
        </div>
      )}

      {/* 操作按鈕 */}

      <section className="space-y-3 border-t border-line pt-4">
        <Button
          block
          loading={busy}
          disabled={!completed && Boolean(validationError)}
          onClick={() => void handleContinue()}
        >
          {busy ? "正在產生分工…" : completed ? "前往分工調整" : "確認對應並產生分工"}
        </Button>

        {!completed && validationError && (
          <p aria-live="polite" className="text-center text-xs text-ink-muted">
            {validationError}
          </p>
        )}

        <Link
          href={`${basePath}/manual`}
          aria-disabled={busy}
          onClick={(event) => {
            if (busy) {
              event.preventDefault();
            }
          }}
          className={`${buttonClass({
            variant: "ghost",
            block: true,
          })} ${busy ? "opacity-40" : ""}`}
        >
          改用手動輸入分工
        </Link>

        <p className="text-center text-xs text-ink-muted">對應資料暫存在目前瀏覽器分頁。</p>
      </section>
    </main>
  );
}
