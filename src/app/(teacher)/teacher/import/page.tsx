import Link from "next/link";
import { requireRole } from "@/lib/auth/require-role";
import { ImportForm } from "@/features/content/import-form";
export default async function ImportPage() {
  await requireRole("teacher", "admin");
  return <div className="mx-auto max-w-4xl space-y-6"><Link href="/teacher" className="text-sm text-primary underline">Back to teacher area</Link><header><h1 className="text-3xl font-semibold tracking-tight">Import a dictation lesson</h1><p className="mt-3 text-muted-foreground">Paste a lesson in the canonical JSON format. Imports create drafts and never replace existing exercises.</p></header><aside className="rounded-xl border bg-muted/40 p-5 text-sm leading-relaxed">Create the course and assign its skill first. Upload the recording in the audio workspace, then use its registered object key in your JSON. Include the source permission, consecutive item positions, segment times in milliseconds, transcripts, and scoring settings. Review and publish the imported draft when ready.</aside><section className="rounded-xl border bg-card p-6"><ImportForm/></section></div>;
}
