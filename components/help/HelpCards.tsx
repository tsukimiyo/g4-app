"use client";

import Link from "next/link";
import { eventHref, type LiveHelpItem, type DashboardHelp } from "./help-data";
import { Button } from "@/components/ui";
import { mockHelpOutcome, type MockHelpRequest } from "./mock-help";

type Names = (id: string) => string;
export function HelpInboxCard({
  request,
  name,
  onAnswer,
}: {
  request: MockHelpRequest;
  name: Names;
  onAnswer: (answer: "accepted" | "declined") => void;
}) {
  return (
    <article className="space-y-2 rounded-card border border-warn bg-warn-soft p-3">
      <h3 className="break-words text-base font-bold">「{request.taskTitle}」需要協助</h3>
      <p className="text-xs text-ink-muted">
        {request.milestoneName}・負責人 {name(request.requesterId)}
      </p>
      <p className="whitespace-pre-wrap break-words text-sm">{request.content}</p>
      <div className="grid grid-cols-2 gap-2">
        <Button block variant="ghost" onClick={() => onAnswer("declined")}>
          婉拒
        </Button>
        <Button block onClick={() => onAnswer("accepted")}>
          加入共同負責
        </Button>
      </div>
    </article>
  );
}

export function HelpStatus({
  pid,
  request,
  name,
  now,
}: {
  pid: string;
  request: MockHelpRequest;
  name: Names;
  now: number;
}) {
  const outcome = mockHelpOutcome(request, now);
  return (
    <div className="flex items-center gap-2 border-t border-line pt-2 text-sm font-medium">
      {outcome.kind === "waiting" ? (
        <span className="text-ink-muted">◷ 求助詢問中</span>
      ) : outcome.kind === "accepted" ? (
        <span className="text-green-700">
          {name(request.requesterId)}、{outcome.helperIds.map(name).join("、")}共同負責
        </span>
      ) : (
        <>
          <span className="text-warn">已轉成協調事件</span>
          {/* demo 的示意事件：連到事件頁的 mock（id 與個人頁「需要協調」卡相同） */}
          <Link
            className="ml-auto text-xs font-bold text-ink underline"
            href={eventHref(pid, `help:${request.id}`)}
          >
            查看協調
          </Link>
        </>
      )}
    </div>
  );
}

export function LiveHelpInboxCard({
  request,
  milestoneName,
  busy,
  onAnswer,
}: {
  request: LiveHelpItem;
  milestoneName: string;
  busy: boolean;
  onAnswer: (action: "accept" | "decline") => void;
}) {
  return (
    <article className="space-y-2 rounded-card border border-warn bg-warn-soft p-3">
      <h3 className="break-words text-base font-bold">「{request.taskTitle}」需要協助</h3>
      <p className="text-xs text-ink-muted">
        {milestoneName}・負責人 {request.requesterName}
      </p>
      <p className="whitespace-pre-wrap break-words text-sm">{request.content}</p>
      <div className="grid grid-cols-2 gap-2">
        <Button block variant="ghost" disabled={busy} onClick={() => onAnswer("decline")}>
          婉拒
        </Button>
        <Button block disabled={busy} onClick={() => onAnswer("accept")}>
          加入共同負責
        </Button>
      </div>
    </article>
  );
}

export function LiveHelpStatus({ request, help }: { request: LiveHelpItem; help: DashboardHelp }) {
  const task = help.project.tasks.find((t) => t.id === request.taskId);
  const names = task?.assigneeIds
    .map((id) => help.project.members.find((m) => m.id === id)?.displayName ?? "組員")
    .join("、");
  return (
    <div className="flex items-center gap-2 border-t border-line pt-2 text-sm font-medium">
      {request.status === "pending" ? (
        <span className="text-ink-muted">◷ 求助詢問中</span>
      ) : request.status === "accepted" ? (
        <span className="text-green-700">{names ? `${names}共同負責` : "已有組員接受協助"}</span>
      ) : (
        <>
          <span className="text-warn">已轉成協調事件</span>
          {request.eventId && (
            <Link
              className="ml-auto text-xs underline"
              href={eventHref(request.projectId, request.eventId)}
            >
              查看協調 ›
            </Link>
          )}
        </>
      )}
    </div>
  );
}
