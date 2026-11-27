"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { StructuredExercisePayload } from "@/features/exercises/contracts/types";
import { recordStudyCompletion } from "@/features/exercises/structured/actions";
import { submitVocabGameResult, type SubmitVocabResult } from "@/features/exercises/vocab/actions";
import {
  buildChooseMeaningRound,
  buildTypeWordRound,
  checkTypedVocabAnswer,
  extractVocabCards,
  normalizeMeaning,
  paginateFlashcards,
  type ChooseMeaningRound,
  type TypeWordQuestion,
  type VocabCard,
} from "@/features/exercises/vocab/games";

export type VocabMode = "flashcards" | "choose-meaning" | "type-word";

const BATCH_SIZE = 10;
const ROUND_SIZE = 10;

export function VocabDeckWorkspace({
  payload,
  initialMode = "flashcards",
}: {
  payload: StructuredExercisePayload;
  initialMode?: VocabMode;
}) {
  const allCards = useMemo(() => extractVocabCards(payload.items), [payload.items]);
  const batches = useMemo(() => paginateFlashcards(allCards, BATCH_SIZE), [allCards]);

  const [mode, setMode] = useState<VocabMode>(initialMode);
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

  // Choose-meaning state
  const [chooseRound, setChooseRound] = useState<ChooseMeaningRound>(() =>
    buildChooseMeaningRound(allCards, { roundSize: ROUND_SIZE }),
  );
  const [chooseIdx, setChooseIdx] = useState(0);
  const [chooseSelectedCardId, setChooseSelectedCardId] = useState<string | null>(null);
  const [chooseAnswers, setChooseAnswers] = useState<
    Array<{ exerciseItemId: string; selectedCardId: string; isCorrect: boolean }>
  >([]);
  const [chooseDone, setChooseDone] = useState(false);
  const [chooseSaved, setChooseSaved] = useState<SubmitVocabResult | null>(null);

  // Type-word state
  const [typeQuestions, setTypeQuestions] = useState<TypeWordQuestion[]>(() =>
    buildTypeWordRound(allCards, { roundSize: ROUND_SIZE }),
  );
  const [typeIdx, setTypeIdx] = useState(0);
  const [typeInput, setTypeInput] = useState("");
  const [typeChecked, setTypeChecked] = useState<boolean | null>(null);
  const [typeAnswers, setTypeAnswers] = useState<
    Array<{ exerciseItemId: string; text: string; isCorrect: boolean }>
  >([]);
  const [typeDone, setTypeDone] = useState(false);
  const [typeSaved, setTypeSaved] = useState<SubmitVocabResult | null>(null);
  const typeInputRef = useRef<HTMLInputElement>(null);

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
          exerciseId: payload.exerciseId,
          mode: "flashcards",
          progress: {
            batchIndex,
            totalBatches: batches.length,
            knownCount: nextKnown.length,
            reviewCount: nextReview.length,
          },
        });
        setStudyNotice(res.ok ? "Batch recorded in study progress (does not alter scored accuracy)." : res.error);
      });
    },
    [
      activeFlashCards.length,
      batchIndex,
      batches.length,
      cardIndex,
      currentFlashCard,
      flashDone,
      knownIds,
      payload.exerciseId,
      revealed,
      reviewIds,
    ],
  );

  const startChooseRound = useCallback(
    (cardIds?: string[]) => {
      setChooseRound(buildChooseMeaningRound(allCards, { cardIds, roundSize: ROUND_SIZE }));
      setChooseIdx(0);
      setChooseSelectedCardId(null);
      setChooseAnswers([]);
      setChooseDone(false);
      setChooseSaved(null);
    },
    [allCards],
  );

  const handleSelectMeaning = useCallback(
    (selectedCardId: string) => {
      if (!chooseRound.eligible || chooseDone || chooseSelectedCardId !== null) return;
      const question = chooseRound.questions[chooseIdx];
      const chosenOption = question.options.find((opt) => opt.cardId === selectedCardId);
      if (!chosenOption) return;
      const isCorrect =
        normalizeMeaning(chosenOption.meaningVi) === normalizeMeaning(question.correctMeaningVi);
      setChooseSelectedCardId(selectedCardId);
      setChooseAnswers((prev) => [
        ...prev,
        { exerciseItemId: question.itemId, selectedCardId, isCorrect },
      ]);
    },
    [chooseDone, chooseIdx, chooseRound, chooseSelectedCardId],
  );

  const advanceChoose = useCallback(() => {
    if (!chooseRound.eligible || chooseSelectedCardId === null) return;
    if (chooseIdx + 1 < chooseRound.questions.length) {
      setChooseIdx((prev) => prev + 1);
      setChooseSelectedCardId(null);
      return;
    }
    setChooseDone(true);
    const snapshot = chooseAnswers;
    startTransition(async () => {
      const saved = await submitVocabGameResult({
        exerciseId: payload.exerciseId,
        gameMode: "choose_meaning",
        responses: snapshot.map((entry) => ({
          exerciseItemId: entry.exerciseItemId,
          selectedCardId: entry.selectedCardId,
        })),
      });
      setChooseSaved(saved);
    });
  }, [chooseAnswers, chooseIdx, chooseRound, chooseSelectedCardId, payload.exerciseId]);

  const startTypeRound = useCallback(
    (cardIds?: string[]) => {
      setTypeQuestions(buildTypeWordRound(allCards, { cardIds, roundSize: ROUND_SIZE }));
      setTypeIdx(0);
      setTypeInput("");
      setTypeChecked(null);
      setTypeAnswers([]);
      setTypeDone(false);
      setTypeSaved(null);
    },
    [allCards],
  );

  const handleCheckTyped = useCallback(
    (event?: React.FormEvent) => {
      event?.preventDefault();
      const question = typeQuestions[typeIdx];
      if (!question || typeDone) return;
      if (typeChecked !== null) {
        if (typeIdx + 1 < typeQuestions.length) {
          setTypeIdx((prev) => prev + 1);
          setTypeInput("");
          setTypeChecked(null);
        } else {
          setTypeDone(true);
          const snapshot = typeAnswers;
          startTransition(async () => {
            const saved = await submitVocabGameResult({
              exerciseId: payload.exerciseId,
              gameMode: "type_word",
              responses: snapshot.map((entry) => ({
                exerciseItemId: entry.exerciseItemId,
                text: entry.text,
              })),
            });
            setTypeSaved(saved);
          });
        }
        return;
      }

      const isCorrect = checkTypedVocabAnswer(typeInput, question.acceptedAnswers);
      setTypeChecked(isCorrect);
      setTypeAnswers((prev) => [
        ...prev,
        { exerciseItemId: question.itemId, text: typeInput, isCorrect },
      ]);
    },
    [payload.exerciseId, typeAnswers, typeChecked, typeDone, typeIdx, typeInput, typeQuestions],
  );

  useEffect(() => {
    if (mode === "type-word" && !typeDone && typeChecked === null) {
      typeInputRef.current?.focus();
    }
  }, [mode, typeChecked, typeDone, typeIdx]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"].includes(target.tagName)
      ) {
        return;
      }

      if (mode === "flashcards" && !flashDone && currentFlashCard) {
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
      } else if (mode === "choose-meaning" && chooseRound.eligible && !chooseDone) {
        const question = chooseRound.questions[chooseIdx];
        if (!question) return;
        const digit = Number(event.key);
        if (chooseSelectedCardId === null && digit >= 1 && digit <= question.options.length) {
          event.preventDefault();
          handleSelectMeaning(question.options[digit - 1].cardId);
        } else if (chooseSelectedCardId !== null && event.key === "Enter") {
          event.preventDefault();
          advanceChoose();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    advanceChoose,
    chooseDone,
    chooseIdx,
    chooseRound,
    chooseSelectedCardId,
    currentFlashCard,
    flashDone,
    handleFlashVerdict,
    handleSelectMeaning,
    mode,
    revealed,
  ]);

  const switchMode = (nextMode: VocabMode) => {
    setMode(nextMode);
    if (nextMode === "choose-meaning") startChooseRound();
    if (nextMode === "type-word") startTypeRound();
  };

  const missedFlashCards = activeFlashCards.filter((card) => reviewIds.includes(card.id));
  const chooseMissedIds = chooseAnswers.filter((entry) => !entry.isCorrect).map((entry) => entry.exerciseItemId);
  const typeMissedIds = typeAnswers.filter((entry) => !entry.isCorrect).map((entry) => entry.exerciseItemId);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header className="space-y-3">
        <Link href="/learn" className="text-sm text-primary hover:underline">
          ← Back to courses
        </Link>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h1 className="text-3xl font-semibold tracking-tight">{payload.title}</h1>
          <span className="text-xs text-muted-foreground">{allCards.length} word(s)</span>
        </div>
        {payload.instructions && <p className="text-sm text-muted-foreground">{payload.instructions}</p>}
      </header>

      <nav aria-label="Vocabulary practice mode" className="flex flex-wrap gap-2 border-b pb-4">
        {(
          [
            ["flashcards", "Flashcards"],
            ["choose-meaning", "Choose the meaning"],
            ["type-word", "Type the word"],
          ] as const
        ).map(([key, label]) => (
          <Button
            key={key}
            type="button"
            variant={mode === key ? "default" : "outline"}
            onClick={() => switchMode(key)}
          >
            {label}
          </Button>
        ))}
      </nav>

      {mode === "flashcards" && (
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
                  <Button type="button" variant="outline" onClick={() => startBatch(batchIndex, missedFlashCards)}>
                    Replay missed words ({missedFlashCards.length})
                  </Button>
                )}
                <Button type="button" variant="outline" onClick={() => switchMode("choose-meaning")}>
                  Choose the meaning
                </Button>
                <Button type="button" variant="outline" onClick={() => switchMode("type-word")}>
                  Type the word
                </Button>
              </div>
            </section>
          )}
        </section>
      )}

      {mode === "choose-meaning" && (
        <section className="space-y-5" aria-label="Choose the meaning">
          {!chooseRound.eligible ? (
            <div className="rounded-xl border bg-card p-6 space-y-4">
              <p className="text-sm text-muted-foreground">{chooseRound.reason}</p>
              <div className="flex flex-wrap gap-3">
                <Button type="button" variant="outline" onClick={() => switchMode("flashcards")}>
                  Open Flashcards
                </Button>
                <Button type="button" onClick={() => switchMode("type-word")}>
                  Open Type the word
                </Button>
              </div>
            </div>
          ) : !chooseDone ? (
            (() => {
              const question = chooseRound.questions[chooseIdx];
              const answeredEntry =
                chooseSelectedCardId !== null
                  ? chooseAnswers[chooseAnswers.length - 1]
                  : undefined;
              return (
                <article className="rounded-xl border bg-card p-6 space-y-5">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Choose the meaning</span>
                    <span>
                      Question {chooseIdx + 1} of {chooseRound.questions.length}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <h2 className="text-2xl font-semibold">{question.headword}</h2>
                    {question.ipa && <p className="font-mono text-xs text-muted-foreground">{question.ipa}</p>}
                  </div>
                  <div className="grid gap-3">
                    {question.options.map((option, idx) => {
                      const chosen = chooseSelectedCardId === option.cardId;
                      const isTarget =
                        normalizeMeaning(option.meaningVi) === normalizeMeaning(question.correctMeaningVi);
                      let style = "border bg-background hover:bg-muted/50";
                      if (chooseSelectedCardId !== null) {
                        if (isTarget) style = "border-primary bg-primary/10";
                        else if (chosen) style = "border-destructive bg-destructive/10";
                      }
                      return (
                        <button
                          key={option.cardId}
                          type="button"
                          disabled={chooseSelectedCardId !== null}
                          onClick={() => handleSelectMeaning(option.cardId)}
                          className={`flex items-center gap-3 rounded-lg p-3.5 text-left text-sm transition-colors ${style}`}
                        >
                          <span className="font-mono text-xs text-muted-foreground">{idx + 1}.</span>
                          <span>{option.meaningVi}</span>
                        </button>
                      );
                    })}
                  </div>
                  {answeredEntry && (
                    <div className="space-y-3 border-t pt-4">
                      <p role="status" className="text-sm font-medium">
                        {answeredEntry.isCorrect
                          ? "Correct!"
                          : `Incorrect — meaning: ${question.correctMeaningVi}`}
                      </p>
                      <Button type="button" onClick={advanceChoose}>
                        {chooseIdx + 1 < chooseRound.questions.length ? "Next word" : "Finish round"}
                      </Button>
                    </div>
                  )}
                </article>
              );
            })()
          ) : (
            <section className="rounded-xl border bg-card p-6 space-y-4">
              <h2 className="text-xl font-semibold">Round complete</h2>
              <p className="text-sm text-muted-foreground">
                Score: {chooseAnswers.filter((entry) => entry.isCorrect).length} / {chooseAnswers.length}
              </p>
              {pending && <p className="text-xs text-muted-foreground">Saving result…</p>}
              {chooseSaved && !chooseSaved.ok && (
                <p role="alert" className="text-sm text-destructive">
                  {chooseSaved.error}
                </p>
              )}
              {chooseSaved && chooseSaved.ok && (
                <Link href={`/history/${chooseSaved.attemptId}`} className="inline-block text-sm text-primary underline">
                  View saved result
                </Link>
              )}
              <div className="flex flex-wrap gap-3">
                <Button type="button" onClick={() => startChooseRound()}>
                  Play new round
                </Button>
                {chooseMissedIds.length > 0 && (
                  <Button type="button" variant="outline" onClick={() => startChooseRound(chooseMissedIds)}>
                    Retry misses ({chooseMissedIds.length})
                  </Button>
                )}
              </div>
            </section>
          )}
        </section>
      )}

      {mode === "type-word" && (
        <section className="space-y-5" aria-label="Type the word">
          {!typeDone && typeQuestions[typeIdx] ? (
            (() => {
              const question = typeQuestions[typeIdx];
              const lastEntry = typeChecked !== null ? typeAnswers[typeAnswers.length - 1] : undefined;
              return (
                <form onSubmit={handleCheckTyped} className="rounded-xl border bg-card p-6 space-y-5">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Type the English word</span>
                    <span>
                      Word {typeIdx + 1} of {typeQuestions.length}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <p className="text-xl font-semibold">{question.meaningVi}</p>
                    {question.partOfSpeech && (
                      <p className="text-xs uppercase tracking-wide text-muted-foreground">
                        {question.partOfSpeech}
                        {question.irregularForms ? " (type base form V1)" : ""}
                      </p>
                    )}
                  </div>
                  <label className="block space-y-2 text-sm">
                    <span className="font-medium">English word</span>
                    <input
                      ref={typeInputRef}
                      type="text"
                      value={typeInput}
                      disabled={typeChecked !== null}
                      onChange={(event) => setTypeInput(event.target.value)}
                      placeholder="Type the matching English word..."
                      className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm"
                    />
                  </label>
                  {lastEntry && (
                    <p role="status" className="text-sm font-medium">
                      {lastEntry.isCorrect
                        ? `Correct! (${question.acceptedAnswers.join(" / ")})`
                        : `Incorrect — accepted: ${question.acceptedAnswers.join(" / ")}`}
                    </p>
                  )}
                  <Button type="submit">
                    {typeChecked === null
                      ? "Check answer"
                      : typeIdx + 1 < typeQuestions.length
                        ? "Next word"
                        : "Finish round"}
                  </Button>
                </form>
              );
            })()
          ) : (
            <section className="rounded-xl border bg-card p-6 space-y-4">
              <h2 className="text-xl font-semibold">Round complete</h2>
              <p className="text-sm text-muted-foreground">
                Score: {typeAnswers.filter((entry) => entry.isCorrect).length} / {typeAnswers.length}
              </p>
              {pending && <p className="text-xs text-muted-foreground">Saving result…</p>}
              {typeSaved && !typeSaved.ok && (
                <p role="alert" className="text-sm text-destructive">
                  {typeSaved.error}
                </p>
              )}
              {typeSaved && typeSaved.ok && (
                <Link href={`/history/${typeSaved.attemptId}`} className="inline-block text-sm text-primary underline">
                  View saved result
                </Link>
              )}
              <div className="flex flex-wrap gap-3">
                <Button type="button" onClick={() => startTypeRound()}>
                  Play new round
                </Button>
                {typeMissedIds.length > 0 && (
                  <Button type="button" variant="outline" onClick={() => startTypeRound(typeMissedIds)}>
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
