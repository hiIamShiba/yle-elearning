import { isItemAnswered, type ReadingPaperModel } from "@/features/exercises/reading/presentation";
import { loadSavedReadingViewState, readReadingPosition, saveReadingViewState } from "@/features/exercises/reading/view-state";
import { z } from "zod";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

const digitalViewSchema = z.object({
  version: z.literal(1),
  currentId: z.string(),
  lastByPart: z.record(z.string(), z.string()),
  bookmarks: z.array(z.string()),
});
export type DigitalReadingView = z.infer<typeof digitalViewSchema>;

export function loadDigitalReadingView(
  attemptId: string | null,
  model: ReadingPaperModel,
  responses: Record<string, SavedTestResponse>,
): DigitalReadingView {
  const items = model.parts.flatMap((part) => [...part.items]);
  const validIds = new Set(items.map((item) => item.itemId));
  const firstUnanswered = items.find((item) => !isItemAnswered(responses[item.itemId]));
  const fallback = firstUnanswered ?? items[0]!;
  const saved = attemptId ? digitalViewSchema.safeParse(readReadingPosition(attemptId)).data : undefined;

  const legacy = !saved && attemptId ? loadSavedReadingViewState(attemptId) : null;
  const lastByPart: Record<string, string> = {};
  for (const [index, part] of model.parts.entries()) {
    const id = saved?.lastByPart[part.partId];
    const oldItem = legacy && (part.role === "missing_sentences"
      ? part.items.find((item) => item.questionNumber === legacy.part4ActiveGap)
      : part.items[legacy.cursors[index]!]);
    if (id && part.items.some((item) => item.itemId === id)) lastByPart[part.partId] = id;
    else if (oldItem) lastByPart[part.partId] = oldItem.itemId;
  }
  const currentId = legacy
    ? lastByPart[model.parts[legacy.activePartIndex]!.partId]
    : saved?.currentId;
  return {
    version: 1,
    currentId: currentId && validIds.has(currentId) ? currentId : fallback.itemId,
    lastByPart,
    bookmarks: [...new Set(saved?.bookmarks.filter((id) => validIds.has(id)))],
  };
}

export function saveDigitalReadingView(attemptId: string, view: DigitalReadingView) {
  saveReadingViewState(attemptId, view);
}

export function clearDigitalReadingView(attemptId: string) {
  saveReadingViewState(attemptId, null);
}
