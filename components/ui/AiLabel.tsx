// owner: A | Shared AI attribution badge; Mock never claims a real AI call.
export function AiLabel({ mock = false }: { mock?: boolean }) {
  return (
    <span className="inline-flex rounded-full bg-info-soft px-2 py-0.5 text-xs font-medium text-info">
      {mock ? "AI 整理（示意）" : "AI 整理"}
    </span>
  );
}
