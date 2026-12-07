"use client";

import { useActionState } from "react";
import {
  addMember,
  createAssignment,
  createGroup,
  type ClassroomFormState,
} from "@/features/classroom/actions";
import { exerciseTypeLabel } from "@/features/exercises/registry";

const initialState: ClassroomFormState = {};
const inputClass = "min-h-11 rounded-lg border bg-background px-3 py-2 text-sm";
const buttonClass =
  "min-h-11 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50";

function Feedback({ state }: { state: ClassroomFormState }) {
  return (
    <>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.success && (
        <p role="status" className="text-sm text-primary">
          {state.success}
        </p>
      )}
    </>
  );
}

export function GroupForm({ courses }: { courses: Array<{ id: string; name: string }> }) {
  const [state, action, pending] = useActionState(createGroup, initialState);
  return (
    <form action={action} className="flex flex-col items-start gap-3">
      <label htmlFor="group-course" className="text-sm font-medium">
        Course
      </label>
      <select
        id="group-course"
        name="courseId"
        required
        defaultValue={courses[0]?.id ?? ""}
        className={`${inputClass} w-full`}
      >
        {courses.map((course) => (
          <option key={course.id} value={course.id}>
            {course.name}
          </option>
        ))}
      </select>

      <label htmlFor="group-name" className="text-sm font-medium">
        Group name
      </label>
      <input
        id="group-name"
        name="name"
        maxLength={100}
        required
        className={`${inputClass} w-full`}
      />
      <button className={buttonClass} disabled={pending || !courses.length}>
        Create group
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function MemberForm({ groupId }: { groupId: string }) {
  const [state, action, pending] = useActionState(addMember, initialState);
  return (
    <form action={action} className="flex flex-col items-start gap-3">
      <input type="hidden" name="groupId" value={groupId} />
      <label htmlFor="student-email" className="text-sm font-medium">
        Enrolled student email
      </label>
      <input
        id="student-email"
        name="email"
        type="email"
        maxLength={254}
        required
        className={inputClass}
      />
      <button className={buttonClass} disabled={pending}>
        Add student
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function AssignmentForm({
  groupId,
  exercises,
}: {
  groupId: string;
  exercises: { id: string; title: string; exercise_type: string; studyTranscriptPublished: boolean }[];
}) {
  const [state, action, pending] = useActionState(createAssignment, initialState);
  return (
    <form action={action} className="flex flex-col items-start gap-3">
      <input type="hidden" name="groupId" value={groupId} />
      <label htmlFor="exercise" className="text-sm font-medium">
        Published exercise
      </label>
      <select
        id="exercise"
        name="exerciseId"
        required
        defaultValue=""
        className={inputClass}
      >
        <option value="" disabled>
          Choose an exercise
        </option>
        {exercises.map((exercise) => (
          <option key={exercise.id} value={exercise.id}>
            {exercise.title} ({exerciseTypeLabel(exercise.exercise_type)})
            {exercise.studyTranscriptPublished ? " · Transcript published for independent study" : ""}
          </option>
        ))}
      </select>
      {exercises.some(exercise => exercise.studyTranscriptPublished) && (
        <p className="text-sm text-muted-foreground">
          Learners may have read transcripts marked for independent study. Choose a different recording for an unseen assessment.
        </p>
      )}
      <button className={buttonClass} disabled={pending || !exercises.length}>
        Assign exercise
      </button>
      <Feedback state={state} />
    </form>
  );
}
