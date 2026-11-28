import { describe, expect, it } from "vitest";
import { attemptPercentage, progressLabel, summarizeProgress, summarizeStudyProgress, type LearningAttempt } from "@/features/learning/progress";

function attempt(exercise: string, score: number | null, submitted = true): LearningAttempt {
  return { id: crypto.randomUUID(), exercise_id: exercise, score, max_score: 1, started_at: "2026-11-01T12:00:00Z", submitted_at: submitted ? "2026-11-01T12:01:00Z" : null };
}

describe("saved learning progress", () => {
  it("counts exercises once while retaining repeated attempts and their best result", () => {
    const result = summarizeProgress([attempt("first", 0.8), attempt("first", 0.4), attempt("second", 0), attempt("third", null, false)]);
    expect(result.completed).toBe(2);
    expect(result.submitted).toBe(3);
    expect(result.average).toBe(40);
    expect(result.byExercise.get("first")).toEqual({ completed: true, best: 80, attempts: 2 });
    expect(result.byExercise.get("second")?.best).toBe(0);
    expect(progressLabel(result.byExercise.get("third"))).toBe("In progress");
    expect(progressLabel()).toBe("Not started");
  });

  it("does not treat ungraded or in-progress attempts as zero accuracy", () => {
    expect(summarizeProgress([attempt("draft", null, false)]).average).toBeNull();
    expect(attemptPercentage({ score: 1, max_score: 0, submitted_at: "date" })).toBeNull();
    expect(attemptPercentage({ score: 1, max_score: 1, submitted_at: null })).toBeNull();
  });

  it("normalizes to max score and bounds historical values", () => {
    expect(attemptPercentage({ score: 3, max_score: 4, submitted_at: "date" })).toBe(75);
    expect(attemptPercentage({ score: 2, max_score: 1, submitted_at: "date" })).toBe(100);
    expect(attemptPercentage({ score: -1, max_score: 1, submitted_at: "date" })).toBe(0);
    expect(summarizeProgress([])).toMatchObject({ completed: 0, submitted: 0, average: null });
  });

  it("tracks study completions separately from scored accuracy", () => {
    const studyMap = summarizeStudyProgress([
      { id: "s1", exercise_id: "vocab-1", mode: "flashcards", completed_at: "2026-11-28T01:00:00Z" },
      { id: "s2", exercise_id: "vocab-1", mode: "learn_theory", completed_at: "2026-11-28T02:00:00Z" },
    ]);
    expect(studyMap.get("vocab-1")).toEqual({
      studied: true,
      modes: ["flashcards", "learn_theory"],
      lastCompletedAt: "2026-11-28T02:00:00Z",
    });
    expect(progressLabel(undefined, true)).toBe("Studied");
    expect(summarizeProgress([{ ...attempt("self-check-only", 0, true), max_score: 0 }]).average).toBeNull();
  });
});
