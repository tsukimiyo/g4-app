// owner: D（介面）／E（改寫）| spec-changes #37
// 「有疑問」的一句話要先改寫成中立語氣才給回報人看（避免情緒字眼、也降低從語氣猜出是誰）。
import "server-only";

/**
 * 回傳改寫後的文字；回 null = 沒有改寫，畫面顯示原文。
 * TODO(E, W2)：接上 lib/agent 的中立改寫（generateStructured，MODELS.haiku），
 * 失敗時回 null，不要讓檢查送不出去。
 */
export async function neutralQuestion(question: string): Promise<string | null> {
  void question;
  return null;
}
