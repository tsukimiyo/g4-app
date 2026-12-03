import { safeNext } from "@/lib/auth/next-path";
import { LoginForm } from "./LoginForm";

// owner：B
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; error?: string | string[] }>;
}) {
  const sp = await searchParams;
  const error = Array.isArray(sp.error) ? sp.error[0] : sp.error;
  return <LoginForm next={safeNext(sp.next)} authFailed={error === "auth"} />;
}
