# Proposal

## Why

The voice client requests the browser's default microphone without offering an explicit input selector. When the operating-system default and desired USB microphone differ, the agent can capture the MacBook's built-in microphone instead.

## What Changes

- Add a browser microphone picker that lists available inputs after microphone permission is granted and remembers the selection.
- Use the selected device for both backend WebRTC and hosted-agent sessions, while retaining the browser default when no device is selected.
- Require ending the active call before changing the input device.

## Capabilities

### New Capabilities

### Modified Capabilities
- `immersive-voice-ui`: Add an accessible microphone input selector to the voice controls.
- `webrtc-media-streaming`: Use the selected microphone for backend and hosted audio capture.

## Impact

Affected code includes the voice UI, browser input-device enumeration and persistence, backend WebRTC capture constraints, and ElevenLabs hosted session setup. No server API or dependency changes are required.
