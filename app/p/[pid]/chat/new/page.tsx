import { NewChannelForm } from "@/components/chat/NewChannelForm";

// owner：B（W2）
export default async function Page({ params }: { params: Promise<{ pid: string }> }) {
  const { pid } = await params;
  return <NewChannelForm key={pid} pid={pid} />;
}
