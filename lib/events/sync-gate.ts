// 事件同步的節流：同一個專題同時只跑一次，剛跑過就不重跑。純邏輯，測試：tests/unit/sync-gate.test.ts
export function createSyncGate(
  run: (projectId: string) => Promise<unknown>,
  { ttlMs, now = Date.now }: { ttlMs: number; now?: () => number },
) {
  type Entry = { running: Promise<void> | null; next: Promise<void> | null; startedAt: number };
  const entries = new Map<string, Entry>();

  const entryOf = (pid: string) => {
    let e = entries.get(pid);
    if (!e) entries.set(pid, (e = { running: null, next: null, startedAt: -Infinity }));
    return e;
  };

  function start(pid: string, e: Entry): Promise<void> {
    e.startedAt = now();
    const p: Promise<void> = run(pid).then(
      () => {
        if (e.running === p) e.running = null;
      },
      (err: unknown) => {
        if (e.running === p) e.running = null;
        e.startedAt = -Infinity; // 失敗：下一次讀取再試
        throw err;
      },
    );
    e.running = p;
    return p;
  }

  /** 剛寫入會影響事件的資料：一定跑一次在這之後才開始的同步。已經在跑的可能讀到舊資料，等它跑完再跑 */
  function request(pid: string): Promise<void> {
    const e = entryOf(pid);
    if (!e.running) return start(pid, e);
    e.next ??= e.running
      .catch(() => undefined)
      .then(() => {
        e.next = null;
        return start(pid, e);
      });
    return e.next;
  }

  /** 讀取前：正在跑就等它，ttlMs 內跑過就直接用，否則跑一次 */
  function ensureFresh(pid: string): Promise<void> {
    const e = entryOf(pid);
    const current = e.next ?? e.running;
    if (current) return current;
    if (now() - e.startedAt < ttlMs) return Promise.resolve();
    return start(pid, e);
  }

  return { request, ensureFresh };
}
