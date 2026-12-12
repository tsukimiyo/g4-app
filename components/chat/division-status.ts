// 聊天室「整理成分工」那一列要顯示什麼（D 的 ChatDivisionStatus → 畫面）。owner：B（spec-changes #44）
import type { ChatDivisionStatus } from "@/lib/schemas/week2-imports";

export type DivisionBar = {
  /** 左邊的文字 */
  note: string;
  /** 別人正在分工時，按鈕先停用 */
  disabled: boolean;
  /** 有還沒送出的草稿：按下去先問「去看草稿／全部重新整理」 */
  askDraft: boolean;
};

/** status = null：還在讀取或讀不到，照舊讓人按 */
export function divisionBar(status: ChatDivisionStatus | null): DivisionBar {
  if (!status) return { note: "討論完了嗎？", disabled: false, askDraft: false };
  if (status.editing && !status.editing.isMe) {
    return { note: `${status.editing.displayName} 正在分工`, disabled: true, askDraft: false };
  }
  const askDraft = status.openDraft !== null;
  if (status.newMessages === 0) {
    return {
      note:
        status.lastSubmittedUntil === null ? "還沒有新的訊息" : "上次送出分工之後還沒有新的訊息",
      disabled: false,
      askDraft,
    };
  }
  return { note: `有 ${status.newMessages} 則新訊息，討論完了嗎？`, disabled: false, askDraft };
}
