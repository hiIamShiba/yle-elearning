"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { PendingLink } from "@/components/pending-link";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import type { ActivePlayer } from "@/features/exercises/dictation/DictationPlayer";
import {
  checkPracticeSentence, closePracticeTranscript, finishPractice, loadPracticeTranscript,
  recordPracticeReplay, revealPracticeSentence, savePracticePosition, startPractice,
} from "@/features/exercises/dictation/practice/actions";
import { PracticeSentence } from "@/features/exercises/dictation/practice/PracticeSentence";
import { PracticeSummary } from "@/features/exercises/dictation/practice/PracticeSummary";
import { PracticeTranscript } from "@/features/exercises/dictation/practice/PracticeTranscript";
import { usePracticePersistence } from "@/features/exercises/dictation/practice/usePracticePersistence";
import type { PracticeResult, PracticeWorkspace, StudyLine } from "@/features/exercises/dictation/practice/types";
import type { DictationExercisePayload } from "@/features/exercises/dictation/types";

type Props = {
  payload: Pick<DictationExercisePayload, "exerciseId" | "title" | "instructions">;
  startWithoutPreview?: boolean;
  reviewAttemptId?: string;
  previousReviewAttemptId?: string | null;
};

export function PracticeExercise(props: Props) {
  const [runNumber, setRunNumber] = useState(0);
  const entry = `${props.payload.exerciseId}/${props.reviewAttemptId ?? ""}/${Boolean(props.startWithoutPreview)}`;
  return <PracticeEntry key={`${entry}/${runNumber}`} {...props} onRepeat={() => setRunNumber((value) => value + 1)} />;
}

function PracticeEntry({ payload, startWithoutPreview, reviewAttemptId, previousReviewAttemptId, onRepeat }: Props & { onRepeat: () => void }) {
  const [workspace, setWorkspace] = useState<PracticeWorkspace | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const request = useRef<Promise<Awaited<ReturnType<typeof startPractice>>> | null>(null);
  const exerciseId = payload.exerciseId;

  useEffect(() => {
    let active = true;
    request.current ??= startPractice({ exerciseId, startWithoutPreview, reviewAttemptId });
    void request.current.then((response) => {
      if (!active) return;
      if (!response.ok) {
        setError(response.error);
        return;
      }
      if (startWithoutPreview) {
        // Consume the entry choice so a refresh can restore a later tab change.
        const url = new URL(window.location.href);
        url.searchParams.delete("mode");
        window.history.replaceState(null, "", url);
      }
      setWorkspace(response.workspace);
    }).catch(() => {
      if (active) setError("Could not open dictation practice. Please try again.");
    });
    return () => { active = false; };
  }, [exerciseId, startWithoutPreview, reviewAttemptId, retry]);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {workspace ? <PracticeWorkspaceView initial={workspace} previousReviewAttemptId={previousReviewAttemptId} onRepeat={onRepeat} /> : (
        <>
          <PendingLink href="/learn" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted-foreground hover:underline">
            <Icon name="arrow" className="size-4 rotate-180" />
            Back to learning
          </PendingLink>
          <h1 className="text-3xl font-semibold tracking-tight">{payload.title}</h1>
          {error ? (
            <div className="space-y-3">
              <p role="alert" className="text-sm text-destructive">{error}</p>
              <Button type="button" variant="outline" onClick={() => {
                request.current = null;
                setError(null);
                setRetry((value) => value + 1);
              }}>Retry practice</Button>
            </div>
          ) : <p role="status" className="text-sm text-muted-foreground">Opening dictation practice…</p>}
        </>
      )}
    </div>
  );
}

function PracticeWorkspaceView({ initial, previousReviewAttemptId, onRepeat }: {
  initial: PracticeWorkspace; previousReviewAttemptId?: string | null; onRepeat: () => void;
}) {
  const { sessionId } = initial;
  const router = useRouter();
  const activePlayerRef = useRef<ActivePlayer | null>(null);
  const busyRef = useRef(false);
  const checkRequests = useRef(new Map<string, { id: string; answer: string; unheard: boolean }>());
  const transcriptRequest = useRef<Promise<Awaited<ReturnType<typeof loadPracticeTranscript>> | null> | null>(null);
  const transcriptTab = useRef<HTMLButtonElement>(null);
  const dictationTab = useRef<HTMLButtonElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const confirmHeadingRef = useRef<HTMLHeadingElement>(null);
  const { markDraft, run, flush, saveState } = usePracticePersistence(sessionId, initial.revision);
  const [items, setItems] = useState(initial.items);
  const [tab, setTab] = useState(initial.activeTab);
  const [focusedTab, setFocusedTab] = useState<PracticeWorkspace["activeTab"] | null>(null);
  const [activeItemId, setActiveItemId] = useState(initial.activeItemId);
  const [visit, setVisit] = useState(0);
  const [rate, setRate] = useState(1);
  const [lines, setLines] = useState<StudyLine[] | null>(null);
  const [transcriptError, setTranscriptError] = useState<string | null>(null);
  const [transcriptRetry, setTranscriptRetry] = useState(0);
  const [reveals, setReveals] = useState<Record<string, StudyLine>>({});
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [result, setResult] = useState<PracticeResult | null>(null);
  const [saving, setBusy] = useState(false);
  const [leaving, startLeaving] = useTransition();
  const busy = saving || leaving;
  const [error, setError] = useState<string | null>(null);

  const index = items.findIndex((item) => item.id === activeItemId);
  const item = items[index];
  const unresolved = items.filter((sentence) => !sentence.revealedAt && !sentence.feedback?.exact);

  useEffect(() => {
    if (result) summaryRef.current?.focus();
  }, [result]);

  useEffect(() => {
    if (confirmFinish) confirmHeadingRef.current?.focus();
  }, [confirmFinish]);

  useEffect(() => {
    if (tab !== "transcript") return;
    let active = true;
    transcriptRequest.current ??= run(() => loadPracticeTranscript({ sessionId }));
    void transcriptRequest.current.then((response) => {
      if (!active || !response) return;
      if (response.ok) setLines(response.lines);
      else setTranscriptError(response.error);
    }).catch(() => {
      if (active) setTranscriptError("Could not load the transcript. Please try again.");
    });
    return () => { active = false; };
  }, [run, sessionId, tab, transcriptRetry]);

  async function perform(action: () => Promise<void>, fallback: string) {
    if (busyRef.current || leaving) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch {
      setError(fallback);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function retryTranscript() {
    transcriptRequest.current = null;
    setTranscriptError(null);
    setTranscriptRetry((value) => value + 1);
  }

  function switchTab(next: PracticeWorkspace["activeTab"]) {
    if (next === tab || busyRef.current || leaving) return;
    activePlayerRef.current?.cancel();
    void perform(async () => {
      if (next === "transcript") {
        if (!await flush()) return;
        setConfirmFinish(false);
        retryTranscript();
        setTab("transcript");
        return;
      }
      const response = await run((expectedRevision) => closePracticeTranscript({ sessionId, itemId: activeItemId, expectedRevision }), true);
      if (!response) return;
      if (!response.ok) { setError(response.error); return; }
      setTab("dictation");
      setLines(null);
      transcriptRequest.current = null;
    }, "Could not change tabs. Please try again.");
  }

  function move(nextItemId: string) {
    if (busyRef.current) return;
    activePlayerRef.current?.cancel();
    void perform(async () => {
      const response = await run((expectedRevision) => savePracticePosition({ sessionId, itemId: nextItemId, expectedRevision }), true);
      if (!response) return;
      if (!response.ok) { setError(response.error); return; }
      setActiveItemId(nextItemId);
      setVisit((value) => value + 1);
      setConfirmFinish(false);
    }, "Could not save your place. Please try again.");
  }

  function edit(draft: string) {
    setError(null);
    setItems((previous) => previous.map((sentence) => sentence.id === activeItemId ? { ...sentence, draft } : sentence));
    markDraft(activeItemId, draft);
  }

  function check(unheard: boolean) {
    if (!item || busyRef.current) return;
    const answer = unheard ? "" : item.draft;
    if (!unheard && !answer.trim()) {
      setError("Enter the words you heard or choose ‘I couldn’t catch any words’.");
      return;
    }
    activePlayerRef.current?.cancel();
    void perform(async () => {
      const previous = checkRequests.current.get(item.id);
      const request = previous && previous.answer === answer && previous.unheard === unheard
        ? previous : { id: crypto.randomUUID(), answer, unheard };
      checkRequests.current.set(item.id, request);
      const response = await run(() => checkPracticeSentence({ sessionId, itemId: item.id, requestId: request.id, response: answer, unheard }), true);
      if (!response) return;
      if (!response.ok) { setError(response.error); return; }
      checkRequests.current.delete(item.id);
      setItems((items) => items.map((sentence) => sentence.id === item.id ? { ...sentence, ...response.item } : sentence));
    }, "Could not check your answer. Check again to retry.");
  }

  function reveal() {
    if (!item) return;
    void perform(async () => {
      const response = await run(() => revealPracticeSentence({ sessionId, itemId: item.id }));
      if (!response) return;
      if (!response.ok) { setError(response.error); return; }
      setReveals((previous) => ({ ...previous, [item.id]: response.line }));
      setItems((previous) => previous.map((sentence) => sentence.id === item.id
        ? { ...sentence, revealedAt: sentence.revealedAt ?? new Date().toISOString() } : sentence));
    }, "Could not show the sentence. Please try again.");
  }

  function recordReplay() {
    if (!item?.checkCount || item.feedback?.exact) return;
    const { id: itemId, checkCount } = item;
    void run(() => recordPracticeReplay({ sessionId, itemId, checkCount })).then((response) => {
      if (response && !response.ok) setError(response.error);
    }).catch(() => setError("Could not record this replay."));
  }

  function finish(confirmed = false) {
    activePlayerRef.current?.cancel();
    if (!confirmed && unresolved.length) {
      setConfirmFinish(true);
      return;
    }
    void perform(async () => {
      const response = await run(() => finishPractice({ sessionId, confirmUnresolved: confirmed }), true);
      if (!response) return;
      if (!response.ok) {
        if (response.code === "unresolved") setConfirmFinish(true);
        else setError(response.error);
        return;
      }
      setConfirmFinish(false);
      setResult(response.result);
    }, "Could not finish practice. Select Finish to retry.");
  }

  function leave(href: string) {
    void perform(async () => {
      activePlayerRef.current?.cancel();
      if (await flush()) startLeaving(() => router.push(href));
    }, "Could not save your progress before leaving. Please try again.");
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <PendingLink href="/learn" onNavigate={(event) => { event.preventDefault(); leave("/learn"); }}
          className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted-foreground hover:underline">
          <Icon name="arrow" className="size-4 rotate-180" />
          Back to learning
        </PendingLink>
        {previousReviewAttemptId && !result ? <PendingLink href={`/history/${previousReviewAttemptId}`}
          onNavigate={(event) => { event.preventDefault(); leave(`/history/${previousReviewAttemptId}`); }}
          className="inline-flex min-h-11 items-center text-sm font-medium text-primary hover:underline">View latest result</PendingLink> : null}
        {!result && (
          <Button type="button" variant="outline" disabled={busy} onClick={() => leave(initial.exitHref)}>
            Save and exit
          </Button>
        )}
      </div>
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">{initial.title}</h1>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Icon name="headphones" className="size-4 text-primary" />
          {initial.reviewAttemptId ? "Missed-sentence review" : "Listening · Dictation"}
        </p>
        {initial.instructions ? <p className="text-sm text-muted-foreground">{initial.instructions}</p> : null}
      </header>
      {result ? (
        <div tabIndex={-1} ref={summaryRef} className="focus:outline-none">
          <PracticeSummary result={result} showHistoryLink onPracticeAgain={result.reviewAttemptId ? onRepeat : undefined} />
        </div>
      ) : (
        <>
          <div role="tablist" aria-label="Dictation practice" className="flex gap-4 border-b"
            onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocusedTab(null); }} onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === "Home" ? transcriptTab.current : event.key === "End" ? dictationTab.current
              : event.target === transcriptTab.current ? dictationTab.current : transcriptTab.current;
            next?.focus();
          }}>
            {(["transcript", "dictation"] as const).map((name) => (
              <button key={name} ref={name === "transcript" ? transcriptTab : dictationTab} type="button" role="tab"
                id={`practice-tab-${name}`} aria-selected={tab === name} aria-controls={`practice-panel-${name}`}
                tabIndex={(focusedTab ?? tab) === name ? 0 : -1} onFocus={() => setFocusedTab(name)}
                onClick={() => switchTab(name)} aria-disabled={busy} disabled={leaving}
                className="min-h-11 border-b-2 border-transparent px-2 text-sm font-medium text-muted-foreground hover:text-foreground aria-selected:border-primary aria-selected:text-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                {name === "transcript" ? "Full transcript" : "Dictation"}
              </button>
            ))}
          </div>
          <div role="tabpanel" id="practice-panel-transcript" aria-labelledby="practice-tab-transcript" hidden={tab !== "transcript"}>
            {tab === "transcript" ? (
              <PracticeTranscript items={initial.transcriptItems} lines={lines} error={transcriptError} busy={busy}
                onStart={() => switchTab("dictation")} onRetry={retryTranscript} activePlayerRef={activePlayerRef} />
            ) : null}
          </div>
          <div role="tabpanel" id="practice-panel-dictation" aria-labelledby="practice-tab-dictation" hidden={tab !== "dictation"}>
            {tab === "dictation" && item ? (
              <PracticeSentence key={`${item.id}/${visit}`} item={item} number={index + 1} total={items.length} rate={rate} reveal={reveals[item.id]} error={error}
                busy={busy} onRate={setRate} onEdit={edit} onCheck={check} onReveal={reveal} onPlaybackStart={recordReplay}
                onBack={() => move(items[index - 1].id)} onNext={() => move(items[index + 1].id)}
                onSkip={() => items[index + 1] ? move(items[index + 1].id) : finish()} onFinish={() => finish()} activePlayerRef={activePlayerRef} />
            ) : null}
          </div>
          {confirmFinish ? (
            <section aria-labelledby="practice-confirm" className="space-y-3 rounded-xl border bg-card p-4 sm:p-6">
              <h2 id="practice-confirm" className="text-lg font-semibold" tabIndex={-1} ref={confirmHeadingRef}>Finish with unresolved sentences?</h2>
              <p className="text-sm text-muted-foreground">Return to a sentence or finish and practise it again later.</p>
              <div className="flex flex-wrap gap-2">
                {unresolved.map((sentence) => (
                  <Button key={sentence.id} type="button" variant="outline" disabled={busy} onClick={() => move(sentence.id)}>
                    Return to sentence {items.indexOf(sentence) + 1}
                  </Button>
                ))}
              </div>
              <Button type="button" onClick={() => finish(true)} disabled={busy}>Finish practice</Button>
            </section>
          ) : null}
          {tab === "transcript" && error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          {saveState.status === "failed" ? (
            <div className="flex flex-wrap items-center gap-2">
              <p role="alert" className="text-sm text-destructive">{saveState.error}</p>
              {!saveState.conflict ? <Button type="button" variant="outline" disabled={busy} onClick={() => { void flush(); }}>Retry save</Button> : null}
            </div>
          ) : (
            <p role="status" className="text-sm text-muted-foreground">
              {saveState.status === "saving" ? "Saving your answer…" : saveState.status === "unsaved" ? "Answer awaiting save" : "Progress saved"}
            </p>
          )}
        </>
      )}
    </>
  );
}
