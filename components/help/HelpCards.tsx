"use client";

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
      <h3 className="break-words text-base font-bold">{name(request.requesterId)}需要協助</h3>
      <p className="text-xs text-ink-muted">
        {request.milestoneName}・{request.taskTitle}
      </p>
      <p className="whitespace-pre-wrap break-words text-sm">{request.content}</p>
      <div className="grid grid-cols-2 gap-2">
        <Button block variant="ghost" onClick={() => onAnswer("declined")}>
          婉拒
        </Button>
        <Button block onClick={() => onAnswer("accepted")}>
          接受
        </Button>
      </div>
    </article>
  );
}

export function HelpStatus({
  request,
  name,
  now,
}: {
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
          ✓ {name(request.requesterId)}、{name(outcome.helperId)}共同負責
        </span>
      ) : (
        <>
          <span className="text-warn">已轉成協調事件</span>
          <span className="ml-auto text-xs text-ink-muted">查看事件（尚未開放）</span>
        </>
      )}
    </div>
  );
}
