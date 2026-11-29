// 整列可以點的選項（標題＋說明＋右側箭頭）。owner：B
// 例如選來源（匯入逐字稿／手動分配）、AssigneePicker 的組員清單。
//   <OptionButton title="匯入討論逐字稿" description="上傳 .txt，AI 排出初步分工" onClick={…} />
//   <OptionButton
//     leading={<Avatar member={m} />}
//     title={m.displayName}
//     description="目前沒有工作"
//     trailing={<Tag tone="warn">沒有工作</Tag>}
//     selected={picked}
//   />
import type { ComponentProps, ReactNode } from "react";
import { cx, focusRing } from "./cx";

export type OptionButtonProps = Omit<ComponentProps<"button">, "title"> & {
  title: ReactNode;
  description?: ReactNode;
  leading?: ReactNode;
  /** 右側內容；沒給就顯示「›」 */
  trailing?: ReactNode;
  /** 被選取時外框變深，並設定 aria-pressed（多選時用） */
  selected?: boolean;
};

export function OptionButton({
  title,
  description,
  leading,
  trailing,
  selected,
  type = "button",
  className,
  ...rest
}: OptionButtonProps) {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={cx(
        "mb-1.5 flex w-full cursor-pointer items-center gap-2 rounded-lg border bg-surface p-2.5 text-left text-sm text-ink",
        "disabled:cursor-default disabled:opacity-45",
        focusRing,
        selected ? "border-ink" : "border-line",
        className,
      )}
      {...rest}
    >
      {leading}
      <span className="min-w-0 flex-1">
        <b className="block">{title}</b>
        {description && <small className="block text-xs text-ink-muted">{description}</small>}
      </span>
      {trailing ?? (
        <span aria-hidden="true" className="text-ink-muted">
          ›
        </span>
      )}
    </button>
  );
}
