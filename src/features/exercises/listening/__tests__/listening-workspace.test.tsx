import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { structuredExerciseImportSchema } from "@/features/exercises/contracts/schemas";
import type {
  ResolvedMediaAsset,
  StructuredExercisePayload,
} from "@/features/exercises/contracts/types";
import {
  LISTENING_EARLY_FINISH_MESSAGE,
  ListeningPaperWorkspace,
  type ListeningWorkspaceActionsProps,
  type ListeningWorkspacePlaybackProps,
  type ListeningWorkspaceSessionProps,
} from "@/features/exercises/listening/ListeningPaperWorkspace";
import {
  buildListeningPaperModel,
  isListeningItemAnswered,
} from "@/features/exercises/listening/presentation";
import { buildPaperNavigation } from "@/features/exercises/test-runner/paper-navigation";
import { PaperConfirmation } from "@/features/exercises/test-runner/PaperConfirmation";
import { PaperResult } from "@/features/exercises/test-runner/PaperResult";

function makeModel(file = "listening-test-01.json") {
  const imp = structuredExerciseImportSchema.parse(
    JSON.parse(readFileSync(join(process.cwd(), "content", "b1-preliminary", "listening", file), "utf8")),
  );
  const partIds = new Map<string, string>();
  const payload: StructuredExercisePayload = {
    exerciseId: "90000000-0000-4000-8000-000000000001",
    slug: imp.slug,
    title: imp.title,
    exerciseType: imp.exerciseType,
    instructions: imp.instructions ?? null,
    difficulty: imp.difficulty ?? null,
    settings: imp.settings,
    parts: imp.parts.map((part, idx) => {
      const id = `part-${idx + 1}`;
      partIds.set(part.partKey, id);
      return {
        id,
        partKey: part.partKey,
        position: part.position,
        title: part.title,
        instructions: part.instructions ?? null,
        stimulus: part.stimulus,
        metadata: part.metadata,
        audio: {
          mediaAssetId: `audio-${idx + 1}`,
          role: "part_audio",
          slotKey: "audio",
          altText: null,
          url: `https://example.local/audio-${idx + 1}.mp3`,
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
          durationMs: 300_000,
        },
        stimulusImage: null,
      };
    }),
    items: imp.items.map((item, idx) => {
      const optionImages: Record<string, ResolvedMediaAsset> = {};
      if (item.content.kind === "single_choice") {
        for (const opt of item.content.options) {
          if (opt.imageObjectKey) {
            optionImages[opt.id] = {
              mediaAssetId: `img-${idx + 1}-${opt.id}`,
              role: "option_image",
              slotKey: opt.id,
              altText: opt.imageAlt ?? null,
              url: `https://example.local/img-${idx + 1}-${opt.id}.png`,
              expiresAt: new Date(Date.now() + 300_000).toISOString(),
              durationMs: null,
            };
          }
        }
      }
      return {
        id: `item-${idx + 1}`,
        partId: partIds.get(item.partKey) ?? null,
        stableKey: item.stableKey,
        position: item.position,
        itemKind: item.itemKind,
        prompt: item.prompt ?? null,
        content: item.content,
        sourceRef: item.sourceRef ?? null,
        optionImages,
      };
    }),
  };
  const built = buildListeningPaperModel(payload);
  if (!built.ok) throw new Error("Expected valid model");
  return built.model;
}

describe("ListeningPaperWorkspace, PaperConfirmation, and PaperResult rendering", () => {
  const model = makeModel("listening-test-01.json");
  const noop = () => undefined;

  const basePlayback: ListeningWorkspacePlaybackProps = {
    phase: "waiting_play",
    statusLabel: "Ready to play",
    volume: 1,
    muted: false,
    starting: false,
    stalled: false,
    needsContinueGesture: false,
    offline: false,
    playbackError: null,
    onStartPlay: noop,
    onContinueListening: noop,
    onRetryAudio: noop,
    onVolumeChange: noop,
    onToggleMute: noop,
  };

  const baseSession: ListeningWorkspaceSessionProps = {
    saveStatus: "idle",
    staleOwnerNotice: false,
    waitNotice: null,
    onReloadLatest: noop,
    onTakeOverTab: noop,
  };

  const baseActions: ListeningWorkspaceActionsProps = {
    focusRequestSeq: 0,
    scrollRequestSeq: 0,
    onSelectQuestion: noop,
    onSelectPart: noop,
    onPrevious: noop,
    onNext: noop,
    onAttemptFinish: noop,
    onUpdateAnswer: noop,
    onToggleBookmark: noop,
    onFocusItem: noop,
  };

  it("renders the Play overlay over Q1 without pause, stop, seek, rewind, or speed controls", () => {
    const nav = buildPaperNavigation(model.parts, "item-1", {}, [], {}, isListeningItemAnswered);
    const html = renderToStaticMarkup(
      <ListeningPaperWorkspace
        model={model}
        learnerLabel="Student One"
        navigation={nav}
        responses={{}}
        playback={basePlayback}
        session={baseSession}
        actions={baseActions}
      />,
    );

    expect(html).toContain("Play");
    expect(html).toContain("You will not be permitted to pause or rewind");
    expect(html).toContain("Audio volume");
    // Exactly 3 pictures rendered for Q1 (not 21 simultaneously).
    expect((html.match(/data-testid="picture-option-/g) ?? []).length).toBe(3);
    // No manual Pause/Stop/Rewind/Seek/Speed buttons.
    expect(html).not.toMatch(/>Pause</i);
    expect(html).not.toMatch(/>Stop</i);
  });

  it("keeps the answered non-color indicator visible on the current question", () => {
    const unansweredNav = buildPaperNavigation(model.parts, "item-1", {}, [], {}, isListeningItemAnswered);
    const unansweredHtml = renderToStaticMarkup(
      <ListeningPaperWorkspace
        model={model}
        learnerLabel="Student One"
        navigation={unansweredNav}
        responses={{}}
        playback={{ ...basePlayback, phase: "playing", statusLabel: "Audio is Playing" }}
        session={baseSession}
        actions={baseActions}
      />,
    );
    expect(unansweredHtml).toContain('aria-label="Question 1, current, unanswered"');
    expect(unansweredHtml).not.toContain('data-testid="answered-indicator-1"');

    const answeredNav = buildPaperNavigation(
      model.parts,
      "item-1",
      {},
      ["item-1"],
      { "item-1": { optionId: "opt-a" } },
      isListeningItemAnswered,
    );
    const answeredHtml = renderToStaticMarkup(
      <ListeningPaperWorkspace
        model={model}
        learnerLabel="Student One"
        navigation={answeredNav}
        responses={{ "item-1": { optionId: "opt-a" } }}
        playback={{ ...basePlayback, phase: "playing", statusLabel: "Audio is Playing" }}
        session={baseSession}
        actions={baseActions}
      />,
    );
    expect(answeredHtml).toContain('aria-current="step"');
    expect(answeredHtml).toContain('aria-label="Question 1, current, answered, bookmarked"');
    expect(answeredHtml).toContain('data-testid="answered-indicator-1"');
  });

  it("renders Part 3 inline inputs with visual-only gap numbers and never stores gap numbers as input values", () => {
    const nav = buildPaperNavigation(
      model.parts,
      "item-14",
      {},
      [],
      { "item-15": { text: "insects" } },
      isListeningItemAnswered,
    );
    const html = renderToStaticMarkup(
      <ListeningPaperWorkspace
        model={model}
        learnerLabel="Student One"
        navigation={nav}
        responses={{ "item-15": { text: "insects" } }}
        playback={{ ...basePlayback, phase: "playing", statusLabel: "Audio is Playing" }}
        session={{ ...baseSession, saveStatus: "saved", waitNotice: LISTENING_EARLY_FINISH_MESSAGE }}
        actions={baseActions}
      />,
    );

    expect(html).toContain(LISTENING_EARLY_FINISH_MESSAGE);
    expect(html).toContain("Video game review");
    expect(html).toContain('data-testid="gap-input-14"');
    expect(html).toContain('data-testid="gap-input-19"');
    expect(html).toContain("www.");
    expect(html).toContain(".com");
    expect(html).toContain('value="insects"');
    // Gap 14 is empty so its input value is "" (never "14").
    expect(html).not.toMatch(/data-testid="gap-input-14"[^>]*value="14"/);
  });

  it("renders Paper 4 interview list with all six groups and PaperConfirmation without return button", () => {
    const nav = buildPaperNavigation(model.parts, "item-20", {}, [], {}, isListeningItemAnswered);
    const p4Html = renderToStaticMarkup(
      <ListeningPaperWorkspace
        model={model}
        learnerLabel="Student One"
        navigation={nav}
        responses={{}}
        playback={{ ...basePlayback, phase: "playing", statusLabel: "Audio is Playing" }}
        session={baseSession}
        actions={baseActions}
      />,
    );
    expect((p4Html.match(/data-testid="part4-group-/g) ?? []).length).toBe(6);

    const confirmHtml = renderToStaticMarkup(
      <PaperConfirmation mode="listening_locked" unanswered={2} onSubmit={noop} />,
    );
    expect(confirmHtml).toContain("The recording has ended. You have 2 unanswered questions. You can submit your answers now.");
    expect(confirmHtml).not.toContain("Return to test");
    expect(confirmHtml).toContain("Submit test");

    const confirmZeroHtml = renderToStaticMarkup(
      <PaperConfirmation mode="listening_locked" unanswered={0} onSubmit={noop} />,
    );
    expect(confirmZeroHtml).not.toContain("unanswered");
  });

  it("renders PaperResult with per-part scores (7/6/6/6) and total out of 25", () => {
    const html = renderToStaticMarkup(
      <PaperResult
        result={{
          ok: true,
          digitalListening: true,
          attemptId: "att-123",
          finalizationReason: "manual",
          score: 18,
          maxScore: 25,
          answeredCount: 23,
          unansweredCount: 2,
          items: [],
          partScores: [
            { partId: "p1", partKey: "part-1", position: 1, title: "Part 1", correct: 5, total: 7 },
            { partId: "p2", partKey: "part-2", position: 2, title: "Part 2", correct: 4, total: 6 },
            { partId: "p3", partKey: "part-3", position: 3, title: "Part 3", correct: 6, total: 6 },
            { partId: "p4", partKey: "part-4", position: 4, title: "Part 4", correct: 3, total: 6 },
          ],
        }}
      />,
    );

    expect(html).toContain("You’ve finished the test");
    expect(html).toContain("18 / 25");
    expect(html).toContain("5 / 7");
    expect(html).toContain("4 / 6");
    expect(html).toContain("6 / 6");
    expect(html).toContain("3 / 6");
  });
});
