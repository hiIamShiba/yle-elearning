import Link from "next/link";
import { requireRole } from "@/lib/auth/require-role";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export default async function AdminHomePage() {
  const profile = await requireRole("admin");
  const db = getSupabaseAdminClient();

  const [coursesRes, teachersRes, studentsRes, enrollmentsRes, openReportsRes] = await Promise.all([
    db.from("courses").select("id, slug, name, is_published").order("name"),
    db.from("profiles").select("id", { count: "exact", head: true }).eq("role", "teacher"),
    db.from("profiles").select("id", { count: "exact", head: true }).eq("role", "student"),
    db.from("enrollments").select("id", { count: "exact", head: true }).eq("status", "active"),
    db.from("exercise_reports").select("id", { count: "exact", head: true }).eq("status", "open"),
  ]);

  const courses = coursesRes.data ?? [];
  const stats = [
    { label: "Courses", count: courses.length },
    { label: "Teachers", count: teachersRes.count ?? 0 },
    { label: "Active enrollments", count: enrollmentsRes.count ?? 0 },
    { label: "Open reports", count: openReportsRes.count ?? 0 },
  ];

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Admin workspace</h1>
          <p className="mt-3 max-w-2xl text-muted-foreground">
            Manage courses, teacher assignments, student accounts, enrollments, and exercise reports.
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            Signed in as <span data-testid="role">{profile.role}</span> · {studentsRes.count ?? 0} students provisioned.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            href="/admin/courses"
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Manage courses & rosters
          </Link>
          <Link
            href="/teacher"
            className="inline-flex min-h-11 items-center justify-center rounded-xl border bg-card px-5 py-2.5 text-sm font-semibold hover:bg-muted/60"
          >
            Teaching workspace
          </Link>
        </div>
      </header>

      <dl aria-label="Platform overview" className="grid grid-cols-2 divide-x rounded-xl border bg-card py-5 sm:grid-cols-4">
        {stats.map((stat) => (
          <div key={stat.label} className="min-w-0 px-4 sm:px-6">
            <dt className="text-xs text-muted-foreground sm:text-sm">{stat.label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums sm:text-3xl">{stat.count}</dd>
          </div>
        ))}
      </dl>

      <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_300px]">
        <section aria-labelledby="admin-courses-heading" className="min-w-0 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 id="admin-courses-heading" className="text-xl font-semibold tracking-tight">
              Courses
            </h2>
            <Link href="/admin/courses" className="text-sm font-medium text-primary underline underline-offset-4">
              All courses
            </Link>
          </div>
          {courses.length ? (
            <ul className="divide-y rounded-xl border bg-card">
              {courses.map((course) => (
                <li key={course.id} className="flex flex-wrap items-center justify-between gap-4 p-5">
                  <div className="min-w-0">
                    <p className="font-semibold">{course.name}</p>
                    <p className="text-xs font-mono text-muted-foreground">{course.slug}</p>
                  </div>
                  <div className="flex items-center gap-4">
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-medium ${
                        course.is_published ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {course.is_published ? "Published" : "Draft"}
                    </span>
                    <Link
                      href={`/admin/courses/${course.id}`}
                      className="text-sm font-medium text-primary underline underline-offset-4"
                    >
                      Manage roster
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-xl border border-dashed bg-card p-6 text-sm text-muted-foreground">
              No courses yet. Create a course from Courses & rosters.
            </div>
          )}
        </section>

        <nav aria-label="Administration tools" className="min-w-0 space-y-4">
          <h2 className="text-xl font-semibold tracking-tight">Administration tools</h2>
          <ul className="divide-y rounded-xl border bg-card">
            <li>
              <Link href="/admin/courses" className="block px-5 py-4 transition-colors hover:bg-muted/60">
                <span className="block text-sm font-semibold">Courses & rosters</span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  Create courses, assign teachers, and enroll or provision students
                </span>
              </Link>
            </li>
            <li>
              <Link href="/admin/reports" className="block px-5 py-4 transition-colors hover:bg-muted/60">
                <span className="block text-sm font-semibold">Exercise reports</span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  Track open and resolved exercise reports sent to teachers
                </span>
              </Link>
            </li>
            <li>
              <Link href="/teacher/results" className="block px-5 py-4 transition-colors hover:bg-muted/60">
                <span className="block text-sm font-semibold">Student results</span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  Inspect student submissions across courses and groups
                </span>
              </Link>
            </li>
            <li>
              <Link href="/teacher" className="block px-5 py-4 transition-colors hover:bg-muted/60">
                <span className="block text-sm font-semibold">Exercise library</span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  Review, import, edit, preview, or report any exercise
                </span>
              </Link>
            </li>
          </ul>
        </nav>
      </div>
    </div>
  );
}
