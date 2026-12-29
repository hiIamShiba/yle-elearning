"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { prepareDigitalListeningAttemptAction } from "@/features/exercises/listening/actions";
import { ListeningPaperWorkspace } from "@/features/exercises/listening/ListeningPaperWorkspace";
import { useListeningSession } from "@/features/exercises/listening/useListeningSession";
import type { ListeningPaperModel } from "@/features/exercises/listening/types";
import { PaperConfirmation } from "@/features/exercises/test-runner/PaperConfirmation";
import { PaperResult } from "@/features/exercises/test-runner/PaperResult";
import type {
  ActiveTimedAttempt,
  FinalizedTimedTestResult,
} from "@/features/exercises/test-runner/types";

function generateOwnerId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function ListeningSessionView({
  userId,
  learnerLabel,
  paperRevision,
  model,
  attempt,
  ownerId,
  onReloadPage,
}: {
  userId: string;
  learnerLabel: string;
  paperRevision: number;
  model: ListeningPaperModel;
  attempt: ActiveTimedAttempt;
  ownerId: string;
  onReloadPage: () => void;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const session = useListeningSession({
    audioRef,
    userId,
    paperRevision,
    model,
    attempt,
    ownerId,
    onReloadPage,
  });

  // Always mount the single persistent audio element above conditional views (never unmounts on navigation).
  return (
    <>
      <audio
        ref={audioRef}
        preload="auto"
        className="sr-only"
        {...session.audioEventHandlers}
      />

      {session.result ? (
        <PaperResult result={session.result} />
      ) : session.isLocked ? (
        <PaperConfirmation
          mode="listening_locked"
          unanswered={session.confirmation.unanswered}
          locking={session.confirmation.locking}
          lockError={session.confirmation.lockError}
          submitting={session.confirmation.submitting}
          submitError={session.confirmation.submitError}
          onRetryLock={session.confirmation.onRetryLock}
          onSubmit={session.confirmation.onSubmit}
        />
      ) : (
        <ListeningPaperWorkspace
          model={model}
          learnerLabel={learnerLabel}
          navigation={session.navigation}
          responses={session.responses}
          playback={session.workspacePlayback}
          session={session.workspaceSession}
          actions={session.workspaceActions}
        />
      )}
    </>
  );
}

export function DigitalListeningRunner({
  userId,
  learnerLabel,
  paperRevision,
  model,
  initialAttempt,
  assignmentId = null,
}: {
  userId: string;
  learnerLabel: string;
  paperRevision: number;
  model: ListeningPaperModel;
  initialAttempt: ActiveTimedAttempt | null;
  assignmentId?: string | null;
}) {
  const [ownerId] = useState<string>(() => generateOwnerId());
  const [attempt, setAttempt] = useState<ActiveTimedAttempt | null>(initialAttempt);
  const [initError, setInitError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [result, setResult] = useState<FinalizedTimedTestResult | null>(null);
  const startedOnceRef = useRef(Boolean(initialAttempt));

  const prepareAttempt = useCallback(async () => {
    setPreparing(true);
    setInitError(null);
    try {
      const res = await prepareDigitalListeningAttemptAction({
        exerciseId: model.exerciseId,
        expectedRevision: paperRevision,
        assignmentId,
        ownerId,
      });
      if (!res.ok) {
        if (res.superseded) {
          window.location.reload();
          return;
        }
        setInitError(res.error);
        return;
      }
      if (res.state.status === "expired_finalized") {
        setResult(res.state.result);
        return;
      }
      if (res.state.status === "active") {
        setAttempt(res.state.attempt);
        return;
      }
      setInitError("Could not prepare this listening test. Please try again.");
    } catch {
      setInitError("Could not prepare this listening test. Please try again.");
    } finally {
      setPreparing(false);
    }
  }, [assignmentId, model.exerciseId, ownerId, paperRevision]);

  useEffect(() => {
    if (startedOnceRef.current) return;
    startedOnceRef.current = true;
    void prepareAttempt();
  }, [prepareAttempt]);

  if (result) {
    return <PaperResult result={result} />;
  }

  if (initError) {
    return (
      <section className="mx-auto my-8 max-w-lg space-y-4 rounded-lg border border-red-300 bg-white p-6">
        <h2 className="text-xl font-bold text-[#1A1A1A]">Unable to open listening test</h2>
        <p role="alert" className="text-sm text-red-800">{initError}</p>
        <button
          type="button"
          disabled={preparing}
          onClick={() => void prepareAttempt()}
          className="min-h-11 rounded bg-[#007E86] px-5 text-sm font-semibold text-white hover:bg-[#006970] disabled:opacity-60"
        >
          {preparing ? "Retrying…" : "Try again"}
        </button>
      </section>
    );
  }

  if (!attempt) {
    return (
      <div className="mx-auto my-16 max-w-md text-center text-sm text-muted-foreground" role="status">
        Preparing your listening test…
      </div>
    );
  }

  if (!attempt.digitalListening || !attempt.listeningCheckpoint) {
    return <p role="alert">Unable to restore listening progress. Reload the test to try again.</p>;
  }

  return (
    <ListeningSessionView
      userId={userId}
      learnerLabel={learnerLabel}
      paperRevision={paperRevision}
      model={model}
      attempt={attempt}
      ownerId={ownerId}
      onReloadPage={() => window.location.reload()}
    />
  );
}
