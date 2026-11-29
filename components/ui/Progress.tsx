// 進度七階段：色塊標籤與進度條。owner：B
// 數值對應 tasks.progress 的 check（0, 10, 25, 50, 75, 90, 100）。
//   <ProgressChip value={50} />            「做一半」
//   <ProgressChip value={null} />          「尚未回報」
//   <ProgressBar value={50} />
import { cx } from "./cx";
import { Tag } from "./Tag";

export const PROGRESS_LEVELS = [
  { value: 0, label: "未開工", className: "bg-progress-0 text-ink" },
  { value: 10, label: "剛開始", className: "bg-progress-10 text-ink" },
  { value: 25, label: "做一些", className: "bg-progress-25 text-ink" },
  { value: 50, label: "做一半", className: "bg-progress-50 text-ink" },
  { value: 75, label: "大部分完成", className: "bg-progress-75 text-white" },
  { value: 90, label: "收尾中", className: "bg-progress-90 text-white" },
  { value: 100, label: "完工", className: "bg-progress-100 text-white" },
] as const;

export type ProgressValue = (typeof PROGRESS_LEVELS)[number]["value"];

/** 不在七階段裡的值一律當成「未開工」 */
export function progressLevel(value: number) {
  return PROGRESS_LEVELS.find((l) => l.value === value) ?? PROGRESS_LEVELS[0];
}

export function ProgressChip({
  value,
  size = "md",
  className,
}: {
  /** null = 還沒回報過 */
  value: number | null;
  size?: "md" | "lg";
  className?: string;
}) {
  if (value === null) return <Tag tone="pending">尚未回報</Tag>;
  const level = progressLevel(value);
  return (
    <span
      className={cx(
        "inline-block flex-none rounded-full font-bold whitespace-nowrap",
        size === "lg" ? "px-3.5 py-1.5 text-xl" : "px-2 py-0.5 text-[11px]",
        level.className,
        className,
      )}
    >
      {level.label}
    </span>
  );
}

export function ProgressBar({ value, className }: { value: number | null; className?: string }) {
  const level = progressLevel(value ?? 0);
  const width = value ?? 0;
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={width}
      aria-valuetext={value === null ? "尚未回報" : level.label}
      className={cx("h-1.5 overflow-hidden rounded-[3px] bg-surface-muted", className)}
    >
      <div className={cx("h-full", level.className)} style={{ width: `${width}%` }} />
    </div>
  );
}
