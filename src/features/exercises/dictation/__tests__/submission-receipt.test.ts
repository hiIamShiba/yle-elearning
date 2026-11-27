import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearSubmissionReceipt, submissionReceipt, type ReceiptMemory } from "@/features/exercises/dictation/submission-receipt";

afterEach(() => vi.unstubAllGlobals());

describe("submission receipt", () => {
  it("stores only a UUID and digest, and reuses them after reload", () => {
    const values = new Map<string, string>();
    vi.stubGlobal("window", { sessionStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    } });
    const response = "student response";
    const digest = createHash("sha256").update(response).digest("hex");
    const memory: ReceiptMemory = { current: null };
    const id = submissionReceipt("receipt", digest, memory);
    expect(JSON.parse(values.get("receipt")!)).toEqual({ id, digest });
    expect(values.get("receipt")).not.toContain(response);
    expect(submissionReceipt("receipt", digest, { current: null })).toBe(id);
    clearSubmissionReceipt("receipt", memory);
    expect(values.has("receipt")).toBe(false);
    expect(submissionReceipt("receipt", digest, memory)).not.toBe(id);
  });

  it("uses memory for retries when session storage is unavailable", () => {
    vi.stubGlobal("window", { get sessionStorage(): never { throw new Error("disabled"); } });
    const memory: ReceiptMemory = { current: null };
    const id = submissionReceipt("receipt", "b".repeat(64), memory);
    expect(submissionReceipt("receipt", "b".repeat(64), memory)).toBe(id);
    clearSubmissionReceipt("receipt", memory);
    expect(submissionReceipt("receipt", "b".repeat(64), memory)).not.toBe(id);
  });
});
