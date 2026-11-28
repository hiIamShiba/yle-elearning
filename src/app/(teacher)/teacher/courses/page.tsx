import Link from "next/link";
import { redirect } from "next/navigation";
import { contentCatalog } from "@/features/content/queries";

export default async function TeacherCoursesPage() {
  const { profile, courses, skills, links, exercises } = await contentCatalog();
  if (profile.role === "admin") {
    redirect("/admin/courses");
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <Link href="/teacher" className="text-sm text-primary underline">
        Back to teacher area
      </Link>
      <header>
        <h1 className="text-3xl font-semibold tracking-tight">Assigned courses & skills</h1>
        <p className="mt-3 text-muted-foreground">
          You can view and manage exercises in courses assigned to you. Course creation and catalog changes belong to administrators.
        </p>
      </header>
      {courses.length ? (
        <div className="space-y-4">
          {courses.map((course) => {
            const courseSkillIds = new Set(
              links.filter((link) => link.course_id === course.id).map((link) => link.skill_id),
            );
            const courseSkills = skills.filter((skill) => courseSkillIds.has(skill.id));
            const courseExercises = exercises.filter((exercise) => exercise.course_id === course.id);
            return (
              <article key={course.id} className="rounded-xl border bg-card p-6 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">{course.name}</h2>
                    <p className="text-xs font-mono text-muted-foreground">{course.slug}</p>
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-medium ${
                      course.is_published ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {course.is_published ? "Published" : "Draft"}
                  </span>
                </div>
                {course.description && (
                  <p className="text-sm text-muted-foreground">{course.description}</p>
                )}
                <p className="text-xs text-muted-foreground">
                  Skills: {courseSkills.map((s) => s.name).join(", ") || "None"} · {courseExercises.length}{" "}
                  exercise(s)
                </p>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed bg-card p-6 text-sm text-muted-foreground">
          No courses are assigned to your account yet. Ask an administrator to assign you to a course.
        </div>
      )}
    </div>
  );
}
