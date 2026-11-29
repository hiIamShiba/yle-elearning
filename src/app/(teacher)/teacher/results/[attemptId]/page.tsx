import Link from "next/link";
import { staffAttemptDetail } from "@/features/classroom/queries";
import { exerciseTypeLabel } from "@/features/exercises/registry";
import { attemptPercentage } from "@/features/learning/progress";
import { formatAttemptDate } from "@/features/learning/components";

function formatStudentResponse(response: unknown): string {
  if (typeof response === "string") return response || "—";
  if (!response || typeof response !== "object") return "—";
  const record = response as Record<string, unknown>;
  if (typeof record.text === "string") return record.text || "—";
  if (typeof record.optionId === "string" && record.optionId.trim()) return `Option: ${record.optionId}`;
  if (typeof record.selectedOptionId === "string" && record.selectedOptionId.trim()) {
    return `Option: ${record.selectedOptionId}`;
  }
  if (typeof record.selectedLabel === "string") return record.selectedLabel;
  return JSON.stringify(response);
}

export default async function TeacherAttemptDetailPage({
  params,
}: PageProps<"/teacher/results/[attemptId]">) {
  const { attemptId } = await params;
  const detail = await staffAttemptDetail(attemptId);
  const { attempt, exercise, student, answers } = detail;

  const percentage = attempt.submitted_at
    ? attemptPercentage({
        score: attempt.score,
        max_score: attempt.max_score,
        submitted_at: attempt.submitted_at,
        is_completed: attempt.is_completed,
      })
    : null;

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/teacher/results" className="text-sm text-primary underline">
            Back to student results
          </Link>
          <p className="mt-3 text-xs font-medium text-primary">
            {exercise.course_name ?? "Course"} · {exerciseTypeLabel(exercise.exercise_type)} ·{" "}
            {attempt.source_kind === "assignment" ? "Assignment" : "Independent practice"}
          </p>
          <h1 className="mt-1 text-3xl font-semibold">{exercise.title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Student: <span className="font-medium text-foreground">{student.display_name}</span>
            {student.email ? ` (${student.email})` : ""}
          </p>
        </div>
        <Link
          href={`/teacher/exercises/${exercise.id}`}
          className="inline-flex min-h-10 items-center rounded-lg border px-4 text-sm font-medium text-primary hover:bg-muted/60"
        >
          Manage exercise
        </Link>
      </header>

      <section className="grid gap-4 rounded-xl border bg-card p-6 sm:grid-cols-4">
        <div>
          <p className="text-xs text-muted-foreground">Completion status</p>
          <p className="mt-1 font-medium">
            {attempt.is_completed ? "Completed" : attempt.submitted_at ? "Submitted (partial)" : "In progress"}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Score</p>
          <p className="mt-1 font-medium tabular-nums">
            {percentage === null
              ? "—"
              : `${percentage}% (${attempt.score ?? 0}/${attempt.max_score ?? 0})`}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Review access</p>
          <p className="mt-1 font-medium">{attempt.review_unlocked ? "Unlocked for student" : "Withheld"}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Submitted at</p>
          <p className="mt-1 text-sm">
            {attempt.submitted_at ? formatAttemptDate(attempt.submitted_at) : "Not yet submitted"}
          </p>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-semibold">Item responses ({answers.length})</h2>
        {answers.length === 0 ? (
          <div className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
            No item answers were recorded on this attempt.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b">
                  <th className="p-4">#</th>
                  <th className="p-4">Prompt / Kind</th>
                  <th className="p-4">Student response</th>
                  <th className="p-4">Grading</th>
                  <th className="p-4">Points</th>
                </tr>
              </thead>
              <tbody>
                {answers.map((answer) => (
                  <tr key={answer.id} className="border-b last:border-0">
                    <td className="p-4 tabular-nums">{answer.position}</td>
                    <td className="p-4">
                      <div>{answer.prompt || `Item ${answer.position}`}</div>
                      <div className="text-xs text-muted-foreground">{answer.item_kind}</div>
                    </td>
                    <td className="p-4 font-mono text-xs">{formatStudentResponse(answer.response)}</td>
                    <td className="p-4">
                      {answer.is_correct === true
                        ? "Correct"
                        : answer.is_correct === false
                          ? "Incorrect"
                          : "Self-check / Recorded"}
                    </td>
                    <td className="p-4 tabular-nums">{answer.score ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
