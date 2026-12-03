import { safeNext } from "@/lib/auth/next-path";
import { SignupForm } from "./SignupForm";

// owner：B（W2）
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  return <SignupForm next={safeNext((await searchParams).next)} />;
}
