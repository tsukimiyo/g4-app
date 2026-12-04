"use client";

// owner: A | Mounted inside the same lease session as the draft editor.
import { useRef, useState } from "react";
import { Banner, Button, Card } from "@/components/ui";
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
  onBusy,
}: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [date, setDate] = useState("");
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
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
    <div className="space-y-3">
      <button type="button" disabled={blocked} className="text-sm text-ink-muted" onClick={onBack}>
        ← 返回來源選擇
      </button>
      {!result ? (
        <Card className="space-y-3">
          <p className="text-sm font-bold">上傳逐字稿</p>
          <p className="text-xs text-ink-muted">
            支援 UTF-8 TXT（含 LINE 匯出），最大 2 MB。匯入任務會追加至現有草稿。
          </p>
          <input
            aria-label="逐字稿檔案"
            type="file"
            accept=".txt,text/plain"
            className={inputClass}
            disabled={blocked}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          <Button block disabled={blocked || !file} loading={busy} onClick={() => void run(upload)}>
            上傳並繼續
          </Button>
        </Card>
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
    </div>
  );
}
