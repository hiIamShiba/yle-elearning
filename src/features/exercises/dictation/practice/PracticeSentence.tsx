import { useEffect, useRef, type RefObject } from "react";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { useDictationAudio, type ActivePlayer } from "@/features/exercises/dictation/DictationPlayer";
import type { PracticeFeedback, PracticeItem, StudyLine } from "@/features/exercises/dictation/practice/types";

function WordFeedback({ response, feedback }: { response: string; feedback: PracticeFeedback }) {
  const gaps = new Set(feedback.gaps.map((gap) => gap.before));
  return (
    <p className="wrap-anywhere whitespace-pre-wrap leading-7">
      <span className="sr-only">Your checked words. </span>
      {feedback.words.map((word, index) => {
        const previousEnd = feedback.words[index - 1]?.end ?? 0;
        return (
          <span key={word.start}>
            {response.slice(previousEnd, word.start)}
            {gaps.has(index) ? <MissedWord /> : null}
            {word.kind === "correct" ? response.slice(word.start, word.end) : (
              <span className="font-medium underline decoration-destructive decoration-2 underline-offset-4">
                {response.slice(word.start, word.end)}
                <span className="sr-only"> ({word.kind === "extra" ? "extra word" : "listen again"})</span>
              </span>
            )}
          </span>
        );
      })}
      {response.slice(feedback.words.at(-1)?.end ?? 0)}
      {gaps.has(feedback.words.length) ? <MissedWord /> : null}
    </p>
  );
}

function MissedWord() {
  return <span className="mx-1 inline-block min-w-5 border-b-2 border-dashed border-destructive"><span className="sr-only">Missing word </span></span>;
}

export function PracticeSentence({ item, number, total, rate, reveal, error, busy, onRate, onEdit, onCheck, onReveal, onPlaybackStart,
  onBack, onNext, onSkip, onFinish, activePlayerRef }: {
  item: PracticeItem;
  number: number;
  total: number;
  rate: number;
  reveal: StudyLine | undefined;
  error: string | null;
  busy: boolean;
  onRate: (rate: number) => void;
  onEdit: (draft: string) => void;
  onCheck: (unheard: boolean) => void;
  onReveal: () => void;
  onPlaybackStart: () => void;
  onBack: () => void;
  onNext: () => void;
  onSkip: () => void;
  onFinish: () => void;
  activePlayerRef: RefObject<ActivePlayer | null>;
}) {
  const player = useDictationAudio(item, activePlayerRef);
  const input = useRef<HTMLInputElement>(null);
  const exact = item.feedback?.exact === true;
  const checked = item.checkCount > 0;
  const last = number === total;

  useEffect(() => {
    input.current?.focus();
  }, [item.id]);

  function play() {
    if (!busy) void player.play(item, { rate, onStart: onPlaybackStart });
  }

  function check(unheard: boolean) {
    input.current?.focus({ preventScroll: true });
    onCheck(unheard);
  }

  return (
    <section className="space-y-5 rounded-xl border bg-card p-4 sm:p-6" onKeyDown={(event) => {
      if (event.altKey && (event.code === "KeyR" || event.key.toLowerCase() === "r") && !event.repeat && !event.nativeEvent.isComposing) {
        event.preventDefault();
        play();
      }
    }}>
      <div className="space-y-2">
        <h2 className="text-xl font-semibold tracking-tight">Sentence {number} of {total}</h2>
        <p className="sr-only" role="status" aria-atomic="true">Sentence {number} of {total}</p>
        {item.prompt ? <p className="text-sm text-muted-foreground">{item.prompt}</p> : null}
      </div>
      {player.audio}
      <div className="space-y-2 rounded-lg bg-accent/60 p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant={checked && !exact ? "default" : "outline"} onClick={play} disabled={busy || player.pending}
            aria-keyshortcuts="Alt+R">
            <Icon name="headphones" />
            {player.pending ? "Loading audio…" : player.error ? "Retry audio" : checked || player.played ? "Replay sentence" : "Play sentence"}
          </Button>
          <Button type="button" variant="outline" onClick={player.stop} disabled={!player.pending && !player.playingItemId}>Stop</Button>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <span className="font-medium">Speed</span>
            <select value={rate} onChange={(event) => onRate(Number(event.target.value))}
              className="h-11 rounded-lg border border-input bg-background px-2 focus-visible:outline-2 focus-visible:outline-ring">
              <option value={1}>1× Normal</option>
              <option value={0.75}>0.75× Slow</option>
            </select>
          </label>
        </div>
        <p className="text-xs text-muted-foreground">Replay with <kbd className="font-sans font-semibold">Alt + R</kbd> while typing.</p>
        {player.error ? <p role="alert" className="text-sm text-destructive">{player.error}</p> : null}
      </div>
      <form className="space-y-3" onSubmit={(event) => {
        event.preventDefault();
        if (!busy && !exact) check(false);
      }}>
        <div className="space-y-2">
          <label htmlFor="practice-response" className="block text-sm font-medium">Your answer</label>
          <input ref={input} id="practice-response" type="text" value={item.draft} maxLength={5000}
            onChange={(event) => onEdit(event.target.value)} readOnly={busy || exact}
            autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
            className="h-12 w-full rounded-lg border border-input bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-ring"
          />
        </div>
        <div aria-live="polite" aria-atomic="true" className={item.feedback ? undefined : "sr-only"}>
          {item.feedback ? (
            <p className="flex items-center gap-2 text-sm font-medium">
              {exact ? <Icon name="check" className="size-4 text-primary" /> : null}
              {exact ? "Sentence matched" : item.feedback.cue ?? "Listen again and check your answer."}
              <span className="sr-only"> Check {item.checkCount}.</span>
            </p>
          ) : null}
        </div>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        {!exact ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={busy}>{checked ? "Check again" : "Check"}</Button>
            <Button type="button" variant="ghost" className="max-w-full justify-start whitespace-normal text-left" disabled={busy}
              onClick={() => check(true)}>I couldn&apos;t catch any words</Button>
          </div>
        ) : null}
      </form>
      {item.feedback && (!exact || item.revealedAt) && !reveal ? (
        <div className="space-y-2 border-y py-4">
          {!exact && item.latestResponse ? <WordFeedback response={item.latestResponse} feedback={item.feedback} /> : null}
          <Button type="button" variant="outline" onClick={onReveal} disabled={busy}>Show sentence</Button>
        </div>
      ) : null}
      <div aria-live="polite" aria-atomic="true" className={reveal ? undefined : "sr-only"}>
        {reveal ? (
          <dl className="grid gap-3 border-b py-4 sm:grid-cols-2 sm:gap-6">
            <div className="min-w-0">
              <dt className="text-sm font-semibold text-muted-foreground">Your last response</dt>
              <dd className="mt-1 wrap-anywhere">{item.latestResponse || "No words entered"}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-sm font-semibold text-muted-foreground">Transcript</dt>
              <dd className="mt-1 wrap-anywhere">
                {reveal.speaker ? <strong className="mr-2 text-sm font-semibold">{reveal.speaker}</strong> : null}
                {reveal.text}
              </dd>
            </div>
          </dl>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="outline" onClick={onBack} disabled={number === 1 || busy}>Back</Button>
        <div className="flex flex-wrap gap-2">
          {!exact && !item.revealedAt ? <Button type="button" variant="ghost" onClick={onSkip} disabled={busy}>Skip for now</Button> : null}
          {!last && (exact || item.revealedAt) ? <Button type="button" onClick={onNext} disabled={busy}>Next sentence</Button> : null}
          {last ? <Button type="button" variant={exact || item.revealedAt ? "default" : "outline"} onClick={onFinish} disabled={busy}>Finish</Button> : null}
        </div>
      </div>
    </section>
  );
}
