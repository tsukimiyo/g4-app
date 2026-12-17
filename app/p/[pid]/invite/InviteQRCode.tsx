import { inviteQrMatrix } from "./invite-qr";

export function InviteQRCode({ link }: { link: string }) {
  const matrix = inviteQrMatrix(link);
  if (!matrix) return <p className="mt-3 text-xs text-ink-muted">連結太長，請使用複製連結邀請。</p>;
  const size = matrix.length + 8; // four-module quiet zone on every side
  const path = matrix.map((row, r) => row.map((dark, c) => dark ? `M${c + 4} ${r + 4}h1v1h-1z` : "").join("")).join("");
  return (
    <figure className="mt-4 flex flex-col items-center gap-2 border-t border-line pt-4">
      <svg
        role="img"
        aria-label="專題邀請 QR Code"
        viewBox={`0 0 ${size} ${size}`}
        shapeRendering="crispEdges"
        className="h-auto w-full max-w-64"
      >
        <rect width={size} height={size} fill="white" />
        <path d={path} fill="black" />
      </svg>
      <figcaption className="text-center text-xs text-ink-muted">掃描 QR Code 加入專題</figcaption>
    </figure>
  );
}
