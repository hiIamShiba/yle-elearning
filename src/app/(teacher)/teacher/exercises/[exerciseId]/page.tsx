import { PendingLink as Link } from "@/components/pending-link";
import { notFound } from "next/navigation";
import { z } from "zod";
import {
  contentCatalog,
  exerciseAudioPreview,
  exerciseEditor,
  managedExercise,
  structuredExerciseSummary,
} from "@/features/content/queries";
import { ExerciseForm, ItemForm, PublicationForm, StudyPublicationForm } from "@/features/content/forms";
import { exerciseTypeLabel } from "@/features/exercises/registry";
import { ReportExerciseForm } from "@/features/reports/forms";
import { listExerciseReportsForAdmin, resolveReportTarget } from "@/features/reports/queries";

export default async function EditExercisePage({ params }: { params: Promise<{ exerciseId: string }> }) {
  const { exerciseId } = await params;
  if (!z.uuid().safeParse(exerciseId).success) notFound();
  const { profile, exercise, db } = await managedExercise(exerciseId);
  const isAdmin = profile.role === "admin";
  const reports = Promise.all([
    isAdmin ? resolveReportTarget(exerciseId) : null,
    isAdmin ? listExerciseReportsForAdmin(exerciseId) : [],
  ]);

  if (exercise.exercise_type !== "dictation") {
    const [summary, [reportInfo, existingReports]] = await Promise.all([structuredExerciseSummary(exerciseId), reports]);
    const skillName = exercise.skills?.name ?? "Unknown skill";
    const courseName = exercise.courses?.name ?? "Unknown course";

    return (
      <div className="mx-auto max-w-4xl space-y-8">
        <Link href="/teacher" className="text-sm text-primary underline">
          Back to teacher area
        </Link>
        <header>
          <p className="mb-2 text-sm font-medium text-primary">
            {exercise.is_published ? "Published exercise" : "Draft exercise"} ·{" "}
            {exerciseTypeLabel(exercise.exercise_type)}
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">{exercise.title}</h1>
          <p className="mt-3 text-muted-foreground">
            Manage structured content via JSON import, inspect staff preview, and validate before publishing.
          </p>
        </header>
        <section className="space-y-4 rounded-xl border bg-card p-6">
          <h2 className="text-lg font-semibold">Publication & preview</h2>
          <p className="text-sm text-muted-foreground">
            Publishing checks permission status, part and item ordering, answer keys, and linked R2 media assets.
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <PublicationForm id={exercise.id} published={exercise.is_published} />
            <Link
              href={`/teacher/exercises/${exercise.id}/preview`}
              className="inline-flex min-h-11 items-center rounded-xl border bg-background px-4 py-2 text-sm font-medium text-primary hover:bg-muted/60"
            >
              Open staff preview
            </Link>
          </div>
        </section>
        <section className="rounded-xl border bg-card p-6 space-y-4">
          <h2 className="text-lg font-semibold">Content overview</h2>
          <dl className="grid gap-4 sm:grid-cols-2 text-sm">
            <div>
              <dt className="text-muted-foreground">Course</dt>
              <dd className="font-medium">{courseName}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Skill</dt>
              <dd className="font-medium">{skillName}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Slug</dt>
              <dd className="font-mono text-xs">{exercise.slug}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Permission status</dt>
              <dd className="font-medium">{exercise.permission_status}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Source provider</dt>
              <dd className="font-medium">{exercise.source_provider}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Content version</dt>
              <dd className="font-medium">{exercise.content_version ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Parts / Items / Keyed / Media</dt>
              <dd className="font-medium">
                {summary.parts.length} parts · {summary.items.length} items · {summary.keyedCount} keys ·{" "}
                {summary.mediaLinks.length} media links
              </dd>
            </div>
          </dl>
        </section>
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Parts ({summary.parts.length})</h2>
          <ul className="divide-y rounded-xl border bg-card">
            {summary.parts.map((part) => {
              const partItems = summary.items.filter((item) => item.part_id === part.id);
              return (
                <li key={part.id} className="flex items-center justify-between gap-4 p-4 text-sm">
                  <div>
                    <span className="font-semibold">
                      {part.position}. {part.title}
                    </span>{" "}
                    <span className="ml-2 font-mono text-xs text-muted-foreground">({part.part_key})</span>
                  </div>
                  <span className="text-xs text-muted-foreground">{partItems.length} item(s)</span>
                </li>
              );
            })}
          </ul>
        </section>

        {isAdmin && reportInfo && (
          <section className="rounded-xl border bg-card p-6 space-y-5">
            <div>
              <h2 className="text-lg font-semibold">Report exercise to teacher</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Reporting delivers an in-app notice to the teacher&apos;s inbox without changing publication status.
              </p>
            </div>
            <ReportExerciseForm
              exerciseId={exercise.id}
              defaultRecipientId={reportInfo.defaultRecipientId}
              requiresExplicitSelection={reportInfo.requiresExplicitSelection}
              attributionReason={reportInfo.attributionReason}
              candidates={reportInfo.candidates}
            />
            {existingReports.length > 0 && (
              <div className="border-t pt-4 space-y-2">
                <h3 className="text-sm font-semibold">Recent reports ({existingReports.length})</h3>
                <ul className="space-y-2 text-xs">
                  {existingReports.map((rep) => (
                    <li key={rep.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
                      <span>
                        To <strong>{rep.recipientName}</strong>: {rep.reason}
                      </span>
                      <span className="capitalize font-medium">{rep.status}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}
      </div>
    );
  }

  const [{ items }, preview, { courses, skills }, [reportInfo, existingReports], study] = await Promise.all([
    exerciseEditor(exerciseId),
    exerciseAudioPreview(exerciseId),
    contentCatalog(),
    reports,
    exercise.is_published ? db.from("dictation_study_revisions").select("enabled")
      .eq("exercise_id", exercise.id).eq("content_revision", exercise.content_revision).maybeSingle() : null,
  ]);
  if (study?.error) throw new Error("Study publication settings could not be loaded.");

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <Link href="/teacher" className="text-sm text-primary underline">
        Back to teacher area
      </Link>
      <header>
        <p className="mb-2 text-sm font-medium text-primary">
          {exercise.is_published ? "Published exercise" : "Draft exercise"}
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">{exercise.title}</h1>
        <p className="mt-3 text-muted-foreground">
          Prepare your content, attach audio to each item, preview, then publish.
        </p>
      </header>
      <section className="space-y-4 rounded-xl border bg-card p-6">
        <h2 className="text-lg font-semibold">Publication & preview</h2>
        <p className="text-sm text-muted-foreground">
          Publishing checks permission, transcripts, audio segments, and recordings in storage. Unpublish before changing lesson content.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <PublicationForm id={exercise.id} published={exercise.is_published} />
          <Link
            href={`/teacher/exercises/${exercise.id}/preview`}
            className="inline-flex min-h-11 items-center rounded-xl border bg-background px-4 py-2 text-sm font-medium text-primary hover:bg-muted/60"
          >
            Open staff preview
          </Link>
        </div>
        {exercise.is_published && <StudyPublicationForm
          id={exercise.id} revision={exercise.content_revision} enabled={Boolean(study?.data?.enabled)}
        />}
      </section>
      <section className="rounded-xl border bg-card p-6">
        <h2 className="mb-5 text-lg font-semibold">Exercise details</h2>
        {exercise.is_published ? (
          <p className="text-sm text-muted-foreground">Unpublish to edit these details.</p>
        ) : (
          <ExerciseForm exercise={exercise} courses={courses} skills={skills} />
        )}
      </section>
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Dictation items ({items.length})</h2>
          <Link href="/teacher/audio" className="rounded-lg border bg-card px-4 py-2 text-sm font-medium">
            Upload & attach audio
          </Link>
        </div>
        <p className="text-sm text-muted-foreground">
          Each item needs a transcript and an audio segment. Use the audio workspace to upload a recording and choose segment times.
        </p>
        {items.map((item) => (
          <article key={item.id} className="rounded-xl border bg-card p-6">
            <div className="mb-5 flex items-center justify-between gap-3">
              <h3 className="font-semibold">Item {item.position}</h3>
              <span className="text-xs text-muted-foreground">
                {item.media_segment_id ? "Audio attached" : "Needs audio"}
              </span>
            </div>
            {preview.find((audio) => audio.itemId === item.id)?.url && (
              <audio
                controls
                preload="none"
                className="mb-5 w-full"
                aria-label={`Preview item ${item.position}`}
                src={preview.find((audio) => audio.itemId === item.id)?.url ?? undefined}
              />
            )}
            {exercise.is_published ? (
              <>
                <p className="text-sm text-muted-foreground">{item.prompt}</p>
                <p className="mt-3">{item.transcript}</p>
              </>
            ) : (
              <ItemForm exerciseId={exercise.id} item={item} nextPosition={items.length + 1} />
            )}
          </article>
        ))}
        {!exercise.is_published && (
          <section className="rounded-xl border border-dashed bg-card p-6">
            <h3 className="mb-5 font-semibold">Add a dictation item</h3>
            <ItemForm
              exerciseId={exercise.id}
              nextPosition={Math.max(0, ...items.map((item) => item.position)) + 1}
            />
          </section>
        )}
      </section>

      {isAdmin && reportInfo && (
        <section className="rounded-xl border bg-card p-6 space-y-5">
          <div>
            <h2 className="text-lg font-semibold">Report exercise to teacher</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Reporting delivers an in-app notice to the teacher&apos;s inbox without changing publication status.
            </p>
          </div>
          <ReportExerciseForm
            exerciseId={exercise.id}
            defaultRecipientId={reportInfo.defaultRecipientId}
            requiresExplicitSelection={reportInfo.requiresExplicitSelection}
            attributionReason={reportInfo.attributionReason}
            candidates={reportInfo.candidates}
          />
          {existingReports.length > 0 && (
            <div className="border-t pt-4 space-y-2">
              <h3 className="text-sm font-semibold">Recent reports ({existingReports.length})</h3>
              <ul className="space-y-2 text-xs">
                {existingReports.map((rep) => (
                  <li key={rep.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
                    <span>
                      To <strong>{rep.recipientName}</strong>: {rep.reason}
                    </span>
                    <span className="capitalize font-medium">{rep.status}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
