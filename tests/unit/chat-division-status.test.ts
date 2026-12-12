import { describe, expect, it } from "vitest";
import { divisionBar } from "@/components/chat/division-status";
import type { ChatDivisionStatus } from "@/lib/schemas/week2-imports";

const base: ChatDivisionStatus = {
  milestoneId: "4f1c2b8a-2a4e-4d7b-9c1d-0a1b2c3d4e5f",
  editing: null,
  openDraft: null,
  lastSubmittedUntil: "2026-12-10T10:00:00.000Z",
  newMessages: 3,
};
const editing = (isMe: boolean) => ({
  memberId: "5a1c2b8a-2a4e-4d7b-9c1d-0a1b2c3d4e5f",
  displayName: "詩涵",
  expiresAt: "2026-12-12T10:00:00.000Z",
  isMe,
});

describe("divisionBar", () => {
  it("讀不到狀態時照舊可以按", () => {
    expect(divisionBar(null)).toEqual({ note: "討論完了嗎？", disabled: false, askDraft: false });
  });
  it("別人正在分工：顯示名字並停用", () => {
    expect(divisionBar({ ...base, editing: editing(false) })).toMatchObject({
      note: "詩涵 正在分工",
      disabled: true,
    });
  });
  it("自己拿著編輯權不算別人在分工", () => {
    expect(divisionBar({ ...base, editing: editing(true) }).disabled).toBe(false);
  });
  it("有草稿時要先問", () => {
    const draft = { id: base.milestoneId, updatedAt: base.lastSubmittedUntil!, fromThisChat: true };
    expect(divisionBar({ ...base, openDraft: draft }).askDraft).toBe(true);
  });
  it("送出之後沒有新訊息", () => {
    expect(divisionBar({ ...base, newMessages: 0 }).note).toBe("上次送出分工之後還沒有新的訊息");
    expect(divisionBar({ ...base, newMessages: 0, lastSubmittedUntil: null }).note).toBe(
      "還沒有新的訊息",
    );
  });
  it("有新訊息時寫出則數", () => {
    expect(divisionBar(base).note).toBe("有 3 則新訊息，討論完了嗎？");
  });
});
