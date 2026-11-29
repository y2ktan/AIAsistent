# Proposal

## Why

The admin RAG uploader currently shows only a generic “Uploading & Indexing...” state while each file is sent and processed, leaving administrators unable to tell whether a large document is still progressing or stalled. Provide visible upload and server-reported processing percentages so the ingestion lifecycle is clear and failures remain distinguishable from ongoing work.

## What Changes

- Show per-file upload progress and backend-reported processing progress in the RAG admin interface.
- Keep progress visible through extraction, chunking, embedding, and indexing, including uploads that are processed sequentially.
- Apply progress feedback to new document uploads and failed-PDF replacement uploads.
- Preserve existing success, failure, and document-status behavior.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `rag-document-knowledge`: Define observable upload and server-reported processing progress during document ingestion and replacement.

## Impact

- Admin RAG upload UI in `web/src/app/admin/page.tsx`.
- Document upload and failed-PDF replacement API handlers and ingestion processing in the Go server.
- The upload transport must expose client-side byte progress and communicate backend processing updates while ingestion runs; existing success and error responses remain intact.
