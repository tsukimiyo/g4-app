// 方案卡裡的「會改的任務」：排版跟聊天室的分工草稿一樣（新增／修改標籤、右邊負責人、下面截止日），只能看；點開才顯示。owner：B
import { Avatar, cx } from "@/components/ui";
import type { AvatarMember } from "@/components/ui/Avatar";
import type { ProposalTask } from "./proposal-changes";

// 跟 components/chat/ChatDraftSession.tsx 的標籤同色
const KIND_LABEL = {
  add: { text: "新增", className: "bg-ok-soft text-ok" },
  edit: { text: "修改", className: "bg-changed text-ink" },
} as const;

type Props = { tasks: ProposalTask[]; members: (AvatarMember & { id: string })[] };

export function ProposalChanges({ tasks, members }: Props) {
  if (tasks.length === 0) return null;
  const find = (id: string) => members.find((m) => m.id === id);
  const nameOf = (id: string) => find(id)?.displayName ?? "未知組員";

  return (
    <details className="mt-3 rounded-xl bg-surface-muted px-3">
      <summary className="cursor-pointer py-2.5 text-sm font-bold">
        查看會改的任務（{tasks.length} 項）
      </summary>
      <ul aria-label="會改的任務" className="divide-y divide-line border-t border-line">
        {tasks.map((task) => {
          const label = KIND_LABEL[task.kind];
          const { before } = task;
          const parts = task.assignees.filter((a) => a.part);
          return (
            <li key={task.key} className="py-3">
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold break-words">{task.title}</p>
                  <span
                    className={cx(
                      "mt-1 inline-block rounded-full px-1.5 text-[11px] font-bold",
                      label.className,
                    )}
                  >
                    {label.text}
                  </span>
                </div>
                <div className="flex min-w-0 flex-wrap justify-end gap-1">
                  {task.assignees.length === 0 && (
                    <span className="text-xs text-ink-muted">未指派</span>
                  )}
                  {task.assignees.map((a) => {
                    const member = find(a.memberId);
                    return (
                      <span
                        key={a.memberId}
                        className="inline-flex max-w-full items-center gap-1 rounded-full bg-surface px-1.5 py-1 text-xs"
                      >
                        {member && <Avatar member={member} size="xs" />}
                        <span className="min-w-0 break-all">{nameOf(a.memberId)}</span>
                      </span>
                    );
                  })}
                </div>
              </div>
              <p className="mt-1 text-sm">
                <span className="text-xs text-ink-muted">截止</span> {task.deadline ?? "尚未設定"}
              </p>
              {parts.length > 0 && (
                <p className="mt-1 text-xs break-words">
                  {parts.map((a) => `${nameOf(a.memberId)}：${a.part}`).join("、")}
                </p>
              )}
              {task.kind === "edit" && (
                <div className="mt-1 text-xs break-words text-ink-muted">
                  {before.title !== undefined && <p>原本名稱：{before.title}</p>}
                  {before.assignees !== undefined && (
                    <p>
                      原本負責人：
                      {before.assignees
                        .map((a) => nameOf(a.memberId) + (a.part ? `（${a.part}）` : ""))
                        .join("、") || "未指派"}
                    </p>
                  )}
                  {before.deadline !== undefined && (
                    <p>原本截止：{before.deadline ?? "尚未設定"}</p>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
