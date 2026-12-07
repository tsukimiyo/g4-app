import { describe, expect, it } from "vitest";
import {
  assertImportScope,
  mockImportResult,
  mockImportedTasks,
  uploadMilestoneTranscript,
  mapMilestoneTranscript,
  extractMilestoneTranscript,
} from "@/components/division/milestone-transcript";
import { parseTxt } from "@/lib/transcript/parse-txt";
import type { Week2Draft } from "@/lib/schemas/week2-division";
import members from "@/mocks/members.json";
const mid = "bddfe7a1-59cb-4c44-ae9c-237ec282bdd9";
const iid = "4406b3e4-ebf4-4794-bf32-e771d19b37b8";
const token = "b66cbb79-635a-49b4-b4cf-c5fb413f0909";
const pid = members.projectId;
const mapping = {
  meetingDate: "2026-12-04",
  mappings: [{ speakerRaw: "育誠", memberId: members.members[3]!.id }],
};
const initial: Week2Draft = {
  id: crypto.randomUUID(),
  projectId: pid,
  milestoneId: mid,
  version: 1,
  source: "manual",
  importId: null,
  status: "draft",
  tasks: [],
  openQuestions: [],
  updatedAt: "2026-12-04T00:00:00Z",
};
const parsed = (text: string) => {
  const result = parseTxt(text);
  if (!result.ok) throw Error("fixture parse failed");
  return result.transcript;
};
describe("Milestone transcript import", () => {
  it("auto maps exact speakers with a meeting date", () => {
    expect(
      mockImportResult(parsed("# 2026-12-04 測試\n育誠：整理報告"), members.members, iid)
        .autoMapped,
    ).toBe(true);
  });
  it("requires manual mapping when date or speaker is unknown", () => {
    expect(mockImportResult(parsed("育誠：整理報告"), members.members, iid).autoMapped).toBe(false);
    expect(
      mockImportResult(parsed("# 2026-12-04 測試\n外部訪客：整理報告"), members.members, iid)
        .autoMapped,
    ).toBe(false);
  });
  it("creates distinct mock additions without changing existing tasks", () => {
    const existing = mockImportedTasks(mapping, "2026-12-04", []);
    const added = mockImportedTasks(mapping, "2026-12-04", existing);
    expect(existing[0]!.title).toBe("Mock 匯入任務 1");
    expect(added[0]!.title).toBe("Mock 匯入任務 2");
    expect(added[0]!.taskId).toBeNull();
  });
  it("requires the same draft and a new revision, with existing tasks preserved", () => {
    const before = { ...initial, tasks: mockImportedTasks(mapping, "2026-12-04", []) };
    const after = {
      ...before,
      source: "txt" as const,
      importId: iid,
      updatedAt: "2026-12-04T00:00:01Z",
      tasks: [...before.tasks, ...mockImportedTasks(mapping, "2026-12-04", before.tasks)],
    };
    expect(assertImportScope(before, after, iid)).toEqual(after);
    expect(() => assertImportScope(before, { ...after, tasks: [] }, iid)).toThrow();
    expect(() => assertImportScope(before, { ...after, milestoneId: iid }, iid)).toThrow();
    expect(() =>
      assertImportScope(before, { ...after, updatedAt: before.updatedAt }, iid),
    ).toThrow();
  });
  it("allows replacement of unactivated AI suggestions but preserves manual tasks", () => {
    const manual = mockImportedTasks(mapping, "2026-12-04", [])[0]!;
    const ai = { ...manual, key: crypto.randomUUID(), confidence: "high" as const };
    const before = { ...initial, importId: crypto.randomUUID(), tasks: [manual, ai] };
    const after = { ...before, importId: iid, updatedAt: "2026-12-04T00:00:01Z", tasks: [manual] };
    expect(assertImportScope(before, after, iid)).toEqual(after);
    expect(() => assertImportScope(before, { ...after, tasks: [] }, iid)).toThrow();
    expect(assertImportScope(after, after, iid)).toEqual(after);
  });
  it("uploads multipart with the current milestone and lock token", async () => {
    const file = new File(["育誠：整理報告"], "test.txt");
    const fetcher: typeof fetch = async (url, init) => {
      expect(url).toBe(`/api/projects/${pid}/imports`);
      expect(init?.method).toBe("POST");
      const form = init?.body as FormData;
      expect(form.get("milestoneId")).toBe(mid);
      expect(form.get("lockToken")).toBe(token);
      expect((form.get("file") as File).name).toBe("test.txt");
      return Response.json(mockImportResult(parsed("育誠：整理報告"), members.members, iid));
    };
    expect((await uploadMilestoneTranscript(pid, mid, token, file, fetcher)).importId).toBe(iid);
  });
  it("sends mapping and extraction using the documented methods and bodies", async () => {
    await mapMilestoneTranscript(iid, mapping, async (url, init) => {
      expect(url).toBe(`/api/imports/${iid}/speakers`);
      expect(init?.method).toBe("PUT");
      expect(JSON.parse(init?.body as string)).toEqual(mapping);
      return Response.json({ ok: true });
    });
    await extractMilestoneTranscript(iid, token, async (url, init) => {
      expect(url).toBe(`/api/imports/${iid}/extract`);
      expect(init?.method).toBe("POST");
      expect(JSON.parse(init?.body as string)).toEqual({ lockToken: token });
      return Response.json({ draft: { ...initial, source: "txt", importId: iid }, warnings: [] });
    });
  });
});
