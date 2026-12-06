# Proposal

## Why

Hosted mode currently hides the local embedding settings even though local RAG uploads still require an embedding provider. This leaves uploaded documents failed and ineligible for hosted sync, while documents added directly to ElevenLabs cannot be brought into the application's local RAG workspace.

## What Changes

- Keep local embedding configuration available to administrators in hosted mode without exposing unrelated backend speech settings.
- Preserve extracted document text when embedding is unavailable and provide an administrator retry path after embedding configuration is corrected.
- Add an explicit import action for selected documents attached to the configured ElevenLabs agent, indexing imported content in local RAG.
- Track imported document provenance separately from application-owned hosted documents so imports are not automatically pushed back to ElevenLabs and local deletion never deletes the remote source.
- Preserve the existing additive application-to-hosted synchronization behavior.

## Capabilities

### New Capabilities

### Modified Capabilities
- `rag-document-knowledge`: Make embedding setup and failed-ingestion recovery usable in hosted mode, and add explicit import of hosted Knowledge Base documents into local RAG.

## Impact

- Admin configuration and RAG document workflows in `web/src/app/admin/page.tsx`.
- Embedding setup and local document ingestion/reindexing in `server/internal/api/handlers.go` and `server/internal/rag/service.go`.
- Hosted Knowledge Base discovery, content retrieval, and import in `server/internal/api/elevenlabs_knowledge.go`.
- A database migration for imported-document provenance if needed; existing application-owned hosted sync ownership remains unchanged.
- ElevenLabs Knowledge Base list/detail API access using the existing encrypted provider credential.
