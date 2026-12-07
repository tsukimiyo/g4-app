// owner: A | Week 2 milestone editing entry, separate from Week 1 creator guard.
import { notFound } from "next/navigation";
import MilestoneDivisionPage from "@/components/division/MilestoneDivisionPage";
import { id } from "@/lib/schemas/common";
import { MOCK_MODE } from "@/lib/mock-mode";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ pid: string; mid: string }>;
  searchParams: Promise<{ mode?: string | string[]; channelId?: string | string[] }>;
}) {
  const { pid, mid } = await params;
  const { mode, channelId } = await searchParams;
  const mock = MOCK_MODE && pid === "demo";
  if (!id.safeParse(mid).success || (!mock && !id.safeParse(pid).success)) notFound();
  const initialChannelId =
    mode === "add" && typeof channelId === "string" && id.safeParse(channelId).success
      ? channelId
      : undefined;
  return (
    <MilestoneDivisionPage
      key={`${pid}:${mid}:${mode === "add"}:${initialChannelId ?? ""}`}
      pid={pid}
      mid={mid}
      mock={mock}
      add={mode === "add"}
      initialChannelId={initialChannelId}
    />
  );
}
