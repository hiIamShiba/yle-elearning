# Phase 02 — Cloudflare R2 Audio Storage

## Objective

Implement secure audio storage using a private Cloudflare R2 bucket while keeping credentials server-side.

## Architecture

```text
Teacher/Admin browser
      │
      │ request upload URL
      ▼
Next.js server
      │
      │ verifies role + validates metadata
      ▼
R2 presigned PUT URL
      │
      ▼
Browser ──────────────► R2

Student browser
      │
      │ request playback URL
      ▼
Next.js server
      │
      │ verifies access
      ▼
R2 presigned GET URL
      │
      ▼
Browser ──────────────► R2
```

Cloudflare R2 supports S3-compatible access and presigned GET/PUT URLs. Browser-based access requires CORS rules. See the official docs:

- https://developers.cloudflare.com/r2/api/s3/presigned-urls/
- https://developers.cloudflare.com/r2/buckets/cors/

## Scope

Implement:

- server-side R2 S3 client;
- object-key builder;
- upload authorization;
- presigned PUT endpoint/action;
- post-upload metadata registration;
- presigned GET endpoint/action;
- CORS configuration documentation;
- MIME/size validation;
- tests for unauthorized access;
- media asset/segment CRUD support as needed.

## Object-key convention

Use deterministic application-owned paths:

```text
courses/{courseSlug}/{skillCode}/{exerciseSlug}/{assetType}/{uuid}.{ext}
```

Example:

```text
courses/b1-preliminary/LISTENING/listening-dictation-001/audio/2d...e9.mp3
```

The client may supply metadata but must not control arbitrary object paths.

## Presigned URL rules

- short expiry for student GET URLs;
- short expiry for upload PUT URLs;
- validate Content-Type when signing upload requests;
- never log secret credentials;
- never expose R2 access keys to browser bundles.

Cloudflare explicitly recommends treating presigned URLs as bearer tokens and configuring CORS for browser use.

## Acceptance criteria

- teacher/admin can upload an allowed audio file using direct-to-R2 upload;
- student with access can obtain a temporary playback URL;
- unauthorized student cannot obtain another protected object's URL;
- invalid MIME/size is rejected;
- private bucket remains private;
- audio plays in browser through returned URL;
- R2 credentials are server-only.

## Non-goals

- waveform editor;
- transcoding pipeline;
- automatic speech segmentation;
- public audio URLs.
