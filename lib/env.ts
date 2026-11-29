// 環境變數。NEXT_PUBLIC_* 必須寫成完整的 process.env.NEXT_PUBLIC_XXX，Next.js 才會在 build 時替換。
function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`缺少環境變數 ${name}：請照 .env.example 建立 .env.local（見 docs/setup.md）`);
  }
  return value;
}

export const publicEnv = {
  supabaseUrl: () => required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL),
  supabasePublishableKey: () =>
    required(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    ),
  siteUrl: () => process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
};

/** 只能在伺服器端呼叫 */
export const serverEnv = {
  supabaseSecretKey: () => required("SUPABASE_SECRET_KEY", process.env.SUPABASE_SECRET_KEY),
  cronSecret: () => required("CRON_SECRET", process.env.CRON_SECRET),
  llmUseCache: () => process.env.LLM_USE_CACHE === "1",
  /** LLM 供應商：anthropic（預設）或 openai */
  llmProvider: (): "anthropic" | "openai" => {
    const value = process.env.LLM_PROVIDER || "anthropic";
    if (value !== "anthropic" && value !== "openai") {
      throw new Error(`LLM_PROVIDER 只能是 anthropic 或 openai（目前是 ${value}）`);
    }
    return value;
  },
  /** LLM_PROVIDER=openai 時，取代 MODELS.sonnet 的模型 */
  openaiModel: () => required("OPENAI_MODEL", process.env.OPENAI_MODEL),
  /** LLM_PROVIDER=openai 時，取代 MODELS.haiku 的模型；沒填就用 OPENAI_MODEL */
  openaiModelFast: () => process.env.OPENAI_MODEL_FAST || serverEnv.openaiModel(),
};
