// LLM 呼叫封裝（Claude 或 OpenAI）。owner：E
// 所有 LLM 呼叫都經過這裡，不要在其他地方 new Anthropic() / new OpenAI()。
//
// 供應商由環境變數 LLM_PROVIDER 決定（預設 anthropic，見 .env.example）：
// - anthropic：MODELS.sonnet / MODELS.haiku 直接當模型名稱
// - openai：MODELS.sonnet → OPENAI_MODEL、MODELS.haiku → OPENAI_MODEL_FAST（沒填就用 OPENAI_MODEL）
//
// 重點：
// - 兩邊都用 structured outputs 強制 JSON（Claude：output_config.format；OpenAI：Responses API 的 text.format）
//   Claude 不用 tool_choice 強制呼叫工具（Sonnet 5.5 / Haiku 5.5 不支援 tool_choice: "any" / "tool"，會回 400）
// - OpenAI 的 strict schema 要求每個欄位都是 required，可省略的欄位要寫成 .nullable()（不要用 .optional()）
// - Claude 開啟 fallbacks: "default"：模型因安全政策拒答時，由伺服器自動改用預設的備援模型重試
// - 解析失敗重試一次；再失敗由呼叫端退回手動分配（見 implementation-plan「安全與可控」）
import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { z } from "zod";
import { serverEnv } from "@/lib/env";

/** 模型「角色」。程式裡一律用 MODELS.sonnet / MODELS.haiku，實際模型由 resolveModel() 決定 */
export const MODELS = {
  /** 逐字稿抽取分工、協調方案、期末摘要 */
  sonnet: "claude-sonnet-5-5",
  /** 疑問改寫、分類 */
  haiku: "claude-haiku-5-5",
} as const;
export type ModelId = (typeof MODELS)[keyof typeof MODELS];

export type LlmProvider = "anthropic" | "openai";

/** 這次實際會用的供應商與模型名稱（eval 與 llm_raw 記錄用） */
export function resolveModel(model: ModelId): { provider: LlmProvider; model: string } {
  const provider = serverEnv.llmProvider();
  if (provider === "anthropic") return { provider, model };
  return {
    provider,
    model: model === MODELS.haiku ? serverEnv.openaiModelFast() : serverEnv.openaiModel(),
  };
}

export class LlmError extends Error {
  constructor(
    public readonly reason: "REFUSAL" | "MAX_TOKENS" | "PARSE_FAILED",
    message: string,
  ) {
    super(message);
  }
}

export type StructuredCall<S extends z.ZodType> = {
  model: ModelId;
  system: string;
  user: string;
  schema: S;
  maxTokens?: number;
  effort?: "low" | "medium" | "high";
};

export type StructuredResult<S extends z.ZodType> = {
  data: z.infer<S>;
  provider: LlmProvider;
  /** 實際呼叫的模型名稱 */
  model: string;
  /** 供應商的原始回應，存進 llm_raw 方便除錯；格式依供應商而不同 */
  raw: unknown;
};

const DEFAULT_MAX_TOKENS = 16000;

/** 每次呼叫用掉的 token（eval 算費用用；拒答、截斷的呼叫也算，因為一樣會收費） */
export type LlmUsage = { model: string; inputTokens: number; outputTokens: number };
let usageListener: ((usage: LlmUsage) => void) | null = null;

/** eval 用：註冊一個 listener 收每次呼叫的用量；傳 null 取消 */
export function setLlmUsageListener(listener: ((usage: LlmUsage) => void) | null): void {
  usageListener = listener;
}

function reportUsage(
  model: string,
  usage: { input_tokens?: number | null; output_tokens?: number | null } | null | undefined,
): void {
  if (!usageListener || !usage) return;
  usageListener({
    model,
    inputTokens: usage.input_tokens ?? 0,
    outputTokens: usage.output_tokens ?? 0,
  });
}

export async function generateStructured<S extends z.ZodType>(
  call: StructuredCall<S>,
): Promise<StructuredResult<S>> {
  const { provider, model } = resolveModel(call.model);
  const { data, raw } =
    provider === "openai"
      ? await generateWithOpenAI(call, model)
      : await generateWithAnthropic(call, model);
  return { data, provider, model, raw };
}

// --- Claude ---

let anthropicClient: Anthropic | null = null;
function getAnthropic(): Anthropic {
  // 讀環境變數 ANTHROPIC_API_KEY
  anthropicClient ??= new Anthropic();
  return anthropicClient;
}

async function generateWithAnthropic<S extends z.ZodType>(
  call: StructuredCall<S>,
  model: string,
): Promise<{ data: z.infer<S>; raw: unknown }> {
  const response = await getAnthropic().beta.messages.parse({
    model,
    max_tokens: call.maxTokens ?? DEFAULT_MAX_TOKENS,
    system: call.system,
    messages: [{ role: "user", content: call.user }],
    output_config: {
      format: betaZodOutputFormat(call.schema),
      ...(call.effort ? { effort: call.effort } : {}),
    },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
  });
  reportUsage(response.model ?? model, response.usage);

  if (response.stop_reason === "refusal") {
    throw new LlmError("REFUSAL", "模型拒絕回應這份內容");
  }
  if (response.stop_reason === "max_tokens") {
    throw new LlmError("MAX_TOKENS", "輸出超過 max_tokens，內容可能被截斷");
  }
  if (response.parsed_output == null) {
    throw new LlmError("PARSE_FAILED", "模型輸出不符合 schema");
  }
  return { data: response.parsed_output as z.infer<S>, raw: response };
}

// --- OpenAI ---

let openaiClient: OpenAI | null = null;
function getOpenAI(): OpenAI {
  // 讀環境變數 OPENAI_API_KEY
  openaiClient ??= new OpenAI();
  return openaiClient;
}

async function generateWithOpenAI<S extends z.ZodType>(
  call: StructuredCall<S>,
  model: string,
): Promise<{ data: z.infer<S>; raw: unknown }> {
  let response;
  try {
    response = await getOpenAI().responses.parse({
      model,
      instructions: call.system,
      input: call.user,
      max_output_tokens: call.maxTokens ?? DEFAULT_MAX_TOKENS,
      text: { format: zodTextFormat(call.schema, "output") },
      ...(call.effort ? { reasoning: { effort: call.effort } } : {}),
      store: false,
    });
  } catch (err) {
    // SDK 在 JSON 壞掉或不符合 schema 時直接丟錯；網路／API 錯誤照常往上丟
    if (err instanceof SyntaxError || err instanceof z.ZodError) {
      throw new LlmError("PARSE_FAILED", "模型輸出不符合 schema");
    }
    throw err;
  }
  reportUsage(model, response.usage);

  const refused = response.output.some(
    (item) => item.type === "message" && item.content.some((c) => c.type === "refusal"),
  );
  if (refused) {
    throw new LlmError("REFUSAL", "模型拒絕回應這份內容");
  }
  if (response.incomplete_details?.reason === "max_output_tokens") {
    throw new LlmError("MAX_TOKENS", "輸出超過 max_tokens，內容可能被截斷");
  }
  if (response.output_parsed == null) {
    throw new LlmError("PARSE_FAILED", "模型輸出不符合 schema");
  }
  return { data: response.output_parsed as z.infer<S>, raw: response };
}
