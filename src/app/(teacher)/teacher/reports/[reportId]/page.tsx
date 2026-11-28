import Link from "next/link";
import { ReportStatusForm } from "@/features/reports/forms";
import { getReportDetail } from "@/features/reports/queries";

export default async function ReportDetailPage({
  params,
}: PageProps<"/teacher/reports/[reportId]">) {
  const { reportId } = await params;
  const { profile, report, exercise, courseName, senderName, recipientName, canEditExercise } =
    await getReportDetail(reportId);

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <Link
        href={profile.role === "admin" ? "/admin/reports" : "/teacher/reports"}
        className="text-sm text-primary underline"
      >
        ← Back to reports
      </Link>

      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">
          Status: {report.status}
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">
          {exercise?.title ?? "Reported exercise"}
        </h1>
        <p className="text-sm text-muted-foreground">
          Course: {courseName} · Sent by {senderName} to {recipientName} ·{" "}
          {new Date(report.created_at).toLocaleString("en-GB", { timeZone: "UTC" })} UTC
        </p>
      </header>

      <section className="rounded-xl border bg-card p-6 space-y-3">
        <h2 className="text-lg font-semibold">Report reason</h2>
        <p className="whitespace-pre-wrap text-sm leading-6">{report.reason}</p>
        {report.resolution_note && (
          <div className="border-t pt-3 text-sm">
            <p className="font-medium">Resolution note</p>
            <p className="text-muted-foreground">{report.resolution_note}</p>
          </div>
        )}
      </section>

      <section className="rounded-xl border bg-card p-6 space-y-3">
        <h2 className="text-lg font-semibold">Exercise reference</h2>
        <p className="text-sm text-muted-foreground">
          Publication state: {exercise?.is_published ? "Published" : "Draft"}
        </p>
        {canEditExercise ? (
          <Link
            href={`/teacher/exercises/${report.exercise_id}`}
            className="inline-block text-sm font-medium text-primary underline"
          >
            Open in exercise library
          </Link>
        ) : (
          <p className="text-xs text-muted-foreground">
            You are not assigned to {courseName}; viewing this report does not grant exercise-edit permissions.
          </p>
        )}
      </section>

      <section className="rounded-xl border bg-card p-6 space-y-4">
        <h2 className="text-lg font-semibold">Report status</h2>
        <ReportStatusForm reportId={report.id} currentStatus={report.status} />
      </section>
    </div>
  );
}
