import { expect, it } from "vitest";
import { readingChanges } from "@/features/exercises/test-runner/response-payload";
import { toRpcAnswerEntries } from "@/features/exercises/test-runner/rpc-helpers";

it("does not send an older tab's unchanged answers with an independent edit", () => {
  const saved = { q1: { optionId: "a" } };
  const changes = readingChanges({ ...saved, q2: { text: "today" } }, saved);
  expect(toRpcAnswerEntries(changes)).toEqual([
    { exerciseItemId: "q2", response: { text: "today" }, expected: {} },
  ]);
});

it("includes previous values for clears and replacements, without mutating the baseline", () => {
  const saved = { q1: { optionId: "a" }, q2: { text: "today" } };
  expect(toRpcAnswerEntries(readingChanges({ q1: {}, q2: { text: "now" } }, saved))).toEqual([
    { exerciseItemId: "q1", response: {}, expected: { optionId: "a" } },
    { exerciseItemId: "q2", response: { text: "now" }, expected: { text: "today" } },
  ]);
  expect(readingChanges(saved, saved)).toEqual([]);
});
