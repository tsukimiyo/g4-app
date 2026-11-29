// 組員頭貼：彩色圓形＋名字第一個字。owner：B
// 組員的顏色存在資料庫 members.color（依加入順序取色盤），所以這裡用 style 帶入，不是寫死的色碼。
//   <Avatar member={m} />                    30px
//   <Avatar member={m} size="xs" />          18px（分工表的負責人）
//   <MemberName member={m} part="剪接" />    頭貼＋名字（＋負責的部分）
//   <AvatarList items={[{ member: m, label: "等待中", dimmed: true }]} />
import type { CSSProperties } from "react";
import { cx } from "./cx";

/** A 的元件（DivisionEditor 等）傳進來的組員格式直接可以用 */
export type AvatarMember = { displayName: string; color: string };

export type AvatarSize = "xs" | "sm" | "md" | "lg";

const sizes: Record<AvatarSize, string> = {
  xs: "size-[18px] text-[9px]",
  sm: "size-[22px] text-[10px]",
  md: "size-[30px] text-xs",
  lg: "size-10 text-base",
};

/** 名字的第一個字（用 Array.from 才不會把 emoji 切半） */
export function initialOf(name: string): string {
  return Array.from(name.trim())[0] ?? "?";
}

export type AvatarProps = {
  member: AvatarMember;
  size?: AvatarSize;
  /** 外圈：標示「我」或被選取的人 */
  ring?: boolean;
  /** 旁邊沒有顯示名字時設 true，讓螢幕閱讀器念出名字 */
  labelled?: boolean;
  className?: string;
};

export function Avatar({
  member,
  size = "md",
  ring = false,
  labelled = false,
  className,
}: AvatarProps) {
  const style: CSSProperties = { backgroundColor: member.color };
  if (ring) {
    style.boxShadow = `0 0 0 2px var(--color-surface), 0 0 0 4px ${member.color}`;
  }
  return (
    <span
      className={cx(
        "inline-grid flex-none place-items-center rounded-full leading-none font-bold text-white",
        sizes[size],
        className,
      )}
      style={style}
      {...(labelled
        ? { role: "img", "aria-label": member.displayName, title: member.displayName }
        : { "aria-hidden": true })}
    >
      {initialOf(member.displayName)}
    </span>
  );
}

export type MemberNameProps = {
  member: AvatarMember;
  /** 多人負責時，這個人負責的部分 */
  part?: string | null;
  size?: AvatarSize;
  className?: string;
};

export function MemberName({ member, part, size = "xs", className }: MemberNameProps) {
  return (
    <span className={cx("inline-flex flex-col", className)}>
      <span className="inline-flex items-center gap-1.5 text-[13px] font-bold">
        <Avatar member={member} size={size} />
        {member.displayName}
      </span>
      {part && <small className="text-[11px] text-ink-muted">{part}</small>}
    </span>
  );
}

export type AvatarListItem = {
  member: AvatarMember;
  /** 頭貼下方的字，預設是名字 */
  label?: string;
  /** 變淡：還沒確認、還沒加入 */
  dimmed?: boolean;
};

export function AvatarList({ items, className }: { items: AvatarListItem[]; className?: string }) {
  return (
    <ul className={cx("flex flex-wrap gap-2.5", className)}>
      {items.map(({ member, label, dimmed }, i) => (
        <li
          key={`${member.displayName}-${i}`}
          className={cx("flex flex-col items-center gap-1 text-[11px]", dimmed && "opacity-35")}
        >
          <Avatar member={member} />
          {label ?? member.displayName}
        </li>
      ))}
    </ul>
  );
}
