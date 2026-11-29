// 卡片：白底、細框、圓角 10px。owner：B
//   <Card title="整理教授 feedback" description="截止 12/4">…</Card>
import type { ComponentProps, ReactNode } from "react";
import { cx } from "./cx";

export type CardProps = Omit<ComponentProps<"div">, "title"> & {
  title?: ReactNode;
  description?: ReactNode;
};

export function Card({ title, description, className, children, ...rest }: CardProps) {
  return (
    <div
      className={cx("rounded-card border border-line bg-surface px-3 py-3", className)}
      {...rest}
    >
      {title && <h3 className="mb-1 text-sm font-bold">{title}</h3>}
      {description && <p className="text-xs leading-normal text-ink-muted">{description}</p>}
      {children}
    </div>
  );
}
