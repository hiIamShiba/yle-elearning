type Receipt = { id: string; digest: string };
export type ReceiptMemory = { current: Receipt | null };

const digestPattern = /^[0-9a-f]{64}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function submissionReceipt(key: string, digest: string, memory: ReceiptMemory): string {
  if (!digestPattern.test(digest)) throw new Error("Invalid submission digest");
  let saved = memory.current;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && "id" in parsed && "digest" in parsed &&
          typeof parsed.id === "string" && uuidPattern.test(parsed.id) &&
          typeof parsed.digest === "string" && digestPattern.test(parsed.digest)) {
        saved = { id: parsed.id, digest: parsed.digest };
      }
    }
  } catch { /* Memory keeps retries working if browser storage is unavailable. */ }
  const id = saved?.digest === digest ? saved.id : crypto.randomUUID();
  memory.current = { id, digest };
  try {
    window.sessionStorage.setItem(key, JSON.stringify(memory.current));
  } catch { /* The current page can still retry using memory. */ }
  return id;
}

export function clearSubmissionReceipt(key: string, memory: ReceiptMemory) {
  memory.current = null;
  try {
    window.sessionStorage.removeItem(key);
  } catch { /* Storage may be disabled. */ }
}
