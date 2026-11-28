import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { contentCatalog, exerciseAudioPreview, exerciseEditor, managedExercise, structuredExerciseSummary } from "@/features/content/queries";
import { ExerciseForm, ItemForm, PublicationForm } from "@/features/content/forms";
import { exerciseTypeLabel } from "@/features/exercises/registry";

export default async function EditExercisePage({params}: {params: Promise<{exerciseId: string}>}) {
  const {exerciseId} = await params;
  if (!z.uuid().safeParse(exerciseId).success) notFound();
  const {exercise} = await managedExercise(exerciseId);

  if (exercise.exercise_type !== "dictation") {
    const summary = await structuredExerciseSummary(exerciseId);
    const {skills} = await contentCatalog();
    const skillName = skills.find(skill => skill.id === exercise.skill_id)?.name ?? "Unknown skill";
    return (
      <div className="mx-auto max-w-4xl space-y-8">
        <Link href="/teacher" className="text-sm text-primary underline">Back to teacher area</Link>
        <header>
          <p className="mb-2 text-sm font-medium text-primary">{exercise.is_published ? "Published exercise" : "Draft exercise"} · {exerciseTypeLabel(exercise.exercise_type)}</p>
          <h1 className="text-3xl font-semibold tracking-tight">{exercise.title}</h1>
          <p className="mt-3 text-muted-foreground">Manage structured content via JSON import and validate before publishing.</p>
        </header>
        <section className="space-y-4 rounded-xl border bg-card p-6">
          <h2 className="text-lg font-semibold">Publication</h2>
          <p className="text-sm text-muted-foreground">Publishing checks permission status, part and item ordering, answer keys, and linked R2 media assets.</p>
          <PublicationForm id={exercise.id} published={exercise.is_published}/>
          {exercise.is_published && <Link href={`/learn/exercises/${exercise.id}`} className="inline-block text-sm text-primary underline">Open student preview</Link>}
        </section>
        <section className="rounded-xl border bg-card p-6 space-y-4">
          <h2 className="text-lg font-semibold">Content overview</h2>
          <dl className="grid gap-4 sm:grid-cols-2 text-sm">
            <div><dt className="text-muted-foreground">Skill</dt><dd className="font-medium">{skillName}</dd></div>
            <div><dt className="text-muted-foreground">Slug</dt><dd className="font-mono text-xs">{exercise.slug}</dd></div>
            <div><dt className="text-muted-foreground">Permission status</dt><dd className="font-medium">{exercise.permission_status}</dd></div>
            <div><dt className="text-muted-foreground">Source provider</dt><dd className="font-medium">{exercise.source_provider}</dd></div>
            <div><dt className="text-muted-foreground">Content version</dt><dd className="font-medium">{exercise.content_version ?? "—"}</dd></div>
            <div><dt className="text-muted-foreground">Parts / Items / Keyed / Media</dt><dd className="font-medium">{summary.parts.length} parts · {summary.items.length} items · {summary.keyedCount} keys · {summary.mediaLinks.length} media links</dd></div>
          </dl>
        </section>
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Parts ({summary.parts.length})</h2>
          <ul className="divide-y rounded-xl border bg-card">
            {summary.parts.map(part => {
              const partItems = summary.items.filter(item => item.part_id === part.id);
              return (
                <li key={part.id} className="flex items-center justify-between gap-4 p-4 text-sm">
                  <div><span className="font-semibold">{part.position}. {part.title}</span> <span className="ml-2 font-mono text-xs text-muted-foreground">({part.part_key})</span></div>
                  <span className="text-xs text-muted-foreground">{partItems.length} item(s)</span>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    );
  }

  const {items} = await exerciseEditor(exerciseId);
  const {skills} = await contentCatalog();
  const preview = await exerciseAudioPreview(exerciseId);
  return <div className="mx-auto max-w-4xl space-y-8"><Link href="/teacher" className="text-sm text-primary underline">Back to teacher area</Link><header><p className="mb-2 text-sm font-medium text-primary">{exercise.is_published ? "Published exercise" : "Draft exercise"}</p><h1 className="text-3xl font-semibold tracking-tight">{exercise.title}</h1><p className="mt-3 text-muted-foreground">Prepare your content, attach audio to each item, then publish.</p></header>
    <section className="space-y-4 rounded-xl border bg-card p-6"><h2 className="text-lg font-semibold">Publication</h2><p className="text-sm text-muted-foreground">Publishing checks permission, transcripts, audio segments, and recordings in storage. Unpublish before changing lesson content.</p><PublicationForm id={exercise.id} published={exercise.is_published}/>{exercise.is_published && <Link href={`/learn/exercises/${exercise.id}`} className="inline-block text-sm text-primary underline">Open student preview</Link>}</section>
    <section className="rounded-xl border bg-card p-6"><h2 className="mb-5 text-lg font-semibold">Exercise details</h2>{exercise.is_published ? <p className="text-sm text-muted-foreground">Unpublish to edit these details.</p> : <ExerciseForm exercise={exercise} skills={skills}/>}</section>
    <section className="space-y-5"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">Dictation items ({items.length})</h2><Link href="/teacher/audio" className="rounded-lg border bg-card px-4 py-2 text-sm font-medium">Upload & attach audio</Link></div><p className="text-sm text-muted-foreground">Each item needs a transcript and an audio segment. Use the audio workspace to upload a recording and choose segment times.</p>{items.map(item => <article key={item.id} className="rounded-xl border bg-card p-6"><div className="mb-5 flex items-center justify-between gap-3"><h3 className="font-semibold">Item {item.position}</h3><span className="text-xs text-muted-foreground">{item.media_segment_id ? "Audio attached" : "Needs audio"}</span></div>{preview.find(audio => audio.itemId === item.id)?.url && <audio controls preload="none" className="mb-5 w-full" aria-label={`Preview item ${item.position}`} src={preview.find(audio => audio.itemId === item.id)?.url ?? undefined}/>} {exercise.is_published ? <><p className="text-sm text-muted-foreground">{item.prompt}</p><p className="mt-3">{item.transcript}</p></> : <ItemForm exerciseId={exercise.id} item={item} nextPosition={items.length + 1}/>}</article>)}{!exercise.is_published && <section className="rounded-xl border border-dashed bg-card p-6"><h3 className="mb-5 font-semibold">Add a dictation item</h3><ItemForm exerciseId={exercise.id} nextPosition={Math.max(0,...items.map(item => item.position)) + 1}/></section>}</section></div>;
}

