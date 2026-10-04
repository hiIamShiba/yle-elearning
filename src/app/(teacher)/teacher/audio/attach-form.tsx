"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { attachMediaToItem } from "@/lib/media/actions";
import type { UploadCatalog } from "@/lib/media/register";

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

  const items = catalog.items.map((item) => ({
    ...item,
    // The owning exercise is named in the option text. A flat list of `Item 1`, `Item 2` across
    // several exercises is a list where picking the wrong row attaches audio to the wrong exercise,
    // and nothing downstream would report the mistake. A nested `<optgroup>` would group them
    // properly, but the two names are concatenated here so the option reads identically whichever
    // browser renders it.
    label: item.prompt
      ? `Item ${item.position}: ${item.prompt.slice(0, 60)}`
      : `Item ${item.position}`,
    exerciseTitle:
      catalog.exercises.find((exercise) => exercise.id === item.exerciseId)?.title ??
      "(unknown exercise)",
  }));

  async function handleSubmit(formEvent: React.FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();

    if (mediaAssetId.trim() === "") {
      setError("Enter the media asset id from the upload above.");
      return;
    }
    if (exerciseItemId === "") {
      setError("Choose an exercise item.");
      return;
    }

    // Left blank on purpose: the action defaults `endMs` to the recording's own duration, which is
    // the right answer for a teacher attaching a whole file and is the one number they cannot know.
    // Only send a bound that was actually typed -- a `0` from an empty input would narrow the segment
    // to nothing and the action would refuse it with "the end must be after its start".
    const parsedStart = parseOptionalMs(startMs);
    const parsedEnd = parseOptionalMs(endMs);

    if (parsedStart === Number.NaN || parsedEnd === Number.NaN) {
      setError("The bounds must be whole numbers of milliseconds, or blank.");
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
        setError(attached.error);
        return;
      }

      setStatus(attached.segmentId);
    } catch {
      // Dropped rather than shown, for the reason `upload-form.tsx` gives: the underlying text is an
      // SDK or driver message that names hosts and tells the teacher nothing they can act on.
      setError("The recording could not be attached. Please try again.");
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
        <select
          id="attach-item"
          data-testid="attach-item"
          name="exerciseItemId"
          className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm"
          value={exerciseItemId}
          onChange={(event) => setExerciseItemId(event.target.value)}
        >
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.exerciseTitle} — {item.label}
            </option>
          ))}
        </select>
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
