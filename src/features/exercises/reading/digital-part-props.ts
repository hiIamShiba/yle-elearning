import type { ReadingPartModel } from "@/features/exercises/reading/types";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

export type DigitalPartProps<T extends ReadingPartModel> = {
  part: T;
  questionNumber: number;
  focusSeq: number;
  responses: Record<string, SavedTestResponse>;
  onUpdateAnswer: (itemId: string, nextValue: SavedTestResponse) => void;
  onSelectQuestion: (questionNumber: number) => void;
};
