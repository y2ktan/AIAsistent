# Tasks

## 1. Persist and Edit Per-Language Greetings

- [x] 1.1 Add the optional greeting field to the voice-language model and API, with an additive reversible database migration and store round-trip coverage; verify with `cd server && go test ./internal/agent ./internal/api`.
- [x] 1.2 Add per-language greeting controls to the Admin voice-language card and cover save, blank greeting, and fallback copy in focused UI tests; verify with `cd web && npm test -- --run src/__tests__/voice-languages.test.ts src/__tests__/admin-form-autofill.test.ts`.

## 2. Synchronize Hosted Language Presets

- [x] 2.1 Merge configured voice IDs and localized greetings into matching existing hosted language presets, applying default-voice and English-greeting fallback while preserving unrelated dashboard settings; cover provider payloads and preservation with hosted API fixtures, verified by `cd server && go test ./internal/api -run 'TestHosted.*Language|TestHosted.*Prompt|TestCompileHostedPrompt'`.
- [x] 2.2 Extend voice-language save and hosted retry synchronization to report explicit partial failures while keeping saved local values; test inactive-mode behavior, provider failures, and retry success with `cd server && go test ./internal/api -run 'TestVoiceLanguagesAdminAPI|TestHosted.*Language|TestHosted.*Sync'`.

## 3. Verify Hosted Conversation Behavior

- [ ] 3.1 Verify with an authorized multilingual hosted agent that replies use matching configured voices, missing language voices fall back to the configured default (or retain the dashboard voice if no app voice is set), and opening greetings use the default-language text then English; confirm other dashboard settings and active calls remain unchanged. Pending: live-agent verification was declined; mocks cover payload behavior.
- [x] 3.2 Update hosted-mode documentation to describe per-language voice/greeting sync, the default-voice and English-greeting fallbacks, and dashboard-language prerequisites; verify the documented behavior matches the specs.
- [x] 3.3 Run `openspec validate hosted-agent-voice-and-greetings --strict` and the relevant server and web test suites after the integration changes.

## Workflow follow-up

- Complete and archive the in-progress `sync-hosted-agent-default-language` change before archiving this change; reconcile its hosted language-policy delta with the voice and greeting requirements here.
