import { ChannelList } from "@/components/chat/ChannelList";

// owner：B（W2）
export default async function Page({ params }: { params: Promise<{ pid: string }> }) {
  const { pid } = await params;
  return <ChannelList key={pid} pid={pid} />;
}
