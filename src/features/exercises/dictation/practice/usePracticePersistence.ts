import { useCallback, useEffect, useRef, useState } from "react";

import { savePracticeDraft } from "@/features/exercises/dictation/practice/actions";

type Draft = { itemId: string; draft: string };
type Reply = { ok: true; revision?: number } | { ok: false; error: string; code?: string };
type SaveState = { status: "saved" | "unsaved" | "saving" } | { status: "failed"; error: string; conflict: boolean };

const SAVE_DELAY_MS = 400;

export function usePracticePersistence(sessionId: string, startingRevision: number) {
  const revision = useRef(startingRevision);
  const pendingDraft = useRef<Draft | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tail = useRef<Promise<unknown>>(Promise.resolve());
  const [saveState, setSaveState] = useState<SaveState>({ status: "saved" });

  const enqueue = useCallback(<T>(operation: () => Promise<T>): Promise<T> => {
    const next = tail.current.then(operation);
    tail.current = next.catch(() => undefined);
    return next;
  }, []);

  const stopTimer = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const flushDraft = useCallback(async () => {
    stopTimer();
    while (pendingDraft.current) {
      const draft = pendingDraft.current;
      setSaveState({ status: "saving" });
      try {
        const response = await savePracticeDraft({ sessionId, ...draft, expectedRevision: revision.current });
        if (!response.ok) {
          const conflict = response.code === "conflict";
          const error = conflict
            ? "Your progress changed in another tab. Copy your answer, then reload to see the latest version."
            : response.error;
          setSaveState({ status: "failed", error, conflict });
          return false;
        }
        revision.current = response.revision;
        if (pendingDraft.current === draft) pendingDraft.current = null;
      } catch {
        setSaveState({ status: "failed", error: "Could not save your answer. Your text is still here.", conflict: false });
        return false;
      }
    }
    setSaveState({ status: "saved" });
    return true;
  }, [sessionId, stopTimer]);

  const flush = useCallback(() => enqueue(flushDraft), [enqueue, flushDraft]);

  useEffect(() => {
    function warnBeforeLeaving(event: BeforeUnloadEvent) {
      if (pendingDraft.current === null) return;
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => {
      stopTimer();
      // Navigation from the app shell can unmount this view during the debounce.
      if (pendingDraft.current) void flush();
      window.removeEventListener("beforeunload", warnBeforeLeaving);
    };
  }, [flush, stopTimer]);

  const markDraft = useCallback((itemId: string, draft: string) => {
    pendingDraft.current = { itemId, draft };
    setSaveState({ status: "unsaved" });
    stopTimer();
    timer.current = setTimeout(() => { void flush(); }, SAVE_DELAY_MS);
  }, [flush, stopTimer]);

  const run = useCallback(<T extends Reply>(operation: (expectedRevision: number) => Promise<T>, saveDraft = false) =>
    enqueue(async () => {
      if (saveDraft && !await flushDraft()) return null;
      const response = await operation(revision.current);
      if (response.ok && response.revision !== undefined) revision.current = response.revision;
      return response;
    }), [enqueue, flushDraft]);

  return { markDraft, flush, run, saveState };
}
