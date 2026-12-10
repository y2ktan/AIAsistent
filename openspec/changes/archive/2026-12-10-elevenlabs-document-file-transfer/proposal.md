# Proposal

## Why

Administrators can currently import hosted content only as a locally indexed snapshot, and application-to-hosted sync requires a locally indexed document. They need a way to retrieve original hosted files and upload files to the configured ElevenLabs agent without creating local RAG documents or embeddings.

## What Changes

- Add an administrator action to download original source files for file-type documents attached to the configured hosted agent. Clearly report when a hosted text or URL entry has no original file to download.
- Add direct file upload to the ElevenLabs Knowledge Base, attach the result to the configured agent, and use ElevenLabs-hosted RAG without local extraction, chunking, embeddings, or pgvector indexing.
- Track enough provider-side identity and upload state to safely reconcile direct uploads, while keeping these entries independent of local-document sync cleanup so disabling application RAG sync does not remove them.

## Capabilities

### New Capabilities

### Modified Capabilities
- `rag-document-knowledge`: Support original-file downloads from attached hosted documents and direct hosted file uploads that bypass local RAG indexing and persist independently of the local sync toggle.

## Impact

- Admin RAG document workflows and API routes in `web/src/app/admin/page.tsx` and `server/internal/api`.
- ElevenLabs Knowledge Base source-file URL, file creation, agent attachment, and provider RAG operations.
- Persistent metadata for app-created hosted files, kept separate from local RAG document and embedding records.
- Focused API, persistence, and admin UI tests; document the file-only download constraint and direct-upload lifecycle.
