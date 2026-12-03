import { MilestoneView } from "@/components/milestone/MilestoneView";

// owner: A | Week 2
export default async function Page({ params }: { params: Promise<{ pid: string; mid: string }> }) {
  const { pid, mid } = await params;
  return <MilestoneView key={`${pid}:${mid}`} pid={pid} mode="detail" mid={mid} />;
}
