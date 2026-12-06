# Tasks

## 1. Hosted Embedding Configuration and Retry

- [x] 1.1 Keep the embedding endpoint, model, and existing write-only provider credential visible and editable in hosted mode while local speech settings remain hidden; verify the admin UI tests cover hosted-mode save behavior and retaining a blank credential.
- [x] 1.2 Persist extracted text before embedding, expose retry indexing for failed documents that retain text, and show re-upload guidance for older failed records without text; verify with focused Go RAG/API tests and admin UI tests.
- [x] 1.3 Update the RAG documentation with hosted-mode embedding setup and retry/re-upload behavior; verify the documented steps match the admin UI.

## 2. Hosted Knowledge Base Import

- [x] 2.1 Add document-origin and hosted-source provenance fields with a migration and persistence coverage; verify existing documents default to application-originated and repeated provider/agent/document identities are unique.
- [x] 2.2 Add admin-only discovery of Knowledge Base documents attached to the configured agent and bounded retrieval of selected document content; verify pagination, authorization, sanitized provider errors, and supported content fixtures with API tests.
- [x] 2.3 Import selected content through local text normalization, chunking, and embedding; make explicit re-import refresh the same local record without changing the remote source, and verify ready/failed states and idempotency with Go tests.
- [x] 2.4 Update outbound synchronization and deletion cleanup to use application-owned provenance only; verify imported records are never pushed back or remotely deleted and existing app-owned sync behavior remains intact.

## 3. Admin Import Experience

- [x] 3.1 Add an explicit picker for documents attached to the configured hosted agent, with per-document import progress, status, and actionable errors; verify selection, retry/import, and already-imported states in focused admin UI tests.
- [x] 3.2 Document manual import scope, snapshot/re-import behavior, local-only deletion, and embedding prerequisites in the README; verify it distinguishes inbound import from existing outbound synchronization.

## 4. Integration Verification

- [x] 4.1 Run `cd server && go test ./internal/api ./internal/rag`, the focused web admin tests, and `openspec validate hosted-rag-import-and-embedding-config --strict`; resolve any regressions before archiving.
