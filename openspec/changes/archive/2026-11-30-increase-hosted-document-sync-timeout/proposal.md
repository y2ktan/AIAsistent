# Proposal

## Why

Hosted Knowledge Base synchronization currently uses a 10-second HTTP client timeout, even though the document-sync operation has a 60-second deadline. Larger documents can therefore fail during upload or indexing while smaller documents succeed.

## What Changes

- Give hosted document synchronization requests a longer, bounded timeout aligned with the document-sync operation deadline.
- Keep the timeout change scoped to hosted document synchronization; do not change voice-session token, agent configuration, or other ElevenLabs request timeouts.
- Preserve partial-sync reporting and per-document retry behavior when a request still fails or reaches its deadline.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `elevenlabs-hosted-conversation`: Require bounded hosted document synchronization timeouts that do not prematurely terminate requests within the operation's allowed deadline.

## Impact

- `server/internal/api/elevenlabs_knowledge.go` and hosted HTTP client construction in `server/internal/api/elevenlabs_agent.go`.
- Hosted document synchronization tests and the `elevenlabs-hosted-conversation` specification.
- No database, browser API, or provider configuration changes.
