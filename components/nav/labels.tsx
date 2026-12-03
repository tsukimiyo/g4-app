// B 的頁面用的灰色小標題：比共用元件大一級（14px）。owner：B
// 不直接改 components/ui，才不會連 A 的頁面一起變。
import { Field as UiField, SectionLabel as UiSectionLabel, cx } from "@/components/ui";
import type { ComponentProps } from "react";

export function Field({ className, ...rest }: ComponentProps<typeof UiField>) {
  return <UiField className={cx("[&>label]:text-sm", className)} {...rest} />;
}

export function SectionLabel({ className, ...rest }: ComponentProps<typeof UiSectionLabel>) {
  return <UiSectionLabel className={cx("text-sm!", className)} {...rest} />;
}
