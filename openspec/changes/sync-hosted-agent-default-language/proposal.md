# Proposal

## Why

The admin page's default language currently affects backend voice modes only, so a hosted ElevenLabs agent can retain a conflicting language preference after an administrator changes the application default. Synchronizing that preference while hosted mode is active keeps the admin setting meaningful without taking over the agent's multilingual behavior.

## What Changes

- Synchronize the saved admin default language to the active hosted agent whenever hosted language settings are synchronized.
- Treat the value as a preferred/fallback language; preserve replies in other languages the hosted agent supports and leave its voice settings dashboard-managed.
- Save valid admin language settings locally even if the hosted update fails, and clearly report that the hosted sync failed so an administrator can retry.
- Do not update a configured hosted agent while the application is in cascaded or realtime mode.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `voice-language-support`: Extend the hosted language boundary so the admin default may guide hosted fallback/preference without applying backend runtime language selection, voice mappings, or notices.
- `elevenlabs-hosted-conversation`: Synchronize the admin default language to the hosted agent while preserving multilingual replies and dashboard-managed voice behavior.

## Impact

- `PUT /api/v1/admin/voice-languages` and the hosted-agent synchronization path in `server/internal/api`.
- Admin language save feedback in `web/src/app/admin/page.tsx`.
- Hosted-agent prompt/configuration synchronization and its tests.
- Hosted agent prompt synchronization; verify the preferred/fallback instruction preserves supported multilingual replies.
