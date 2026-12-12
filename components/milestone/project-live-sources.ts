// owner: A | Project-scoped, published tables only. Never subscribe to anonymous reviews.
import type { LiveSource } from "@/lib/hooks/use-live-refresh";

export function projectReadSources(
  pid: string,
  view: "milestone" | "dashboard" | "review" | "frequency",
): LiveSource[] {
  const filter = `project_id=eq.${pid}`;
  const tables: LiveSource["table"][] = ["tasks", "milestones", "division_drafts"];
  if (view === "dashboard" || view === "review") tables.push("checkins", "notifications");
  if (view === "dashboard") tables.push("events", "help_request_groups", "help_requests");
  return tables.map((table) => ({ table, filter }));
}
