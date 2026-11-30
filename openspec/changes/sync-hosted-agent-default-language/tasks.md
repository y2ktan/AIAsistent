# Tasks

## 1. Hosted Prompt Language Policy

- [x] 1.1 Add the persisted default language to the server-managed hosted prompt as a preferred fallback instruction, and test that it does not instruct the agent to restrict supported multilingual replies; verify with `cd server && go test ./internal/api -run 'TestCompileHostedPrompt'`.
- [x] 1.2 Include the current default in hosted prompt synchronization regardless of Agent Skill sync settings, verify the hosted prompt update, and ensure the dashboard voice/language configuration is not overwritten; cover success, verification failure, and prompt retry with hosted API fixtures using `cd server && go test ./internal/api -run 'TestHosted.*Prompt|TestHosted.*Sync'`.

## 2. Admin Save and Sync Failure

- [x] 2.1 After saving valid voice-language settings, synchronize the hosted prompt only when `elevenlabs_agent` is active; serialize the hosted update and return an explicit partial-failure error while retaining saved local settings; test success, failure, and inactive-mode behavior with `cd server && go test ./internal/api -run 'TestVoiceLanguagesAdminAPI|TestHosted.*Language'`.
- [x] 2.2 Ensure the admin voice-language save notice tells administrators local settings were saved when hosted sync fails and points to the existing hosted synchronization action for retry; cover the error notice in an admin UI test with `cd web && npm test -- src/__tests__/admin-form-autofill.test.ts`.
- [x] 2.3 Update the hosted-agent README guidance to explain that the active hosted agent receives the admin default as fallback preference, multilingual replies and dashboard voice remain intact, and sync failures can be retried; verify the documented behavior matches the specs and admin UI.

## 3. Integration Verification

- [x] 3.1 Run the server API and language tests plus the relevant admin web tests, and resolve regressions with `cd server && go test ./internal/api ./internal/agent` and `cd web && npm test -- src/__tests__/admin-form-autofill.test.ts`.
- [ ] 3.2 With an authorized hosted-agent configuration, verify a changed default is used for unclear/unsupported-language fallback, another supported language still receives replies in that language, hosted voice remains unchanged, and an unavailable provider produces an explicit retryable sync failure.
