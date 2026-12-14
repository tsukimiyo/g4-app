import type { ReceivedQuestion } from "@/lib/schemas/week2-reviews";
export function canRecheck(q: ReceivedQuestion, now = Date.now()) {
  return (
    q.source === "assigned" &&
    q.round === 1 &&
    !q.rechecked &&
    !q.closed &&
    q.recheckDueAt !== null &&
    Date.parse(q.recheckDueAt) > now
  );
}
