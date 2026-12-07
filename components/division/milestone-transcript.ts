// owner: A | Milestone-scoped import client; lock tokens never enter browser storage.
import { z } from "zod";
import { ApiErrorBody, ImportResult, SpeakerMappingInput } from "@/lib/schemas/api";
import { ExtractWeek2Input, ImportWeek2Fields } from "@/lib/schemas/week2-imports";
import { Week2DraftWithWarnings, type Week2Draft } from "@/lib/schemas/week2-division";
import { type ParsedTranscript } from "@/lib/schemas/transcript";
import { DraftTask } from "@/lib/schemas/division";
import { matchSpeakers } from "@/lib/transcript/match-speakers";
import { autoMappings } from "@/lib/transcript/auto-mappings";
import { validateTranscriptFile } from "./import-transcript";

async function read<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = ApiErrorBody.safeParse(body);
    throw new Error(
      parsed.success ? parsed.data.error.message : `操作失敗（HTTP ${response.status}）`,
    );
  }
  return schema.parse(body);
}
export async function uploadMilestoneTranscript(
  pid: string,
  mid: string,
  token: string,
  file: File,
  fetcher = fetch,
) {
  validateTranscriptFile(file);
  const fields = ImportWeek2Fields.parse({ milestoneId: mid, lockToken: token });
  const form = new FormData();
  form.append("file", file);
  form.append("milestoneId", fields.milestoneId);
  form.append("lockToken", fields.lockToken);
  return read(
    await fetcher(`/api/projects/${encodeURIComponent(pid)}/imports`, {
      method: "POST",
      body: form,
    }),
    ImportResult,
  );
}
export async function mapMilestoneTranscript(
  iid: string,
  input: SpeakerMappingInput,
  fetcher = fetch,
) {
  return read(
    await fetcher(`/api/imports/${encodeURIComponent(iid)}/speakers`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(SpeakerMappingInput.parse(input)),
    }),
    z.object({ ok: z.literal(true) }),
  );
}
export async function extractMilestoneTranscript(iid: string, token: string, fetcher = fetch) {
  return read(
    await fetcher(`/api/imports/${encodeURIComponent(iid)}/extract`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(ExtractWeek2Input.parse({ lockToken: token })),
    }),
    Week2DraftWithWarnings,
  );
}
export function assertImportScope(before: Week2Draft, after: Week2Draft, iid: string) {
  if (
    before.id !== after.id ||
    before.projectId !== after.projectId ||
    before.milestoneId !== after.milestoneId ||
    after.importId !== iid ||
    after.status !== "draft" ||
    (before.importId !== iid && before.updatedAt === after.updatedAt) ||
    before.tasks
      .filter(
        (task) =>
          before.importId === null ||
          task.taskId !== null ||
          task.confidence === null ||
          before.importId === iid,
      )
      .some((task) => !after.tasks.some((candidate) => candidate.key === task.key))
  ) {
    throw new Error("匯入後草稿範圍或版本不符，請重新進入確認資料。");
  }
  return after;
}
export function mockImportResult(
  transcript: ParsedTranscript,
  members: { id: string; displayName: string }[],
  iid: string,
): ImportResult {
  const speakers = matchSpeakers(transcript.speakers, members, new Map());
  return ImportResult.parse({
    importId: iid,
    messageCount: transcript.messages.length,
    meetingDate: transcript.meetingDate,
    speakers,
    autoMapped: autoMappings(speakers, transcript.meetingDate) !== null,
  });
}
// Deterministic UI fixture, not AI extraction. One sample task per mapped member.
export function mockImportedTasks(
  mapping: SpeakerMappingInput,
  deadline: string,
  existing: Week2Draft["tasks"],
) {
  const ids = [...new Set(mapping.mappings.flatMap((m) => (m.memberId ? [m.memberId] : [])))];
  const used = new Set(existing.map((t) => t.title));
  let index = 1;
  return ids.map((memberId) => {
    while (used.has(`Mock 匯入任務 ${index}`)) index++;
    const title = `Mock 匯入任務 ${index++}`;
    used.add(title);
    return DraftTask.parse({
      key: crypto.randomUUID(),
      taskId: null,
      title,
      assignees: [{ memberId, part: null }],
      deadline,
      deadlineText: null,
      evidence: [],
      confidence: null,
      reportEveryDays: null,
      reportTime: "21:00",
    });
  });
}
