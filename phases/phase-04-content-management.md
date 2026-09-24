# Phase 04 — Content Management

## Objective

Make the platform usable by a teacher without requiring code changes for every new Dictation exercise.

## Scope

Implement teacher/admin pages for:

- course list/edit;
- skill assignment;
- exercise list;
- create Dictation exercise;
- edit Dictation exercise;
- upload audio through R2;
- define segments;
- define transcript/answer key;
- publish/unpublish;
- preview as teacher.

Also implement JSON import validation using `docs/content-spec.md`.

## Recommended workflow

```text
Create exercise metadata
        ↓
Upload audio to R2
        ↓
Create/edit segments
        ↓
Enter transcript
        ↓
Validate
        ↓
Preview
        ↓
Publish
```

## Bulk import

Provide a server-side script:

```text
pnpm content:validate path/to/file.json
pnpm content:import path/to/file.json
```

The import process must be idempotent or fail safely. Do not create duplicate exercises on accidental re-run.

## Validation

Validate:

- referenced course exists;
- skill exists;
- exercise type is supported;
- positions are unique and contiguous where required;
- segment start/end are valid;
- transcript is non-empty;
- audio object key exists before publishing;
- source/provenance metadata exists.

## Permissions

- student: no content mutation;
- teacher: only authorized content;
- admin: all content.

## Acceptance criteria

- teacher can create and publish a Dictation exercise from the browser;
- student can see published content;
- unpublished content is hidden from students;
- republishing works without duplicate rows;
- invalid audio/segment/transcript configuration cannot be published;
- JSON import produces the same valid domain records as manual creation;
- tests cover role boundaries.

## Non-goals

- rich waveform editor;
- automatic transcript generation;
- bulk CSV editing;
- AI content generation.
