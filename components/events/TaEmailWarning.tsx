// 紅色事件：沒在期限內處理完就寄信給助教。一行大字的紅底警告，個人頁、事件頁、事件聊天室共用（12/14 組上決議）。owner：D
import { taEmailWarning, type TaEmailState } from "./event-model";

export function TaEmailWarning({
  state,
  overdue,
  adopted = false,
}: {
  state: TaEmailState;
  overdue: boolean;
  /** 已經選出方案、分工草稿還沒送出：逾時一樣會寄 */
  adopted?: boolean;
}) {
  return (
    <p
      role="alert"
      className="rounded-card bg-danger px-3 py-2 text-lg leading-snug font-bold text-surface"
    >
      <span aria-hidden="true">⚠ </span>
      {taEmailWarning(state, overdue, adopted)}
    </p>
  );
}
