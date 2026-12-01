"use client";

import { PendingLink as Link } from "@/components/pending-link";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { StructuredExercisePayload } from "@/features/exercises/contracts/types";
import {
  recordStudyCompletion,
  submitStructuredExercise,
  type SubmitStructuredResult,
} from "@/features/exercises/structured/actions";

export function StructuredExerciseRunner({
  payload,
  assignmentId = null,
}: {
  payload: StructuredExercisePayload;
  assignmentId?: string | null;
}) {
  const [responses, setResponses] = useState<Record<string, { optionId?: string; text?: string }>>({});
  const [revealedCards, setRevealedCards] = useState<Record<string, boolean>>({});
  const [studyStatus, setStudyStatus] = useState<string | null>(null);
  const [result, setResult] = useState<SubmitStructuredResult | null>(null);
  const [pending, startTransition] = useTransition();

  const studyItems = payload.items.filter(
    (item) => item.itemKind === "study_card" || item.itemKind === "theory_block",
  );
  const gradableItems = payload.items.filter(
    (item) => item.itemKind === "question" || item.itemKind === "self_check",
  );

  function setOption(itemId: string, optionId: string) {
    setResponses((prev) => ({ ...prev, [itemId]: { optionId } }));
  }

  function setText(itemId: string, text: string) {
    setResponses((prev) => ({ ...prev, [itemId]: { text } }));
  }

  function handleMarkStudyComplete() {
    const mode = payload.exerciseType === "vocab_deck" ? "flashcards" : "learn_theory";
    startTransition(async () => {
      const res = await recordStudyCompletion({
        exerciseId: payload.exerciseId,
        mode,
        progress: { totalStudyItems: studyItems.length },
      });
      setStudyStatus(res.ok ? "Study progress saved." : res.error);
    });
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    startTransition(async () => {
      const submission = await submitStructuredExercise({
        exerciseId: payload.exerciseId,
        assignmentId: assignmentId ?? undefined,
        responses: gradableItems.map((item) => ({
          exerciseItemId: item.id,
          ...(responses[item.id] ?? {}),
        })),
      });
      setResult(submission);
    });
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <header className="space-y-3">
        <Link href="/learn" className="text-sm text-primary hover:underline">
          ← Back to courses
        </Link>
        <h1 className="text-3xl font-semibold tracking-tight">{payload.title}</h1>
        {payload.instructions && <p className="text-sm text-muted-foreground">{payload.instructions}</p>}
      </header>

      <form onSubmit={handleSubmit} className="space-y-8">
        {payload.parts.map((part) => {
          const partItems = payload.items.filter((item) => item.partId === part.id);
          return (
            <section key={part.id} className="space-y-5 rounded-xl border bg-card p-6">
              <div className="space-y-1">
                <h2 className="text-xl font-semibold">{part.title}</h2>
                {part.instructions && <p className="text-sm text-muted-foreground">{part.instructions}</p>}
              </div>

              {part.audio && (
                <audio controls preload="none" className="w-full" src={part.audio.url} aria-label={`${part.title} audio`} />
              )}

              {part.stimulusImage && (
                // eslint-disable-next-line @next/next/no-img-element -- short-lived presigned R2 URLs bypass Next image optimization
                <img
                  src={part.stimulusImage.url}
                  alt={part.stimulusImage.altText ?? part.title}
                  className="max-h-80 rounded-lg border object-contain"
                />
              )}

              {part.stimulus.kind === "passage" && (
                <article className="space-y-3 rounded-lg bg-muted/40 p-5 text-sm leading-6">
                  {part.stimulus.title && <h3 className="font-semibold">{part.stimulus.title}</h3>}
                  {part.stimulus.paragraphs.map((paragraph, index) => (
                    <p key={index}>{paragraph}</p>
                  ))}
                </article>
              )}

              {part.stimulus.kind === "notices" && (
                <div className="grid gap-4 sm:grid-cols-2">
                  {part.stimulus.cards.map((card) => (
                    <article key={card.id} className="rounded-lg border bg-background p-4 text-sm space-y-2">
                      {card.label && <p className="text-xs font-semibold uppercase tracking-wide text-primary">{card.label}</p>}
                      {card.heading && <h3 className="font-semibold">{card.heading}</h3>}
                      <p className="whitespace-pre-wrap leading-6">{card.body}</p>
                      {card.footer && <p className="text-xs text-muted-foreground">{card.footer}</p>}
                    </article>
                  ))}
                </div>
              )}

              {part.stimulus.kind === "option_bank" && (
                <div className="space-y-2 rounded-lg border bg-muted/30 p-4 text-sm">
                  {part.stimulus.heading && <h3 className="font-semibold">{part.stimulus.heading}</h3>}
                  <ul className="space-y-2">
                    {part.stimulus.options.map((option) => (
                      <li key={option.id}>
                        <span className="font-semibold">{option.label}.</span> {option.text}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="space-y-4">
                {partItems.map((item) => {
                  const gradedItem = result?.ok
                    ? result.items.find((entry) => entry.exerciseItemId === item.id)
                    : undefined;

                  if (item.content.kind === "study_card") {
                    const revealed = Boolean(revealedCards[item.id]);
                    return (
                      <article key={item.id} className="rounded-lg border bg-background p-4 space-y-2">
                        <div className="flex items-center justify-between gap-4">
                          <div>
                            <p className="text-lg font-semibold">{item.content.headword}</p>
                            {item.content.variants?.length ? (
                              <p className="text-xs text-muted-foreground">Variants: {item.content.variants.join(", ")}</p>
                            ) : null}
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setRevealedCards((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                            }
                          >
                            {revealed ? "Hide" : "Reveal"}
                          </Button>
                        </div>
                        {revealed && (
                          <div className="space-y-1 border-t pt-2 text-sm">
                            {item.content.ipa && <p className="font-mono text-xs">{item.content.ipa}</p>}
                            <p className="font-medium">{item.content.meaningVi}</p>
                            {item.content.example && <p className="text-muted-foreground">{item.content.example}</p>}
                          </div>
                        )}
                      </article>
                    );
                  }

                  if (item.content.kind === "theory_block") {
                    return (
                      <article key={item.id} className="rounded-lg border bg-background p-5 space-y-3 text-sm">
                        <h3 className="text-base font-semibold">{item.content.heading}</h3>
                        <p className="whitespace-pre-wrap leading-6">{item.content.body}</p>
                        {item.content.examples?.length ? (
                          <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
                            {item.content.examples.map((ex, idx) => (
                              <li key={idx}>{ex}</li>
                            ))}
                          </ul>
                        ) : null}
                        {item.content.table && (
                          <div className="overflow-x-auto">
                            <table className="w-full border-collapse text-left text-xs">
                              <thead>
                                <tr className="border-b">
                                  {item.content.table.headers.map((header) => (
                                    <th key={header} className="py-2 pr-4 font-semibold">
                                      {header}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {item.content.table.rows.map((row, rIdx) => (
                                  <tr key={rIdx} className="border-b last:border-0">
                                    {row.map((cell, cIdx) => (
                                      <td key={cIdx} className="py-2 pr-4">
                                        {cell}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                        {item.content.callout && (
                          <p className="rounded-md bg-primary/10 p-3 text-xs font-medium">{item.content.callout}</p>
                        )}
                      </article>
                    );
                  }

                  if (item.content.kind === "single_choice" || item.content.kind === "matching") {
                    const bankOptions =
                      part.stimulus.kind === "option_bank" ? part.stimulus.options : [];
                    const options = item.content.options ?? bankOptions;
                    const selected = responses[item.id]?.optionId ?? "";
                    return (
                      <fieldset key={item.id} className="rounded-lg border bg-background p-4 space-y-3">
                        <legend className="px-1 text-sm font-medium">
                          {item.position}. {item.content.stem}
                        </legend>
                        <div className="space-y-2">
                          {options.map((option) => {
                            const optionImage = item.optionImages[option.id];
                            return (
                              <label
                                key={option.id}
                                className="flex items-start gap-3 rounded-md border p-3 text-sm cursor-pointer hover:bg-muted/40"
                              >
                                <input
                                  type="radio"
                                  name={`item-${item.id}`}
                                  value={option.id}
                                  checked={selected === option.id}
                                  onChange={() => setOption(item.id, option.id)}
                                />
                                <div className="space-y-2">
                                  <span>
                                    <strong className="mr-1.5">{option.label}.</strong>{" "}
                                    {option.text ?? optionImage?.altText ?? option.label}
                                  </span>
                                  {optionImage && (
                                    // eslint-disable-next-line @next/next/no-img-element -- short-lived presigned R2 URLs bypass Next image optimization
                                    <img
                                      src={optionImage.url}
                                      alt={optionImage.altText ?? `Option ${option.label}`}
                                      className="max-h-36 rounded border object-contain"
                                    />
                                  )}
                                </div>
                              </label>
                            );
                          })}
                        </div>
                        {gradedItem && gradedItem.feedback.mode === "exact_option" && (
                          <p className="text-xs font-medium text-muted-foreground">
                            {gradedItem.isCorrect ? "Correct" : `Incorrect (Expected ${gradedItem.feedback.correctOptionId})`}
                            {gradedItem.feedback.explanation ? ` — ${gradedItem.feedback.explanation}` : ""}
                          </p>
                        )}
                      </fieldset>
                    );
                  }

                  // short_text or self_check
                  const isSelfCheck = item.content.kind === "self_check";
                  return (
                    <div key={item.id} className="rounded-lg border bg-background p-4 space-y-3">
                      <label className="block space-y-2 text-sm">
                        <span className="font-medium">
                          {item.position}. {item.content.stem}
                        </span>
                        {item.content.sourceSentence && (
                          <p className="italic text-muted-foreground">{item.content.sourceSentence}</p>
                        )}
                        <input
                          type="text"
                          value={responses[item.id]?.text ?? ""}
                          onChange={(event) => setText(item.id, event.target.value)}
                          placeholder={
                            item.content.kind === "short_text"
                              ? (item.content.placeholder ?? "Type your answer...")
                              : "Write your answer..."
                          }
                          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm"
                        />
                      </label>
                      {isSelfCheck && item.content.kind === "self_check" && item.content.guidance && (
                        <p className="text-xs text-muted-foreground">{item.content.guidance}</p>
                      )}
                      {gradedItem && gradedItem.feedback.mode === "normalized_text" && (
                        <p className="text-xs font-medium text-muted-foreground">
                          {gradedItem.isCorrect
                            ? "Correct"
                            : `Incorrect (Accepted: ${gradedItem.feedback.acceptedAnswers.join(" / ")})`}
                          {gradedItem.feedback.explanation ? ` — ${gradedItem.feedback.explanation}` : ""}
                        </p>
                      )}
                      {gradedItem && gradedItem.feedback.mode === "self_check" && (
                        <div className="rounded-md bg-muted/40 p-3 text-xs space-y-1">
                          {gradedItem.feedback.modelAnswers.length ? (
                            <>
                              <p className="font-semibold">Model answers (self-check, excluded from accuracy):</p>
                              <ul className="list-disc pl-4">
                                {gradedItem.feedback.modelAnswers.map((ans, idx) => (
                                  <li key={idx}>{ans}</li>
                                ))}
                              </ul>
                              {gradedItem.feedback.rubric && <p>{gradedItem.feedback.rubric}</p>}
                            </>
                          ) : (
                            <p className="text-muted-foreground">Submit an answer to reveal the model answer.</p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}

        <div className="flex flex-wrap items-center gap-4">
          {studyItems.length > 0 && (
            <Button type="button" variant="outline" disabled={pending} onClick={handleMarkStudyComplete}>
              Mark study complete
            </Button>
          )}
          {gradableItems.length > 0 && (
            <Button type="submit" disabled={pending}>
              {pending ? "Submitting…" : "Submit answers"}
            </Button>
          )}
        </div>
      </form>

      {studyStatus && (
        <p role="status" className="rounded-lg bg-primary/10 p-3 text-sm">
          {studyStatus}
        </p>
      )}

      {result && !result.ok && (
        <p role="alert" className="rounded-lg bg-destructive/10 p-4 text-sm text-destructive">
          {result.error}
        </p>
      )}

      {result && result.ok && (
        <section role="status" className="rounded-xl border bg-card p-6 space-y-2">
          <h2 className="text-lg font-semibold">Submission saved</h2>
          <p className="text-sm text-muted-foreground">
            Score: {result.score} / {result.maxScore}
          </p>
          <Link href={`/history/${result.attemptId}`} className="inline-block text-sm font-medium text-primary underline">
            View latest result
          </Link>
        </section>
      )}
    </div>
  );
}
