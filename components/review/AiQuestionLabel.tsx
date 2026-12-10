import { AiLabel } from "@/components/ui/AiLabel";

// owner: A | The review API currently does not expose whether neutralization succeeded.
export function AiQuestionLabel({ mock = false }: { mock?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <AiLabel mock={mock} />
      <span className="text-xs text-ink-muted">
        {mock ? "Mock 不會實際呼叫 AI" : "嘗試中性化改寫，未改寫時保留原文"}
      </span>
    </div>
  );
}
