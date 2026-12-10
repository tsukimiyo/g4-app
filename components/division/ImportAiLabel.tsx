import { AiLabel } from "@/components/ui/AiLabel";

export function ImportAiLabel({ mock }: { mock: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <AiLabel mock={mock} />
      <span className="text-xs text-ink-muted">
        {mock ? "Mock 不會實際呼叫 AI" : "匯入後由 AI 協助整理分工"}
      </span>
    </div>
  );
}
