import { redirect } from "next/navigation";
import { loadCurrentProfile } from "@/lib/auth/current-profile";
import { safeNext, withNext } from "@/lib/auth/next-path";
import { MOCK_MODE } from "@/lib/mock-mode";
import { loadMockProfile } from "@/lib/mock-profile";
import { createClient } from "@/lib/supabase/server";
import { ProfileForm } from "./ProfileForm";

// owner：B（W2）。第一次登入會被 /auth/continue 帶來這裡；之後從專題一覽右上角的頭貼進來修改
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const next = safeNext((await searchParams).next);
  if (MOCK_MODE) {
    return (
      <ProfileForm
        next={next}
        firstTime={false}
        email="yucheng@example.edu"
        hasPassword
        {...await loadMockProfile()}
      />
    );
  }
  const profile = await loadCurrentProfile(await createClient());
  if (!profile) redirect(withNext("/login", withNext("/profile", next)));
  return (
    <ProfileForm
      next={next}
      firstTime={profile.needsSetup}
      email={profile.email}
      hasPassword={profile.hasPassword}
      displayName={profile.displayName}
      color={profile.color}
    />
  );
}
