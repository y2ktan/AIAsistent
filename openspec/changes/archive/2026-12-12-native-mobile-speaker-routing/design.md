# Design

## Context

See `proposal.md` for motivation. The current product is a Next.js web application with no native iOS or Android project. Backend voice plays remote WebRTC audio through an `HTMLAudioElement`; hosted voice uses the ElevenLabs React SDK and its volume control. Neither path currently exposes handset route selection, and browser output-device APIs cannot guarantee phone receiver/loudspeaker switching.

## Goals / Non-Goals

**Goals:**
- Keep one shared voice UI and support native route control in backend and hosted calls.
- Change only the built-in handset receiver/loudspeaker route; keep existing headset routing under OS control.
- Restore the system-selected route when the call finishes or the app releases its audio session.
- Verify that the app shell builds and loads on both mobile platforms; hand authenticated calls and physical audio routing to user-run manual release checks.

**Non-Goals:**
- Promise receiver/loudspeaker selection from ordinary mobile browsers.
- Replace the existing website or backend voice transport.
- Change microphone selection, call volume, or the user's Bluetooth and wired device preferences.

## Decisions

### Use Capacitor as the shared native shell

Use Capacitor to host the existing Next.js application and expose native audio routing through one plugin. The iOS and Android simulator builds establish shell compatibility and let automated tests exercise the bridge contract, but cannot prove authenticated live calls or physical receiver/speaker behavior. Record those as user-run release checks. If either call mode fails in the user's manual device checks, revisit the WebView/media architecture rather than treating a route toggle as sufficient.

This keeps the existing conversation clients and avoids immediately duplicating substantial UI and session behavior. The trade-off is that hosted and backend WebRTC compatibility remains a release risk until manually exercised.

### Keep route selection separate from mute and volume

Expose a small native bridge operation to request the built-in speaker or receiver and return the effective route. The route button is shown only in the native client during an active call, and route state is distinct from the existing speaker mute state and hosted SDK volume.

On iOS, the native implementation configures the communication audio session and applies a speaker override only for the built-in receiver/speaker choice. On Android, it uses communication-mode audio routing and the platform's available communication-device APIs. Platform APIs differ, so the bridge reports the effective route and surfaces a safe failure rather than claiming success when an OS refuses the change.

### Preserve external routes and restore defaults at call boundaries

When a wired or Bluetooth route is active, leave it selected and do not force the built-in speaker. Track route ownership for each call and release only the override owned by that call on normal end, disconnect, view teardown, or authentication-driven shutdown. Restore the OS-selected default route rather than persisting the loudspeaker choice across calls.

### Keep the browser behavior unchanged

The existing web app retains its mute/unmute control. It does not show a native route selector or claim best-effort browser switching as reliable. The native container adds the route control around the shared voice UI after the bridge capability is confirmed.

## Risks / Trade-offs

- [The current web RTC stacks may not interoperate with a native WebView's audio session on one or both platforms] -> Make cross-mode, cross-platform playback and route switching the first feasibility gate; revise the architecture before full implementation if either path fails.
- [OS audio APIs and route events differ across supported iOS and Android versions] -> Keep platform behavior behind one bridge contract and verify both effective route state and cleanup on physical devices.
- [A route override may remain active after abnormal teardown] -> Make route cleanup idempotent and invoke it for every disconnect, view teardown, and authentication-loss path.
- [Mobile browser behavior remains outside native guarantees] -> Keep the route control native-only and document that browser calls use OS/browser routing.

## Migration Plan

1. Build and launch the Capacitor container in iOS and Android simulators, verify the live app loads and unauthenticated API routes remain protected, and record the manual verification gates.
2. Add the native bridge and accessible mobile route control for backend and hosted call modes.
3. Validate platform route API behavior and lifecycle cleanup in automated tests; retain the existing website deployment unchanged.
4. Before release, have the user verify actual handset switching, external-device behavior, and cleanup on physical iOS and Android devices. Simulator/emulator success alone is not release evidence.
5. Roll back mobile distribution or disable the route control if a platform cannot guarantee state and cleanup; browser mute/unmute and existing web calls remain available.

## Feasibility Spike Status

The Capacitor 5 shell builds and launches in the iOS 16.2 simulator and displays the running application's sign-in page. The Android emulator also displays the sign-in page from the generated Capacitor app. The unauthenticated backend RTC configuration request returns HTTP 401 as expected.

This confirms shell loading and unauthenticated request protection, not authenticated cookies or either live voice path. The iOS simulator build succeeded. The Android debug build succeeds under Java 17, and the app launched in the emulator. Authenticated navigation, backend/hosted calls, and physical audio routing remain user-run manual release checks.
