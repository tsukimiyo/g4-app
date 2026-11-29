// 分段選擇（一排按鈕選一個）。owner：B
// 例如回報頻率「每 3 天／每週／每 2 週／自訂」、手動分配時選負責人。
//   <Segmented
//     label="回報頻率"
//     options={[{ value: 3, label: "每 3 天" }, { value: 7, label: "每週" }]}
//     value={days}
//     onChange={setDays}
//   />
import { cx, focusRing } from "./cx";

export type SegmentedOption<T> = { value: T; label: string };

export type SegmentedProps<T extends string | number> = {
  /** 給螢幕閱讀器的群組名稱 */
  label: string;
  options: SegmentedOption<T>[];
  /** null = 都還沒選 */
  value: T | null;
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
};

export function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
  disabled,
  className,
}: SegmentedProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className={cx("flex gap-1", className)}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => onChange(o.value)}
            className={cx(
              "min-w-0 flex-1 cursor-pointer rounded-md border py-1.5 text-xs disabled:cursor-default disabled:opacity-45",
              focusRing,
              on ? "border-ink bg-ink text-surface" : "border-line bg-surface text-ink",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
