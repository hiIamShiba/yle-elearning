export type LearningAttempt = {
  id: string;
  exercise_id: string;
  started_at: string;
  submitted_at: string | null;
  score: number | null;
  max_score: number | null;
  is_completed?: boolean;
  review_unlocked?: boolean;
  exercise_version?: number;
};

export function isAttemptCompleted(attempt: Pick<LearningAttempt, "submitted_at" | "is_completed">): boolean {
  if (typeof attempt.is_completed === "boolean") {
    return attempt.is_completed && attempt.submitted_at !== null;
  }
  return attempt.submitted_at !== null;
}

export function attemptPercentage(
  attempt: Pick<LearningAttempt, "score" | "max_score" | "submitted_at" | "is_completed">,
): number | null {
  if (!isAttemptCompleted(attempt) || attempt.score === null || attempt.max_score === null || attempt.max_score <= 0) {
    return null;
  }
  return Math.round(Math.max(0, Math.min(1, attempt.score / attempt.max_score)) * 100);
}

export function summarizeProgress(attempts: LearningAttempt[]) {
  const byExercise = new Map<string, { completed: boolean; best: number | null; attempts: number }>();
  const percentages: number[] = [];
  let submittedCount = 0;

  for (const attempt of attempts) {
    const previous = byExercise.get(attempt.exercise_id) ?? { completed: false, best: null, attempts: 0 };
    const completedNow = isAttemptCompleted(attempt);
    if (completedNow) submittedCount += 1;
    const percentage = attemptPercentage(attempt);
    if (percentage !== null) percentages.push(percentage);
    byExercise.set(attempt.exercise_id, {
      completed: previous.completed || completedNow,
      best: percentage === null ? previous.best : Math.max(previous.best ?? 0, percentage),
      attempts: previous.attempts + 1,
    });
  }

  return {
    byExercise,
    completed: [...byExercise.values()].filter((value) => value.completed).length,
    submitted: submittedCount,
    average: percentages.length
      ? Math.round(percentages.reduce((sum, percentage) => sum + percentage, 0) / percentages.length)
      : null,
  };
}

export function progressLabel(progress?: { completed: boolean; attempts: number }, studied = false) {
  return progress?.completed
    ? "Completed"
    : progress?.attempts
      ? "In progress"
      : studied
        ? "Studied"
        : "Not started";
}

export type LearningStudyCompletion = {
  id: string;
  exercise_id: string;
  mode: string;
  completed_at: string;
};

export function summarizeStudyProgress(completions: LearningStudyCompletion[]) {
  const byExercise = new Map<string, { studied: boolean; modes: string[]; lastCompletedAt: string }>();
  for (const completion of completions) {
    const existing = byExercise.get(completion.exercise_id);
    if (!existing) {
      byExercise.set(completion.exercise_id, {
        studied: true,
        modes: [completion.mode],
        lastCompletedAt: completion.completed_at,
      });
    } else {
      if (!existing.modes.includes(completion.mode)) {
        existing.modes.push(completion.mode);
      }
      if (completion.completed_at > existing.lastCompletedAt) {
        existing.lastCompletedAt = completion.completed_at;
      }
    }
  }
  return byExercise;
}
