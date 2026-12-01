"use client";

import { useRef, useState, useTransition } from "react";
import { PendingLink as Link } from "@/components/pending-link";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { submitDictation } from "@/features/exercises/dictation/actions";
import {
  clearSubmissionReceipt,
  submissionReceipt,
  type ReceiptMemory,
} from "@/features/exercises/dictation/submission-receipt";
import { DictationItem } from "@/features/exercises/dictation/DictationItem";
import type {
  DictationExercisePayload,
  SubmitDictationResult,
} from "@/features/exercises/dictation/types";

export function DictationExercise({
  payload,
  assignmentId,
  userId,
  previousReviewAttemptId = null,
}: {
  payload: DictationExercisePayload;
  assignmentId?: string;
  userId: string;
  previousReviewAttemptId?: string | null;
}) {
  const receipt = useRef<ReceiptMemory["current"]>(null);
  const activePlayerRef = useRef<{ cancel: () => void } | null>(null);
  const [responses, setResponses] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Extract<SubmitDictationResult, { ok: true }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const answeredCount = payload.items.filter((item) => responses[item.id]?.trim()).length;
  const allAnswered = answeredCount === payload.items.length;

  function submit() {
    setError(null);
    if (!allAnswered) {
      setError("Complete every dictation item before submitting.");
      return;
    }
    startTransition(async () => {
      try {
        const answers = payload.items.map((item) => ({
          exerciseItemId: item.id,
          response: responses[item.id] ?? "",
        }));
        const retry = new URLSearchParams(window.location.search).get("retry") ?? "";
        const storageKey = `dictation-submission:${userId}:${assignmentId ?? payload.exerciseId}:${retry}`;
        const requestBytes = new TextEncoder().encode(JSON.stringify(answers));
        const digest = await crypto.subtle.digest("SHA-256", requestBytes);
        const request = Array.from(new Uint8Array(digest), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join("");
        const submissionId = submissionReceipt(storageKey, request, receipt);
        const submitted = await submitDictation({
          exerciseId: payload.exerciseId,
          assignmentId,
          submissionId,
          answers,
        });
        if (!submitted.ok) {
          setError(submitted.error);
          return;
        }
        setResult(submitted);
      } catch {
        setError("Could not submit your answers. Please try again.");
      }
    });
  }

  return (
    <div className="mx-auto max-w-5xl">
      <div className="space-y-6">
        <Link
          href="/learn"
          className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted-foreground hover:underline"
        >
          <Icon name="arrow" className="size-4 rotate-180" />
          Back to learning
        </Link>
        <header className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">{payload.title}</h1>
          <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-muted-foreground">
            <Icon name="headphones" className="size-4 text-primary" />
            <span>Listening · Dictation</span>
            <span aria-hidden="true">·</span>
            <span>
              {payload.items.length} {payload.items.length === 1 ? "item" : "items"}
            </span>
            {previousReviewAttemptId && !result && (
              <>
                <span aria-hidden="true">·</span>
                <Link
                  href={`/history/${previousReviewAttemptId}`}
                  className="font-medium text-primary underline underline-offset-4"
                >
                  View latest result
                </Link>
              </>
            )}
          </div>
          {payload.instructions && <p className="text-muted-foreground">{payload.instructions}</p>}
        </header>
        <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_220px]">
          <div className="min-w-0 space-y-6">
            {result && (
              <section className="rounded-xl border bg-card p-6">
                <p className="text-sm text-muted-foreground">Practice complete · Attempt saved</p>
                <p role="status" className="mt-2 text-2xl font-semibold">
                  Overall score: {Math.round((result.score / result.maxScore) * 100)}%
                </p>
                <p className="mt-2 text-sm text-muted-foreground">
                  Review the transcripts and word feedback below before trying again.
                </p>
                <div className="mt-5 flex flex-wrap gap-3">
                  <Button
                    onClick={() => {
                      activePlayerRef.current?.cancel();
                      setResult(null);
                      setResponses({});
                      clearSubmissionReceipt(
                        `dictation-submission:${userId}:${assignmentId ?? payload.exerciseId}:${new URLSearchParams(window.location.search).get("retry") ?? ""}`,
                        receipt,
                      );
                    }}
                  >
                    Try again
                  </Button>
                  <Link href={`/history/${result.attemptId}`} className="self-center text-sm font-medium text-primary underline">
                    View latest result
                  </Link>
                  <Link href="/history" className="self-center text-sm font-medium underline">
                    View attempt history
                  </Link>
                </div>
              </section>
            )}
            {payload.items.map((item) => (
              <DictationItem
                key={item.id}
                item={item}
                activePlayerRef={activePlayerRef}
                response={responses[item.id] ?? ""}
                onChange={(value) => setResponses((previous) => ({ ...previous, [item.id]: value }))}
                result={result?.items.find((graded) => graded.exerciseItemId === item.id)}
                pending={pending}
              />
            ))}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            {!result && (
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card p-5">
                <p className="text-sm text-muted-foreground">
                  {answeredCount} of {payload.items.length} answers entered
                </p>
                <Button type="button" onClick={submit} disabled={pending}>
                  {pending ? "Submitting..." : "Submit answers"}
                </Button>
              </div>
            )}
          </div>
          <aside className="study-guide xl:sticky xl:top-8">
            <h2 className="text-sm font-semibold">Your practice session</h2>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              Play each recording, type what you hear, then submit to see your feedback. You can replay as often as you need.
            </p>
            <div className="mt-6 border-t pt-5">
              <p className="text-xs font-medium text-muted-foreground">
                {result ? "Practice complete" : "Answers entered"}
              </p>
              <p className="mt-2 text-lg font-semibold tabular-nums">
                {result ? payload.items.length : answeredCount}
                <span className="text-sm font-normal text-muted-foreground"> / {payload.items.length}</span>
              </p>
              <progress
                className="mt-3 block h-1.5 w-full"
                max={Math.max(payload.items.length, 1)}
                value={result ? payload.items.length : answeredCount}
                aria-label="Answers entered"
              />
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
