import type { ReadingPaperModel } from "@/features/exercises/reading/types";
import type { FinalizedTimedTestResult } from "@/features/exercises/test-runner/types";

export function groupReadingScores(model: ReadingPaperModel, result: FinalizedTimedTestResult) {
  const grades = new Map(result.items.map((item) => [item.exerciseItemId, item.isCorrect]));
  if (grades.size !== model.totalQuestions || result.maxScore !== model.totalQuestions) return null;

  const rows = model.parts.map((part) => ({
    part: part.position,
    correct: part.items.filter((item) => grades.get(item.itemId)).length,
    total: part.items.length,
  }));
  if (model.parts.some((part) => part.items.some((item) => !grades.has(item.itemId))) ||
      rows.reduce((sum, row) => sum + row.correct, 0) !== result.score) return null;

  return rows;
}
