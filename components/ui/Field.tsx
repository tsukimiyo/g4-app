// 表單欄位：標籤＋輸入框＋說明／錯誤訊息。owner：B
// Input、Textarea 可以直接接 React Hook Form 的 register()（React 19 的 ref 是一般 prop）。
//   <Field label="組名" htmlFor="teamName" error={errors.teamName && "請填 1～40 字"}>
//     <Input id="teamName" {...register("teamName")} aria-invalid={!!errors.teamName} />
//   </Field>
import type { ComponentProps, ReactNode } from "react";
import { cx, focusRing } from "./cx";

export type FieldProps = {
  label: ReactNode;
  /** 對應輸入框的 id，點標籤時會聚焦 */
  htmlFor?: string;
  hint?: ReactNode;
  /** 有值就顯示紅字（取代 hint） */
  error?: ReactNode;
  children: ReactNode;
  className?: string;
};

export function Field({ label, htmlFor, hint, error, children, className }: FieldProps) {
  return (
    <div className={cx("mb-3", className)}>
      <label htmlFor={htmlFor} className="mb-1 block text-xs text-ink-muted">
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="mt-1 text-xs text-danger">
          {error}
        </p>
      ) : (
        hint && <p className="mt-1 text-xs leading-normal text-ink-muted">{hint}</p>
      )}
    </div>
  );
}

// 字級用 16px：iOS Safari 在輸入框小於 16px 時，聚焦會自動放大整個畫面
export const inputClass = cx(
  "block w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-base text-ink",
  "placeholder:text-ink-muted/70 disabled:bg-surface-muted aria-invalid:border-danger",
  focusRing,
);

export function Input({ className, ...rest }: ComponentProps<"input">) {
  return <input className={cx(inputClass, className)} {...rest} />;
}

export function Textarea({ className, ...rest }: ComponentProps<"textarea">) {
  return <textarea className={cx(inputClass, "resize-y", className)} {...rest} />;
}
