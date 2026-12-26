"use client";

import { useRef, useState } from "react";
import { PendingLink as Link } from "@/components/pending-link";
import { Button } from "@/components/ui/button";
import type { StructuredExercisePayload } from "@/features/exercises/contracts/types";
import {
  MIN_TEST_DURATION_MINUTES,
  resolveDefaultDurationMinutes,
  resolveMaxDurationMinutes,
  validateTestDurationMinutes,
} from "@/features/exercises/test-runner/constants";

export function TestLaunchPanel({
  payload, initialNotice, previousReviewAttemptId, digitalStart, onStart,
}: {
  payload: StructuredExercisePayload;
  initialNotice?: string;
  previousReviewAttemptId: string | null;
  digitalStart: boolean;
  onStart: (duration: number | null) => Promise<string | undefined>;
}) {
  const exerciseType = payload.exerciseType === "listening_test" ? "listening_test" : "reading_test";
  const gradableItems = payload.items.filter((item) => item.itemKind === "question" || item.itemKind === "self_check");
  const maxDurationMinutes = resolveMaxDurationMinutes(payload.settings);
  const defaultDurationMinutes = resolveDefaultDurationMinutes(exerciseType, payload.settings);
  const [timingMode, setTimingMode] = useState<"timed" | "untimed">("timed");
  const [durationInput, setDurationInput] = useState<string>(String(defaultDurationMinutes));
  const [setupError, setSetupError] = useState<string | null>(null);
  const [setupNotice, setSetupNotice] = useState<string | null>(initialNotice ?? null);
  const startPending = useRef(false);
  const [starting, setStarting] = useState(false);

  async function handleStartTest(event: React.FormEvent) {
    event.preventDefault();
    if (startPending.current) return;
    setSetupError(null);
    setSetupNotice(null);

    let chosenDuration: number | null = null;
    if (timingMode === "timed") {
      const numeric = Number(durationInput.trim());
      if (!durationInput.trim() || !/^\d+$/.test(durationInput.trim())) {
        setSetupError("Enter a whole number of minutes.");
        return;
      }
      const checked = validateTestDurationMinutes(numeric, maxDurationMinutes);
      if (!checked.ok) {
        setSetupError(checked.error);
        return;
      }
      chosenDuration = checked.durationMinutes;
    }

    setStarting(true);
    startPending.current = true;
    try {
      const error = await onStart(chosenDuration);
      if (error) setSetupError(error);
    } catch {
      setSetupError("Could not start the test. Please try again.");
    } finally {
      setStarting(false);
      startPending.current = false;
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/learn" className="text-sm text-primary hover:underline">
        ← Back to courses
      </Link>

      <section className="rounded-xl border bg-card p-6 space-y-5">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-primary">
            {exerciseType === "listening_test" ? "Listening paper" : "Reading paper"}
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">{payload.title}</h1>
          {payload.instructions && (
            <p className="text-sm text-muted-foreground">{payload.instructions}</p>
          )}
          {previousReviewAttemptId && (
            <Link
              href={`/history/${previousReviewAttemptId}`}
              className="inline-block text-xs font-medium text-primary underline underline-offset-4"
            >
              View latest result
            </Link>
          )}
        </div>

        <div className="rounded-lg border bg-background p-4 space-y-2">
          <p className="text-sm font-semibold">
            Paper overview · {payload.parts.length} parts · {gradableItems.length} questions
          </p>
          <ul className="space-y-1 text-sm text-muted-foreground">
            {payload.parts.map((part) => {
              const count = gradableItems.filter((item) => item.partId === part.id).length;
              return (
                <li key={part.id} className="flex items-center justify-between gap-4">
                  <span>{part.title}</span>
                  <span className="tabular-nums">{count} Qs</span>
                </li>
              );
            })}
          </ul>
        </div>

        <form onSubmit={handleStartTest} noValidate className="space-y-4">
          <fieldset disabled={starting} className="space-y-3 rounded-lg border bg-background p-4">
            <legend className="px-1 text-sm font-semibold">Timer settings</legend>

            <label className="flex items-center gap-3 text-sm cursor-pointer">
              <input
                type="radio"
                name="timing-mode"
                checked={timingMode === "timed"}
                onChange={() => {
                  setTimingMode("timed");
                  setSetupError(null);
                }}
              />
              <span>{digitalStart ? "Timed test (clock starts when you open the paper)" : "Timed test (clock starts when you click Start test)"}</span>
            </label>

            {timingMode === "timed" && (
              <div className="pl-7 space-y-1">
                <label htmlFor="duration-minutes" className="block text-xs font-medium text-muted-foreground">
                  Duration in minutes ({MIN_TEST_DURATION_MINUTES}–{maxDurationMinutes})
                </label>
                <input
                  id="duration-minutes"
                  type="number"
                  min={MIN_TEST_DURATION_MINUTES}
                  max={maxDurationMinutes}
                  step={1}
                  value={durationInput}
                  onChange={(event) => {
                    setDurationInput(event.target.value);
                    setSetupError(null);
                  }}
                  className="w-36 rounded-lg border border-input bg-card px-3 py-2 text-sm tabular-nums"
                />
              </div>
            )}

            <label className="flex items-center gap-3 text-sm cursor-pointer">
              <input
                type="radio"
                name="timing-mode"
                checked={timingMode === "untimed"}
                onChange={() => {
                  setTimingMode("untimed");
                  setSetupError(null);
                }}
              />
              <span>Untimed practice (no countdown; submit whenever you are ready)</span>
            </label>
          </fieldset>

          {setupNotice && (
            <p
              role="status"
              className="rounded-lg border border-primary/40 bg-primary/10 p-3 text-sm text-foreground"
            >
              {setupNotice}
            </p>
          )}

          {setupError && (
            <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
              {setupError}
            </p>
          )}

          <Button type="submit" disabled={starting}>
            {starting ? "Starting…" : digitalStart ? "Open paper" : "Start test"}
          </Button>
        </form>
      </section>
    </div>
  );
}
