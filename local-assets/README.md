# Local test assets

Real audio files for the test suites live here. **This directory's contents are
gitignored** — audio must never enter the repository (see `AGENTS.md` section 3), so the
files here are treated as local-only inputs.

## Where to put the sample MP3

```text
local-assets/audio/sample.mp3
```

Any browser-playable MP3 works. Nothing about the filename matters: the server derives the
object key's extension from the validated MIME type, not from the name you upload.

Keep it small — a few seconds, comfortably under 1 MB. It is uploaded to the real R2 bucket
on every E2E run, and the upload size limit is 10 MiB.

## Why tests do not just commit a fixture

Two reasons:

1. `AGENTS.md` forbids audio in Git, and a 30 KB MP3 is still an audio blob in history
   forever once committed.
2. Committing a fixture would hide the most interesting part of the pipeline. The E2E suite
   performs a genuine presigned `PUT` to R2, so the file exercises the real upload path
   rather than skipping straight to the playback path.

Until a real MP3 is supplied, the suites synthesise a short WAV in-process. That covers the
same code path but not the MP3 byte path, which is why a real file is still worth having.

## Overriding the path

Set `E2E_SAMPLE_AUDIO` to point at a file elsewhere:

```text
E2E_SAMPLE_AUDIO=D:/some/where/sample.mp3
```
