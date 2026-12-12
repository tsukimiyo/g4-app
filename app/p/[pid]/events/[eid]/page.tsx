import { EventView } from "@/components/events/EventView";

// owner：B（Week 3，spec-changes #44）。轉紅色、寄信給助教的通知都連到這裡
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ pid: string; eid: string }>;
  searchParams: Promise<{ mock?: string | string[] }>;
}) {
  const { pid, eid } = await params;
  const { mock } = await searchParams;
  return (
    <EventView key={eid} pid={pid} eid={eid} mock={typeof mock === "string" ? mock : undefined} />
  );
}
