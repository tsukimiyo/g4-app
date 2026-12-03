import { redirect } from "next/navigation";
import { MOCK_MODE } from "@/lib/mock-mode";
import { createClient } from "@/lib/supabase/server";
import { ResetPasswordForm } from "./ResetPasswordForm";

// owner：B（W2）。從重設密碼信的連結進來（/auth/callback 已經換好 session），或從個人資料的「更改密碼」進來
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  if (!MOCK_MODE) {
    const db = await createClient();
    const {
      data: { user },
    } = await db.auth.getUser();
    if (!user) redirect("/forgot-password?error=link");
  }
  return <ResetPasswordForm fromProfile={(await searchParams).from === "profile"} />;
}
