import Link from "next/link";
import { staffResults } from "@/features/classroom/queries";
import { exerciseTypeLabel } from "@/features/exercises/registry";
import { attemptPercentage } from "@/features/learning/progress";
import { formatAttemptDate } from "@/features/learning/components";

type SearchParams = Promise<{
  courseId?: string;
  groupId?: string;
  source?: string;
}>;

export default async function TeacherResultsPage({ searchParams }: { searchParams: SearchParams }) {
  const filters = await searchParams;
  const selectedCourseId = typeof filters.courseId === "string" ? filters.courseId : "";
  const selectedGroupId = typeof filters.groupId === "string" ? filters.groupId : "";
  const selectedSource =
    filters.source === "assignment" || filters.source === "independent" || filters.source === "study"
      ? filters.source
      : "all";

  const { profile, courses, groups, results } = await staffResults({
    courseId: selectedCourseId || undefined,
    groupId: selectedGroupId || undefined,
    source: selectedSource,
  });

  const sourceLabel = (kind: string) => {
    if (kind === "assignment") return "Assignment";
    if (kind === "study") return "Study progress";
    return "Independent practice";
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-primary">
            {profile.role === "admin" ? "All courses" : "Assigned courses"}
          </p>
          <h1 className="mt-1 text-3xl font-semibold">Student results</h1>
          <p className="mt-2 text-muted-foreground">
            Scored assignment attempts, independent practice, and study completions across your visible courses.
          </p>
        </div>
        <Link href="/teacher" className="text-sm text-primary underline">
          Back to teacher workspace
        </Link>
      </header>

      <form method="get" className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-4 sm:items-end">
        <label className="space-y-1.5 text-sm">
          <span className="font-medium">Course</span>
          <select
            name="courseId"
            defaultValue={selectedCourseId}
            className="h-10 w-full rounded-lg border bg-background px-3 text-sm"
          >
            <option value="">All visible courses</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1.5 text-sm">
          <span className="font-medium">Group</span>
          <select
            name="groupId"
            defaultValue={selectedGroupId}
            className="h-10 w-full rounded-lg border bg-background px-3 text-sm"
          >
            <option value="">All visible groups</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1.5 text-sm">
          <span className="font-medium">Source</span>
          <select
            name="source"
            defaultValue={selectedSource}
            className="h-10 w-full rounded-lg border bg-background px-3 text-sm"
          >
            <option value="all">All sources</option>
            <option value="assignment">Assignment</option>
            <option value="independent">Independent practice</option>
            <option value="study">Study progress</option>
          </select>
        </label>
        <div className="flex gap-2">
          <button
            type="submit"
            className="inline-flex h-10 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground"
          >
            Filter
          </button>
          <Link
            href="/teacher/results"
            className="inline-flex h-10 items-center justify-center rounded-lg border px-4 text-sm font-medium"
          >
            Reset
          </Link>
        </div>
      </form>

      {results.length === 0 ? (
        <div className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          No matching student results found for the selected filters.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b">
                <th className="p-4">Student</th>
                <th className="p-4">Course</th>
                <th className="p-4">Exercise</th>
                <th className="p-4">Source</th>
                <th className="p-4">Score / Status</th>
                <th className="p-4">Recorded</th>
                <th className="p-4">Detail</th>
              </tr>
            </thead>
            <tbody>
              {results.map((row) => {
                const isStudy = row.source_kind === "study";
                const pct =
                  !isStudy && row.attempt_id
                    ? attemptPercentage({
                        score: row.score,
                        max_score: row.max_score,
                        submitted_at: row.occurred_at,
                        is_completed: row.is_completed,
                      })
                    : null;
                return (
                  <tr key={row.result_id} className="border-b last:border-0">
                    <td className="p-4 font-medium">{row.student_name || "Student"}</td>
                    <td className="p-4 text-muted-foreground">{row.course_name ?? "—"}</td>
                    <td className="p-4">
                      <div>{row.exercise_title}</div>
                      <div className="text-xs text-muted-foreground">
                        {exerciseTypeLabel(row.exercise_type)}
                        {row.group_name ? ` · ${row.group_name}` : ""}
                      </div>
                    </td>
                    <td className="p-4">
                      <span className="inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium">
                        {sourceLabel(row.source_kind)}
                      </span>
                    </td>
                    <td className="p-4 tabular-nums">
                      {isStudy
                        ? "Studied"
                        : row.is_completed
                          ? `${pct ?? 0}% (${row.score ?? 0}/${row.max_score ?? 0})`
                          : "Submitted"}
                    </td>
                    <td className="p-4 text-xs text-muted-foreground">
                      {row.occurred_at ? formatAttemptDate(row.occurred_at) : "—"}
                    </td>
                    <td className="p-4">
                      {row.attempt_id ? (
                        <Link
                          href={`/teacher/results/${row.attempt_id}`}
                          className="font-medium text-primary underline"
                        >
                          Inspect
                        </Link>
                      ) : (
                        <span className="text-xs text-muted-foreground">Study log</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
