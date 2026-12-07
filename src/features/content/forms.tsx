"use client";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { saveCourse, saveExercise, saveItem, setPublication, setStudyPublication, type ContentFormState } from "@/features/content/actions";

const control =
  "mt-2 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm focus-visible:outline-2 focus-visible:outline-primary";

function Feedback({ state }: { state: ContentFormState }) {
  return (
    <>
      {state.error && (
        <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.success && (
        <p role="status" className="rounded-lg bg-primary/10 p-3 text-sm">
          {state.success}
        </p>
      )}
    </>
  );
}

function Field({
  name,
  label,
  value = "",
  required = false,
  multiline = false,
}: {
  name: string;
  label: string;
  value?: string;
  required?: boolean;
  multiline?: boolean;
}) {
  return (
    <label className="block text-sm font-medium">
      {label}
      {multiline ? (
        <textarea className={control} name={name} defaultValue={value} rows={3} required={required} />
      ) : (
        <input className={control} name={name} defaultValue={value} required={required} />
      )}
    </label>
  );
}

type ExerciseValues = {
  id?: string;
  course_id?: string | null;
  title: string;
  slug: string;
  skill_id: string;
  instructions: string | null;
  difficulty: string | null;
  source_provider: string;
  source_url: string | null;
  permission_status: string;
};

export function ExerciseForm({
  courses,
  skills,
  exercise,
}: {
  courses: { id: string; name: string }[];
  skills: { id: string; name: string }[];
  exercise?: ExerciseValues;
}) {
  const [state, action, pending] = useActionState(saveExercise, {});
  return (
    <form action={action} className="space-y-5">
      <Feedback state={state} />
      <input type="hidden" name="id" value={exercise?.id ?? ""} />
      <Field name="title" label="Exercise title" value={exercise?.title} required />
      <div className="grid gap-5 sm:grid-cols-3">
        <label className="text-sm font-medium">
          Course
          <select
            className={control}
            name="courseId"
            defaultValue={exercise?.course_id ?? courses[0]?.id ?? ""}
            required
          >
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.name}
              </option>
            ))}
          </select>
        </label>
        <Field name="slug" label="Slug" value={exercise?.slug} required />
        <label className="text-sm font-medium">
          Skill
          <select className={control} name="skillId" defaultValue={exercise?.skill_id} required>
            {skills.map((skill) => (
              <option key={skill.id} value={skill.id}>
                {skill.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Field
        name="instructions"
        label="Student instructions"
        value={exercise?.instructions ?? "Listen and type what you hear."}
        multiline
      />
      <Field name="difficulty" label="Difficulty (optional)" value={exercise?.difficulty ?? ""} />
      <fieldset className="space-y-4 rounded-xl border p-5">
        <legend className="px-2 text-sm font-semibold">Content source & permission</legend>
        <Field name="provider" label="Source provider" value={exercise?.source_provider ?? "original"} required />
        <Field name="sourceUrl" label="Source URL (optional)" value={exercise?.source_url ?? ""} />
        <label className="block text-sm font-medium">
          Permission status
          <select
            className={control}
            name="permissionStatus"
            defaultValue={exercise?.permission_status ?? "unknown"}
          >
            <option value="unknown">Not yet confirmed</option>
            <option value="owned">Original / owned</option>
            <option value="licensed">Licensed</option>
            <option value="permission-granted">Permission granted</option>
            <option value="reference-only">Reference only (cannot publish)</option>
          </select>
        </label>
      </fieldset>
      <Button type="submit" disabled={pending || !skills.length || !courses.length} className="h-11 px-5">
        {pending ? "Saving…" : exercise ? "Save exercise" : "Create draft"}
      </Button>
    </form>
  );
}

export function ItemForm({
  exerciseId,
  item,
  nextPosition,
}: {
  exerciseId: string;
  item?: { id: string; position: number; prompt: string | null; transcript: string };
  nextPosition: number;
}) {
  const [state, action, pending] = useActionState(saveItem, {});
  return (
    <form action={action} className="space-y-4">
      <Feedback state={state} />
      <input type="hidden" name="exerciseId" value={exerciseId} />
      <input type="hidden" name="id" value={item?.id ?? ""} />
      <Field name="position" label="Position" value={String(item?.position ?? nextPosition)} required />
      <Field name="prompt" label="Prompt (optional)" value={item?.prompt ?? ""} />
      <Field name="transcript" label="Correct transcript" value={item?.transcript} required multiline />
      <p className="text-xs text-muted-foreground">
        Transcripts stay private until a student completes the exercise. Grading ignores case and punctuation.
      </p>
      <Button type="submit" variant="outline" disabled={pending} className="h-10">
        {pending ? "Saving…" : item ? "Save item" : "Add item"}
      </Button>
    </form>
  );
}

export function StudyPublicationForm({ id, revision, enabled }: { id: string; revision: number; enabled: boolean }) {
  const [state, action, pending] = useActionState(setStudyPublication, {});
  return (
    <form action={action} className="space-y-3 border-t pt-4">
      <h3 className="font-semibold">Independent study transcript</h3>
      <p className="text-sm text-muted-foreground">
        {enabled ? "Learners can open the full transcript before practising." : "Enable sentence practice to let learners read the full transcript and check each sentence."}
        {" "}Choose a separate recording for an unseen assessment.
      </p>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="revision" value={revision} />
      <input type="hidden" name="intent" value={enabled ? "pause" : "enable"} />
      {!enabled && <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="permission" required />
        I have permission to share these transcripts with enrolled learners.
      </label>}
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Saving…" : enabled ? "Pause study preview" : "Publish study transcript"}
      </Button>
      <Feedback state={state} />
    </form>
  );
}

export function PublicationForm({ id, published }: { id: string; published: boolean }) {
  const [state, action, pending] = useActionState(setPublication, {});
  return (
    <form action={action} className="space-y-3">
      <Feedback state={state} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="intent" value={published ? "unpublish" : "publish"} />
      <Button type="submit" disabled={pending} variant={published ? "outline" : "default"} className="h-11 px-5">
        {pending ? "Checking…" : published ? "Unpublish exercise" : "Validate & publish"}
      </Button>
    </form>
  );
}

type CourseValues = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  level: string | null;
  is_published: boolean;
};

export function CourseForm({
  course,
  skills,
  assigned = [],
}: {
  course?: CourseValues;
  skills: { id: string; name: string }[];
  assigned?: string[];
}) {
  const [state, action, pending] = useActionState(saveCourse, {});
  return (
    <form action={action} className="space-y-4">
      <Feedback state={state} />
      <input type="hidden" name="id" value={course?.id ?? ""} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field name="name" label="Course name" value={course?.name} required />
        <Field name="slug" label="Course slug" value={course?.slug} required />
      </div>
      <Field name="level" label="Level" value={course?.level ?? ""} />
      <Field name="description" label="Description" value={course?.description ?? ""} multiline />
      <fieldset>
        <legend className="mb-3 text-sm font-medium">Skills in this course</legend>
        <div className="flex flex-wrap gap-4">
          {skills.map((skill) => (
            <label key={skill.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="skillIds"
                value={skill.id}
                defaultChecked={assigned.includes(skill.id)}
              />
              {skill.name}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="published" defaultChecked={course?.is_published} />
        Visible to enrolled students
      </label>
      <Button type="submit" disabled={pending} className="h-10">
        {pending ? "Saving…" : "Save course"}
      </Button>
    </form>
  );
}
