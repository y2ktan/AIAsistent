# Design

## Context

See `proposal.md` for motivation. Local RAG ingestion requires an OpenAI-compatible embedding endpoint from the saved agent configuration. The admin UI currently hides the provider credential and embedding fields in hosted mode, and ingestion marks a document failed without persisting extracted text when no embedder is available. Hosted synchronization currently uploads ready local documents and preserves dashboard-managed Knowledge Base entries; it has no import path.

ElevenLabs exposes a paginated Knowledge Base listing and a document-detail endpoint that returns extracted document content. The configured agent also exposes its attached Knowledge Base IDs, allowing import to be limited to documents attached to that agent.

## Goals / Non-Goals

**Goals:**
- Keep local embedding configuration manageable while hosted mode is selected, without exposing unrelated local STT, LLM, or TTS settings.
- Make embedding failures retryable from retained extracted text and provide a clear re-upload path for older failed records without text.
- Let admins explicitly import selected documents attached to the configured hosted agent into local RAG.
- Keep imported local copies distinct from application-owned hosted documents so existing outbound sync and cleanup cannot mutate imported sources.

**Non-Goals:**
- Continuous two-way mirroring or automatic remote edits/deletions.
- Importing every document in the ElevenLabs account or documents not attached to the configured agent.
- Editing ElevenLabs documents from the application.

## Decisions

### Separate imported-source ownership from outbound-sync ownership

Keep the existing hosted document ID fields exclusively for application-owned documents. Add separate local provenance fields for import source (provider, agent ID, document ID, and content hash) with a uniqueness constraint on the source identity. Existing records default to application-originated uploads.

This prevents imported IDs from entering current cleanup paths, makes repeated manual imports idempotent, and lets outbound synchronization select only application-originated documents. A repeated explicit import refreshes the same local record and its chunks; it never changes the hosted source. Deleting the local copy removes only local data.

### Import only attached, selected documents

Use the configured agent's attached Knowledge Base IDs to display importable items. Fetch the selected document's detail/content with the server-held ElevenLabs credential, normalize its returned HTML or text into safe plain text, enforce size and time bounds, then run local chunking and embedding. Do not patch the agent or its Knowledge Base during import. Documents with missing content, unsupported content, or unavailable embeddings fail visibly without becoming locally ready or changing the remote attachment.

The provider's list/detail API can supply names and extracted content; folders and records not attached to the configured agent are outside the import list. The API's `extracted_inner_html` is input data, not trusted markup.

### Preserve local text before embedding

Persist extracted text before the embedding request. If the embedder is unavailable or fails, keep the document in `failed` state with a sanitized cause and expose retry/reindex only when text is available. Existing failed rows with no retained text cannot be reconstructed; guide administrators to replace or re-upload those sources.

After a retry produces valid vectors, use the existing hosted-sync policy: only application-originated documents may sync outward, and only when that policy is enabled.

### Keep embedding controls visible in hosted mode

Move the embedding endpoint, model, and existing write-only provider credential outside the UI group hidden for hosted mode. Keep unrelated local speech controls hidden. The endpoint and model continue to be stored in the agent configuration, and the credential continues to use the existing encrypted, write-only storage path; leaving the credential blank preserves the saved value.

## Risks / Trade-offs

- [Remote content may be HTML or too large to import] -> Convert content to plain text without rendering it, enforce bounded response size/time, and report unsupported or oversized items without altering the source.
- [Imported and app-owned documents could be confused by existing cleanup] -> Store distinct provenance and filter the outbound list and delete cleanup by ownership type; add tests proving imported source IDs never enter those paths.
- [Embedding configuration may be incomplete or incompatible with the local vector dimension] -> Validate the endpoint and vector shape before marking a document ready; retain failed text for retry and surface an actionable configuration error.
- [Manual imports become stale after remote edits] -> Treat imported content as a snapshot and refresh only on a new explicit import; do not silently mirror changes or deletions.

## Migration Plan

1. Add nullable import provenance columns and a uniqueness constraint for provider/agent/document source identity. Existing rows remain application-originated and keep their current hosted-sync ownership.
2. Deploy server changes that read the new provenance and preserve extracted text during embedding failures; deploy the admin controls and import UI.
3. Configure the local embedding endpoint/model and provider credential in hosted mode. Retry failed rows that have retained text; replace or re-upload older failed rows whose text was not retained.
4. Import selected attached hosted documents as needed. Verify local readiness and hosted sync status independently.

Rollback disables the import UI and endpoint while leaving imported local records and provenance intact. Do not delete the new columns or imported records during rollback; older code can ignore the additive fields.
