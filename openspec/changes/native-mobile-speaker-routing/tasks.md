# Tasks

## 1. Native container feasibility

- [x] 1.1 Build and launch the Capacitor app in the iOS simulator and Android emulator; verify the live app's login/navigation UI loads and unauthenticated RTC access remains denied, then document that this does not verify authenticated sessions or physical audio routing.
- [x] 1.2 Record in `design.md` that Capacitor loads the app in both simulators and that authenticated backend/hosted calls and real handset routing remain explicit manual verification gates; do not claim those behaviors passed without test access.

## 2. Native audio route bridge

- [x] 2.1 Implement the shared JavaScript bridge contract and iOS/Android receiver-loudspeaker routing, including effective-route events and external-output preservation; verify platform bridge tests and document platform setup and support constraints.
- [x] 2.2 Implement idempotent route cleanup for call end, disconnect, view teardown, and authentication loss; verify lifecycle tests restore the system-selected route without changing mute or volume state.

## 3. Voice UI integration

- [x] 3.1 Add an accessible native-only output-route control distinct from mute/unmute and wire it to the shared bridge in backend and hosted voice modes; verify UI tests cover route labels, route errors, and browser behavior.
- [x] 3.2 Document mobile route-control behavior and limitations for users, then verify the documentation matches the native feature detection and headset behavior.
- [x] 3.3 Add a browser output-device picker when `selectAudioOutput()` and `setSinkId()` are both supported; apply it to backend and hosted playback and clearly describe handset routing as best-effort.

## 4. Device integration verification

- [x] 4.1 Add a user-facing physical-device verification checklist for backend and hosted calls on iOS and Android, covering receiver/speaker switching, wired/Bluetooth preservation, disconnect cleanup, and default route on the next call; clearly leave the results pending for the user's manual release verification.
