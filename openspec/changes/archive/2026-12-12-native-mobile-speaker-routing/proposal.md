# Proposal

## Why

Assistant replies are difficult to hear on phones when playback follows the handset receiver route. The existing browser control only mutes or unmutes audio, and browser output-device APIs cannot reliably switch a phone between its receiver and loudspeaker.

## What Changes

- Add installable iOS and Android clients alongside the existing website, with native audio-routing control for reliable handset receiver/loudspeaker switching during voice calls.
- Provide the route control in both backend WebRTC and hosted ElevenLabs sessions, without changing the existing website's browser-only behavior.
- Switch only between the built-in handset receiver and loudspeaker. Leave wired and Bluetooth audio routes under operating-system control, and restore the phone's default route when a call ends.
- Validate the current Next.js application and both WebRTC paths inside the proposed native shell before settling the wrapper and audio-bridge architecture.

## Capabilities

### New Capabilities

### Modified Capabilities
- `immersive-voice-ui`: Add an accessible mobile-call control for choosing handset receiver or loudspeaker.
- `webrtc-media-streaming`: Support reliable native output-route switching during backend WebRTC calls and restore the default route after the call.
- `elevenlabs-hosted-conversation`: Support the same native output-route control for hosted calls and restore the default route after the call.

## Impact

- Mobile packaging and native iOS/Android audio-session routing, likely through a native shell and bridge.
- `web/src/app/page.tsx`, `web/src/components/VoiceSessionRouter.tsx`, and the backend and hosted voice hooks.
- Existing Next.js standalone deployment and its authentication/session behavior inside a native WebView.
- Compatibility testing for call lifecycle, Bluetooth/wired route preservation, and both WebRTC implementations on iOS and Android.
