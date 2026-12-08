import { describe, expect, it } from "vitest";
import {
  attemptPercentage,
  isDictationPracticeAttempt,
  progressLabel,
  summarizeDictationPracticeProgress,
  summarizeExercisePractice,
  summarizeExerciseScores,
  summarizeProgress,
  summarizeStudyProgress,
  type LearningAttempt,
} from "@/features/learning/progress";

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

  it("preserves the latest verified result beside a newer retry for the same revision", () => {
    const legacy = { ...attempt("lesson", 1), id: "legacy", exercise_version: 2, review_unlocked: true };
    const latest = { ...legacy, id: "latest", submitted_at: "2026-11-01T12:02:00Z", assignment_id: "assignment" };
    const draft = { ...attempt("lesson", null, false), exercise_version: 2, started_at: "2026-11-01T12:03:00Z" };
    const assignedDraft = { ...draft, id: "assigned-draft", assignment_id: "assignment", started_at: "2026-11-01T12:04:00Z" };
    const locked = { ...latest, id: "locked", review_unlocked: false, submitted_at: "2026-11-01T12:05:00Z" };
    const completions = [{ exercise_id: "lesson", exercise_version: 2, latest_attempt_id: locked.id }];
    const rows = [latest, draft, assignedDraft, legacy, locked];

    expect(summarizeExercisePractice([legacy], [], new Map([["lesson", 2]])).get("lesson")?.latestResult).toEqual(legacy);
    expect(summarizeExercisePractice(rows, completions, new Map([["lesson", 2], ["study-only", 1 as const]])))
      .toEqual(new Map([["lesson", { latestResult: latest, latestDraft: draft }]]));
    expect(summarizeExercisePractice(rows, completions, new Map([["lesson", 3]]))).toEqual(new Map());
  });

  it("distinguishes dictation practice first-check percentages from legacy word-match percentages", () => {
    const legacy: LearningAttempt = { ...attempt("dictation", 4, true), max_score: 5 };
    const practice: LearningAttempt = {
      ...attempt("dictation", 2, true),
      max_score: 3,
      metadata: { runner: "dictation_practice" },
    };
    const standardOnly = attempt("other", 3, true);
    standardOnly.max_score = 4;

    expect(isDictationPracticeAttempt(practice)).toBe(true);
    expect(isDictationPracticeAttempt(legacy)).toBe(false);
    expect(summarizeExerciseScores([legacy, practice, standardOnly])).toEqual(
      new Map([
        ["dictation", { standardBest: 80, firstCheckBest: 67 }],
        ["other", { standardBest: 75, firstCheckBest: null }],
      ]),
    );
  });

  it("excludes dictation practice attempts from standard average accuracy and summarizes them separately", () => {
    const standard: LearningAttempt = { ...attempt("reading", 4, true), max_score: 5 };
    const practiceOne: LearningAttempt = {
      ...attempt("dictation-1", 1, true),
      max_score: 3,
      metadata: { runner: "dictation_practice" },
    };
    const practiceTwo: LearningAttempt = {
      ...attempt("dictation-1", 2, true),
      max_score: 3,
      metadata: { runner: "dictation_practice" },
    };
    const practiceIncomplete: LearningAttempt = {
      ...attempt("dictation-2", null, false),
      max_score: 3,
      metadata: { runner: "dictation_practice" },
    };

    expect(summarizeProgress([practiceOne]).average).toBeNull();
    expect(summarizeProgress([standard, practiceOne, practiceTwo, practiceIncomplete])).toMatchObject({
      completed: 2,
      submitted: 3,
      average: 80,
    });
    expect(summarizeDictationPracticeProgress([standard, practiceIncomplete])).toEqual({
      completedExercises: 0,
      completedSessions: 0,
      averageFirstCheck: null,
    });
    expect(summarizeDictationPracticeProgress([standard, practiceOne, practiceTwo, practiceIncomplete])).toEqual({
      completedExercises: 1,
      completedSessions: 2,
      averageFirstCheck: 50,
    });
  });
});
