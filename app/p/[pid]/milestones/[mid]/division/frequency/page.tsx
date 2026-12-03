// owner: A | Milestone-scoped frequency, deliberately outside the edit lease.
import { notFound } from "next/navigation";
import { FrequencyPage } from "@/components/division/FrequencyPage";
import { id } from "@/lib/schemas/common";
import { MOCK_MODE } from "@/lib/mock-mode";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ pid: string; mid: string }>;
  searchParams: Promise<{ draftId?: string | string[] }>;
}) {
  const { pid, mid } = await params;
  const query = await searchParams;
  const draftId = typeof query.draftId === "string" ? query.draftId : undefined;
  if (!id.safeParse(mid).success || (!(MOCK_MODE && pid === "demo") && !id.safeParse(pid).success))
    notFound();
  return (
    <FrequencyPage key={`${pid}:${mid}:${draftId ?? ""}`} pid={pid} mid={mid} draftId={draftId} />
  );
}
