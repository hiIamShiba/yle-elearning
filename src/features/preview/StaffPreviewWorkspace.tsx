"use client";

import { useRef, useState } from "react";
import { useDictationAudio, type ActivePlayer } from "@/features/exercises/dictation/DictationPlayer";
import { Button } from "@/components/ui/button";
import { exerciseTypeLabel } from "@/features/exercises/registry";
import type {
  PreviewStructuredItem,
  PreviewStructuredPart,
  StaffExercisePreviewPayload,
} from "@/features/preview/loader";

export function StaffPreviewWorkspace({ preview }: { preview: StaffExercisePreviewPayload }) {
  const { exercise, dictationItems, parts, items } = preview;
  const [showKey, setShowKey] = useState(false);
  const [activePartIndex, setActivePartIndex] = useState(0);
  const activePlayer = useRef<ActivePlayer | null>(null);
  const player = useDictationAudio(undefined, activePlayer);
  const [selectedClip, setSelectedClip] = useState<string | null>(null);

  const selectedPart: PreviewStructuredPart | null = parts[activePartIndex] ?? parts[0] ?? null;
  const visibleItems: PreviewStructuredItem[] = selectedPart
    ? items.filter((item) => item.partId === selectedPart.id || item.partId === null)
    : items;

  return (
    <div className="space-y-8">
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-primary/30 bg-primary/5 p-5"
      >
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-primary">
            Staff Preview (Read-Only)
          </p>
          <p className="text-sm text-muted-foreground">
            Inspect draft or published exercises safely. Previewing records zero learner attempts,
            scores, or study completions.
          </p>
        </div>
        <Button
          type="button"
          variant={showKey ? "secondary" : "default"}
          onClick={() => setShowKey((prev) => !prev)}
        >
          {showKey ? "Hide grading key" : "Show grading key"}
        </Button>
      </div>

      <header className="space-y-2 rounded-xl border bg-card p-6">
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">
          <span className="rounded-full border px-2.5 py-0.5 text-primary">
            {exercise.isPublished ? "Published" : "Draft"}
          </span>
          <span>{exercise.courseName}</span>
          <span>·</span>
          <span>{exercise.skillName}</span>
          <span>·</span>
          <span>{exerciseTypeLabel(exercise.exerciseType)}</span>
          <span>·</span>
          <span>Revision v{exercise.contentRevision}</span>
        </div>
        <h1 className="text-2xl font-semibold">{exercise.title}</h1>
        {exercise.instructions && (
          <p className="text-sm text-muted-foreground">{exercise.instructions}</p>
        )}
      </header>

      {exercise.exerciseType === "dictation" ? (
        <section className="space-y-4">
          <h2 className="text-xl font-semibold">Dictation items ({dictationItems.length})</h2>
          {player.audio}
          {dictationItems.length === 0 ? (
            <div className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
              No dictation items yet.
            </div>
          ) : (
            dictationItems.map((item) => {
              const { id, position, prompt, audioUrl, mediaAssetId, expiresAt, startMs, endMs } = item;
              const playing = selectedClip === id && (player.pending || player.playingItemId === id);
              return (
              <article key={item.id} className="space-y-3 rounded-xl border bg-card p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">Item {item.position}</h3>
                  <span className="text-xs text-muted-foreground">
                    Media: {item.mediaState}
                    {item.startMs !== null && item.endMs !== null
                      ? ` (${item.startMs}ms – ${item.endMs}ms)`
                      : ""}
                  </span>
                </div>
                {item.prompt && <p className="text-sm text-muted-foreground">{item.prompt}</p>}
                {audioUrl && mediaAssetId && expiresAt && startMs !== null && endMs !== null ? (
                  <Button
                    type="button"
                    variant="outline"
                    aria-label={`${playing ? "Stop" : "Play"} clip ${position}`}
                    onClick={() => {
                      if (playing) return player.stop();
                      setSelectedClip(id);
                      void player.play({ id, position, prompt, mediaAssetId, audioUrl, expiresAt, startMs, endMs });
                    }}
                  >
                    {playing ? "Stop" : "Play clip"}
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Audio preview unavailable (not attached or not yet uploaded).
                  </p>
                )}
                {selectedClip === item.id && player.error && <p role="alert">{player.error}</p>}
                {showKey && (
                  <div className="rounded-lg border bg-muted/40 p-4 text-sm">
                    <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                      Grading key transcript
                    </p>
                    <p className="mt-1 font-medium">{item.transcript ?? "No transcript saved."}</p>
                  </div>
                )}
              </article>
              );
            })
          )}
        </section>
      ) : (
        <div className="space-y-6">
          {parts.length > 1 && (
            <nav aria-label="Exercise parts" className="flex flex-wrap gap-2">
              {parts.map((part, index) => (
                <button
                  key={part.id}
                  type="button"
                  onClick={() => setActivePartIndex(index)}
                  className={`rounded-lg border px-3.5 py-2 text-sm font-medium ${
                    selectedPart?.id === part.id
                      ? "border-primary bg-primary text-primary-foreground"
                      : "bg-card hover:bg-muted/60"
                  }`}
                >
                  Part {part.position}: {part.title}
                </button>
              ))}
            </nav>
          )}

          {selectedPart && (
            <section className="space-y-4 rounded-xl border bg-card p-6">
              <div>
                <p className="text-xs font-medium text-primary">Part {selectedPart.position}</p>
                <h2 className="text-xl font-semibold">{selectedPart.title}</h2>
                {selectedPart.instructions && (
                  <p className="mt-2 text-sm text-muted-foreground">{selectedPart.instructions}</p>
                )}
              </div>

              {selectedPart.audio && (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">Part audio</p>
                  <audio controls preload="none" src={selectedPart.audio.url} className="w-full" />
                </div>
              )}

              {selectedPart.stimulusImage && (
                <figure className="space-y-1">
                  {/* eslint-disable-next-line @next/next/no-img-element -- short-lived presigned R2 URLs bypass Next image optimization */}
                  <img
                    src={selectedPart.stimulusImage.url}
                    alt={selectedPart.stimulusImage.altText ?? selectedPart.title}
                    className="max-h-96 rounded-lg border object-contain"
                  />
                </figure>
              )}

              {selectedPart.stimulus.kind === "passage" && (
                <div className="space-y-3 rounded-lg border bg-muted/20 p-4 text-sm leading-relaxed">
                  {selectedPart.stimulus.title && (
                    <h3 className="font-semibold">{selectedPart.stimulus.title}</h3>
                  )}
                  {selectedPart.stimulus.paragraphs.map((paragraph, idx) => (
                    <p key={idx}>{paragraph}</p>
                  ))}
                </div>
              )}

              {selectedPart.stimulus.kind === "notices" && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {selectedPart.stimulus.cards.map((card) => (
                    <div key={card.id} className="rounded-lg border bg-muted/20 p-4 text-sm">
                      {card.label && <p className="text-xs font-semibold text-primary">{card.label}</p>}
                      {card.heading && <p className="font-semibold">{card.heading}</p>}
                      <p className="mt-1 whitespace-pre-wrap">{card.body}</p>
                      {card.footer && <p className="mt-2 text-xs text-muted-foreground">{card.footer}</p>}
                    </div>
                  ))}
                </div>
              )}

              {selectedPart.stimulus.kind === "option_bank" && (
                <div className="space-y-2 rounded-lg border bg-muted/20 p-4 text-sm">
                  {selectedPart.stimulus.heading && (
                    <h3 className="font-semibold">{selectedPart.stimulus.heading}</h3>
                  )}
                  <ul className="space-y-1.5">
                    {selectedPart.stimulus.options.map((option) => (
                      <li key={option.id}>
                        <span className="font-semibold">{option.label}:</span> {option.text}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {selectedPart.stimulus.kind === "theory" && selectedPart.stimulus.summary && (
                <div className="rounded-lg border bg-muted/20 p-4 text-sm">
                  {selectedPart.stimulus.summary}
                </div>
              )}
            </section>
          )}

          <section className="space-y-4">
            <h2 className="text-xl font-semibold">Items ({visibleItems.length})</h2>
            {visibleItems.map((item) => {
              const content = item.content;
              return (
                <article key={item.id} className="space-y-3 rounded-xl border bg-card p-6 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-primary">
                      Item {item.position} · {item.itemKind}
                    </span>
                    {item.stableKey && (
                      <span className="font-mono text-xs text-muted-foreground">{item.stableKey}</span>
                    )}
                  </div>

                  {content?.kind === "study_card" && (
                    <div className="space-y-1">
                      <p className="text-base font-semibold">
                        {content.headword}{" "}
                        {content.ipa && (
                          <span className="font-normal text-muted-foreground">{content.ipa}</span>
                        )}
                      </p>
                      {content.partOfSpeech && (
                        <p className="text-xs text-muted-foreground">{content.partOfSpeech}</p>
                      )}
                      <p>{content.meaningVi}</p>
                      {content.example && <p className="italic text-muted-foreground">{content.example}</p>}
                    </div>
                  )}

                  {content?.kind === "theory_block" && (
                    <div className="space-y-2">
                      <h3 className="font-semibold">{content.heading}</h3>
                      <p className="whitespace-pre-wrap">{content.body}</p>
                      {content.examples && content.examples.length > 0 && (
                        <ul className="list-disc pl-5 text-muted-foreground">
                          {content.examples.map((ex, idx) => (
                            <li key={idx}>{ex}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {(content?.kind === "single_choice" || content?.kind === "matching") && (
                    <div className="space-y-2">
                      <p className="font-medium">{content.stem}</p>
                      {content.options && content.options.length > 0 && (
                        <ul className="grid gap-2 sm:grid-cols-2">
                          {content.options.map((opt) => (
                            <li key={opt.id} className="rounded-lg border p-2.5">
                              <span className="font-semibold">{opt.label}</span>
                              {opt.text ? `: ${opt.text}` : ""}
                              {item.optionImages[opt.id] && (
                                // eslint-disable-next-line @next/next/no-img-element -- short-lived presigned R2 URLs bypass Next image optimization
                                <img
                                  src={item.optionImages[opt.id].url}
                                  alt={item.optionImages[opt.id].altText ?? opt.label}
                                  className="mt-2 max-h-32 rounded object-contain"
                                />
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {(content?.kind === "short_text" || content?.kind === "self_check") && (
                    <div className="space-y-1">
                      <p className="font-medium">{content.stem}</p>
                      {content.sourceSentence && (
                        <p className="text-muted-foreground">{content.sourceSentence}</p>
                      )}
                    </div>
                  )}

                  {showKey && item.answerKey && (
                    <div className="rounded-lg border bg-muted/40 p-4 space-y-1">
                      <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                        Grading key ({item.answerKey.mode})
                      </p>
                      <p className="font-medium">{item.answerKey.summary}</p>
                      {item.answerKey.explanation && (
                        <p className="text-xs text-muted-foreground">
                          Explanation: {item.answerKey.explanation}
                        </p>
                      )}
                      {item.answerKey.rubric && (
                        <p className="text-xs text-muted-foreground">
                          Rubric: {item.answerKey.rubric}
                        </p>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </section>
        </div>
      )}
    </div>
  );
}
