import Link from "next/link";
import { contentCatalog } from "@/features/content/queries";
import { ExerciseForm } from "@/features/content/forms";
export default async function NewExercisePage() {
  const {courses, skills} = await contentCatalog();
  return <div className="mx-auto max-w-3xl space-y-6"><Link href="/teacher" className="text-sm text-primary underline">Back to teacher area</Link><header><h1 className="text-3xl font-semibold tracking-tight">Create a dictation exercise</h1><p className="mt-3 text-muted-foreground">Save a draft first. Then add transcripts and recordings before publishing.</p></header><section className="rounded-xl border bg-card p-6 sm:p-8"><ExerciseForm courses={courses} skills={skills}/></section></div>;
}
