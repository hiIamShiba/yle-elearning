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
