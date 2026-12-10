# Design

## Context

See `proposal.md` for motivation. The current hosted Knowledge Base import retrieves extracted content and creates a local RAG snapshot. Outbound synchronization creates hosted text documents only from locally ready application documents. Hosted document discovery already filters to entries attached to the configured agent, and hosted agent updates preserve unrelated Knowledge Base entries.

ElevenLabs exposes a source-file-URL endpoint for file-type Knowledge Base documents and a multipart file-creation endpoint. Text and URL entries do not have a downloadable original file. Existing local upload validation supports PDF, Markdown, plain text, and DOCX and enforces size and file-signature checks.

## Goals / Non-Goals

**Goals:**
- Reuse existing hosted-agent authorization and attachment validation.
- Keep provider credentials and signed source URLs out of durable application state.
- Keep direct hosted-file records distinct from local RAG documents and from local-sync cleanup ownership.
- Make upload and attachment state recoverable without creating duplicate hosted documents on an ambiguous provider response.

**Non-Goals:**
- Downloading original binaries for hosted text or URL entries.
- Creating local extracted text, chunks, embeddings, or pgvector records for direct uploads.
- Automatically mirroring subsequent hosted file edits or deleting direct uploads when application RAG sync is disabled.

## Decisions

### Download through an authenticated server route

Add an admin-only download route that first confirms the document is attached to the configured agent and is file-type. Request the provider's short-lived source-file URL server-side, validate it as a safe HTTPS destination, and stream the bytes to the administrator with a sanitized provider-reported filename. This avoids returning a provider credential or persisting a signed URL in browser or application state. Text and URL entries return an explicit unavailable response rather than an extracted-text substitute.

### Upload original bytes directly to ElevenLabs

Add a separate hosted-file upload action and route. Validate the incoming file's size and signature with the existing upload rules, then forward the original bytes as multipart to ElevenLabs. Do not invoke local extraction, chunking, embedding, or local RAG persistence. Keep the action available when application RAG sync is disabled; it is an explicit hosted operation and does not change that setting.

After provider creation, add the returned document ID to the configured agent's Knowledge Base using the existing additive agent-update pattern, `usage_mode: "auto"`, and hosted RAG configuration. Preserve existing dashboard-managed and locally synchronized entries, then verify the attachment and provider indexing state before reporting the upload as ready.

### Keep direct-upload ownership separate

Persist a small direct-upload record keyed by hosted agent and provider document ID, including safe display metadata and operation status. Keep it separate from `rag` document rows and from the identifiers used by local-document sync cleanup. The local sync toggle must not detach or delete these files; the metadata supports attachment verification, status display, and retries without retaining the source bytes or creating a local index.

Persist a creation intent before calling the provider. Once the provider returns an ID, persist it before attachment or indexing so retries can target that same ID. If the create request has an ambiguous outcome and no ID was received, do not automatically issue another create based on a matching filename alone; report an unresolved upload for reconciliation rather than risk duplicates or adopting an unrelated dashboard document.

## Risks / Trade-offs

- [The provider's signed source URL may expire or point to an unsafe destination] -> Fetch it immediately on the server, require HTTPS, reject credentials and private/reserved destinations, constrain redirects, and enforce response size and time limits.
- [Provider creation succeeds but the response is lost] -> Preserve the pre-call intent, mark the outcome unresolved, and avoid automatic duplicate creation or adoption based only on names.
- [A direct file is created but agent attachment or RAG indexing fails] -> Persist the returned hosted ID and a non-ready status; retry attachment/indexing against that ID and report readiness only after provider verification.
- [Administrators may expect direct uploads to be removed with local sync] -> Keep the lifecycle separate and state in the admin UI that these uploads remain hosted when local RAG synchronization is disabled.

## Migration Plan

1. Add an additive persistence migration for direct hosted-upload metadata and operation state; existing local document ownership and sync behavior remain unchanged.
2. Deploy server routes and provider operations, followed by the admin upload/download controls and status/error states.
3. Verify that downloads are limited to attached file-type documents, direct uploads reach hosted RAG without local RAG records, and disabling local sync preserves direct uploads.
4. On rollback, disable the new routes and UI but retain metadata and hosted documents. Do not remove hosted files automatically; older application versions may continue to see them as unmanaged Knowledge Base entries.
