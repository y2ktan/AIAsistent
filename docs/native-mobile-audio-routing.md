# Native mobile audio routing

The Capacitor iOS and Android clients add an in-call control to switch a handset between its receiver and built-in loudspeaker. The route control is independent from mute and volume. It is available on iPhone and Android phones only, and only while a call is connected.

On browsers exposing both `MediaDevices.selectAudioOutput()` and `HTMLMediaElement.setSinkId()`, an in-call **Choose audio output** control opens the browser's device picker and applies the selected output to the voice playback stream. This is best-effort: devices are browser/OS-dependent, the built-in loudspeaker may not be listed separately, and selecting a device does not guarantee receiver-to-speaker routing. Browsers without both APIs retain the existing mute/unmute control. The picker requires HTTPS, a user gesture, and browser permission.

## Platform setup

- The native shell uses Capacitor 5.7.8 and supports iOS 13+ and Android API 23+.
- On Android 12+ (API 31+), routing uses `AudioManager` communication-device selection. Older Android versions use the legacy communication mode and speakerphone controls.
- iOS uses `AVAudioSession` output overrides. The active WebRTC call must own a compatible voice audio session; the plugin reports route errors rather than claiming success if iOS refuses an override.
- Both apps request microphone permission for voice calls. The iOS app also requests camera permission for backend video sessions.
- The route event reports the effective output. When wired or Bluetooth audio is active, the native code releases its built-in route override and leaves output selection to the operating system.
- Browser output selection is only exposed when both required APIs are detected and is not presented as a reliable handset route toggle.

From `web/`, install dependencies and sync native projects:

```sh
npm ci
npx cap sync ios android
```

For local development, set `CAPACITOR_SERVER_URL=http://localhost:3000`; Android development also needs `adb reverse tcp:3000 tcp:3000`. Release builds must set `CAPACITOR_SERVER_URL` to the deployed HTTPS origin. Build iOS from `ios/App/App.xcworkspace` in Xcode. Build Android with Java 17 from `android/` using `./gradlew assembleDebug`.

## Manual device verification

**Pending user-run release verification; simulator builds and automated bridge tests do not verify physical audio routing or authenticated calls.** On a physical iPhone and Android phone, sign in and test both backend WebRTC and hosted ElevenLabs calls:

| Check | iOS | Android |
| --- | --- | --- |
| Start a backend call, switch receiver → loudspeaker → receiver; call and microphone remain active | Pending | Pending |
| Repeat during a hosted ElevenLabs call | Pending | Pending |
| Connect wired headphones and Bluetooth audio; app does not force built-in output | Pending | Pending |
| Disconnect each call and confirm the system-selected route returns | Pending | Pending |
| Start a new call and confirm the app did not persist the previous loudspeaker override | Pending | Pending |
| End or leave the call while the app is backgrounded, then confirm no route override remains | Pending | Pending |

## Mobile browser loudness (Chrome / Safari)

Reply audio sounds soft on phones even at full volume. This is not a level
problem in the TTS stream. While the microphone is captured with echo
cancellation, mobile browsers switch the device into voice-call audio mode:

- **Android Chrome** opens the mic with platform AEC, which sets
  `MODE_IN_COMMUNICATION` and plays output as `USAGE_VOICE_COMMUNICATION`.
  That uses the separate (quieter) call volume, not the media volume YouTube
  uses.
- **iOS Safari** uses the `PlayAndRecord` / `VideoChat` audio session while
  capturing, and voice processing lowers the output level.

The web app handles this in two ways:

1. **Playback boost (always on).** Remote speech goes through a +6 dB pre-gain
   and a fast limiter (`createVoicePlaybackGraph` in `web/src/lib/audio-focus.ts`)
   before it is played, so peaks stay below 0 dBFS. In hosted ElevenLabs mode
   the same graph is injected through the patched SDK's `processPlaybackStream`
   option. Chrome only feeds remote WebRTC audio into Web Audio while the raw
   stream is playing in a media element, so the raw stream stays attached to a
   muted element and the boosted stream plays through a separate element.
2. **Loud speaker toggle (phones only, in-call dock button).** This reopens the
   microphone with `echoCancellation: false` so the browser can return to media
   audio. The old capture is released *before* the new one opens, because
   Chrome leaves communication mode only when no echo-cancelled input remains
   open. The playback element is rebound so its output stream is recreated with
   media usage. Without AEC the mic would hear the agent, so this mode is
   half-duplex: the mic is muted while the agent is audible and for 600 ms
   afterwards. Backend WebRTC calls cannot be interrupted by speaking in this mode. During a hosted ElevenLabs call, **Silence Reply Locally to Speak** mutes reply playback on the device; it does not cancel provider generation. The microphone opens after output is silent and the 600 ms echo-guard tail has elapsed. If the hosted provider does not yield, use the speaker control to restore reply audio.

The toggle resets to off for each new call. Verify on real devices: on Android,
check that media volume (not call volume) is shown when you press the volume
keys with loud speaker on. On iOS, compare loudness with the toggle on and off.
