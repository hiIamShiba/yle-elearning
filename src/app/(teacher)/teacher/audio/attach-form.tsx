"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { attachMediaToItem } from "@/lib/media/actions";
import type { UploadCatalog } from "@/lib/media/register";
import { SelectField } from "./select-field";

/**
 * File one finished recording against one exercise item.
 *
 * Separate from `upload-form.tsx` because it is a different action with a different input: the upload
 * form creates the recording, this one decides which span of it an item plays. Keeping them apart
 * also keeps the `mediaAssetId` a teacher pastes explicit -- the id is the durable half of an upload's
 * answer, and inferring it from page state would mean a reload silently attaching something else.
 *
 * Like every other client component here, this calls a Server Action and nothing else.
 */
export function AttachForm({ catalog }: { catalog: UploadCatalog }) {
  const [mediaAssetId, setMediaAssetId] = useState("");
  const [exerciseItemId, setExerciseItemId] = useState(catalog.items[0]?.id ?? "");
  const [startMs, setStartMs] = useState("");
  const [endMs, setEndMs] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // The exercise title is needed once per item, and `catalog.exercises.find` inside the map would
  // scan the whole list for every item. Small either way; the map is the shape that does not get
  // slower as the catalog grows.
  const exerciseTitleById = new Map(catalog.exercises.map((exercise) => [exercise.id, exercise.title]));

  const items = catalog.items.map((item) => {
    const exerciseTitle = exerciseTitleById.get(item.exerciseId) ?? "(unknown exercise)";

    // Three things, because any two of them can collide and picking the wrong row attaches audio to
    // the wrong exercise with nothing downstream to report it:
    //
    // - the owning exercise, because `position` restarts at 1 in every exercise;
    // - the position within it;
    // - the leading characters of the prompt, which is the part a teacher actually recognises.
    //
    // The prompt is truncated because these are listbox options and an untruncated prompt makes the
    // dropdown unusable; the truncation is also why the row needs the other two names. The id suffix
    // is what makes the label unique when two items genuinely share an exercise title, a position
    // *and* a 60-character prompt prefix -- two options a teacher cannot tell apart are worse than a
    // long one, since nothing after the attach would ever reveal the mistake. Eight characters is
    // enough to separate them and short enough to stay readable.
    const label = item.prompt
      ? `${exerciseTitle} — item ${item.position}: ${item.prompt.slice(0, 60)} (${item.id.slice(0, 8)})`
      : `${exerciseTitle} — item ${item.position} (${item.id.slice(0, 8)})`;

    return { ...item, label };
  });

  /**
   * Every failure path funnels through here, and the clearing is the point.
   *
   * The same fix `upload-form.tsx` carries, for the same reason. `attach-status` and `attach-error`
   * are separate elements a later E2E asserts on independently, so a status left over from a
   * previous successful attach renders both at once: the screen says a segment was attached while
   * an error explains why the one just attempted was not. The reproduction is the obvious sequence
   * — attach successfully, clear the asset id, submit again — and the three local checks below all
   * return *before* the line that clears the status on the way to the action, so they were exactly
   * the paths that left it behind.
   */
  function fail(message: string) {
    setStatus(null);
    setError(message);
  }

  async function handleSubmit(formEvent: React.FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();

    if (mediaAssetId.trim() === "") {
      fail("Enter the media asset id from the upload above.");
      return;
    }
    if (exerciseItemId === "") {
      fail("Choose an exercise item.");
      return;
    }

    // Left blank on purpose: the action defaults `endMs` to the recording's own duration, which is
    // the right answer for a teacher attaching a whole file and is the one number they cannot know.
    // Only send a bound that was actually typed -- a `0` from an empty input would narrow the segment
    // to nothing and the action would refuse it with "the end must be after its start".
    const parsedStart = parseOptionalMs(startMs);
    const parsedEnd = parseOptionalMs(endMs);

    if (parsedStart === Number.NaN || parsedEnd === Number.NaN) {
      fail("The bounds must be whole numbers of milliseconds, or blank.");
      return;
    }

    setPending(true);
    setError(null);
    setStatus(null);

    try {
      const attached = await attachMediaToItem({
        mediaAssetId: mediaAssetId.trim(),
        exerciseItemId,
        ...(parsedStart === undefined ? {} : { startMs: parsedStart }),
        ...(parsedEnd === undefined ? {} : { endMs: parsedEnd }),
      });

      if (!attached.ok) {
        fail(attached.error);
        return;
      }

      setStatus(attached.segmentId);
    } catch {
      // Dropped rather than shown, for the reason `upload-form.tsx` gives: the underlying text is an
      // SDK or driver message that names hosts and tells the teacher nothing they can act on.
      fail("The recording could not be attached. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="attach-asset">Media asset id</Label>
        <Input
          id="attach-asset"
          data-testid="attach-asset"
          name="mediaAssetId"
          value={mediaAssetId}
          onChange={(event) => setMediaAssetId(event.target.value)}
          placeholder="00000000-0000-4000-8000-000000000000"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="attach-item">Exercise item</Label>
        <SelectField
          id="attach-item"
          data-testid="attach-item"
          name="exerciseItemId"
          value={exerciseItemId}
          onChange={(event) => setExerciseItemId(event.target.value)}
        >
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </SelectField>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="attach-start">Start (ms)</Label>
          <Input
            id="attach-start"
            name="startMs"
            type="number"
            min={0}
            step={1}
            value={startMs}
            onChange={(event) => setStartMs(event.target.value)}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="attach-end">End (ms)</Label>
          <Input
            id="attach-end"
            name="endMs"
            type="number"
            min={0}
            step={1}
            value={endMs}
            onChange={(event) => setEndMs(event.target.value)}
          />
        </div>
      </div>

      {/* As in `upload-form.tsx`: React text, never injected HTML. These messages carry an id the
          caller supplied, so they are caller-influenced by construction. */}
      {error ? (
        <p role="alert" data-testid="attach-error" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {status ? (
        <p data-testid="attach-status" className="text-sm">
          Media segment {status} attached.
        </p>
      ) : null}

      <Button type="submit" data-testid="attach-submit" disabled={pending} className="w-full">
        {pending ? "Attaching…" : "Attach"}
      </Button>
    </form>
  );
}

/**
 * A blank field means "not supplied", which is not the same as zero.
 *
 * `undefined` is the value that makes the action apply its own default -- `endMs` becomes the
 * recording's duration -- and `Number("")` is `0`, which would silently attach an empty span. `NaN`
 * is returned rather than swallowed so the caller can tell "the teacher typed nonsense" from "the
 * teacher typed nothing", and refuse the first with a message instead of uploading a zero-length
 * segment on their behalf.
 */
function parseOptionalMs(value: string): number | undefined {
  if (value.trim() === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}
