# Tasks

## 1. Server Progress Reporting

- [x] 1.1 Add progress callbacks for extraction, chunking, embedding, and indexing, and emit measured phase/percentage events from the negotiated document upload and replacement paths; verify progress advances from real work and reaches completion only on success.
- [x] 1.2 Preserve the existing JSON behavior for clients that do not negotiate progress and retain current HTTP errors for failed uploads; verify both response paths with `cd server && go test ./internal/rag ./internal/api`.

## 2. Admin Upload Progress

- [x] 2.1 Add a multipart upload transport that reports byte transfer progress and consumes the server's structured progress stream, with focused tests for partial events, terminal results, and transport errors; verify with `cd web && npm test`.
- [x] 2.2 Show the active filename, upload percentage, processing phase and backend percentage for sequential new uploads and failed-PDF replacements; verify the UI stops progress on failure and retains existing success/error behavior with `cd web && npm test`.
