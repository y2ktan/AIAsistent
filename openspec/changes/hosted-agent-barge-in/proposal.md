# Proposal

## Why

Hosted ElevenLabs sessions leave turn-taking to the provider, but the voice UI has no clear way for a user to take the floor while the agent is speaking. Natural voice barge-in, with a tap-to-silence fallback for situations where the microphone is echo-guarded, makes interruptions usable without claiming the app can cancel provider generation.

## What Changes

- Support provider-managed voice barge-in during hosted ElevenLabs sessions.
- Add a hosted-only tap-to-interrupt control that immediately mutes reply playback locally, keeps the call connected, and permits microphone speech when local output is silent and echo protection allows capture.
- Restore local playback when the provider reports that the agent has yielded; retain the existing persistent speaker mute as a separate control.
- Make clear that the tap control does not guarantee remote cancellation. Keep backend `cascaded` and `realtime` interruption behavior unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `elevenlabs-hosted-conversation`: Define provider-managed voice interruption and a one-shot local playback mute that lets the user take the floor without ending the hosted call.

## Impact

- Hosted voice session state and audio controls in `web/src/hooks/useHostedVoiceAgent.ts` and `web/src/app/page.tsx`.
- Existing hosted voice lifecycle tests in `web/src/__tests__/hosted-voice.test.tsx`.
- Hosted interruption guidance in `README.md` and `docs/native-mobile-audio-routing.md`, plus the existing hosted conversation capability spec.
- No new API, provider dependency, or backend conversation pipeline.
