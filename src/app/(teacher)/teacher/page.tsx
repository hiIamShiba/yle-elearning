import { PendingLink as Link } from "@/components/pending-link";
import { contentCatalog } from "@/features/content/queries";
import { exerciseTypeLabel } from "@/features/exercises/registry";

/** Teacher-only route. Identity and role are checked again by every content action. */
export default async function TeacherPage() {
  const { profile, exercises, skills, courses } = await contentCatalog();
  const stats = [
    { label: "Exercises", count: exercises.length },
    { label: "Published", count: exercises.filter(exercise => exercise.is_published).length },
    { label: "Courses", count: courses.length },
  ];
  const tools = [
    { href: "/teacher/groups", label: "Class groups", description: "Manage students and assignments" },
    { href: "/teacher/results", label: "Student results", description: "Review classwork and group progress" },
    ...(profile.role === "teacher"
      ? [{ href: "/teacher/reports", label: "Reports inbox", description: "View and resolve admin exercise reports" }]
      : [{ href: "/admin/reports", label: "Exercise reports", description: "Track reports sent to teachers" }]),
    { href: "/teacher/courses", label: "Courses & skills", description: "View your assigned courses" },
    { href: "/teacher/audio", label: "Audio", description: "Upload and attach recordings" },
    { href: "/teacher/import", label: "Import JSON", description: "Bring in prepared content" },
  ];

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Teacher area</h1>
          <p className="mt-3 max-w-2xl text-muted-foreground">Prepare dictation lessons, attach recordings, and publish when ready.</p>
          <p className="mt-2 text-xs text-muted-foreground">Signed in as <span data-testid="role">{profile.role}</span>.</p>
        </div>
        <Link href="/teacher/exercises/new" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90">Create exercise</Link>
      </header>

      <dl aria-label="Teaching overview" className="grid grid-cols-3 divide-x rounded-xl border bg-card py-5">
        {stats.map(stat => (
          <div key={stat.label} className="min-w-0 px-4 sm:px-6">
            <dt className="text-xs text-muted-foreground sm:text-sm">{stat.label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums sm:text-3xl">{stat.count}</dd>
          </div>
        ))}
      </dl>

      <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_280px]">
        <section aria-labelledby="exercise-library-heading" className="min-w-0">
          <div className="mb-4">
            <h2 id="exercise-library-heading" className="text-xl font-semibold tracking-tight">Exercise library</h2>
            <p className="mt-1 text-sm text-muted-foreground">{profile.role === "admin" ? "All exercises" : "Exercises in your assigned courses"}. Drafts are visible only to staff.</p>
          </div>
          {exercises.length ? (
            <ul className="divide-y overflow-hidden rounded-xl border bg-card">
              {exercises.map(exercise => (
                <li key={exercise.id} className="flex flex-wrap items-center justify-between gap-4 p-5 sm:px-6">
                  <div className="min-w-0">
                    <h3 className="break-words font-semibold">{exercise.title}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{skills.find(skill => skill.id === exercise.skill_id)?.name} · {exerciseTypeLabel(exercise.exercise_type)}</p>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className={`rounded-full px-3 py-1 text-xs font-medium ${exercise.is_published ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}>{exercise.is_published ? "Published" : "Draft"}</span>
                    <Link href={`/teacher/exercises/${exercise.id}`} className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4">Manage</Link>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-xl border border-dashed bg-card p-6 sm:p-8">
              <h3 className="font-semibold">Create your first lesson</h3>
              <p className="mt-2 max-w-lg text-sm leading-6 text-muted-foreground">Start with a title and transcript, upload a recording, then validate and publish. Students will find it in their learning library.</p>
            </div>
          )}
        </section>

        <nav aria-label="Teacher area" className="min-w-0">
          <h2 className="mb-4 text-xl font-semibold tracking-tight">Teaching tools</h2>
          <ul className="divide-y rounded-xl border bg-card">
            {tools.map(tool => (
              <li key={tool.href}>
                <Link href={tool.href} className="block px-5 py-4 transition-colors hover:bg-muted/60">
                  <span className="block text-sm font-semibold text-foreground">{tool.label}</span>
                  <span className="mt-1 block text-xs leading-5 text-muted-foreground">{tool.description}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </div>
  );
}
