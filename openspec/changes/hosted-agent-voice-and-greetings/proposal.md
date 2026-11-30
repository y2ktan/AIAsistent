# Proposal

## Why

The hosted ElevenLabs agent currently uses the voice configured in its dashboard, even when administrators assign provider-specific voices to languages in the application. Administrators also cannot customize the opening greeting by language, making the first spoken message inconsistent with their language setup.

## What Changes

- Apply the configured ElevenLabs voice for the language of hosted replies, falling back to the configured default-language voice when a language has no voice assignment. If neither language has an application voice, preserve the hosted agent's existing voice.
- Let administrators optionally configure an opening greeting for each supported language. Select the greeting for the configured default language when a hosted session starts; if it is blank, use the English greeting.
- Preserve the existing hosted greeting when no English greeting has been configured, for compatibility.
- Keep provider model, turn-taking, and other dashboard-owned settings unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `voice-language-support`: Extend per-language voice assignments and optional localized greetings to hosted sessions, with the configured default voice and English greeting as their respective fallbacks.
- `elevenlabs-hosted-conversation`: Apply configured voices and the default-language opening greeting without changing unrelated dashboard-owned settings or exposing credentials.

## Impact

- `server/internal/api`: persisted voice-language settings, hosted agent synchronization, and authenticated conversation-session configuration.
- `web/src/app/admin/page.tsx`: greeting fields alongside the existing per-language voice controls.
- Voice-language and hosted-conversation API, UI, and synchronization tests; an additive database migration for persisted greeting text.
