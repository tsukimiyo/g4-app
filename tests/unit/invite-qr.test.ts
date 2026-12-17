import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { inviteQrMatrix } from "@/app/p/[pid]/invite/invite-qr";

const fingerprint = (matrix: boolean[][]) =>
  createHash("sha256").update(matrix.map((row) => row.map(Number).join("")).join("")).digest("hex");

describe("invite QR Code", () => {
  it("encodes the complete invitation URL including its query string", () => {
    const link = "https://g4-app.vercel.app/join/ABCD-EFGH?openExternalBrowser=1";
    const matrix = inviteQrMatrix(link)!;
    expect(matrix.length).toBe(33);
    // Independently cross-checked against Python qrcode, byte mode, correction M.
    expect(fingerprint(matrix)).toBe("60cbf88640de4d42f8c26db15fca2c1397edb10d55e4459a968ff423debaedab");
    expect(inviteQrMatrix(link.replace("ABCD", "WXYZ"))).not.toEqual(matrix);
  });
  it("supports longer URLs with version information and unequal RS block sizes", () => {
    const link = `https://${"a".repeat(190)}.example.com/join/ABCD-EFGH?openExternalBrowser=1`;
    const matrix = inviteQrMatrix(link)!;
    expect(matrix.length).toBe(61);
    expect(fingerprint(matrix)).toBe("fb0ddae2e2e7d89f172c629040188eaf480ee3a5adcdde94e29c21a82ea33aec");
  });
  it("fails gracefully for empty and unsupported links", () => {
    expect(inviteQrMatrix("")).toBeNull();
    expect(inviteQrMatrix("x".repeat(1000))).toBeNull();
  });
});
