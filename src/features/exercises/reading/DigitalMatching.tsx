"use client";

import { useRef, useState } from "react";
import { matchingLabels, matchingPlacement } from "@/features/exercises/reading/digital-paper";
import type { DigitalPartProps } from "@/features/exercises/reading/digital-part-props";
import { getOtherOptionOwner } from "@/features/exercises/reading/presentation";
import type { ReadingPart2Model, ReadingPart4Model } from "@/features/exercises/reading/types";
import { useReadingFocusTarget } from "@/features/exercises/reading/useReadingQuestionCursor";

type MatchingPart = ReadingPart2Model | ReadingPart4Model;
type Target = Pick<MatchingPart["items"][number], "itemId" | "questionNumber">;

export function DigitalMatching({
  part,
  questionNumber,
  bookmark,
  focusSeq,
  responses,
  onUpdateAnswer,
  onSelectQuestion,
}: DigitalPartProps<MatchingPart>) {
  const targets = useRef<Record<number, HTMLButtonElement | null>>({});
  const dragging = useRef<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  useReadingFocusTarget({ questionNumber, seq: focusSeq }, targets);

  const current = part.items.find((item) => item.questionNumber === questionNumber);
  const { targetName, optionName } = matchingLabels[part.role];

  function place(target: Target, optionId: string) {
    const result = matchingPlacement(part, responses, target.itemId, optionId);
    if (!result) return;
    setAnnouncement(result.message);
    if (!result.answer) return;
    onSelectQuestion(target.questionNumber);
    onUpdateAnswer(target.itemId, result.answer);
  }

  function renderTarget(target: Target) {
    const { itemId, questionNumber: number } = target;
    const selected = part.bank.find((option) => option.id === responses[itemId]?.optionId?.trim());
    const active = number === questionNumber;
    const duplicate = selected && getOtherOptionOwner(selected.id, itemId, part.items, responses);
    return (
      <span key={itemId} className="inline-flex max-w-full items-center gap-1 align-middle">
        <button
          type="button"
          ref={(button) => { targets.current[number] = button; }}
          aria-label={`${targetName} ${number}`}
          aria-describedby={`matching-answer-${number}`}
          aria-pressed={active}
          onClick={() => onSelectQuestion(number)}
          onDragOver={(event) => {
            if (dragging.current) event.preventDefault();
          }}
          onDrop={(event) => {
            event.preventDefault();
            const optionId = dragging.current;
            dragging.current = null;
            if (optionId) place(target, optionId);
          }}
          className={`min-h-10 w-[300px] min-w-0 max-w-full rounded-sm border-2 border-dashed bg-card px-2 py-1 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-primary ${
            active ? "border-(--paper-highlight)" : "border-muted-foreground/60"
          }`}
        >
          {number}
          <span id={`matching-answer-${number}`} className={selected ? undefined : "sr-only"}>
            {selected ? ` · ${selected.label} ${part.role === "matching_people" ? selected.title : selected.fullText}` : "Unanswered"}
          </span>
          {duplicate != null && <span className="block text-destructive">Also used in {targetName} {duplicate}</span>}
        </button>
        {selected && (
          <button
            type="button"
            aria-label={`Clear ${targetName.toLowerCase()} ${number}`}
            onClick={() => {
              onSelectQuestion(number);
              onUpdateAnswer(itemId, {});
              setAnnouncement(`${targetName} ${number} cleared.`);
              targets.current[number]?.focus();
            }}
            className="min-h-10 min-w-10 text-xl hover:text-destructive focus-visible:outline-2 focus-visible:outline-primary"
          >
            ×
          </button>
        )}
        <span className="w-11 shrink-0">{active && bookmark}</span>
      </span>
    );
  }

  return (
    <div className="grid gap-5 pb-28 text-foreground lg:grid-cols-2">
      <section className="min-w-0 space-y-4 whitespace-pre-wrap leading-relaxed wrap-anywhere">
        <h2 className="font-bold">{part.role === "matching_people" ? "People" : part.passageTitle}</h2>
        {part.role === "matching_people" ? part.items.map((item) => (
          <div key={item.itemId} className="space-y-2">
            <p>{item.stem}</p>
            {renderTarget(item)}
          </div>
        )) : part.paragraphs.map((paragraph, index) => (
          <p key={index}>
            {paragraph.map((segment) =>
              segment.kind === "gap" ? renderTarget(segment) : segment.text,
            )}
          </p>
        ))}
      </section>
      <section className="min-w-0 space-y-2.5 lg:pr-36">
        {part.role === "matching_people" && <h2 className="font-bold">{part.bankHeading}</h2>}
        <p role="status" className="text-sm font-medium">{announcement}</p>
        {part.bank.map((option) => {
          const owner = part.items.find((item) => responses[item.itemId]?.optionId?.trim() === option.id);
          const selected = !!owner && owner.itemId === current?.itemId;
          return (
            <button
              key={option.id}
              type="button"
              draggable
              aria-pressed={selected}
              onDragStart={(event) => {
                dragging.current = option.id;
                event.dataTransfer.effectAllowed = "copy";
                event.dataTransfer.setData("text/plain", option.id);
              }}
              onDragEnd={() => { dragging.current = null; }}
              onClick={() => { if (current) place(current, option.id); }}
              className={`block max-w-full cursor-grab rounded-sm border bg-card px-3 py-2 text-left whitespace-pre-wrap wrap-anywhere hover:border-(--paper-highlight) hover:shadow-sm focus-visible:outline-2 focus-visible:outline-primary ${
                part.role === "matching_people" ? "w-full" : "w-fit"
              } ${selected ? "border-(--paper-teal)" : "border-border"}`}
            >
              <span className="sr-only">{optionName} </span>
              <strong>{option.label} </strong>
              {part.role === "matching_people" ? (
                <>
                  <strong>{option.title}</strong>
                  <span className="block">{option.description}</span>
                </>
              ) : option.fullText}
              {owner && (
                <span className="block text-sm font-semibold text-muted-foreground">
                  Used in {targetName} {owner.questionNumber}
                </span>
              )}
            </button>
          );
        })}
      </section>
    </div>
  );
}
