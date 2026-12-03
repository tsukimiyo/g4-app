import { ChannelSettings } from "@/components/chat/ChannelSettings";

// owner：B（W2）
export default async function Page({ params }: { params: Promise<{ pid: string; cid: string }> }) {
  const { pid, cid } = await params;
  return <ChannelSettings key={`${pid}:${cid}`} pid={pid} cid={cid} />;
}
