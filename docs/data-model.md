# Core Data Model

## 1. Tables

### profiles

```text
id UUID PK -> auth.users.id
role TEXT NOT NULL CHECK (role IN ('student', 'teacher', 'admin'))
display_name TEXT
created_at TIMESTAMPTZ
updated_at TIMESTAMPTZ
```

### courses

```text
id UUID PK
slug TEXT UNIQUE
name TEXT
level TEXT NULL
description TEXT NULL
is_published BOOLEAN
created_at TIMESTAMPTZ
updated_at TIMESTAMPTZ
```

### skills

```text
id UUID PK
code TEXT UNIQUE
name TEXT
```

Suggested initial rows:

```text
LISTENING
READING
WRITING
SPEAKING
VOCABULARY
GRAMMAR
```

### course_skills

```text
course_id UUID FK -> courses.id
skill_id UUID FK -> skills.id
PRIMARY KEY (course_id, skill_id)
```

### exercises

```text
id UUID PK
skill_id UUID FK -> skills.id
slug TEXT
external_code TEXT NULL
title TEXT
exercise_type TEXT
instructions TEXT NULL
difficulty TEXT NULL
settings JSONB
is_published BOOLEAN
created_by UUID FK -> profiles.id
created_at TIMESTAMPTZ
updated_at TIMESTAMPTZ
source_provider TEXT NOT NULL DEFAULT 'original'
source_url TEXT NULL
permission_status TEXT NOT NULL DEFAULT 'unknown'
  CHECK (permission_status IN
    ('owned', 'licensed', 'permission-granted', 'reference-only', 'unknown'))
UNIQUE (skill_id, slug, exercise_type)
```

`permission_status` defaults to `unknown`, not `owned`: a default that asserts rights were cleared
produces a row claiming a legal conclusion nobody reached. Existing rows backfilled to `unknown`,
which is correct — they carry no recorded provenance. Phase 04 enforces this column.

The former `UNIQUE (skill_id, slug)` allowed multiple exercises per skill with distinct slugs,
but not the same slug for different exercise types. Including `exercise_type` allows that pair
while still forbidding a duplicate `(skill_id, slug, exercise_type)`.

### exercise_items

```text
id UUID PK
exercise_id UUID FK -> exercises.id
position INTEGER
prompt TEXT NULL
content JSONB
media_segment_id UUID NULL
created_at TIMESTAMPTZ
UNIQUE (exercise_id, position)
```

### answer_keys

```text
id UUID PK
exercise_item_id UUID UNIQUE FK -> exercise_items.id
answer JSONB
scoring_config JSONB
created_at TIMESTAMPTZ
updated_at TIMESTAMPTZ
```

Do not query answer keys from a student-facing request.

### media_assets

```text
id UUID PK
provider TEXT NOT NULL DEFAULT 'r2'
object_key TEXT NOT NULL UNIQUE
mime_type TEXT
upload_state TEXT NOT NULL DEFAULT 'pending' CHECK (upload_state IN ('pending', 'ready'))
duration_ms INTEGER NULL
size_bytes BIGINT NULL
metadata JSONB
created_by UUID FK -> profiles.id
created_at TIMESTAMPTZ
```

The row is created when the upload is signed, before the bytes exist, so `upload_state`
separates "key minted, object may not be there yet" from "confirmed present". `object_key`
is `NOT NULL` because the server always mints the key it stores; a client never supplies
one. `size_bytes` stays nullable for the same reason `upload_state` exists — the real size
is only known once the object can be HEADed.

### media_segments

```text
id UUID PK
media_asset_id UUID FK -> media_assets.id
start_ms INTEGER
end_ms INTEGER
position INTEGER NULL
metadata JSONB
```

Constraint: `end_ms > start_ms`.

### enrollments

```text
id UUID PK
user_id UUID FK -> profiles.id
course_id UUID FK -> courses.id
status TEXT
created_at TIMESTAMPTZ
UNIQUE (user_id, course_id)
```

### attempts

```text
id UUID PK
user_id UUID FK -> profiles.id
exercise_id UUID FK -> exercises.id
started_at TIMESTAMPTZ
submitted_at TIMESTAMPTZ NULL
score NUMERIC NULL
max_score NUMERIC NULL
metadata JSONB
```

### attempt_answers

```text
id UUID PK
attempt_id UUID FK -> attempts.id
exercise_item_id UUID FK -> exercise_items.id
response JSONB
is_correct BOOLEAN NULL
score NUMERIC NULL
feedback JSONB NULL
answered_at TIMESTAMPTZ
UNIQUE (attempt_id, exercise_item_id)
```

### Independent dictation study

`dictation_study_revisions` and `dictation_study_lines` hold opted-in study material. An open `dictation_practice_sessions` row identifies the learner, exercise revision and optional original result for a review run. Its `dictation_practice_items` preserve the draft, first and latest checks, and reveal and replay evidence. A monotonically increasing session revision protects concurrent draft saves. Check receipts deduplicate retried requests.

Finishing an initial run records a completed independent attempt, exercise completion and immutable summary in `dictation_practice_results` together. Finishing a missed-sentence review stores its own summary on the review session. History reads the original saved result even after the learner loses course access.

### Saved answer reviews

Grading writes private per-item feedback to `attempt_item_reviews.feedback` in the same transaction that finalizes the attempt. New reviews can include the original question, exercise position, choices, shared part stimulus and media identifiers. Dictation reviews retain the transcript and word-level differences. Vocabulary reviews use the options generated for the learner's round. Media identifiers are resolved to short-lived URLs under the current session when a review opens.

The saved result page checks ownership, completion and review release before loading this context. A legacy review can use verifiable text from the matching published revision. When original context is missing, the page preserves the saved response and grading evidence.

## 2. Ownership and authorization

Students can read only their own:

- profile;
- enrollments;
- attempts;
- attempt answers.

Students can read published course/skill/exercise content but not answer keys.

Teachers can manage content they are authorized to manage.

Admins can manage all application content.

Enforce these rules with RLS plus server-side authorization.

## 3. Why answer keys are separate

If answer keys live in the same payload fetched for the exercise, a student can inspect them in browser developer tools. Keep answer keys server-only and perform grading on the server.
