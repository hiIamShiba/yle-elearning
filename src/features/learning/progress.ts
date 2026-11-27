export type LearningAttempt = {
  id: string;
  exercise_id: string;
  started_at: string;
  submitted_at: string | null;
  score: number | null;
  max_score: number | null;
};

export function attemptPercentage(attempt: Pick<LearningAttempt, "score" | "max_score" | "submitted_at">): number | null {
  if (!attempt.submitted_at || attempt.score === null || attempt.max_score === null || attempt.max_score <= 0) return null;
  return Math.round(Math.max(0, Math.min(1, attempt.score / attempt.max_score)) * 100);
}

export function summarizeProgress(attempts: LearningAttempt[]) {
  const byExercise = new Map<string, { completed: boolean; best: number | null; attempts: number }>();
  const percentages: number[] = [];
  for (const attempt of attempts) {
    const previous = byExercise.get(attempt.exercise_id) ?? { completed: false, best: null, attempts: 0 };
    const percentage = attemptPercentage(attempt);
    if (percentage !== null) percentages.push(percentage);
    byExercise.set(attempt.exercise_id, {
      completed: previous.completed || attempt.submitted_at !== null,
      best: percentage === null ? previous.best : Math.max(previous.best ?? 0, percentage),
      attempts: previous.attempts + 1,
    });
  }
  return {
    byExercise,
    completed: [...byExercise.values()].filter(value => value.completed).length,
    submitted: attempts.filter(attempt => attempt.submitted_at !== null).length,
    average: percentages.length ? Math.round(percentages.reduce((sum, percentage) => sum + percentage, 0) / percentages.length) : null,
  };
}

export function progressLabel(progress?: { completed: boolean; attempts: number }) {
  return progress?.completed ? "Completed" : progress?.attempts ? "In progress" : "Not started";
}
