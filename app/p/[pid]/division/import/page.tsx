"use client";

// owner：A（W1）
// STEP 14：初始分工、TXT 匯入與本機解析預覽。

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useRef, useState } from "react";

import {
  inspectTranscriptFile,
  uploadTranscriptFile,
} from "@/components/division/import-transcript";

type TranscriptPreview = Awaited<ReturnType<typeof inspectTranscriptFile>>;

export default function Page({ params }: { params: Promise<{ pid: string }> }) {
  const { pid } = use(params);
  const router = useRouter();

  const basePath = `/p/${encodeURIComponent(pid)}/division`;
  const isDemo = pid === "demo";

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [view, setView] = useState<"source" | "upload">("source");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<TranscriptPreview | null>(null);

  const [isReading, setIsReading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState("");

  const busy = isReading || isUploading;

  function clearFile() {
    setFile(null);
    setPreview(null);
    setError("");

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  function handleBack() {
    if (busy) return;

    clearFile();
    setView("source");
  }

  async function handleFileChange(selectedFile: File | undefined) {
    if (!selectedFile || busy) return;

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
      setIsReading(false);
    }
  }

  async function handleContinue() {
    if (!file || !preview || busy) return;

    setError("");

    // demo 路徑僅測試畫面導覽，不寫入資料庫。
    // STEP 16 才會實作發言者資料的正式交接。
    if (isDemo) {
      router.push(`${basePath}/speakers`);
      return;
    }

    setIsUploading(true);

    try {
      const result = await uploadTranscriptFile(pid, file);

      router.push(`${basePath}/speakers?importId=${encodeURIComponent(result.importId)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "匯入失敗，請稍後再試。");

      setIsUploading(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-[480px] space-y-4 px-4 py-5 text-ink">
      {/* 頁首 */}
      <header className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">
            {view === "source" ? "初始分工" : "匯入聊天紀錄或逐字稿"}
          </h1>

          {isDemo && (
            <span className="shrink-0 rounded-md bg-surface-muted px-2 py-1 text-xs text-ink-muted">
              Mock 模式
            </span>
          )}
        </div>

        <p className="text-sm text-ink-muted">
          {view === "source" ? "要從哪裡開始？" : "選擇 LINE 聊天記錄或標準格式逐字稿。"}
        </p>
      </header>

      <div className="border-t border-line" />

      {/* 初始來源選擇 */}
      {view === "source" && (
        <section aria-label="分工來源" className="space-y-2">
          <button
            type="button"
            onClick={() => setView("upload")}
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4 text-left transition-colors hover:bg-surface-muted"
          >
            <div className="min-w-0 space-y-1">
              <p className="text-base font-semibold">匯入聊天紀錄或逐字稿</p>

              <p className="text-sm leading-relaxed text-ink-muted">
                LINE 匯出的 .txt 或標準格式逐字稿， 上傳後由 AI 協助整理初步分工。
              </p>
            </div>

            <span aria-hidden="true" className="shrink-0 text-lg">
              ›
            </span>
          </button>

          <Link
            href={`${basePath}/manual`}
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4 transition-colors hover:bg-surface-muted"
          >
            <div className="min-w-0 space-y-1">
              <p className="text-base font-semibold">沒有逐字稿・手動輸入</p>

              <p className="text-sm leading-relaxed text-ink-muted">
                自己輸入任務、負責人和截止日。
              </p>
            </div>

            <span aria-hidden="true" className="shrink-0 text-lg">
              ›
            </span>
          </Link>

          <p className="px-1 text-xs leading-relaxed text-ink-muted">
            不論哪一種，最後都會進到同一個分工調整畫面。
          </p>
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
          <section className="space-y-3 rounded-xl border border-line bg-surface p-4">
            <h2 className="font-semibold">選擇 TXT 檔案</h2>

            <p className="text-xs leading-relaxed text-ink-muted">
              支援 .txt 格式、UTF-8 編碼，檔案最大 2 MB。
            </p>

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
              onClick={() => fileInputRef.current?.click()}
              className="w-full rounded-lg border border-dashed border-line bg-surface-muted px-4 py-5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isReading ? "正在讀取檔案…" : file ? "重新選擇檔案" : "＋ 選擇檔案"}
            </button>

            {file && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-line p-3">
                <div className="min-w-0 space-y-1">
                  <p className="break-all text-sm font-medium">{file.name}</p>

                  <p className="text-xs text-ink-muted">
                    {Math.max(1, Math.ceil(file.size / 1024))} KB
                  </p>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={clearFile}
                  className="shrink-0 rounded-md border border-line px-3 py-1.5 text-xs disabled:opacity-40"
                >
                  移除
                </button>
              </div>
            )}
          </section>

          {/* 錯誤提示 */}
          {error && (
            <section
              role="alert"
              className="space-y-1 rounded-xl border border-danger bg-danger-soft p-3"
            >
              <p className="text-sm font-semibold text-danger">無法繼續匯入</p>

              <p className="text-sm leading-relaxed text-ink">{error}</p>
            </section>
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
                <div className="rounded-lg border border-warn bg-warn-soft p-3">
                  <p className="text-xs leading-relaxed">
                    逐字稿超過 300 句，已略過前面 {preview.dropped} 句， 僅保留最後 300 句。
                  </p>
                </div>
              )}

              {!preview.transcript.meetingDate && (
                <p className="text-xs leading-relaxed text-ink-muted">
                  未找到討論日期，請在發言者對應頁補填。
                </p>
              )}
            </section>
          )}

          {/* 格式說明 */}
          <section className="space-y-3 rounded-xl border border-line bg-surface p-4">
            <h2 className="text-sm font-semibold">支援的逐字稿格式</h2>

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
                其他來源的逐字稿，請先整理為以下格式。
              </p>

              <pre className="overflow-x-auto rounded-lg bg-surface-muted p-3 text-xs leading-relaxed">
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
              className="inline-flex rounded-lg border border-line px-3 py-2 text-sm font-medium"
            >
              ↓ 下載標準格式範例
            </a>
          </section>

          {/* 隱私及使用提醒 */}
          <section className="space-y-1 rounded-xl bg-surface-muted p-3">
            <p className="text-sm font-medium">上傳前請注意</p>

            <p className="text-xs leading-relaxed text-ink-muted">
              正式匯入後，逐字稿內容將交由 AI 協助整理分工。請先取得組員同意，
              並避免上傳與專題分工無關的私人聊天紀錄。
            </p>

            <p className="text-xs leading-relaxed text-ink-muted">
              系統不保存原始 TXT 檔案； 正式匯入後會依規格保存必要的解析訊息。
            </p>
          </section>

          {/* 下一步 */}
          <section className="space-y-2 border-t border-line pt-4">
            <button
              type="button"
              disabled={!preview || !file || busy}
              onClick={() => void handleContinue()}
              className="w-full rounded-xl bg-ink px-4 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isUploading ? "正在匯入逐字稿…" : "下一步：發言者對應"}
            </button>

            <p className="text-center text-xs text-ink-muted">
              {isDemo
                ? "Mock 模式：下一步僅測試頁面導覽，不會寫入資料庫。"
                : "確認檔案後，將匯入專題並進行發言者對應。"}
            </p>

            <Link
              href={`${basePath}/manual`}
              aria-disabled={busy}
              onClick={(event) => {
                if (busy) event.preventDefault();
              }}
              className={`block py-2 text-center text-sm text-ink-muted ${
                busy ? "opacity-40" : "underline"
              }`}
            >
              改用手動輸入分工
            </Link>
          </section>
        </>
      )}
    </main>
  );
}
