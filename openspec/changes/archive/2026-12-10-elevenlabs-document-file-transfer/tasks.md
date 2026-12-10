# Tasks

## 1. Download hosted original files

- [x] 1.1 Add an authenticated admin endpoint that verifies agent attachment and file type, retrieves and safely streams the provider's source file, and verify attached, unattached, non-file, upstream-error, and unsafe-URL cases with focused API tests.
- [x] 1.2 Add a hosted-document download action with clear text/URL unavailability and error states, and verify it with focused admin UI tests and updated hosted-document documentation.

## 2. Upload directly to hosted Knowledge Base

- [x] 2.1 Add separate persistence and migration for direct-upload intent, provider ID, and status without local RAG document data, and verify migration and store behavior with persistence tests.
- [x] 2.2 Implement validated multipart upload, additive agent attachment, provider RAG indexing/verification, and retry against a known provider ID; ensure direct upload works with local sync disabled and does not create local RAG records, and verify with API tests including ambiguous provider outcomes.
- [x] 2.3 Add the hosted file uploader and upload status/error handling independent of the sync toggle, and verify it with focused admin UI tests and updated setup documentation.

## 3. Integration verification

- [x] 3.1 Run the focused Go API/RAG tests, the relevant web admin tests, and strict OpenSpec validation; resolve regressions and confirm direct uploads persist when local sync is disabled.
