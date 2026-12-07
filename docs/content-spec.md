# Content Specification

## Principle

Content should be data-driven. Adding a new exercise should not require code changes when the exercise type already exists.

## Canonical import format

Example Dictation content file:

```json
{
  "courseSlug": "b1-preliminary",
  "skillCode": "LISTENING",
  "exerciseType": "dictation",
  "slug": "listening-dictation-001",
  "title": "Listening Dictation 001",
  "instructions": "Listen and type what you hear.",
  "source": {
    "provider": "original",
    "sourceUrl": null,
    "permissionStatus": "owned"
  },
  "audio": {
    "objectKey": "courses/b1-preliminary/LISTENING/listening-dictation-001/audio/2d4f8c1a-7e5b-4d9a-9f3c-8b1e6a2d5e9.mp3"
  },
  "items": [
    {
      "position": 1,
      "startMs": 10000,
      "endMs": 16000,
      "transcript": "I went to the museum yesterday.",
      "scoring": {
        "mode": "word_accuracy",
        "ignoreCase": true,
        "ignorePunctuation": true
      }
    }
  ]
}
```

## Provenance

Every externally sourced exercise must retain provenance metadata:

- provider;
- source URL/reference;
- permission/copyright status;
- attribution text where required.

Do not assume that publicly accessible exam material is automatically reusable.

## Audio rules

- canonical format: MP3 or another browser-supported compressed audio format;
- normalized sample rate where practical;
- store duration metadata;
- no audio blobs in Git;
- no base64 audio in PostgreSQL.

## Dictation answer rules

Store the canonical transcript as the answer key.

### Optional study transcript

After publishing a dictation, its authorized teacher or an administrator can choose **Publish study transcript** in the exercise editor and confirm permission to share the wording. Publication validates one approved study line per exercise item, in order, against the current revision. The study material supports optional speaker labels. Editing and republishing the exercise requires approving the new revision for study.

For the tracked B1 pilot, apply the migrations and run `pnpm seed:content --publish-study` against the intended development environment. The operator command validates the existing seed recording and publishes the study copy for that revision. **Pause study preview** closes access to that revision's study workspace. Completed results stay in history.

The full transcript tab serves published study lines. Each private grading key remains in `answer_keys`. An independent sentence check returns a cue and markings on the learner's own words. A first-check match requires an exact normalized word sequence. The exercise summary divides first-check matches by the number of practice sentences, including unresolved lines.

### Whole-exercise grading

Grading should normalize at least:

- Unicode normalization;
- whitespace;
- case;
- punctuation according to scoring configuration.

MVP score:

`correct normalized words / expected normalized words`

Also return structured error positions for:

- missing words;
- extra words;
- substituted words.

## Adding future exercise types

Each exercise type should define:

- schema for item content;
- answer schema;
- grading/scoring function;
- renderer;
- tests.

Do not put type-specific scoring into one giant `exercise.ts` file.

## Multi-exercise structured format

Non-dictation exercises (`vocab_deck`, `grammar_lesson`, `grammar_bank`, `reading_test`, `listening_test`) share a canonical JSON contract validated by `structuredExerciseImportSchema` in `src/features/exercises/contracts/schemas.ts`, with original reference examples under `src/features/exercises/contracts/fixtures/`.

Key invariants:

- **Skill alignment**: `vocab_deck` targets `VOCABULARY`; `grammar_lesson` and `grammar_bank` target `GRAMMAR`; `reading_test` targets `READING`; `listening_test` targets `LISTENING`.
- **Parts and stable keys**: Every exercise contains ordered `parts` (`partKey`, `position` starting at 1, `stimulus`) and ordered `items` (`stableKey`, `partKey`, `position` starting at 1, `itemKind`, `content`, optional `sourceRef`). Re-importing an unpublished draft via `importExerciseDraft` preserves exercise, part, and item UUIDs so historical attempts remain intact.
- **Private answer keys**: `question` (`exact_option`, `normalized_text`) and `self_check` (`modelAnswers`) items carry an `answerKey` stored exclusively in `answer_keys`. `study_card` and `theory_block` items never carry answer keys.
- **Private R2 media**: Audio uses `courses/<course>/<skill>/<slug>/audio/<uuid>.<mp3|wav>` (`MAX_UPLOAD_BYTES = 10 MiB`). Images (such as Listening Part 1 picture choices) use a separate closed allowlist (`image/png`, `image/jpeg`, `image/webp`, `MAX_IMAGE_UPLOAD_BYTES = 5 MiB`) under `courses/<course>/<skill>/<slug>/images/<uuid>.<png|jpg|webp>`, linked relationally via `exercise_media_links` and served exclusively via short-lived presigned URLs.
- **Study vs. scored progress**: Flashcard and theory completion is persisted in `study_completions` and kept separate from scored `attempts` accuracy.
- **Operator workflow**:
  - `pnpm content:validate <file.json> [--actor <profile-uuid>]` — dry-run schema, skill, and media validation;
  - `pnpm content:import <file.json> --actor <profile-uuid>` — atomic idempotent draft upsert;
  - `pnpm content:publish <exercise-uuid> --actor <profile-uuid>` — validates permissions, structure, keys, and live R2 HEAD checks before publishing.

