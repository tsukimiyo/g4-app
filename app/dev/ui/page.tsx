// /dev/ui — 共用元件展示頁，只在開發時開得到（production 回 404）。owner：B
import { notFound } from "next/navigation";
import { UiShowcase } from "./UiShowcase";

export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <UiShowcase />;
}
