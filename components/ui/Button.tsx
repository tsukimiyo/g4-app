// 按鈕。owner：B
//   <Button>送出給全組確認</Button>
//   <Button variant="ghost" size="sm">＋ 新增任務</Button>
//   <Button variant="warn" size="sm">未指派 ＋</Button>
//   <Link href="..." className={buttonClass({ block: true })}>下一步</Link>   ← 連結要長得像按鈕時
import type { ComponentProps } from "react";
import { cx, focusRing } from "./cx";

export type ButtonVariant = "primary" | "ghost" | "danger" | "warn";
export type ButtonSize = "md" | "sm";

type StyleOptions = { variant?: ButtonVariant; size?: ButtonSize; block?: boolean };

const variants: Record<ButtonVariant, string> = {
  primary: "rounded-lg border-brand bg-brand text-brand-ink",
  ghost: "rounded-lg border-line bg-surface text-ink",
  danger: "rounded-lg border-danger bg-danger text-white",
  // prototype 的「未指派 ＋」：橘色虛線膠囊
  warn: "rounded-full border-dashed border-warn bg-warn-soft font-bold text-warn",
};

const sizes: Record<ButtonSize, string> = {
  md: "px-3.5 py-2 text-sm",
  sm: "px-2.5 py-1 text-xs",
};

export function buttonClass({
  variant = "primary",
  size = "md",
  block = false,
}: StyleOptions = {}) {
  return cx(
    "inline-flex cursor-pointer items-center justify-center gap-1.5 border font-medium",
    "disabled:cursor-default disabled:opacity-45",
    focusRing,
    variants[variant],
    sizes[size],
    block && "w-full",
  );
}

export type ButtonProps = ComponentProps<"button"> &
  StyleOptions & {
    /** 送出中：按鈕停用並顯示轉圈 */
    loading?: boolean;
  };

export function Button({
  variant,
  size,
  block,
  loading = false,
  disabled,
  type = "button",
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(buttonClass({ variant, size, block }), className)}
      {...rest}
    >
      {loading && (
        <span
          aria-hidden="true"
          className="size-3.5 animate-spin rounded-full border-2 border-current border-r-transparent"
        />
      )}
      {children}
    </button>
  );
}
