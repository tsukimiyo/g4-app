import { JoinForm } from "./JoinForm";

// owner：B（W1）。沒登入時由 proxy 導到 /login?next=/join/<code>。
export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <JoinForm code={decodeURIComponent(code)} />;
}
