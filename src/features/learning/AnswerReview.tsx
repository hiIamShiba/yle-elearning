import type { ReviewContext } from "@/features/learning/review-context";
import { parseDictationReview, structuredFeedbackSchema } from "@/features/learning/review-feedback";
import { resolveReviewResponse } from "@/features/learning/review-response";
import { ReviewMedia } from "@/features/learning/ReviewMedia";
import type { Json } from "@/lib/supabase/database.types";

type Media = ReadonlyMap<string, { url: string; expiresAt: string }>;
type Option = NonNullable<ReviewContext["options"]>[number];
type Part = NonNullable<ReviewContext["part"]>;

function ReviewOption({ option, media }: { option: Option; media: Media }) {
  const imageMedia = option.image?.assetId ? media.get(option.image.assetId) : undefined;
  return (
    <>
      <p>{option.text ? `${option.label}. ${option.text}` : option.label}</p>
      {option.image && (
        <ReviewMedia
          kind="image"
          assetId={option.image.assetId}
          src={imageMedia?.url}
          expiresAt={imageMedia?.expiresAt}
          label={option.image.alt ?? `Option ${option.label}`}
        />
      )}
    </>
  );
}

function PartContext({ part, media }: { part: Part; media: Media }) {
  const stimulus = part.stimulus;
  const partImage = part.image?.assetId ? media.get(part.image.assetId) : undefined;
  const partAudio = part.audio?.assetId ? media.get(part.audio.assetId) : undefined;
  return (
    <details className="rounded-xl border bg-muted/30 px-5 py-4">
      <summary className="cursor-pointer font-medium">{part.title}</summary>
      <div className="mt-3 space-y-3 whitespace-pre-wrap text-sm leading-6">
        {part.instructions && <p>{part.instructions}</p>}
        {stimulus?.kind === "passage" && <>
          {stimulus.title && <p className="font-semibold">{stimulus.title}</p>}
          {stimulus.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
        </>}
        {stimulus?.kind === "notices" && stimulus.cards.map((card) => (
          <section key={card.id} className="rounded-lg border bg-card p-4">
            {card.label && <p className="font-medium">{card.label}</p>}
            {card.heading && <p className="font-semibold">{card.heading}</p>}
            <p>{card.body}</p>
            {card.footer && <p>{card.footer}</p>}
          </section>
        ))}
        {stimulus?.kind === "option_bank" && <>
          {stimulus.heading && <p className="font-semibold">{stimulus.heading}</p>}
          <ul>{stimulus.options.map(({ id, label, text }) => <li key={id}>{label}. {text}</li>)}</ul>
        </>}
        {stimulus?.kind === "theory" && stimulus.summary && <p>{stimulus.summary}</p>}
        {part.image && (
          <ReviewMedia
            kind="image"
            assetId={part.image.assetId}
            src={partImage?.url}
            expiresAt={partImage?.expiresAt}
            label={part.image.alt ?? "Section illustration"}
          />
        )}
        {part.audio && (
          <ReviewMedia
            kind="audio"
            assetId={part.audio.assetId}
            src={partAudio?.url}
            expiresAt={partAudio?.expiresAt}
            label={part.audio.alt ?? "Section audio"}
          />
        )}
      </div>
    </details>
  );
}

export function AnswerReview({ answer, context, feedback, part, media, index, reviewUnlocked, isDictation }: {
  answer: { response: Json; is_correct: boolean | null; score: number | null };
  context?: ReviewContext;
  feedback?: Json;
  part?: Part;
  media: Media;
  index: number;
  reviewUnlocked: boolean;
  isDictation: boolean;
}) {
  const structured = reviewUnlocked ? structuredFeedbackSchema.safeParse(feedback).data : undefined;
  const dictation = reviewUnlocked && isDictation ? parseDictationReview(feedback) : undefined;
  const explanation = structured && "explanation" in structured ? structured.explanation : dictation?.explanation;
  const options = context?.options ?? (part?.stimulus?.kind === "option_bank" ? part.stimulus.options : []);
  const { selectedId, displayResponse } = resolveReviewResponse(
    answer.response,
    structured?.mode === "exact_option" ? structured.selectedOptionId : undefined,
  );
  const selected = options.find((option) => option.id === selectedId);
  const correctId = structured?.mode === "exact_option" ? structured.correctOptionId : undefined;
  const correct = options.find((option) => option.id === correctId);
  const segment = context?.segment;
  const segmentMedia = segment ? media.get(segment.assetId) : undefined;
  const verdict = !reviewUnlocked
    ? "Saved"
    : isDictation && answer.score !== null
      ? `${Math.round(answer.score * 100)}% accuracy`
      : answer.is_correct === true
        ? "Correct"
        : answer.is_correct === false ? "Incorrect" : "Self-check";

  return (
    <>
      {context?.part && <PartContext part={context.part} media={media} />}
      <article className="space-y-4 rounded-xl border bg-card p-5 sm:p-6">
        <div className="flex items-baseline justify-between gap-4">
          <h3 className="font-semibold">{isDictation ? "Segment" : "Item"} {context?.position ?? index + 1}</h3>
          <span className="text-sm text-muted-foreground">{verdict}</span>
        </div>
        <div className="space-y-2 whitespace-pre-wrap text-sm leading-6">
          {context?.prompt && context.prompt !== context.stem && <p>{context.prompt}</p>}
          {context?.stem && <p className="font-medium">{context.stem}</p>}
          {context?.sourceSentence && <p>{context.sourceSentence}</p>}
          {context?.guidance && <p className="text-muted-foreground">{context.guidance}</p>}
          {reviewUnlocked && !context && <p className="text-muted-foreground">The original question is unavailable for this saved result.</p>}
        </div>
        {segment && <div className="space-y-2">
          <p className="text-sm text-muted-foreground">Recording segment {segment.startMs / 1000}–{segment.endMs / 1000} seconds</p>
          <ReviewMedia
            kind="audio"
            label="Segment recording"
            assetId={segment.assetId}
            src={segmentMedia?.url}
            expiresAt={segmentMedia?.expiresAt}
            fragment={`#t=${segment.startMs / 1000},${segment.endMs / 1000}`}
          />
        </div>}
        <dl className="grid gap-4 border-t pt-4 text-sm leading-6 sm:grid-cols-2">
          <div>
            <dt className="font-medium">Your response</dt>
            <dd className="whitespace-pre-wrap">{selected ? <ReviewOption option={selected} media={media} /> : displayResponse}</dd>
          </div>
          {(dictation?.transcript || correctId || structured?.mode === "normalized_text" ||
            (structured?.mode === "self_check" && structured.modelAnswers.length > 0)) && (
            <div>
              <dt className="font-medium">{isDictation ? "Transcript" : structured?.mode === "self_check" ? "Model answers" : "Accepted answer"}</dt>
              <dd className="whitespace-pre-wrap">
                {correct ? <ReviewOption option={correct} media={media} /> : correctId}
                {dictation?.transcript}
                {structured?.mode === "normalized_text" && structured.acceptedAnswers.join(" / ")}
                {structured?.mode === "self_check" && structured.modelAnswers.map((text, i) => <p key={i}>{text}</p>)}
              </dd>
            </div>
          )}
        </dl>
        {dictation && <ul className="flex flex-wrap gap-2 text-xs" aria-label="Saved word feedback">
          {dictation.diff.map((entry, wordIndex) => (
            <li className="rounded-md bg-muted px-2 py-1" key={wordIndex}>
              {entry.type === "correct" ? entry.expected : entry.type === "missing" ? `Missing: ${entry.expected}`
                : entry.type === "extra" ? `Extra: ${entry.response}` : `${entry.response} → ${entry.expected}`}
            </li>
          ))}
        </ul>}
        {structured?.mode === "self_check" && structured.rubric && <div className="text-sm">
          <h4 className="font-medium">Rubric</h4>
          <p className="whitespace-pre-wrap">{structured.rubric}</p>
        </div>}
        {explanation ? <p className="whitespace-pre-wrap text-sm">{explanation}</p> :
          reviewUnlocked && structured?.mode !== "self_check" && <p className="text-sm text-muted-foreground">No explanation was saved for this item.</p>}
      </article>
    </>
  );
}
