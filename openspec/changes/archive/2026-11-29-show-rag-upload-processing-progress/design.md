# Design

## Context

See `proposal.md` for motivation. The admin page sends multipart requests for new RAG documents and failed-PDF replacements, then waits for one JSON response before updating the UI. The UI currently has a single busy state; the server processes and indexes documents before responding.

## Goals / Non-Goals

**Goals:**
- Report actual client-side byte transfer progress and server-originated ingestion progress independently.
- Keep existing upload and replacement outcomes, errors, and document lifecycle semantics.
- Support sequential multi-file uploads with progress clearly associated with the active file.

**Non-Goals:**
- Moving ingestion to a background job or changing document persistence and retry behavior.
- Reporting hosted Knowledge Base synchronization as part of local RAG indexing progress.
- Changing accepted formats, size limits, or validation.

## Decisions

- **Use an upload-capable browser transport and a streamed progress response.** Use `XMLHttpRequest` for multipart requests because it exposes byte-level upload events; use a structured newline-delimited response stream for server progress events and the terminal result. The existing JSON request path remains available to callers that do not request progress, avoiding a forced contract change for other clients.
- **Report progress from ingestion work, not elapsed time.** Add a progress callback/event source through the server ingestion pipeline. Emit phase and percentage updates as extraction, chunking, embedding, and indexing make measurable progress; do not generate a timer-based animation or claim completion before the terminal success response. The final successful event reports completion, while errors retain the current HTTP/error semantics.
- **Keep progress per document.** The current multi-file flow processes files sequentially. Display the active filename and its upload or processing phase/percentage; begin the next file only after the current file reaches a terminal result. This avoids presenting a misleading aggregate percentage across documents of different sizes.
- **Treat failures as terminal, not as 100%.** Stop progress updates for a failed document and show the existing error notice. Keep the existing document status and refresh behavior after success or failure.

## Risks / Trade-offs

- [Some processing stages may not expose fine-grained work units] → Report phase-level progress at real stage boundaries and add finer callbacks where the pipeline has measurable units, such as pages or chunks; never infer progress from elapsed time.
- [Streaming and upload progress handling can diverge across browsers or proxies] → Keep terminal HTTP status and existing JSON response behavior for non-progress callers; test the negotiated streaming path end-to-end and ensure the UI surfaces a stream/transport failure instead of appearing stuck.
- [Disconnects can occur after server processing has started] → Preserve normal request cancellation and server cleanup semantics; do not report success unless the terminal result is received.

## Migration Plan

1. Add server progress events behind explicit progress negotiation while retaining the existing JSON response path.
2. Update the admin uploader and replacement flow to consume upload events and server progress events, then display terminal results as today.
3. Roll back by disabling progress negotiation in the admin client; ordinary JSON upload behavior remains supported.
