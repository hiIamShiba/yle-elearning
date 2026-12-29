import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

export function toResponsePayload(
  responses: Readonly<Record<string, SavedTestResponse>>,
  touchedItemIds?: ReadonlySet<string>,
) {
  return Object.entries(responses)
    .filter(
      ([itemId, value]) =>
        value.optionId !== undefined ||
        value.text !== undefined ||
        Boolean(touchedItemIds?.has(itemId)),
    )
    .map(([exerciseItemId, value]) => ({
      exerciseItemId,
      ...(value.optionId !== undefined ? { optionId: value.optionId } : {}),
      ...(value.text !== undefined ? { text: value.text } : {}),
    }));
}

/** Compare with the last acknowledged snapshot, including explicit clears. */
export function readingChanges(
  responses: Readonly<Record<string, SavedTestResponse>>,
  saved: Readonly<Record<string, SavedTestResponse>>,
) {
  return Object.entries(responses).flatMap(([exerciseItemId, response]) => {
    const expected = saved[exerciseItemId] ?? {};
    if (expected.optionId === response.optionId && expected.text === response.text) return [];
    return [{ exerciseItemId, ...response, expected }];
  });
}
