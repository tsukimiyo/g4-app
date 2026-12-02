"use client";

// owner：A（W1）
// STEP 14：初始分工、TXT 匯入與本機解析預覽。
// STEP 16：發言者對應資料交接及續接。

import { BackToProject } from "@/components/division/BackToProject";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useRef, useState } from "react";

import { Banner, Button, Card, buttonClass } from "@/components/ui";

import {
  inspectTranscriptFile,
  uploadTranscriptFile,
} from "@/components/division/import-transcript";

import { loadManualProject } from "@/components/division/manual-draft";

import {
  clearSpeakerSession,
  createDemoImport,
  createSpeakerSession,
  readSpeakerSession,
  writeSpeakerSession,
  type SpeakerSession,
} from "@/components/division/speaker-mapping";

type TranscriptPreview = Awaited<ReturnType<typeof inspectTranscriptFile>>;

export default function Page({ params }: { params: Promise<{ pid: string }> }) {
  const { pid } = use(params);

  return <ImportPage key={pid} pid={pid} />;
}

function ImportPage({ pid }: { pid: string }) {
  const router = useRouter();

  const basePath = `/p/${encodeURIComponent(pid)}/division`;

  const isDemo = pid === "demo";

  const fileInputRef = useRef<HTMLInputElement>(null);

  const operationLock = useRef(false);

  const [view, setView] = useState<"source" | "upload">("source");

  const [file, setFile] = useState<File | null>(null);

  const [preview, setPreview] = useState<TranscriptPreview | null>(null);

  const [resume, setResume] = useState<SpeakerSession | null>(null);

  const [isReading, setIsReading] = useState(false);

  const [isUploading, setIsUploading] = useState(false);

  const [error, setError] = useState("");

  const busy = isReading || isUploading;

  // ====================================================
  // 載入上次匯入及發言者對應資料
  // ====================================================

  useEffect(() => {
    let cancelled = false;

    void Promise.resolve().then(() => {
      if (cancelled) {
        return;
      }

      try {
        setResume(readSpeakerSession(pid));
      } catch {
        setResume(null);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [pid]);

  // ====================================================
  // 移除目前選擇的檔案
  // ====================================================

  function clearFile() {
    setFile(null);
    setPreview(null);
    setError("");

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  function handleBack() {
    if (busy) {
      return;
    }

    clearFile();
    setView("source");
  }

  // ====================================================
  // 選擇及解析逐字稿
  // ====================================================

  async function handleFileChange(selectedFile: File | undefined) {
    if (!selectedFile || busy || operationLock.current) {
      return;
    }

    operationLock.current = true;

    setFile(null);
    setPreview(null);
    setError("");
    setIsReading(true);

    try {
      const result = await inspectTranscriptFile(selectedFile);

      setFile(selectedFile);
      setPreview(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "無法解析逐字稿，請重新選擇檔案。");

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    } finally {
      operationLock.current = false;
      setIsReading(false);
    }
  }

  // ====================================================
  // 繼續上次發言者對應
  // ====================================================

  function handleResume() {
    if (!resume || busy || operationLock.current) {
      return;
    }

    router.push(
      `${basePath}/speakers?importId=${encodeURIComponent(resume.importResult.importId)}`,
    );
  }

  // ====================================================
  // 移除本機續接紀錄
  // 不會刪除正式資料庫中的草稿
  // ====================================================

  function handleDiscardResume() {
    if (busy || operationLock.current) {
      return;
    }

    const confirmed = window.confirm("確定移除目前瀏覽器的匯入續接紀錄？");

    if (!confirmed) {
      return;
    }

    try {
      clearSpeakerSession(pid);
      setResume(null);
      setError("");
    } catch {
      setError("無法移除本機續接紀錄。");
    }
  }

  // ====================================================
  // 確認匯入並前往發言者對應
  // ====================================================

  async function handleContinue() {
    if (!file || !preview || busy || operationLock.current) {
      return;
    }

    if (resume) {
      const confirmed = window.confirm("重新匯入將取代上次的發言者對應續接紀錄，確定繼續？");

      if (!confirmed) {
        return;
      }
    }

    operationLock.current = true;

    setError("");
    setIsUploading(true);

    try {
      // Mock：使用 D 的匹配函數，
      // 不上傳檔案至伺服器。
      //
      // 正式：呼叫 D 負責的匯入 API。

      const result = isDemo
        ? createDemoImport(preview.transcript, (await loadManualProject(pid)).members)
        : await uploadTranscriptFile(pid, file);

      const session = createSpeakerSession(
        pid,
        {
          fileName: file.name,
          format: preview.format,
          dropped: preview.dropped,
        },
        result,
      );

      // 只保存匯入摘要及發言者資料，
      // 不保存原始 TXT 或完整聊天內容。

      writeSpeakerSession(session);

      setResume(session);

      router.push(`${basePath}/speakers?importId=${encodeURIComponent(result.importId)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "匯入失敗，請稍後再試。");
    } finally {
      operationLock.current = false;
      setIsUploading(false);
    }
  }

  // ====================================================
  // 頁面
  // ====================================================

  return (
    <main className="mx-auto w-full max-w-[480px] min-h-dvh flex flex-col gap-4 px-4 py-5 text-ink">
      <BackToProject pid={pid} disabled={busy} />
      {/* 頁首 */}

      <header className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <h1 className="min-w-0 text-2xl font-semibold">
            {view === "source" ? "新增任務" : "逐字稿匯入"}
          </h1>

          {isDemo && (
            <span className="shrink-0 rounded-md bg-surface-muted px-2 py-1 text-xs text-ink-muted">
              Mock 模式
            </span>
          )}
        </div>
      </header>

      <div className="border-t border-line" />

      {/* 初始來源選擇 */}

      {view === "source" && (
        <section aria-label="分工來源" className="space-y-3">
          {/* 上次匯入資料 */}

          {resume && (
            <Card title="上次匯入資料" className="space-y-3">
              <div className="space-y-1">
                <p className="break-all text-sm font-medium">{resume.fileName}</p>

                <p className="text-xs text-ink-muted">
                  {resume.format === "line" ? "LINE 聊天紀錄" : "標準格式"}
                  {" · "}
                  {resume.importResult.messageCount} 句{" · "}
                  {resume.importResult.speakers.length} 位發言者
                </p>

                <p className="text-xs text-ink-muted">
                  討論日期：
                  {resume.meetingDate || "尚未填寫"}
                </p>

                {resume.dropped > 0 && (
                  <p className="text-xs text-warn">已略過 {resume.dropped} 句訊息</p>
                )}
              </div>

              {resume.draftId && (
                <Banner tone="ok" title="分工草稿已產生">
                  可繼續前往分工調整。
                </Banner>
              )}

              <Button block onClick={handleResume}>
                {resume.draftId ? "查看已完成的發言者對應" : "繼續上次發言者對應"}
              </Button>

              <Button block variant="ghost" onClick={handleDiscardResume}>
                移除本機續接紀錄
              </Button>

              <p className="text-xs text-ink-muted">
                續接功能只保留匯入摘要及對應資料， 不保存原始 TXT。
              </p>
            </Card>
          )}

          {error && (
            <Banner tone="danger" title="操作失敗">
              {error}
            </Banner>
          )}

          {/* 聊天來源待 Week 3 串接。 */}
          {[
            { title: "現在討論", description: "開啟聊天室，全組一起討論" },
            { title: "聊天室匯入", description: "選一個聊天室讓 Agent 讀取" },
          ].map((source) => (
            <button
              key={source.title}
              type="button"
              disabled
              className="flex w-full items-center justify-between gap-3 rounded-lg border border-line bg-surface-muted p-3 text-left"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold">{source.title}</p>
                <p className="text-xs text-ink-muted">{source.description}</p>
              </div>
              <span className="shrink-0 text-xs text-ink-muted">即將開放</span>
            </button>
          ))}

          {/* 匯入逐字稿 */}

          <button
            type="button"
            onClick={() => {
              setError("");
              setView("upload");
            }}
            className="flex w-full items-center justify-between gap-3 rounded-lg border border-line bg-surface p-3 text-left transition-colors hover:bg-surface-muted"
          >
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-semibold">逐字稿匯入</p>

              <p className="text-xs text-ink-muted">上傳 .txt 檔</p>
            </div>

            <span aria-hidden="true" className="shrink-0 text-lg">
              ›
            </span>
          </button>

          {/* 手動輸入 */}

          <Link
            href={`${basePath}/manual`}
            className="flex w-full items-center justify-between gap-3 rounded-lg border border-line bg-surface p-3 transition-colors hover:bg-surface-muted"
          >
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-semibold">手動輸入</p>

              <p className="text-xs text-ink-muted">自己輸入任務及負責人</p>
            </div>

            <span aria-hidden="true" className="shrink-0 text-lg">
              ›
            </span>
          </Link>
        </section>
      )}

      {/* TXT 匯入 */}

      {view === "upload" && (
        <>
          <button
            type="button"
            onClick={handleBack}
            disabled={busy}
            className="text-sm font-medium text-ink-muted disabled:opacity-40"
          >
            ← 返回來源選擇
          </button>

          {/* 檔案選擇 */}

          <Card className="space-y-3">
            <p className="text-xs text-ink-muted">.txt · UTF-8 · 最大 2 MB</p>

            <input
              ref={fileInputRef}
              id="transcript-file"
              type="file"
              accept=".txt,text/plain"
              className="sr-only"
              aria-label="選擇 TXT 逐字稿"
              disabled={busy}
              onChange={(event) => {
                const selected = event.currentTarget.files?.[0];

                if (selected) {
                  void handleFileChange(selected);
                }
              }}
            />

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                fileInputRef.current?.click();
              }}
              className="w-full rounded-lg border border-dashed border-line bg-surface-muted px-4 py-12 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isReading ? "正在讀取檔案…" : file ? "重新選擇檔案" : "↑ 選擇 .txt 檔"}
            </button>

            {file && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-line p-3">
                <div className="min-w-0 space-y-1">
                  <p className="break-all text-sm font-medium">{file.name}</p>

                  <p className="text-xs text-ink-muted">
                    {Math.max(1, Math.ceil(file.size / 1024))} KB
                  </p>
                </div>

                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={clearFile}
                  className="shrink-0"
                >
                  移除
                </Button>
              </div>
            )}
          </Card>

          {/* 錯誤提示 */}

          {error && (
            <div role="alert">
              <Banner tone="danger" title="無法繼續匯入">
                {error}
              </Banner>
            </div>
          )}

          {/* 本機解析結果 */}

          {preview && (
            <section
              aria-live="polite"
              className="space-y-3 rounded-xl border border-ok bg-ok/5 p-4"
            >
              <div>
                <h2 className="text-sm font-semibold text-ok">✓ 本機解析成功</h2>

                <p className="mt-1 text-xs text-ink-muted">尚未上傳至伺服器。</p>
              </div>

              <dl className="space-y-2 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">檔案格式</dt>

                  <dd className="text-right font-medium">
                    {preview.format === "line" ? "LINE 聊天紀錄" : "標準格式"}
                  </dd>
                </div>

                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">有效訊息</dt>

                  <dd className="font-medium">{preview.transcript.messages.length} 句</dd>
                </div>

                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">超出上限略過</dt>

                  <dd className="font-medium">{preview.dropped} 句</dd>
                </div>

                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">發言者</dt>

                  <dd className="font-medium">{preview.transcript.speakers.length} 位</dd>
                </div>

                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">討論日期</dt>

                  <dd className="text-right font-medium">
                    {preview.transcript.meetingDate ?? "下一步補填"}
                  </dd>
                </div>
              </dl>

              {preview.dropped > 0 && (
                <Banner tone="warn" title="部分訊息已略過">
                  逐字稿超過 300 句， 已略過前面 {preview.dropped} 句， 僅保留最後 300 句。
                </Banner>
              )}

              {!preview.transcript.meetingDate && (
                <p className="text-xs leading-relaxed text-ink-muted">
                  未找到討論日期， 請在發言者對應頁補填。
                </p>
              )}
            </section>
          )}

          {/* 格式說明 */}

          <details className="space-y-3 rounded-lg border border-line p-3">
            <summary className="cursor-pointer text-sm font-medium">支援格式與範例</summary>

            <div className="space-y-1">
              <p className="text-sm font-medium">1. LINE 聊天記錄</p>

              <p className="text-xs leading-relaxed text-ink-muted">
                使用 LINE 匯出的聊天記錄 TXT， 不需要自行轉換格式。
                貼圖、照片及系統訊息等非討論內容會自動略過。
              </p>
            </div>

            <div className="space-y-1">
              <p className="text-sm font-medium">2. 標準格式逐字稿</p>

              <p className="text-xs leading-relaxed text-ink-muted">
                其他來源的逐字稿， 請先整理為以下格式。
              </p>

              <pre className="whitespace-pre-wrap break-all rounded-lg bg-surface-muted p-3 text-xs leading-relaxed">
                {"# 2026-11-29 小組討論\n"}
                {"13:05 品妤：我負責整理資料\n"}
                {"13:06 柏翰：我負責更新流程圖"}
              </pre>

              <p className="text-xs leading-relaxed text-ink-muted">
                時間及第一行日期可省略。 跨行內容請避免以「短詞＋冒號」開頭，
                以免被誤認為另一位發言者。
              </p>
            </div>

            <a
              href="/samples/transcript-example.txt"
              download="transcript-example.txt"
              className={buttonClass({
                variant: "ghost",
              })}
            >
              ↓ 下載標準格式範例
            </a>
          </details>

          {/* 隱私及使用提醒 */}

          <p className="text-xs text-ink-muted">請先取得組員同意，避免上傳私人聊天內容。</p>
          <details className="space-y-1 rounded-lg bg-surface-muted p-3">
            <summary className="cursor-pointer text-sm font-medium">上傳及隱私提醒</summary>

            <p className="text-xs leading-relaxed text-ink-muted">
              正式匯入後， 逐字稿內容將交由 AI 協助整理分工。 請先取得組員同意，
              並避免上傳與專題分工無關的私人聊天紀錄。
            </p>

            <p className="text-xs leading-relaxed text-ink-muted">
              系統不保存原始 TXT 檔案； 正式匯入後會依規格保存必要的解析訊息。
            </p>
          </details>

          {/* 下一步 */}

          <section className="mt-auto space-y-2 pt-4">
            <Button
              block
              loading={isUploading}
              disabled={!preview || !file || busy}
              onClick={() => {
                void handleContinue();
              }}
            >
              {isUploading ? "正在匯入逐字稿…" : "下一步：發言者對應"}
            </Button>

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
          </section>
        </>
      )}
    </main>
  );
}
