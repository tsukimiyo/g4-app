import { DraftTask } from "@/lib/schemas/division";

const STORAGE_KEY = "g4-app:demo:confirmation-tasks";

export function writeDemoConfirmationTasks(
  tasks: DraftTask[],
  storage: Pick<Storage, "setItem"> = sessionStorage,
): void {
  const validated = DraftTask.array().min(1).parse(tasks);

  storage.setItem(STORAGE_KEY, JSON.stringify(validated));
}

export function readDemoConfirmationTasks(
  storage: Pick<Storage, "getItem"> = sessionStorage,
): DraftTask[] | null {
  const raw = storage.getItem(STORAGE_KEY);

  if (raw === null) {
    return null;
  }

  return DraftTask.array().min(1).parse(JSON.parse(raw));
}

export function clearDemoConfirmationTasks(
  storage: Pick<Storage, "removeItem"> = sessionStorage,
): void {
  storage.removeItem(STORAGE_KEY);
}
