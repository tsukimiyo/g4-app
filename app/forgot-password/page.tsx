import { ForgotPasswordForm } from "./ForgotPasswordForm";

// owner：B（W2）
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  return <ForgotPasswordForm linkFailed={(await searchParams).error === "link"} />;
}
