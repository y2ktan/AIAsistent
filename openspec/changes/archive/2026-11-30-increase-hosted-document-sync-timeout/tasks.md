# Tasks

## 1. Scope hosted document request timeouts

- [x] 1.1 Add a dedicated bounded HTTP client for full and targeted hosted Knowledge Base synchronization, aligned with the operation deadline; add focused tests proving delayed document requests can complete within that budget while unrelated hosted requests retain their existing timeout.

## 2. Preserve synchronization failure behavior

- [x] 2.1 Add or update hosted document synchronization tests to verify operation-deadline cancellation, per-document failure reporting, and successful-document state preservation; run `cd server && go test ./internal/api -run 'Test.*Hosted.*(Document|Knowledge|RAG)'`.
