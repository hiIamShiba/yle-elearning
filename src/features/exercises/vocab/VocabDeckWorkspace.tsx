"use client";

import { PendingLink as Link } from "@/components/pending-link";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { StructuredExercisePayload } from "@/features/exercises/contracts/types";
import { recordStudyCompletion } from "@/features/exercises/structured/actions";
import type { VocabWorkspaceMeta } from "@/features/exercises/structured/loader";
import {
  startVocabGameRoundAction,
  submitVocabGameResult,
  type StartVocabRoundResult,
  type SubmitVocabResult,
} from "@/features/exercises/vocab/actions";
import {
  extractVocabCards,
  paginateFlashcards,
  type VocabCard,
} from "@/features/exercises/vocab/games";

export type VocabMode = "flashcards" | "choose-meaning" | "type-word";

const BATCH_SIZE = 10;

export function VocabDeckWorkspace({
  payload,
  vocabMeta,
  initialMode = "flashcards",
  initialRound = null,
  assignmentId = null,
  previousReviewAttemptId = null,
}: {
  payload?: StructuredExercisePayload;
  vocabMeta?: VocabWorkspaceMeta;
  initialMode?: VocabMode;
  initialRound?: StartVocabRoundResult | null;
  assignmentId?: string | null;
  previousReviewAttemptId?: string | null;
}) {
  const exerciseId = payload?.exerciseId ?? vocabMeta?.exerciseId ?? "";
  const title = payload?.title ?? vocabMeta?.title ?? "Vocabulary";
  const instructions = payload?.instructions ?? vocabMeta?.instructions ?? null;
  const totalWords = payload ? extractVocabCards(payload.items).length : (vocabMeta?.totalWords ?? 0);

  const allCards = useMemo(() => (payload ? extractVocabCards(payload.items) : []), [payload]);
  const batches = useMemo(() => paginateFlashcards(allCards, BATCH_SIZE), [allCards]);

  const [pending, startTransition] = useTransition();

  // Flashcards state
  const [batchIndex, setBatchIndex] = useState(0);
  const [replayCards, setReplayCards] = useState<VocabCard[] | null>(null);
  const [cardIndex, setCardIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [knownIds, setKnownIds] = useState<string[]>([]);
  const [reviewIds, setReviewIds] = useState<string[]>([]);
  const [flashDone, setFlashDone] = useState(false);
  const [studyNotice, setStudyNotice] = useState<string | null>(null);

  // Server-backed scored game state
  const [round, setRound] = useState<StartVocabRoundResult | null>(() => {
    if (initialRound) return initialRound;
    if (initialMode === "choose-meaning" && vocabMeta && !vocabMeta.chooseMeaningEligible) {
      return {
        ok: true,
        eligible: false,
        reason:
          vocabMeta.chooseMeaningReason ??
          "This deck needs at least two distinct Vietnamese meanings for Choose the meaning. Use Flashcards or Type the word instead.",
      };
    }
    return null;
  });
  const autoStartedRef = useRef(false);
  const [chooseIdx, setChooseIdx] = useState(0);
  const [chooseSelections, setChooseSelections] = useState<Record<string, string>>({});
  const [chooseSaved, setChooseSaved] = useState<SubmitVocabResult | null>(null);

  const [typeIdx, setTypeIdx] = useState(0);
  const [typeInput, setTypeInput] = useState("");
  const [typeResponses, setTypeResponses] = useState<Record<string, string>>({});
  const [typeSaved, setTypeSaved] = useState<SubmitVocabResult | null>(null);
  const typeInputRef = useRef<HTMLInputElement>(null);

  const baseHref = assignmentId
    ? `/assignments/${assignmentId}`
    : `/learn/exercises/${exerciseId}`;

  const activeFlashCards = replayCards ?? batches[batchIndex] ?? [];
  const currentFlashCard = activeFlashCards[cardIndex];

  const startBatch = useCallback(
    (nextIndex: number, customCards: VocabCard[] | null = null) => {
      setReplayCards(customCards);
      setBatchIndex(nextIndex);
      setCardIndex(0);
      setRevealed(false);
      setKnownIds([]);
      setReviewIds([]);
      setFlashDone(false);
      setStudyNotice(null);
    },
    [],
  );

  const handleFlashVerdict = useCallback(
    (known: boolean) => {
      if (!currentFlashCard || !revealed || flashDone) return;
      const nextKnown = known ? [...knownIds, currentFlashCard.id] : knownIds;
      const nextReview = known ? reviewIds : [...reviewIds, currentFlashCard.id];
      setKnownIds(nextKnown);
      setReviewIds(nextReview);

      if (cardIndex + 1 < activeFlashCards.length) {
        setCardIndex((prev) => prev + 1);
        setRevealed(false);
        return;
      }

      setFlashDone(true);
      startTransition(async () => {
        const res = await recordStudyCompletion({
          exerciseId,
          mode: "flashcards",
          progress: {
            batchIndex,
            totalBatches: batches.length,
            knownCount: nextKnown.length,
            reviewCount: nextReview.length,
          },
        });
        setStudyNotice(
          res.ok
            ? "Batch recorded in study progress (does not alter scored accuracy)."
            : res.error,
        );
      });
    },
    [
      activeFlashCards.length,
      batchIndex,
      batches.length,
      cardIndex,
      currentFlashCard,
      exerciseId,
      flashDone,
      knownIds,
      revealed,
      reviewIds,
    ],
  );

  const startServerRound = useCallback(
    (gameMode: "choose_meaning" | "type_word", cardIds?: string[]) => {
      startTransition(async () => {
        const nextRound = await startVocabGameRoundAction({
          exerciseId,
          assignmentId,
          gameMode,
          cardIds,
        });
        setRound(nextRound);
        setChooseIdx(0);
        setChooseSelections({});
        setChooseSaved(null);
        setTypeIdx(0);
        setTypeInput("");
        setTypeResponses({});
        setTypeSaved(null);
      });
    },
    [assignmentId, exerciseId],
  );

  const activeChooseRound =
    initialMode === "choose-meaning" &&
    round?.ok &&
    round.eligible &&
    round.gameMode === "choose_meaning"
      ? round
      : null;

  const activeTypeRound =
    initialMode === "type-word" &&
    round?.ok &&
    round.eligible &&
    round.gameMode === "type_word"
      ? round
      : null;

  const handleSelectMeaning = useCallback(
    (selectedOptionId: string) => {
      if (!activeChooseRound || chooseSaved) return;
      const prompt = activeChooseRound.prompts[chooseIdx];
      if (!prompt) return;
      setChooseSelections((prev) => ({ ...prev, [prompt.exerciseItemId]: selectedOptionId }));
    },
    [activeChooseRound, chooseIdx, chooseSaved],
  );

  const advanceChoose = useCallback(() => {
    if (!activeChooseRound || chooseSaved) return;
    const prompt = activeChooseRound.prompts[chooseIdx];
    if (!prompt || !chooseSelections[prompt.exerciseItemId]) return;

    if (chooseIdx + 1 < activeChooseRound.prompts.length) {
      setChooseIdx((prev) => prev + 1);
      return;
    }

    const attemptId = activeChooseRound.attemptId;
    const responses = activeChooseRound.prompts.map((entry) => ({
      exerciseItemId: entry.exerciseItemId,
      selectedOptionId: chooseSelections[entry.exerciseItemId],
    }));

    startTransition(async () => {
      const saved = await submitVocabGameResult({ attemptId, responses });
      setChooseSaved(saved);
    });
  }, [activeChooseRound, chooseIdx, chooseSaved, chooseSelections]);

  const handleAdvanceTyped = useCallback(
    (event?: React.FormEvent) => {
      event?.preventDefault();
      if (!activeTypeRound || typeSaved) return;
      const prompt = activeTypeRound.prompts[typeIdx];
      if (!prompt || !typeInput.trim()) return;

      const updated = { ...typeResponses, [prompt.exerciseItemId]: typeInput };
      setTypeResponses(updated);

      if (typeIdx + 1 < activeTypeRound.prompts.length) {
        const nextPrompt = activeTypeRound.prompts[typeIdx + 1];
        setTypeIdx((prev) => prev + 1);
        setTypeInput(updated[nextPrompt.exerciseItemId] ?? "");
        return;
      }

      const attemptId = activeTypeRound.attemptId;
      const responses = activeTypeRound.prompts.map((entry) => ({
        exerciseItemId: entry.exerciseItemId,
        text: updated[entry.exerciseItemId] ?? "",
      }));

      startTransition(async () => {
        const saved = await submitVocabGameResult({ attemptId, responses });
        setTypeSaved(saved);
      });
    },
    [activeTypeRound, typeIdx, typeInput, typeResponses, typeSaved],
  );

  useEffect(() => {
    if (
      (initialMode === "choose-meaning" || initialMode === "type-word") &&
      round === null &&
      !autoStartedRef.current
    ) {
      autoStartedRef.current = true;
      startServerRound(initialMode === "choose-meaning" ? "choose_meaning" : "type_word");
    }
  }, [initialMode, round, startServerRound]);

  useEffect(() => {
    if (initialMode === "type-word" && activeTypeRound && !typeSaved) {
      typeInputRef.current?.focus();
    }
  }, [activeTypeRound, initialMode, typeIdx, typeSaved]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"].includes(target.tagName)
      ) {
        return;
      }

      if (initialMode === "flashcards" && !flashDone && currentFlashCard) {
        if (!revealed && (event.key === " " || event.key === "Enter")) {
          event.preventDefault();
          setRevealed(true);
        } else if (revealed && (event.key === "1" || event.key === "ArrowRight")) {
          event.preventDefault();
          handleFlashVerdict(true);
        } else if (revealed && (event.key === "2" || event.key === "ArrowLeft")) {
          event.preventDefault();
          handleFlashVerdict(false);
        }
      } else if (initialMode === "choose-meaning" && activeChooseRound && !chooseSaved) {
        const prompt = activeChooseRound.prompts[chooseIdx];
        if (!prompt) return;
        const digit = Number(event.key);
        if (digit >= 1 && digit <= prompt.options.length) {
          event.preventDefault();
          handleSelectMeaning(prompt.options[digit - 1].optionId);
        } else if (chooseSelections[prompt.exerciseItemId] && event.key === "Enter") {
          event.preventDefault();
          advanceChoose();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeChooseRound,
    advanceChoose,
    chooseIdx,
    chooseSaved,
    chooseSelections,
    currentFlashCard,
    flashDone,
    handleFlashVerdict,
    handleSelectMeaning,
    initialMode,
    revealed,
  ]);

  const missedFlashCards = activeFlashCards.filter((card) => reviewIds.includes(card.id));
  const chooseMissedIds =
    chooseSaved && chooseSaved.ok
      ? chooseSaved.items.filter((item) => !item.isCorrect).map((item) => item.exerciseItemId)
      : [];
  const typeMissedIds =
    typeSaved && typeSaved.ok
      ? typeSaved.items.filter((item) => !item.isCorrect).map((item) => item.exerciseItemId)
      : [];

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="space-y-3">
        <Link href="/learn" className="text-sm text-primary hover:underline">
          ← Back to courses
        </Link>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
          <span className="text-xs text-muted-foreground">{totalWords} word(s)</span>
        </div>
        {instructions && <p className="text-sm text-muted-foreground">{instructions}</p>}
        {previousReviewAttemptId && (
          <Link
            href={`/history/${previousReviewAttemptId}`}
            className="inline-block text-xs font-medium text-primary underline underline-offset-4"
          >
            View latest result
          </Link>
        )}
      </header>

      <nav aria-label="Vocabulary practice mode" className="flex flex-wrap gap-2 border-b pb-4">
        {(
          [
            ["flashcards", "Flashcards"],
            ["choose-meaning", "Choose the meaning"],
            ["type-word", "Type the word"],
          ] as const
        ).map(([key, label]) => (
          <Link
            key={key}
            href={`${baseHref}?mode=${key}`}
            className={`inline-flex min-h-10 items-center justify-center rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
              initialMode === key
                ? "bg-primary text-primary-foreground"
                : "border bg-background hover:bg-muted/60"
            }`}
          >
            {label}
          </Link>
        ))}
      </nav>

      {initialMode === "flashcards" && (
        <section className="space-y-5" aria-label="Flashcards">
          {batches.length > 1 && !replayCards && (
            <div className="flex flex-wrap items-center gap-2" aria-label="Flashcard batches">
              {batches.map((_, idx) => (
                <Button
                  key={idx}
                  type="button"
                  size="sm"
                  variant={idx === batchIndex ? "default" : "outline"}
                  onClick={() => startBatch(idx)}
                >
                  Batch {idx + 1}
                </Button>
              ))}
            </div>
          )}

          {!flashDone && currentFlashCard ? (
            <article className="rounded-xl border bg-card p-6 space-y-5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  {replayCards ? "Replay missed words" : `Batch ${batchIndex + 1} of ${batches.length}`}
                </span>
                <span>
                  Card {cardIndex + 1} of {activeFlashCards.length}
                </span>
              </div>

              <div className="space-y-2 py-4">
                <p className="text-2xl font-semibold tracking-tight">{currentFlashCard.headword}</p>
                {currentFlashCard.partOfSpeech && (
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">
                    {currentFlashCard.partOfSpeech}
                  </p>
                )}
              </div>

              {revealed ? (
                <div className="space-y-3 border-t pt-4">
                  {currentFlashCard.ipa && (
                    <p className="font-mono text-sm text-muted-foreground">{currentFlashCard.ipa}</p>
                  )}
                  <p className="text-lg font-medium">{currentFlashCard.meaningVi}</p>
                  {currentFlashCard.irregularForms && (
                    <p className="text-sm text-muted-foreground">
                      V1: <strong>{currentFlashCard.irregularForms.base}</strong> · V2:{" "}
                      <strong>{currentFlashCard.irregularForms.past}</strong> · V3:{" "}
                      <strong>{currentFlashCard.irregularForms.pastParticiple}</strong>
                    </p>
                  )}
                  {currentFlashCard.variants.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Also accepted: {currentFlashCard.variants.join(", ")}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-3 pt-2">
                    <Button type="button" onClick={() => handleFlashVerdict(true)}>
                      Know it (1)
                    </Button>
                    <Button type="button" variant="outline" onClick={() => handleFlashVerdict(false)}>
                      Review again (2)
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <Button type="button" onClick={() => setRevealed(true)}>
                    Reveal meaning
                  </Button>
                  <p className="text-xs text-muted-foreground">
                    Keyboard: press Space to reveal, then 1 (Know it) or 2 (Review again).
                  </p>
                </div>
              )}
            </article>
          ) : (
            <section className="rounded-xl border bg-card p-6 space-y-4">
              <h2 className="text-xl font-semibold">Batch complete</h2>
              <p className="text-sm text-muted-foreground">
                Know it: {knownIds.length} · Review again: {reviewIds.length}
              </p>
              {studyNotice && (
                <p role="status" className="rounded-lg bg-primary/10 p-3 text-xs">
                  {studyNotice}
                </p>
              )}
              <div className="flex flex-wrap gap-3">
                {!replayCards && batchIndex + 1 < batches.length && (
                  <Button type="button" onClick={() => startBatch(batchIndex + 1)}>
                    Next batch
                  </Button>
                )}
                {missedFlashCards.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => startBatch(batchIndex, missedFlashCards)}
                  >
                    Replay missed words ({missedFlashCards.length})
                  </Button>
                )}
                <Link
                  href={`${baseHref}?mode=choose-meaning`}
                  className="inline-flex min-h-10 items-center rounded-lg border px-4 py-2 text-sm font-medium hover:bg-muted/60"
                >
                  Choose the meaning
                </Link>
                <Link
                  href={`${baseHref}?mode=type-word`}
                  className="inline-flex min-h-10 items-center rounded-lg border px-4 py-2 text-sm font-medium hover:bg-muted/60"
                >
                  Type the word
                </Link>
              </div>
            </section>
          )}
        </section>
      )}

      {initialMode === "choose-meaning" && (
        <section className="space-y-5" aria-label="Choose the meaning">
          {!round && (
            <div className="rounded-xl border bg-card p-6 flex items-center justify-between gap-4">
              <p className="text-sm text-muted-foreground">
                {pending ? "Starting round…" : "Ready to begin this vocabulary round."}
              </p>
              {!pending && (
                <Button type="button" onClick={() => startServerRound("choose_meaning")}>
                  Start round
                </Button>
              )}
            </div>
          )}

          {round && !round.ok && (
            <p role="alert" className="rounded-lg bg-destructive/10 p-4 text-sm text-destructive">
              {round.error}
            </p>
          )}

          {round && round.ok && !round.eligible && (
            <div className="rounded-xl border bg-card p-6 space-y-4">
              <p className="text-sm text-muted-foreground">{round.reason}</p>
              <div className="flex flex-wrap gap-3">
                <Link
                  href={`${baseHref}?mode=flashcards`}
                  className="inline-flex min-h-10 items-center rounded-lg border px-4 py-2 text-sm font-medium"
                >
                  Open Flashcards
                </Link>
                <Link
                  href={`${baseHref}?mode=type-word`}
                  className="inline-flex min-h-10 items-center rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
                >
                  Open Type the word
                </Link>
              </div>
            </div>
          )}

          {activeChooseRound && (!chooseSaved || !chooseSaved.ok) && (() => {
            const prompt = activeChooseRound.prompts[chooseIdx];
            if (!prompt) return null;
            const selectedOptionId = chooseSelections[prompt.exerciseItemId] ?? null;
            return (
              <article className="rounded-xl border bg-card p-6 space-y-5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Choose the meaning</span>
                  <span>
                    Question {chooseIdx + 1} of {activeChooseRound.prompts.length}
                  </span>
                </div>
                <div className="space-y-1">
                  <h2 className="text-2xl font-semibold">{prompt.headword}</h2>
                  {prompt.ipa && <p className="font-mono text-xs text-muted-foreground">{prompt.ipa}</p>}
                </div>
                <div className="grid gap-3">
                  {prompt.options.map((option, idx) => {
                    const chosen = selectedOptionId === option.optionId;
                    return (
                      <button
                        key={option.optionId}
                        type="button"
                        disabled={pending}
                        onClick={() => handleSelectMeaning(option.optionId)}
                        className={`flex items-center gap-3 rounded-lg border p-3.5 text-left text-sm transition-colors ${
                          chosen ? "border-primary bg-primary/10" : "bg-background hover:bg-muted/50"
                        }`}
                      >
                        <span className="font-mono text-xs text-muted-foreground">{idx + 1}.</span>
                        <span>{option.meaningVi}</span>
                      </button>
                    );
                  })}
                </div>
                {chooseSaved && !chooseSaved.ok && (
                  <p role="alert" className="text-sm text-destructive">
                    {chooseSaved.error}
                  </p>
                )}
                <div className="flex items-center justify-between gap-3 border-t pt-4">
                  <p className="text-xs text-muted-foreground">
                    Answers are graded when you finish all prompts in the round.
                  </p>
                  <Button
                    type="button"
                    disabled={pending || !selectedOptionId}
                    onClick={advanceChoose}
                  >
                    {pending
                      ? "Grading…"
                      : chooseIdx + 1 < activeChooseRound.prompts.length
                        ? "Next word"
                        : "Finish round"}
                  </Button>
                </div>
              </article>
            );
          })()}

          {chooseSaved && chooseSaved.ok && activeChooseRound && (
            <section className="rounded-xl border bg-card p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold">Round complete</h2>
                  <p className="text-sm text-muted-foreground">
                    Score: {chooseSaved.score} / {chooseSaved.maxScore}
                  </p>
                </div>
                <Link
                  href={`/history/${chooseSaved.attemptId}`}
                  className="text-sm font-medium text-primary underline"
                >
                  View latest result
                </Link>
              </div>
              <ul className="space-y-2 text-sm">
                {chooseSaved.items.map((item) => {
                  const prompt = activeChooseRound.prompts.find((p) => p.exerciseItemId === item.exerciseItemId);
                  return (
                    <li key={item.exerciseItemId} className="rounded-lg border bg-background p-3">
                      <p className="font-medium">
                        {prompt?.headword ?? "Word"} — {item.isCorrect ? "Correct" : "Incorrect"}
                      </p>
                      <p className="text-xs text-muted-foreground">Meaning: {item.expectedLabel}</p>
                    </li>
                  );
                })}
              </ul>
              <div className="flex flex-wrap gap-3">
                <Button type="button" disabled={pending} onClick={() => startServerRound("choose_meaning")}>
                  Play new round
                </Button>
                {chooseMissedIds.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending}
                    onClick={() => startServerRound("choose_meaning", chooseMissedIds)}
                  >
                    Retry misses ({chooseMissedIds.length})
                  </Button>
                )}
              </div>
            </section>
          )}
        </section>
      )}

      {initialMode === "type-word" && (
        <section className="space-y-5" aria-label="Type the word">
          {!round && (
            <div className="rounded-xl border bg-card p-6 flex items-center justify-between gap-4">
              <p className="text-sm text-muted-foreground">
                {pending ? "Starting round…" : "Ready to begin this vocabulary round."}
              </p>
              {!pending && (
                <Button type="button" onClick={() => startServerRound("type_word")}>
                  Start round
                </Button>
              )}
            </div>
          )}

          {round && !round.ok && (
            <p role="alert" className="rounded-lg bg-destructive/10 p-4 text-sm text-destructive">
              {round.error}
            </p>
          )}

          {activeTypeRound && (!typeSaved || !typeSaved.ok) && (() => {
            const prompt = activeTypeRound.prompts[typeIdx];
            if (!prompt) return null;
            return (
              <form onSubmit={handleAdvanceTyped} className="rounded-xl border bg-card p-6 space-y-5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Type the English word</span>
                  <span>
                    Word {typeIdx + 1} of {activeTypeRound.prompts.length}
                  </span>
                </div>
                <div className="space-y-1">
                  <p className="text-xl font-semibold">{prompt.meaningVi}</p>
                  {prompt.partOfSpeech && (
                    <p className="text-xs uppercase tracking-wide text-muted-foreground">
                      {prompt.partOfSpeech}
                      {prompt.hasIrregularForms ? " (type base form V1)" : ""}
                    </p>
                  )}
                </div>
                <label className="block space-y-2 text-sm">
                  <span className="font-medium">English word</span>
                  <input
                    ref={typeInputRef}
                    type="text"
                    value={typeInput}
                    disabled={pending}
                    onChange={(event) => setTypeInput(event.target.value)}
                    placeholder="Type the matching English word..."
                    className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
                  />
                </label>
                {typeSaved && !typeSaved.ok && (
                  <p role="alert" className="text-sm text-destructive">
                    {typeSaved.error}
                  </p>
                )}
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">
                    Answers are checked on the server when the round finishes.
                  </p>
                  <Button type="submit" disabled={pending || !typeInput.trim()}>
                    {pending
                      ? "Grading…"
                      : typeIdx + 1 < activeTypeRound.prompts.length
                        ? "Next word"
                        : "Finish round"}
                  </Button>
                </div>
              </form>
            );
          })()}

          {typeSaved && typeSaved.ok && activeTypeRound && (
            <section className="rounded-xl border bg-card p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-semibold">Round complete</h2>
                  <p className="text-sm text-muted-foreground">
                    Score: {typeSaved.score} / {typeSaved.maxScore}
                  </p>
                </div>
                <Link
                  href={`/history/${typeSaved.attemptId}`}
                  className="text-sm font-medium text-primary underline"
                >
                  View latest result
                </Link>
              </div>
              <ul className="space-y-2 text-sm">
                {typeSaved.items.map((item) => {
                  const prompt = activeTypeRound.prompts.find((p) => p.exerciseItemId === item.exerciseItemId);
                  return (
                    <li key={item.exerciseItemId} className="rounded-lg border bg-background p-3">
                      <p className="font-medium">
                        {prompt?.meaningVi ?? "Word"} — {item.isCorrect ? "Correct" : "Incorrect"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Accepted: {item.acceptedAnswers.join(" / ")}
                      </p>
                    </li>
                  );
                })}
              </ul>
              <div className="flex flex-wrap gap-3">
                <Button type="button" disabled={pending} onClick={() => startServerRound("type_word")}>
                  Play new round
                </Button>
                {typeMissedIds.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending}
                    onClick={() => startServerRound("type_word", typeMissedIds)}
                  >
                    Retry misses ({typeMissedIds.length})
                  </Button>
                )}
              </div>
            </section>
          )}
        </section>
      )}
    </div>
  );
}
