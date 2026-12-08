export function ImportAiLabel({ mock }: { mock: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="inline-flex rounded-full bg-info-soft px-2 py-0.5 text-xs font-medium text-info">
        {mock ? "AI 整理（示意）" : "AI 整理"}
      </span>
      <span className="text-xs text-ink-muted">
        {mock ? "Mock 不會實際呼叫 AI" : "匯入後由 AI 協助整理分工"}
      </span>
    </div>
  );
}
