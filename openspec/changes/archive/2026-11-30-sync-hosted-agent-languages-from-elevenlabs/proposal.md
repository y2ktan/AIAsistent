# Proposal

## Why

Administrators can add a language to an ElevenLabs hosted agent, but the app's local Voice languages list is managed separately and does not discover that change. A manual inbound sync lets admins review and add hosted-supported languages locally without losing their existing voice, greeting, or default-language choices.

## What Changes

- Add an admin action that reads language preset codes and assigned voice IDs from the configured private ElevenLabs agent.
- Merge only recognized preset languages missing from the local Voice languages editor, including their assigned ElevenLabs voice when present; preserve existing local rows and settings and never remove local-only languages.
- Add imported rows to the editable form for review; persist them only when the administrator clicks the existing Save Voice Languages button.
- Report synchronization failures and preset codes that cannot be mapped to the application's language catalog.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `voice-language-support`: Allow administrators to import recognized language codes and their assigned hosted voice IDs from existing presets into the local editable supported-language list using an add-only, review-before-save flow.

## Impact

- `web/src/app/admin/page.tsx` and `web/src/lib/voice-languages.ts`: expose the manual import action and merge returned language presets into the editor without overwriting local values.
- `server/internal/api/router.go` and `server/internal/api/handlers.go`: add an admin-only endpoint that reads hosted preset codes and assigned voice IDs with the stored server-side ElevenLabs credential.
- `server/internal/api/elevenlabs_agent.go`: reuse the hosted-agent read path and language catalog mapping.
- `server/internal/api` and `web/src/__tests__`: test authorization, provider failures, add-only merge behavior, and save-after-review.
- ElevenLabs Agents API: read only preset codes and `overrides.tts.voice_id` from the configured agent's `conversation_config.language_presets`; no provider configuration is changed by this import.
