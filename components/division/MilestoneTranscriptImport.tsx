"use client";

import { ImportAiLabel } from "./ImportAiLabel";

// owner: A | Mounted inside the same lease session as the draft editor.
import { useRef, useState } from "react";
import { Banner, Button, Card, buttonClass } from "@/components/ui";
import { SpeakerMappingInput, type ImportResult } from "@/lib/schemas/api";
import { checkMappings } from "@/lib/transcript/check-mappings";
import { inspectTranscriptFile } from "./import-transcript";
import { errorMessage } from "./week2-milestone-api";
import {
  mockImportResult,
  uploadMilestoneTranscript,
  mapMilestoneTranscript,
} from "./milestone-transcript";

type Props = {
  pid: string;
  mid: string;
  mock: boolean;
  disabled: boolean;
  members: { id: string; displayName: string }[];
  getToken: () => string | null;
  onExtract: (result: ImportResult, mapping: SpeakerMappingInput) => Promise<void>;
  onBack: () => void;
  onManual: () => void;
  onBusy: (busy: boolean) => void;
};
export function MilestoneTranscriptImport({
  pid,
  mid,
  mock,
  disabled,
  members,
  getToken,
  onExtract,
  onBack,
  onManual,
  onBusy,
}: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [date, setDate] = useState("");
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const blocked = disabled || busy;
  const inputClass = "w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm";
  async function run(work: () => Promise<void>) {
    if (blocked || running.current) return;
    running.current = true;
    setBusy(true);
    onBusy(true);
    setError("");
    try {
      await work();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      running.current = false;
      setBusy(false);
      onBusy(false);
    }
  }
  function token() {
    const value = getToken();
    if (!value) throw new Error("編輯權已失效，請重新進入。");
    return value;
  }
  async function upload() {
    if (!file) return;
    const parsed = await inspectTranscriptFile(file);
    const lock = token();
    const uploaded = mock
      ? mockImportResult(parsed.transcript, members, crypto.randomUUID())
      : await uploadMilestoneTranscript(pid, mid, lock, file);
    setResult(uploaded);
    setDate(uploaded.meetingDate ?? "");
    setMapping(
      Object.fromEntries(
        uploaded.speakers.map((s) => [
          s.speakerRaw,
          s.suggestedMemberId ?? (s.matchedBy === "alias" ? "outside" : ""),
        ]),
      ),
    );
    if (uploaded.autoMapped && uploaded.meetingDate) {
      const input = SpeakerMappingInput.parse({
        meetingDate: uploaded.meetingDate,
        mappings: uploaded.speakers.map((s) => ({
          speakerRaw: s.speakerRaw,
          memberId: s.suggestedMemberId,
        })),
      });
      await onExtract(uploaded, input);
    }
  }
  async function confirmMapping() {
    if (!result) return;
    const input = SpeakerMappingInput.parse({
      meetingDate: date,
      mappings: result.speakers.map((s) => ({
        speakerRaw: s.speakerRaw,
        memberId: mapping[s.speakerRaw] === "outside" ? null : mapping[s.speakerRaw],
      })),
    });
    const problem = checkMappings(
      input,
      result.speakers.map((s) => s.speakerRaw),
      members.map((m) => m.id),
    );
    if (problem) throw new Error(problem);
    if (!input.mappings.some((m) => m.memberId)) throw new Error("至少需要一位發言者對應到組員。");
    token();
    if (!mock && !result.autoMapped) await mapMilestoneTranscript(result.importId, input);
    await onExtract(result, input);
  }
  return (
    <div className="flex flex-1 flex-col gap-3">
      <button
        type="button"
        disabled={blocked}
        className="self-center text-sm font-medium text-ink-muted disabled:opacity-40"
        onClick={onBack}
      >
        ← 返回來源選擇
      </button>
      {!result ? (
        <>
          <Card className="space-y-3">
            <p className="text-xs text-ink-muted">.txt · UTF-8 · 最大 2 MB</p>
            <input
              ref={fileInputRef}
              aria-label="逐字稿檔案"
              type="file"
              accept=".txt,text/plain"
              className="sr-only"
              tabIndex={-1}
              disabled={blocked}
              onChange={(e) => {
                const selected = e.currentTarget.files?.[0];
                if (selected) {
                  setFile(selected);
                  setError("");
                }
              }}
            />
            <button
              type="button"
              disabled={blocked}
              onClick={() => fileInputRef.current?.click()}
              className="w-full cursor-pointer rounded-lg border border-dashed border-line bg-surface-muted px-4 py-12 text-sm font-medium hover:border-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {file ? "↑ 重新選擇 .txt 檔" : "↑ 選擇 .txt 檔"}
            </button>
            {file && (
              <div
                className="flex items-center justify-between gap-3 rounded-lg border border-ok bg-ok/5 p-3"
                aria-live="polite"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-medium text-ok">已選擇檔案</p>
                  <p className="break-all text-sm font-medium">{file.name}</p>
                  <p className="text-xs text-ink-muted">
                    {Math.max(1, Math.ceil(file.size / 1024))} KB
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={blocked}
                  className="shrink-0"
                  onClick={() => {
                    setFile(null);
                    setError("");
                    if (fileInputRef.current) fileInputRef.current.value = "";
                  }}
                >
                  移除
                </Button>
              </div>
            )}
          </Card>
          <details className="space-y-3 rounded-lg border border-line p-3">
            <summary className="cursor-pointer text-sm font-medium">支援格式與範例</summary>
            <p className="text-sm font-medium">1. LINE 聊天記錄</p>
            <p className="text-xs leading-relaxed text-ink-muted">
              可直接使用 LINE 匯出的聊天記錄 TXT，無需轉換格式。
            </p>
            <p className="text-sm font-medium">2. 標準格式逐字稿</p>
            <pre className="whitespace-pre-wrap break-all rounded-lg bg-surface-muted p-3 text-xs leading-relaxed">
              {"# 2026-11-29 小組討論\n13:05 品妤：我負責整理資料\n13:06 柏翰：我負責更新流程圖"}
            </pre>
            <p className="text-xs leading-relaxed text-ink-muted">
              時間及第一行日期可省略。若沒有日期，請於發言者對應時補填。
            </p>
            <a
              href="/samples/transcript-example.txt"
              download="transcript-example.txt"
              className={buttonClass({ variant: "ghost" })}
            >
              ↓ 下載標準格式範例
            </a>
          </details>
          <p className="text-xs text-ink-muted">請先取得組員同意，避免上傳私人聊天內容。</p>
          <details className="space-y-1 rounded-lg bg-surface-muted p-3">
            <summary className="cursor-pointer text-sm font-medium">上傳及隱私提醒</summary>
            <p className="text-xs leading-relaxed text-ink-muted">
              正式匯入後，逐字稿內容將交由 AI 協助整理分工，請避免上傳與專題無關的私人聊天紀錄。
            </p>
            <p className="text-xs leading-relaxed text-ink-muted">
              匯入任務會追加至目前 Milestone 的現有草稿，不會取代原有任務。
            </p>
          </details>
        </>
      ) : (
        <Card className="space-y-3">
          <p className="font-bold text-sm">
            {result.autoMapped ? "發言者已自動對應" : "發言者對應"}
          </p>
          <p className="text-xs text-ink-muted">
            {result.messageCount} 則訊息 · {result.speakers.length} 位發言者
          </p>
          {!result.autoMapped && (
            <>
              <label className="block space-y-1 text-sm">
                討論日期
                <input
                  type="date"
                  className={inputClass}
                  value={date}
                  disabled={blocked}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              {result.speakers.map((s) => (
                <label key={s.speakerRaw} className="block space-y-1 text-sm">
                  {s.speakerRaw}
                  <select
                    className={inputClass}
                    value={mapping[s.speakerRaw] ?? ""}
                    disabled={blocked}
                    onChange={(e) =>
                      setMapping((old) => ({ ...old, [s.speakerRaw]: e.target.value }))
                    }
                  >
                    <option value="">請選擇</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName}
                      </option>
                    ))}
                    <option value="outside">非組員（忽略）</option>
                  </select>
                </label>
              ))}
            </>
          )}
          <ImportAiLabel mock={mock} />
          <Button
            block
            loading={busy}
            disabled={
              blocked ||
              !date ||
              result.speakers.some((s) => !mapping[s.speakerRaw]) ||
              !Object.values(mapping).some((v) => v && v !== "outside")
            }
            onClick={() => void run(confirmMapping)}
          >
            {mock ? "產生 Mock 任務" : "產生分工草稿"}
          </Button>
        </Card>
      )}
      {mock && (
        <p className="text-xs text-ink-muted">Mock 僅模擬任務追加，不會呼叫 AI 或正式 API。</p>
      )}
      {busy && (
        <p role="status" className="text-xs text-ink-muted">
          處理中，請勿離開或重新整理。
        </p>
      )}
      {error && (
        <Banner tone="danger" title="匯入未完成">
          {error}
        </Banner>
      )}
      {!result && (
        <section className="mt-auto space-y-2 pt-4">
          <ImportAiLabel mock={mock} />
          <Button block disabled={blocked || !file} loading={busy} onClick={() => void run(upload)}>
            {busy ? "正在匯入逐字稿…" : "上傳並繼續"}
          </Button>
          <Button block variant="ghost" disabled={blocked} onClick={onManual}>
            改用手動輸入分工
          </Button>
        </section>
      )}
    </div>
  );
}
