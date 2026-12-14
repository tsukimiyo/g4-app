"use client";

// 助教查看頁的連結：打開看，或複製後自己寄。owner：D
import { useState } from "react";

export function TaLink({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      setCopied(true);
    } catch {
      // clipboard 只能在 https 或 localhost 用：改成直接打開，從網址列複製
      window.open(path, "_blank", "noopener");
    }
  }
  return (
    <p className="flex gap-4 text-xs font-bold">
      <a href={path} target="_blank" rel="noreferrer" className="underline">
        看助教會看到的頁面 ›
      </a>
      <button type="button" onClick={() => void copy()} className="underline">
        {copied ? "已複製連結" : "複製助教連結"}
      </button>
    </p>
  );
}
