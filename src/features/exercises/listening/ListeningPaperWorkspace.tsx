"use client";

import { useEffect, useRef, useState } from "react";
import { Brand } from "@/components/brand";
import { ListeningPartFour } from "@/features/exercises/listening/ListeningPartFour";
import { ListeningPartOne } from "@/features/exercises/listening/ListeningPartOne";
import { ListeningPartThree } from "@/features/exercises/listening/ListeningPartThree";
import { ListeningPartTwo } from "@/features/exercises/listening/ListeningPartTwo";
import type { ListeningPaperModel, ListeningPhase } from "@/features/exercises/listening/types";
import type { PaperNavigation } from "@/features/exercises/test-runner/paper-navigation";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

export const LISTENING_EARLY_FINISH_MESSAGE =
  "Please wait until the recording ends. You can keep answering questions while you listen.";

function SpeakerIcon({ muted }: { muted: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      {muted ? (
        <>
          <line x1="23" y1="9" x2="17" y2="15" />
          <line x1="17" y1="9" x2="23" y2="15" />
        </>
      ) : (
        <>
          <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
          <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
        </>
      )}
    </svg>
  );
}

function HeadphonesGlyph() {
  return (
    <svg
      width="104"
      height="88"
      viewBox="0 0 104 88"
      fill="none"
      aria-hidden="true"
      className="mx-auto text-white"
    >
      <path
        d="M16 54V42C16 22.1177 32.1177 6 52 6C71.8823 6 88 22.1177 88 42V54"
        stroke="currentColor"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <rect x="10" y="48" width="18" height="32" rx="7" fill="currentColor" />
      <rect x="76" y="48" width="18" height="32" rx="7" fill="currentColor" />
    </svg>
  );
}

export function ListeningPaperWorkspace({
  model,
  learnerLabel,
  navigation,
  responses,
  phase,
  statusLabel,
  volume,
  muted,
  starting,
  stalled,
  needsContinueGesture,
  offline,
  saveStatus,
  playbackError,
  staleOwnerNotice,
  takingOver = false,
  takeOverError = null,
  waitNotice,
  focusRequestSeq,
  scrollRequestSeq,
  onStartPlay,
  onContinueListening,
  onRetryAudio,
  onVolumeChange,
  onToggleMute,
  onSelectQuestion,
  onSelectPart,
  onPrevious,
  onNext,
  onAttemptFinish,
  onUpdateAnswer,
  onToggleBookmark,
  onFocusItem,
  onReloadLatest,
  onTakeOverTab,
  onRenewImageUrl,
}: {
  model: ListeningPaperModel;
  learnerLabel: string;
  navigation: PaperNavigation;
  responses: Readonly<Record<string, SavedTestResponse>>;
  phase: ListeningPhase;
  statusLabel: string;
  volume: number;
  muted: boolean;
  starting: boolean;
  stalled: boolean;
  needsContinueGesture: boolean;
  offline: boolean;
  saveStatus: "idle" | "pending" | "saving" | "saved" | "error";
  playbackError: string | null;
  staleOwnerNotice: boolean;
  takingOver?: boolean;
  takeOverError?: string | null;
  waitNotice: string | null;
  focusRequestSeq: number;
  scrollRequestSeq: number;
  onStartPlay: () => void;
  onContinueListening: () => void;
  onRetryAudio: () => void;
  onVolumeChange: (value: number) => void;
  onToggleMute: () => void;
  onSelectQuestion: (itemId: string) => void;
  onSelectPart: (partId: string) => void;
  onPrevious: () => void;
  onNext: () => void;
  onAttemptFinish: () => void;
  onUpdateAnswer: (itemId: string, response: SavedTestResponse) => void;
  onToggleBookmark: (itemId: string) => void;
  onFocusItem: (itemId: string) => void;
  onReloadLatest: () => void;
  onTakeOverTab: () => void;
  onRenewImageUrl?: (
    mediaAssetId: string,
  ) => Promise<{ ok: true; url: string; expiresAt: string } | { ok: false; error: string }>;
}) {
  const workspaceRef = useRef<HTMLDivElement>(null);
  const playButtonRef = useRef<HTMLButtonElement>(null);
  const continueButtonRef = useRef<HTMLButtonElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const [volumeOpen, setVolumeOpen] = useState(false);

  const showPlayOverlay = phase === "waiting_play";
  const showContinueOverlay = !showPlayOverlay && needsContinueGesture && phase !== "locked";
  const editingDisabled =
    showPlayOverlay || showContinueOverlay || stalled || staleOwnerNotice || phase === "locked";

  // Keep background AppShell sidebar/header non-interactive and out of tab order while full-window exam is open.
  useEffect(() => {
    const node = workspaceRef.current;
    if (!node) return;
    const restored: Array<HTMLElement> = [];
    let current: HTMLElement | null = node;
    while (current && current !== document.body) {
      const parent: HTMLElement | null = current.parentElement;
      if (!parent) break;
      for (const sibling of Array.from(parent.children)) {
        if (sibling !== current && sibling instanceof HTMLElement && !sibling.hasAttribute("inert")) {
          sibling.setAttribute("inert", "");
          restored.push(sibling);
        }
      }
      current = parent;
    }
    return () => {
      for (const el of restored) {
        el.removeAttribute("inert");
      }
    };
  }, []);

  // Move focus to Play on fresh entry or Continue listening on autoplay-blocked resume.
  useEffect(() => {
    if (showPlayOverlay) {
      playButtonRef.current?.focus();
    } else if (showContinueOverlay) {
      continueButtonRef.current?.focus();
    }
  }, [showContinueOverlay, showPlayOverlay]);

  // Scroll work area back to top when switching between single-question views (Parts 1–2) or entering Part 3.
  const activePartPosition = navigation.activeSection.position;
  useEffect(() => {
    if (activePartPosition !== 4) {
      scrollAreaRef.current?.scrollTo({ top: 0 });
    }
  }, [activePartPosition, navigation.current.itemId]);

  const activePart =
    model.parts.find((part) => part.partId === navigation.activeSection.partId) ?? model.parts[0];
  const bookmarkedItemIds = navigation.sections.flatMap((s) =>
    s.questions.filter((q) => q.bookmarked).map((q) => q.itemId),
  );

  return (
    <div
      ref={workspaceRef}
      data-testid="digital-listening-workspace"
      className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-[#F7FAFA] text-[#1A1A1A]"
    >
      {/* 72 px Header */}
      <header className="flex h-[72px] shrink-0 items-center justify-between gap-4 border-b border-[#D5D5D5] bg-white px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-4">
          <div className="shrink-0">
            <Brand />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold leading-tight text-[#1A1A1A]">{learnerLabel}</p>
            <div className="relative mt-0.5 flex items-center gap-2">
              <button
                type="button"
                aria-label="Audio volume"
                aria-expanded={volumeOpen}
                onClick={() => setVolumeOpen((open) => !open)}
                className="inline-flex min-h-7 min-w-7 items-center justify-center rounded border border-transparent text-[#333333] hover:border-[#D5D5D5] hover:bg-[#F7FAFA] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#007E86]"
              >
                <SpeakerIcon muted={muted} />
              </button>
              <span className="truncate text-xs font-medium text-[#333333]" data-testid="listening-status-label">
                {statusLabel}
              </span>

              {volumeOpen && (
                <div className="absolute left-0 top-full z-50 mt-2 flex items-center gap-3 rounded-md border border-[#D5D5D5] bg-white p-3 shadow-md">
                  <button
                    type="button"
                    aria-label={muted ? "Unmute audio" : "Mute audio"}
                    onClick={onToggleMute}
                    className="inline-flex min-h-8 min-w-8 items-center justify-center rounded border border-[#D5D5D5] text-[#1A1A1A] hover:bg-[#F7FAFA]"
                  >
                    <SpeakerIcon muted={muted} />
                  </button>
                  <label className="flex items-center gap-2 text-xs font-medium text-[#1A1A1A]">
                    <span className="sr-only">Volume level</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={volume}
                      aria-label="Volume level"
                      onChange={(event) => onVolumeChange(Number(event.target.value))}
                      className="w-28 accent-[#007E86]"
                    />
                    <span className="w-9 text-right tabular-nums">{Math.round(volume * 100)}%</span>
                  </label>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Work Area */}
      <main
        ref={scrollAreaRef}
        className="relative flex-1 overflow-y-auto overflow-x-hidden bg-[#F7FAFA] px-4 pb-32 pt-4"
      >
        {/* Instructions Panel */}
        <section
          aria-label={`${activePart.questionRangeLabel} instructions`}
          className="mb-6 rounded-[4px] border border-[#D5D5D5] bg-white px-3 py-2.5 text-sm leading-5 text-[#1A1A1A]"
        >
          <p className="font-bold">{activePart.questionRangeLabel}</p>
          <p className="mt-0.5 text-[#333333]">{activePart.instructions}</p>
        </section>

        {/* Live accessible notices (wait message, offline save warning, stall recovery, tab takeover) */}
        <div className="mb-4 space-y-2 empty:hidden">
          {waitNotice && (
            <p
              role="status"
              aria-live="polite"
              data-testid="listening-wait-notice"
              className="rounded border border-[#007E86] bg-[#D9F1F2] px-4 py-2.5 text-sm font-medium text-[#0B3D42]"
            >
              {waitNotice}
            </p>
          )}

          {(offline || saveStatus === "error") && !staleOwnerNotice && (
            <p
              role="status"
              aria-live="polite"
              className="rounded border border-amber-600 bg-amber-50 px-4 py-2.5 text-sm font-medium text-amber-950"
            >
              {offline
                ? "You are offline. Your answers are saved on this device and will sync when you reconnect."
                : "Could not save your latest answers yet. They are kept on this device and will retry automatically."}
            </p>
          )}

          {stalled && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded border border-red-600 bg-red-50 px-4 py-3 text-sm text-red-900"
            >
              <p>
                {playbackError ??
                  "Audio playback stalled. Answering is paused until the recording resumes."}
              </p>
              <button
                type="button"
                disabled={starting}
                onClick={onRetryAudio}
                className="min-h-10 rounded bg-[#007E86] px-4 text-sm font-semibold text-white hover:bg-[#006970] disabled:opacity-60"
              >
                {starting ? "Retrying…" : "Retry audio"}
              </button>
            </div>
          )}

          {staleOwnerNotice && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded border border-amber-600 bg-amber-50 px-4 py-3 text-sm text-amber-950"
            >
              <div className="space-y-1">
                <p>This test is open in another browser tab.</p>
                {takeOverError && <p className="text-xs font-medium text-red-900">{takeOverError}</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={takingOver}
                  onClick={onReloadLatest}
                  className="min-h-10 rounded border border-amber-800 bg-white px-3 text-sm font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-60"
                >
                  Reload latest
                </button>
                <button
                  type="button"
                  disabled={takingOver}
                  onClick={onTakeOverTab}
                  className="min-h-10 rounded bg-[#007E86] px-3 text-sm font-semibold text-white hover:bg-[#006970] disabled:opacity-60"
                >
                  {takingOver ? "Switching…" : "Continue here"}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Active Part Body */}
        {activePart.partKind === "picture_choice" && (
          <ListeningPartOne
            question={
              activePart.items.find((item) => item.itemId === navigation.current.itemId) ??
              activePart.items[0]!
            }
            selectedOptionId={responses[navigation.current.itemId]?.optionId ?? ""}
            bookmarked={navigation.current.bookmarked}
            disabled={editingDisabled}
            onSelect={(response) => onUpdateAnswer(navigation.current.itemId, response)}
            onToggleBookmark={() => onToggleBookmark(navigation.current.itemId)}
            onRenewImageUrl={onRenewImageUrl}
          />
        )}

        {activePart.partKind === "text_choice" && (
          <ListeningPartTwo
            question={
              activePart.items.find((item) => item.itemId === navigation.current.itemId) ??
              activePart.items[0]!
            }
            selectedOptionId={responses[navigation.current.itemId]?.optionId ?? ""}
            bookmarked={navigation.current.bookmarked}
            disabled={editingDisabled}
            onSelect={(response) => onUpdateAnswer(navigation.current.itemId, response)}
            onToggleBookmark={() => onToggleBookmark(navigation.current.itemId)}
          />
        )}

        {activePart.partKind === "note_completion" && (
          <ListeningPartThree
            noteTitle={activePart.noteTitle}
            noteLines={activePart.noteLines}
            currentItemId={navigation.current.itemId}
            bookmarkedItemIds={bookmarkedItemIds}
            responses={responses}
            disabled={editingDisabled}
            focusRequestSeq={focusRequestSeq}
            onFocusItem={onFocusItem}
            onChangeText={(itemId, text) => onUpdateAnswer(itemId, { text })}
            onToggleBookmark={onToggleBookmark}
          />
        )}

        {activePart.partKind === "interview_choice" && (
          <ListeningPartFour
            questions={activePart.items}
            currentItemId={navigation.current.itemId}
            bookmarkedItemIds={bookmarkedItemIds}
            responses={responses}
            disabled={editingDisabled}
            scrollRequestSeq={scrollRequestSeq}
            onSelect={onUpdateAnswer}
            onFocusItem={onFocusItem}
            onToggleBookmark={onToggleBookmark}
          />
        )}
      </main>

      {/* Lower-right floating navigation arrows (above 53 px footer) */}
      <div className="fixed bottom-[91px] right-4 z-30 flex items-center gap-0.5 sm:right-8">
        <button
          type="button"
          aria-label="Previous question"
          disabled={!navigation.previous || showPlayOverlay || showContinueOverlay}
          onClick={onPrevious}
          className={`flex size-[52px] items-center justify-center rounded-l-[2px] text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#007E86] sm:size-[56px] ${
            !navigation.previous ? "cursor-not-allowed bg-[#DDDDDD] text-[#777777]" : "bg-[#666666] hover:bg-[#525252]"
          }`}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <button
          type="button"
          aria-label="Next question"
          disabled={showPlayOverlay || showContinueOverlay}
          onClick={onNext}
          className="flex size-[52px] items-center justify-center rounded-r-[2px] bg-[#007E86] text-white transition-colors hover:bg-[#006970] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#007E86] disabled:opacity-60 sm:size-[56px]"
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>
      </div>

      {/* 53 px Footer Navigation */}
      <footer className="flex min-h-[53px] shrink-0 items-stretch border-t border-[#D5D5D5] bg-[#EFEFEF]">
        <nav aria-label="Test navigation" className="flex min-w-0 flex-1 overflow-x-auto">
          {navigation.sections.map((section) => {
            if (!section.active) {
              return (
                <button
                  key={section.partId}
                  type="button"
                  disabled={showPlayOverlay || showContinueOverlay}
                  onClick={() => onSelectPart(section.partId)}
                  className="flex min-w-[72px] flex-1 flex-col items-center justify-center border-r border-[#D5D5D5] bg-[#EFEFEF] px-1.5 py-1 text-center text-xs text-[#333333] hover:bg-[#E4E4E4] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#007E86] disabled:opacity-70 sm:flex-row sm:gap-2 sm:px-3"
                >
                  <span className="font-semibold">Part {section.position}</span>
                  <span className="text-[11px] text-[#555555] tabular-nums">
                    {section.answered} of {section.total}
                  </span>
                </button>
              );
            }

            return (
              <div
                key={section.partId}
                className="flex min-w-[200px] flex-[1.5] flex-col justify-center border-r border-[#D5D5D5] bg-white px-2 py-1 sm:flex-row sm:items-center sm:gap-2.5 sm:px-3"
              >
                <span className="shrink-0 text-xs font-bold text-[#1A1A1A]">Part {section.position}</span>
                <div className="flex flex-wrap items-center gap-1">
                  {section.questions.map((q) => {
                    const stateParts: string[] = [];
                    if (q.current) stateParts.push("current");
                    stateParts.push(q.answered ? "answered" : "unanswered");
                    if (q.bookmarked) stateParts.push("bookmarked");
                    return (
                      <button
                        key={q.itemId}
                        type="button"
                        disabled={showPlayOverlay || showContinueOverlay}
                        aria-current={q.current ? "step" : undefined}
                        aria-label={`Question ${q.questionNumber}, ${stateParts.join(", ")}`}
                        onClick={() => onSelectQuestion(q.itemId)}
                        className={`relative flex h-[28px] min-w-[28px] items-center justify-center rounded-[2px] border px-1 text-xs font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#007E86] ${
                          q.current
                            ? "border-[#007E86] bg-[#D9F1F2] text-[#0B3D42]"
                            : q.answered
                              ? "border-[#2D6A4F] bg-[#E8F5E9] text-[#1B4332]"
                              : "border-[#BFBFBF] bg-white text-[#333333] hover:bg-[#F7FAFA]"
                        }`}
                      >
                        {q.questionNumber}
                        {q.answered && !q.current && (
                          <span
                            aria-hidden="true"
                            className="absolute bottom-[1px] left-1/2 h-[2px] w-3 -translate-x-1/2 rounded-full bg-[#2D6A4F]"
                          />
                        )}
                        {q.bookmarked && (
                          <span
                            aria-hidden="true"
                            className="absolute -right-[2px] -top-[2px] size-2 rotate-45 border border-white bg-[#B45309]"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <button
          type="button"
          aria-label="Finish test"
          disabled={showPlayOverlay || showContinueOverlay}
          onClick={onAttemptFinish}
          className="flex w-[48px] shrink-0 items-center justify-center bg-[#EFEFEF] text-[#333333] hover:bg-[#E4E4E4] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#007E86] disabled:opacity-60 sm:w-[56px]"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </button>
      </footer>

      {/* Start Overlay (reference: 1919 × 910) */}
      {showPlayOverlay && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="listening-overlay-title"
          aria-describedby="listening-overlay-desc"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 px-6 text-center text-white"
        >
          <div className="max-w-lg space-y-5">
            <HeadphonesGlyph />
            <h1 id="listening-overlay-title" className="text-xl font-semibold leading-snug">
              You will be listening to an audio clip during this test.
            </h1>
            <p id="listening-overlay-desc" className="text-sm leading-6 text-white/90">
              You will not be permitted to pause or rewind the audio while answering the questions.
              Click Play to start the recording.
            </p>
            {playbackError && (
              <p role="alert" className="rounded bg-red-900/80 px-4 py-2 text-sm text-white">
                {playbackError}
              </p>
            )}
            <button
              ref={playButtonRef}
              type="button"
              disabled={starting}
              onClick={onStartPlay}
              className="mx-auto inline-flex h-[47px] min-w-[98px] items-center justify-center gap-2 rounded-[4px] bg-[#007E86] px-5 text-base font-semibold text-white shadow-sm hover:bg-[#006970] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-60"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="2" />
                <polygon points="10,8 16,12 10,16" />
              </svg>
              <span>{starting ? "Starting…" : "Play"}</span>
            </button>
          </div>
        </div>
      )}

      {/* Interrupted autoplay-gesture recovery overlay (never restart or seek) */}
      {showContinueOverlay && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="listening-continue-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 px-6 text-center text-white"
        >
          <div className="max-w-md space-y-5">
            <HeadphonesGlyph />
            <h1 id="listening-continue-title" className="text-xl font-semibold leading-snug">
              Continue listening from where you stopped
            </h1>
            <p className="text-sm leading-6 text-white/90">
              Select Continue listening to resume the recording from your last saved position.
            </p>
            {playbackError && (
              <p role="alert" className="rounded bg-red-900/80 px-4 py-2 text-sm text-white">
                {playbackError}
              </p>
            )}
            <button
              ref={continueButtonRef}
              type="button"
              disabled={starting}
              onClick={onContinueListening}
              className="mx-auto inline-flex h-[47px] items-center justify-center gap-2 rounded-[4px] bg-[#007E86] px-6 text-base font-semibold text-white shadow-sm hover:bg-[#006970] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-60"
            >
              <span>{starting ? "Resuming…" : "Continue listening"}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
