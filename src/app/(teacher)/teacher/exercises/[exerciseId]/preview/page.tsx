import { PendingLink as Link } from "@/components/pending-link";
import { loadStaffExercisePreview } from "@/features/preview/loader";
import { StaffPreviewWorkspace } from "@/features/preview/StaffPreviewWorkspace";

export default async function StaffExercisePreviewPage({
  params,
}: {
  params: Promise<{ exerciseId: string }>;
}) {
  const { exerciseId } = await params;
  const preview = await loadStaffExercisePreview(exerciseId);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={`/teacher/exercises/${preview.exercise.id}`}
          className="text-sm text-primary underline"
        >
          Back to exercise editor
        </Link>
        <Link href="/teacher" className="text-sm text-primary underline">
          Teacher workspace
        </Link>
      </div>
      <StaffPreviewWorkspace preview={preview} />
    </div>
  );
}
