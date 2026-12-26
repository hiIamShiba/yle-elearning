import { useRef, useState } from "react";
import type { DigitalPartProps } from "@/features/exercises/reading/digital-part-props";
import type {
  ReadingPart1Model,
  ReadingPart3Model,
} from "@/features/exercises/reading/types";
import { useReadingFocusTarget } from "@/features/exercises/reading/useReadingQuestionCursor";

type ChoiceProps = DigitalPartProps<ReadingPart1Model | ReadingPart3Model>;

function ChoiceQuestions({
  part,
  questionNumber,
  bookmark,
  focusSeq,
  responses,
  onSelectQuestion,
  onUpdateAnswer,
}: ChoiceProps) {
  const headings = useRef<Record<number, HTMLHeadingElement | null>>({});
  useReadingFocusTarget({ questionNumber, seq: focusSeq }, headings);
  const items = part.role === "notices"
    ? part.items.filter((item) => item.questionNumber === questionNumber)
    : part.items;

  return (
    <div className="space-y-7 pb-28">
      {items.map((item) => {
        const number = item.questionNumber;
        const prompt = item.stem.replace(/^Question\s+\d+\s*(?:[—–:-]\s*)?/i, "");
        const selected = responses[item.itemId]?.optionId;
        return (
          <fieldset
            key={item.itemId}
            aria-labelledby={`question-${number}`}
            className="min-w-0"
            onFocus={() => onSelectQuestion(number)}
          >
            <div className="mb-2 flex min-h-11 items-start gap-2">
              <h3
                id={`question-${number}`}
                ref={(el) => { headings.current[number] = el; }}
                tabIndex={-1}
                className="flex min-w-0 flex-1 items-baseline gap-3 font-bold"
              >
                <span className={`shrink-0 rounded border-2 px-2 py-1 ${number === questionNumber ? "border-(--paper-highlight)" : "border-transparent"}`}>
                  <span className="sr-only">Question </span>{number}
                </span>
                {prompt}
              </h3>
              <span className="w-11 shrink-0">{number === questionNumber && bookmark}</span>
            </div>
            <div className="divide-y rounded border bg-card">
              {item.options.map((option) => (
                <label
                  key={option.id}
                  className={`flex min-h-11 cursor-pointer items-baseline gap-3 px-4 py-2.5 hover:bg-accent ${selected === option.id ? "bg-accent" : ""}`}
                >
                  <input
                    type="radio"
                    name={`question-${number}`}
                    checked={selected === option.id}
                    value={option.id}
                    className="size-4 shrink-0 self-center accent-(--paper-teal)"
                    onChange={() => onUpdateAnswer(item.itemId, { optionId: option.id })}
                  />
                  <strong>{option.label}</strong>
                  <span>{option.text}</span>
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}

export function DigitalNotices(props: DigitalPartProps<ReadingPart1Model>) {
  const { notice } = props.part.items.find((item) => item.questionNumber === props.questionNumber)!;
  return (
    <div className="max-w-[1154px] space-y-5 pt-3">
      <article className="max-w-[400px] space-y-3 rounded border-2 border-foreground/70 bg-card p-5">
        {notice.label && <p className="font-semibold">{notice.label}</p>}
        {notice.heading && <h3 className="text-xl font-bold">{notice.heading}</h3>}
        <p className="whitespace-pre-wrap">{notice.body}</p>
        {notice.footer && <p className="whitespace-pre-wrap">{notice.footer}</p>}
      </article>
      <ChoiceQuestions {...props} />
    </div>
  );
}

const minSplit = 35;
const maxSplit = 65;

export function DigitalComprehension(props: DigitalPartProps<ReadingPart3Model>) {
  const { part } = props;
  const panes = useRef<HTMLDivElement>(null);
  const [split, setSplit] = useState(54);

  function resize(percent: number) {
    setSplit(Math.min(maxSplit, Math.max(minSplit, Math.round(percent))));
  }

  return (
    <div
      ref={panes}
      className="grid gap-4 lg:h-full lg:grid-cols-[var(--article-width)_2rem_minmax(0,1fr)] lg:gap-0"
      style={{ "--article-width": `${split}%` } as React.CSSProperties}
    >
      <article id="reading-article" className="space-y-4 lg:overflow-auto lg:pr-4 lg:pb-6">
        <a href="#reading-questions" className="inline-block text-primary underline lg:hidden">Jump to questions</a>
        <h3 className="text-2xl font-bold">{part.passageTitle}</h3>
        {part.paragraphs.map((paragraph, index) => (
          <p key={index} className="whitespace-pre-wrap first-of-type:font-semibold">{paragraph}</p>
        ))}
      </article>
      <div
        role="separator"
        aria-label="Resize article and questions"
        aria-orientation="vertical"
        aria-valuemin={minSplit}
        aria-valuemax={maxSplit}
        aria-valuenow={split}
        aria-controls="reading-article"
        tabIndex={0}
        className="hidden cursor-col-resize touch-none select-none items-center justify-center bg-[linear-gradient(var(--border),var(--border))] bg-size-[1px_100%] bg-center bg-no-repeat lg:flex"
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={(event) => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const rect = panes.current!.getBoundingClientRect();
          resize((event.clientX - rect.left - event.currentTarget.offsetWidth / 2) / rect.width * 100);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") resize(split - 2);
          else if (event.key === "ArrowRight") resize(split + 2);
          else if (event.key === "Home") resize(minSplit);
          else if (event.key === "End") resize(maxSplit);
          else return;
          event.preventDefault();
        }}
      >
        <span aria-hidden="true" className="grid size-8 place-items-center rounded border bg-card text-lg">↔</span>
      </div>
      <section id="reading-questions" aria-label="Reading questions" className="min-w-0 scroll-pb-28 lg:overflow-auto lg:px-4">
        <a href="#reading-article" className="mb-4 inline-block text-primary underline lg:hidden">Back to article</a>
        <ChoiceQuestions {...props} />
      </section>
    </div>
  );
}
