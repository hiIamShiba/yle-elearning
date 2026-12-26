"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { DigitalPartProps } from "@/features/exercises/reading/digital-part-props";
import {
  hasMultiWordEntry,
  type ReadingPart5Item,
  type ReadingPart5Model,
  type ReadingPart6Model,
} from "@/features/exercises/reading/presentation";
import { useReadingFocusTarget } from "@/features/exercises/reading/useReadingQuestionCursor";

function WordPicker({ item, selected, onClose, onChoose }: {
  item: ReadingPart5Item;
  selected?: string;
  onClose: () => void;
  onChoose: (optionId?: string) => void;
}) {
  const picker = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const panel = picker.current!;
    const gap = panel.previousElementSibling!;
    function reposition() {
      const rect = gap.getBoundingClientRect();
      const height = panel.offsetHeight;
      const width = panel.offsetWidth;
      const top = rect.top >= height + 8 ? rect.top - height : rect.bottom;
      panel.style.top = Math.max(8, Math.min(top, window.innerHeight - height - 8)) + "px";
      panel.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)) + "px";
    }
    reposition();
    const selectedWord = panel.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    (selectedWord ?? panel.querySelector<HTMLButtonElement>("[aria-pressed]"))?.focus({ preventScroll: true });
    window.addEventListener("resize", reposition);
    document.addEventListener("scroll", reposition, true);
    return () => {
      window.removeEventListener("resize", reposition);
      document.removeEventListener("scroll", reposition, true);
    };
  }, []);

  return (
    <span
      ref={picker}
      role="group"
      aria-label={`Words for gap ${item.questionNumber}`}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          const choices = Array.from(event.currentTarget.querySelectorAll("button[aria-pressed]"));
          const step = event.key === "ArrowRight" ? 1 : -1;
          const index = choices.indexOf(document.activeElement as HTMLButtonElement);
          (choices[(index + step + choices.length) % choices.length] as HTMLButtonElement).focus();
        }
      }}
      className="fixed z-20 flex w-max max-w-[calc(100vw-16px)] flex-wrap overflow-auto rounded border-2 border-(--paper-highlight) bg-[#404040] text-base leading-normal text-white shadow-md max-h-[50dvh] [&_button]:min-h-9 [&_button]:px-3 [&_button:hover]:bg-[#2a6c96] [&_button:focus]:bg-[#2a6c96]"
    >
      {item.options.map((option) => (
        <button key={option.id} type="button" aria-pressed={option.id === selected}
          className="aria-pressed:underline" onClick={() => onChoose(option.id)}>
          {option.text}
        </button>
      ))}
      <button type="button" className="order-first border-r border-white/50" aria-label="Close word picker" onClick={onClose}>×</button>
      {selected && <button type="button" aria-label={`Clear gap ${item.questionNumber}`} onClick={() => onChoose()}>Clear</button>}
    </span>
  );
}

export function DigitalCloze({
  part, questionNumber, bookmark, focusSeq, responses, onUpdateAnswer, onSelectQuestion,
}: DigitalPartProps<ReadingPart5Model | ReadingPart6Model>) {
  const targets = useRef<Record<number, HTMLInputElement | HTMLButtonElement | null>>({});
  useReadingFocusTarget({ questionNumber, seq: focusSeq }, targets);
  const [openId, setOpenId] = useState<string | null>(null);
  const warnings = part.position === 6
    ? part.items.filter((item) => hasMultiWordEntry(responses[item.itemId]?.text ?? ""))
    : [];

  return (
    <article className="max-w-[1154px] space-y-5 pb-28 pt-3">
      <h3 className="text-2xl font-bold">{part.passageTitle}</h3>
      {warnings.length > 0 && (
        <p id="word-warning" role="alert" className="text-destructive">
          {warnings.map(({ questionNumber }) => `Gap ${questionNumber}: enter one word only.`).join(" ")}
        </p>
      )}
      {part.paragraphs.map((segments, index) => (
        <p key={index} className="leading-[3] whitespace-pre-wrap wrap-anywhere">
          {segments.map((segment) => {
            if (segment.kind === "text") return segment.text;
            const { itemId, questionNumber: number } = segment;
            const response = responses[itemId];
            const active = questionNumber === number;
            const field = `mx-1 min-w-0 rounded-sm border px-2 py-1 text-center align-middle leading-normal ${active ? "border-(--paper-highlight) ring-1 ring-(--paper-highlight)" : "border-neutral-500"}`;
            const marker = <span className="w-11 shrink-0">{active && bookmark}</span>;
            if (part.position === 6) {
              const value = response?.text ?? "";
              const invalid = hasMultiWordEntry(value);
              return (
                <span key={itemId} className="inline-flex max-w-full items-center align-middle">
                  <input ref={(element) => { targets.current[number] = element; }}
                    className={`${field} w-[213px] bg-card placeholder:font-bold placeholder:text-foreground`}
                    aria-label={`Word for gap ${number}`} placeholder={String(number)}
                    aria-invalid={invalid || undefined} aria-describedby={invalid ? "word-warning" : undefined}
                    autoComplete="off" spellCheck={false} maxLength={48} value={value}
                    onFocus={() => onSelectQuestion(number)}
                    onChange={(event) => onUpdateAnswer(itemId, { text: event.target.value })}
                  />
                  {marker}
                </span>
              );
            }
            const item = part.items.find((entry) => entry.itemId === itemId)!;
            const word = item.options.find((option) => option.id === response?.optionId)?.text;
            const open = active && openId === itemId;
            function close() {
              setOpenId(null);
              targets.current[number]?.focus({ preventScroll: true });
            }
            return (
              <span key={itemId} className="inline-flex max-w-full items-center align-middle" onBlur={(event) => {
                if (open && !event.currentTarget.contains(event.relatedTarget)) setOpenId(null);
              }}>
                <button type="button" ref={(element) => { targets.current[number] = element; }}
                  aria-label={`Gap ${number}`} aria-expanded={open}
                  className={`${field} w-36 font-semibold ${open ? "bg-[#272727] text-white" : "bg-card"}`}
                  onFocus={() => onSelectQuestion(number)}
                  onClick={() => {
                    onSelectQuestion(number);
                    setOpenId(open ? null : itemId);
                  }}>
                  {word ?? number}
                </button>
                {open && <WordPicker item={item} selected={response?.optionId} onClose={close}
                  onChoose={(optionId) => {
                    onUpdateAnswer(itemId, optionId ? { optionId } : {});
                    close();
                  }} />}
                {marker}
              </span>
            );
          })}
        </p>
      ))}
    </article>
  );
}
