# Tasks

## 1. Read Hosted Language Presets

- [x] 1.1 Add an admin-only endpoint that reads the configured hosted agent's language preset codes and assigned voice IDs using the server-held credential, returning only those fields; verify with API tests for successful reads, missing configuration, provider failures, and non-admin access using `cd server && go test ./internal/api -run 'Test.*Hosted.*Language|Test.*VoiceLanguages'`.

## 2. Import Presets Into the Admin Draft

- [x] 2.1 Add and test a frontend merge helper that appends only catalog-recognized missing languages with the hosted ElevenLabs voice ID when present and an empty greeting, while preserving existing rows, provider assignments, greetings, default language, and local-only languages; verify with focused voice-language unit tests.
- [x] 2.2 Add the hosted-language import button to the Voice languages editor, merge successful results into the current draft, and show added, unsupported, no-op, and failure notices without saving automatically; verify with focused admin UI tests.
- [x] 2.3 Verify imported rows persist only after Save Voice Languages and that the existing validation, hosted synchronization, and audit behavior still applies; verify with focused API and UI tests.

## 3. Integration Validation

- [x] 3.1 Run `openspec validate sync-hosted-agent-languages-from-elevenlabs --strict` and the focused server and web test suites; resolve any failures before implementation is considered complete.
