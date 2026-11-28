import Link from "next/link";
import { listInboxReports } from "@/features/reports/queries";

export default async function TeacherReportsPage() {
  const { profile, reports } = await listInboxReports();

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <Link href="/teacher" className="text-sm text-primary underline">
        Back to teacher area
      </Link>
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">
          {profile.role === "admin" ? "Exercise reports" : "Reports inbox"}
        </h1>
        <p className="mt-3 text-muted-foreground">
          {profile.role === "admin"
            ? "All exercise reports sent across courses."
            : "Reports sent to you by an administrator. Acknowledge or resolve after reviewing."}
        </p>
      </header>

      {reports.length ? (
        <ul className="divide-y rounded-xl border bg-card">
          {reports.map((report) => (
            <li key={report.id} className="flex flex-wrap items-center justify-between gap-4 p-5">
              <div className="min-w-0 space-y-1">
                <Link
                  href={`/teacher/reports/${report.id}`}
                  className="font-semibold text-primary hover:underline"
                >
                  {report.exerciseTitle}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {report.courseName} · From {report.senderName} ·{" "}
                  {new Date(report.created_at).toLocaleString("en-GB", { timeZone: "UTC" })} UTC
                </p>
                <p className="line-clamp-2 text-sm text-muted-foreground">{report.reason}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium capitalize">
                  {report.status}
                </span>
                <Link
                  href={`/teacher/reports/${report.id}`}
                  className="text-sm font-medium text-primary underline underline-offset-4"
                >
                  Open
                </Link>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="rounded-xl border border-dashed bg-card p-6 text-sm text-muted-foreground">
          No exercise reports in your inbox.
        </div>
      )}
    </div>
  );
}
