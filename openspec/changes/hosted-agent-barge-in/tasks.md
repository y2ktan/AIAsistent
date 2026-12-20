# Tasks

## 1. Hosted interruption state and audio safety

- [x] 1.1 Add provider-managed interruption handling and a separate one-shot local playback mute to the hosted session; verify `hosted-voice.test.tsx` covers tap activation, provider yield restoring audio, non-yield retaining local mute, and persistent speaker mute taking precedence.
- [x] 1.2 Update the hosted loudspeaker echo-guard path so local mute permits microphone capture only after output is silent and the existing 600 ms quiet tail; verify `audio-focus.test.ts` and hosted hook tests cover both the guarded and released states.

## 2. Hosted voice controls and guidance

- [x] 2.1 Expose an accessible hosted-only tap fallback in the home voice dock, distinct from persistent speaker mute; verify UI tests show it for hosted calls only and preserve the existing controls in `cascaded` and `realtime`.
- [x] 2.2 Update hosted interruption guidance in `README.md` and `docs/native-mobile-audio-routing.md` to explain provider-managed barge-in, local-only tap muting, and the loudspeaker quiet tail; verify the text does not promise remote cancellation and preserves unrelated existing README edits.

## 3. Integration verification

- [x] 3.1 Run `npm test -- src/__tests__/hosted-voice.test.tsx src/__tests__/audio-focus.test.ts` from `web/` and verify the hosted interruption behavior without regressions to audio-focus behavior.
- [x] 3.2 Exercise the tap fallback during a hosted call in standard and loudspeaker modes, confirm the mic becomes available only when echo protection allows it, and verify backend modes do not expose the hosted control.
