import Link from "next/link";
import { listInboxReports } from "@/features/reports/queries";

export default async function AdminReportsPage() {
  const { reports } = await listInboxReports();

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <Link href="/admin" className="text-sm text-primary underline">
        Back to admin workspace
      </Link>
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Exercise reports</h1>
        <p className="mt-3 text-muted-foreground">
          Track reports sent from exercise pages and monitor teacher acknowledgments and resolutions.
        </p>
      </header>

      {reports.length ? (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b">
                <th className="p-4">Exercise</th>
                <th className="p-4">Course</th>
                <th className="p-4">Recipient</th>
                <th className="p-4">Status</th>
                <th className="p-4">Sent</th>
                <th className="p-4">Action</th>
              </tr>
            </thead>
            <tbody>
              {reports.map((report) => (
                <tr key={report.id} className="border-b last:border-0">
                  <td className="p-4 font-medium">{report.exerciseTitle}</td>
                  <td className="p-4 text-muted-foreground">{report.courseName}</td>
                  <td className="p-4">{report.recipientName}</td>
                  <td className="p-4 capitalize">{report.status}</td>
                  <td className="p-4 text-xs text-muted-foreground">
                    {new Date(report.created_at).toLocaleString("en-GB", { timeZone: "UTC" })} UTC
                  </td>
                  <td className="p-4">
                    <Link
                      href={`/teacher/reports/${report.id}`}
                      className="text-primary underline underline-offset-4"
                    >
                      View
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed bg-card p-6 text-sm text-muted-foreground">
          No exercise reports sent yet. Open any exercise in the library to report an issue to a teacher.
        </div>
      )}
    </div>
  );
}
