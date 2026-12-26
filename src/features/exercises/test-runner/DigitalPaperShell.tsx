import type { ReactNode } from "react";
import { Icon } from "@/components/ui/icon";
import { formatRemainingTime } from "@/features/exercises/test-runner/constants";
import type { PaperNavigation } from "@/features/exercises/test-runner/paper-navigation";

function PaperFooter({
  navigation,
  navLabel = "Reading parts",
  onNavigate,
  onConfirm,
}: {
  navigation: PaperNavigation;
  navLabel?: string;
  onNavigate: (questionNumber: number) => void;
  onConfirm: () => void;
}) {
  return (
    <nav aria-label={navLabel} className="grid shrink-0 grid-cols-3 border-t bg-card text-sm sm:grid-cols-6 lg:grid-cols-[repeat(6,minmax(max-content,1fr))_77px]">
      {navigation.sections.map((section) => {
        const count = `${section.answered} of ${section.questions.length}`;
        return (
          <div
            key={section.partId}
            className={section.active
              ? "order-first col-span-full flex min-h-[52px] items-center justify-center gap-1 lg:order-none lg:col-span-1 lg:border-r"
              : "flex min-h-11 border-r border-t bg-(--paper-inactive) lg:border-t-0"}
          >
            <button
              type="button"
              className={section.active ? "min-h-11 shrink-0 px-1 font-bold" : "flex flex-1 flex-wrap items-center justify-center gap-x-2 px-1 py-1 hover:bg-accent"}
              aria-current={section.active ? "step" : undefined}
              aria-label={`Part ${section.position}, ${count} answered`}
              onClick={() => onNavigate(section.target.questionNumber)}
            >
              <span>Part {section.position}</span>
              {!section.active && <span className="tabular-nums">{count}</span>}
            </button>
            {section.active && section.questions.map((question) => (
              <button
                key={question.itemId}
                type="button"
                aria-current={question.current ? "location" : undefined}
                aria-label={`Question ${question.questionNumber}, ${question.answered ? "answered" : "unanswered"}${question.bookmarked ? ", bookmarked" : ""}`}
                onClick={() => onNavigate(question.questionNumber)}
                className={`relative h-11 min-w-8 rounded border-2 pt-1 font-semibold tabular-nums hover:underline sm:min-w-10 lg:min-w-8 min-[1800px]:min-w-9 ${question.current ? "border-(--paper-teal) bg-(--paper-current)" : "border-transparent"}`}
              >
                <span aria-hidden="true" className="absolute inset-x-0 top-0 text-xs leading-none">
                  <span className={question.answered ? "text-(--paper-answered)" : "text-muted-foreground"}>
                    {question.answered ? "✓" : "○"}
                  </span>
                  {question.bookmarked && <span className="text-amber-700 dark:text-amber-300"> ◆</span>}
                </span>
                {question.questionNumber}
              </button>
            ))}
          </div>
        );
      })}
      <button
        type="button"
        aria-label="Review and submit"
        onClick={onConfirm}
        className="flex min-h-11 items-center justify-center border-t bg-(--paper-inactive) hover:bg-accent lg:border-t-0"
      >
        <Icon name="check" className="size-7" />
      </button>
    </nav>
  );
}

export function DigitalPaperShell({
  title,
  learnerName,
  remainingMs,
  status,
  navigation,
  navLabel,
  instructions,
  onNavigate,
  onConfirm,
  children,
}: {
  title: string;
  learnerName?: string;
  remainingMs: number | null;
  status: ReactNode;
  navigation: PaperNavigation | null;
  navLabel?: string;
  instructions: ReactNode;
  onNavigate: (questionNumber: number) => void;
  onConfirm: () => void;
  children: ReactNode;
}) {
  return (
    <div className="digital-paper fixed inset-0 z-50 flex h-dvh flex-col overflow-clip bg-(--paper-area) text-foreground">
      <a href="#paper-content" className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-card focus:p-3">
        Skip to test
      </a>
      <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-5 border-b bg-card px-4 py-2 sm:min-h-[72px]">
        <strong className="text-xl tracking-wide">Y.L.E.</strong>
        <h1 className="min-w-0 flex-1 truncate font-semibold">{title}</h1>
        {learnerName && <span className="max-w-48 truncate">{learnerName}</span>}
        {remainingMs !== null ? (
          <span aria-label="Time remaining" aria-live="off" className="font-semibold tabular-nums">
            Time remaining: {formatRemainingTime(remainingMs)}
          </span>
        ) : <span>Untimed practice</span>}
        {status}
      </header>
      {instructions && <div className="max-h-[30dvh] overflow-auto px-4 pt-4">{instructions}</div>}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <section
          id="paper-content"
          tabIndex={-1}
          aria-label="Test content"
          className="min-h-0 flex-1 overflow-auto scroll-pb-28 p-4"
        >
          {children}
        </section>
        {navigation && (
          <div className="flex shrink-0 justify-end gap-0.5 px-4 py-1 lg:absolute lg:right-8 lg:bottom-[35px] lg:p-0">
            <button
              type="button"
              aria-label="Previous question"
              disabled={!navigation.previous}
              onClick={() => navigation.previous && onNavigate(navigation.previous.questionNumber)}
              className="grid size-11 place-items-center bg-[#666] text-white disabled:bg-[#ddd] disabled:text-[#666] lg:size-14"
            >
              <Icon name="arrow" className="size-7 rotate-180" />
            </button>
            <button
              type="button"
              aria-label="Next question"
              onClick={() => navigation.next ? onNavigate(navigation.next.questionNumber) : onConfirm()}
              className="grid size-11 place-items-center bg-(--paper-teal) text-white lg:size-14"
            >
              <Icon name="arrow" className="size-7" />
            </button>
          </div>
        )}
      </div>
      {navigation && <PaperFooter navigation={navigation} navLabel={navLabel} onNavigate={onNavigate} onConfirm={onConfirm} />}
    </div>
  );
}
