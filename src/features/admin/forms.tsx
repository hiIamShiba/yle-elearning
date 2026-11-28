"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import {
  assignTeacherAction,
  enrollStudentAction,
  provisionStudentAction,
  removeStudentAction,
  removeTeacherAction,
  retryStudentEnrollmentsAction,
  type AdminRosterState,
} from "@/features/admin/actions";

const control =
  "mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-primary";

function Feedback({ state }: { state: AdminRosterState }) {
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

export function AssignTeacherForm({
  courseId,
  teachers,
}: {
  courseId: string;
  teachers: Array<{ id: string; displayName: string; email: string }>;
}) {
  const [state, action, pending] = useActionState(assignTeacherAction, {});
  return (
    <form action={action} className="space-y-3">
      <Feedback state={state} />
      <input type="hidden" name="courseId" value={courseId} />
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-60 flex-1 text-sm font-medium">
          Assign existing teacher
          <select name="teacherId" className={control} defaultValue="" required disabled={!teachers.length}>
            <option value="" disabled>
              {teachers.length ? "Choose a teacher…" : "All teachers are already assigned"}
            </option>
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.displayName} {t.email ? `(${t.email})` : ""}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" disabled={pending || !teachers.length}>
          {pending ? "Assigning…" : "Assign teacher"}
        </Button>
      </div>
    </form>
  );
}

export function RemoveTeacherButton({ courseId, teacherId }: { courseId: string; teacherId: string }) {
  const [state, action, pending] = useActionState(removeTeacherAction, {});
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="courseId" value={courseId} />
      <input type="hidden" name="teacherId" value={teacherId} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending ? "Removing…" : "Remove"}
      </Button>
      {state.error && <span className="text-xs text-destructive">{state.error}</span>}
    </form>
  );
}

export function EnrollStudentForm({
  courseId,
  students,
}: {
  courseId: string;
  students: Array<{ id: string; displayName: string; email: string }>;
}) {
  const [state, action, pending] = useActionState(enrollStudentAction, {});
  return (
    <form action={action} className="space-y-3">
      <Feedback state={state} />
      <input type="hidden" name="courseId" value={courseId} />
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-60 flex-1 text-sm font-medium">
          Enroll existing student
          <select name="studentId" className={control} defaultValue="" required disabled={!students.length}>
            <option value="" disabled>
              {students.length ? "Choose a student…" : "All existing students are enrolled"}
            </option>
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.displayName} {s.email ? `(${s.email})` : ""}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" disabled={pending || !students.length}>
          {pending ? "Enrolling…" : "Enroll student"}
        </Button>
      </div>
    </form>
  );
}

export function RemoveStudentButton({ courseId, studentId }: { courseId: string; studentId: string }) {
  const [state, action, pending] = useActionState(removeStudentAction, {});
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="courseId" value={courseId} />
      <input type="hidden" name="studentId" value={studentId} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending ? "Removing…" : "Remove"}
      </Button>
      {state.error && <span className="text-xs text-destructive">{state.error}</span>}
    </form>
  );
}

export function ProvisionStudentForm({
  currentCourseId,
  allCourses,
}: {
  currentCourseId: string;
  allCourses: Array<{ id: string; name: string }>;
}) {
  const [state, action, pending] = useActionState(provisionStudentAction, {});
  const [retryState, retryAction, retrying] = useActionState(retryStudentEnrollmentsAction, {});

  return (
    <div className="space-y-4">
      <form action={action} className="space-y-4">
        <Feedback state={state} />
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Student email
            <input type="email" name="email" required maxLength={254} className={control} />
          </label>
          <label className="text-sm font-medium">
            Display name
            <input type="text" name="displayName" required maxLength={60} className={control} />
          </label>
        </div>
        <label className="block text-sm font-medium">
          Initial password (optional — leave blank to auto-generate)
          <input type="text" name="password" minLength={8} maxLength={72} className={control} />
        </label>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Enroll in courses</legend>
          <div className="flex flex-wrap gap-4">
            {allCourses.map((course) => (
              <label key={course.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name="courseIds"
                  value={course.id}
                  defaultChecked={course.id === currentCourseId}
                />
                {course.name}
              </label>
            ))}
          </div>
        </fieldset>
        <Button type="submit" disabled={pending}>
          {pending ? "Provisioning…" : "Provision & enroll student"}
        </Button>
      </form>

      {state.provisioned && (
        <div className="rounded-lg border bg-muted/40 p-4 text-xs space-y-1">
          <p className="font-semibold">Onboarding details for {state.provisioned.email}</p>
          {state.provisioned.temporaryPassword && (
            <p>
              Temporary password: <code className="font-mono">{state.provisioned.temporaryPassword}</code>
            </p>
          )}
          {state.provisioned.onboardingLink && (
            <p className="break-all">
              Onboarding recovery link: <code className="font-mono">{state.provisioned.onboardingLink}</code>
            </p>
          )}
        </div>
      )}

      {state.partial && (
        <form action={retryAction} className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 space-y-3 text-sm">
          <Feedback state={retryState} />
          <p className="font-medium">
            Remaining courses for {state.partial.email}: {state.partial.failedCourseIds.length}
          </p>
          <input type="hidden" name="userId" value={state.partial.userId} />
          <input type="hidden" name="email" value={state.partial.email} />
          {state.partial.failedCourseIds.map((courseId) => (
            <input key={courseId} type="hidden" name="courseIds" value={courseId} />
          ))}
          <Button type="submit" size="sm" disabled={retrying}>
            {retrying ? "Retrying…" : "Retry remaining enrollments"}
          </Button>
        </form>
      )}
    </div>
  );
}
