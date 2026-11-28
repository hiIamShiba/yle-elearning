import Link from "next/link";
import { GroupForm } from "@/features/classroom/forms";
import { teacherGroups } from "@/features/classroom/queries";

export default async function GroupsPage() {
  const { groups, courses } = await teacherGroups();
  return (
    <div className="space-y-8">
      <header>
        <Link
          href="/teacher"
          className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4"
        >
          Teacher area
        </Link>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Class groups</h1>
        <p className="mt-3 max-w-2xl text-muted-foreground">
          Create a course-scoped group, add enrolled students, and assign any published course exercise.
        </p>
      </header>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(260px,340px)]">
        <section aria-labelledby="groups-heading" className="min-w-0">
          <div className="mb-4 flex items-baseline justify-between gap-4">
            <h2 id="groups-heading" className="text-xl font-semibold tracking-tight">
              Your groups
            </h2>
            <span className="text-sm text-muted-foreground">
              {groups.length} {groups.length === 1 ? "group" : "groups"}
            </span>
          </div>
          {groups.length ? (
            <ul className="divide-y overflow-hidden rounded-xl border bg-card">
              {groups.map((group) => (
                <li key={group.id}>
                  <Link
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-5 transition-colors hover:bg-muted/60"
                    href={`/teacher/groups/${group.id}`}
                  >
                    <span className="break-words font-semibold text-primary hover:underline">
                      {group.name}
                    </span>
                    <span className="text-xs text-muted-foreground">{group.courseName}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-xl border border-dashed bg-card p-6 sm:p-8">
              <p className="font-semibold">No groups yet.</p>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                Create a group to add enrolled students and assign exercises.
              </p>
            </div>
          )}
        </section>

        <section aria-labelledby="create-group-heading" className="rounded-xl border bg-card p-6">
          <h2 id="create-group-heading" className="text-xl font-semibold tracking-tight">
            Create a group
          </h2>
          <p className="mt-2 mb-5 text-sm leading-6 text-muted-foreground">
            Choose a course and group name, then add enrolled students and assign work.
          </p>
          <GroupForm courses={courses} />
        </section>
      </div>
    </div>
  );
}
