# Tasks

## 1. Browser Input Selection

- [x] 1.1 Add permission-backed browser microphone discovery, an accessible picker, persistent selection, and a system-default option; verify `browser-audio-input.test.tsx` passes.

## 2. Voice Session Capture

- [x] 2.1 Apply the saved device selection to backend WebRTC and hosted-agent session startup while preserving default capture; verify hosted voice and RTC hook tests pass and TypeScript reports no errors.
- [x] 2.2 Disable microphone changes while connecting or in an active call and surface unavailable-device errors; verify the focused voice UI and hook checks pass.

## Workflow follow-up

- Sync the delta requirements into the main specs, then archive this change.
- Verify the archived change and main specs.
