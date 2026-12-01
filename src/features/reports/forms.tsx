"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  createExerciseReportAction,
  updateReportStatusAction,
  type ReportActionState,
} from "@/features/reports/actions";
import type { ReportCandidateTeacher } from "@/features/reports/queries";
import { reportsChanged } from "@/features/reports/report-count";

const control =
  "mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-primary";

export function ReportExerciseForm({
  exerciseId,
  defaultRecipientId,
  requiresExplicitSelection,
  attributionReason,
  candidates,
}: {
  exerciseId: string;
  defaultRecipientId: string | null;
  requiresExplicitSelection: boolean;
  attributionReason: string;
  candidates: ReportCandidateTeacher[];
}) {
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const [state, action, pending] = useActionState(
    async (prev: ReportActionState, formData: FormData) => {
      const next = await createExerciseReportAction(prev, formData);
      if (next.success) {
        setRequestKey(crypto.randomUUID());
      }
      return next;
    },
    {},
  );

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="exerciseId" value={exerciseId} />
      <input type="hidden" name="requestKey" value={requestKey} />

      <p className="text-xs text-muted-foreground">{attributionReason}</p>

      <label className="block text-sm font-medium">
        Responsible teacher
        <select
          name="recipientId"
          defaultValue={defaultRecipientId ?? ""}
          required
          className={control}
        >
          {requiresExplicitSelection && (
            <option value="" disabled>
              Select a teacher recipient…
            </option>
          )}
          {candidates.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.displayName}
              {candidate.email ? ` (${candidate.email})` : ""}
              {candidate.assignedToCourse ? " · Course teacher" : ""}
            </option>
          ))}
        </select>
      </label>

      <label className="block text-sm font-medium">
        Reason for report
        <textarea
          name="reason"
          rows={3}
          required
          maxLength={2000}
          placeholder="Describe the content, key, or media issue to fix…"
          className={control}
        />
      </label>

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

      <Button type="submit" variant="outline" disabled={pending || !candidates.length}>
        {pending ? "Sending report…" : "Send report to teacher"}
      </Button>
    </form>
  );
}

export function ReportStatusForm({
  reportId,
  currentStatus,
}: {
  reportId: string;
  currentStatus: string;
}) {
  const [state, action, pending] = useActionState(async (prev: ReportActionState, data: FormData) => {
    const next = await updateReportStatusAction(prev, data);
    if (next.success) window.dispatchEvent(new Event(reportsChanged));
    return next;
  }, {});

  if (currentStatus === "resolved") {
    return (
      <p className="text-sm font-medium text-primary">
        This report is resolved.
      </p>
    );
  }

  return (
    <div className="space-y-4">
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

      <div className="flex flex-wrap gap-3">
        {currentStatus === "open" && (
          <form action={action}>
            <input type="hidden" name="reportId" value={reportId} />
            <input type="hidden" name="status" value="acknowledged" />
            <Button type="submit" variant="outline" disabled={pending}>
              {pending ? "Saving…" : "Acknowledge report"}
            </Button>
          </form>
        )}

        <form action={action} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="reportId" value={reportId} />
          <input type="hidden" name="status" value="resolved" />
          <label className="text-sm font-medium">
            Resolution note (optional)
            <input
              type="text"
              name="resolutionNote"
              maxLength={2000}
              placeholder="What was checked or updated…"
              className={control}
            />
          </label>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Mark resolved"}
          </Button>
        </form>
      </div>
    </div>
  );
}
