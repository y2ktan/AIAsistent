# Design

## Context

See `proposal.md` for motivation and the spec delta for observable behavior. Hosted sessions use the ElevenLabs React SDK over WebRTC. The SDK reports provider interruptions, but its WebRTC `interrupt()` method is a no-op; `sendUserActivity()` is not a stop command. The app currently exposes persistent mic and speaker toggles, and loudspeaker mode uses an echo guard that holds the mic while agent audio is audible and for a 600 ms quiet tail.

## Goals / Non-Goals

**Goals:**
- Keep speech recognition, turn-taking, and remote interruption provider-managed.
- Give hosted users a clearly local, one-shot playback mute to take the floor, without conflating it with persistent speaker mute.
- Allow the tap action to release loudspeaker echo protection only after output is silent and the existing quiet tail has elapsed.

**Non-Goals:**
- Add client-side VAD, wake-name filtering, or a backend interruption path for hosted calls.
- Promise that tapping cancels provider generation or changes ElevenLabs dashboard turn-taking settings.
- Change `cascaded` or `realtime` interruption behavior.

## Decisions

1. **Use provider events for voice barge-in.** Keep the microphone published according to the user's mic setting and let the configured ElevenLabs agent determine when speech interrupts its reply. The app does not force changes to dashboard-owned turn-taking. Administrators must enable interruptions in the hosted agent where desired.

   *Alternative considered:* Detect speech locally and stop playback. Rejected because the app's WebRTC SDK cannot stop provider generation, local detection could conflict with provider turn-taking, and loudspeaker playback creates echo risk.

2. **Implement tap-to-interrupt as a temporary local volume override.** Keep temporary interruption mute separate from persistent speaker intent. On tap, set local playback volume to zero immediately and leave the hosted connection and microphone intent intact. Clear the override when provider state reports that the agent has yielded; restore output only if persistent speaker mute is off. If the provider continues speaking without yielding, keep output locally muted and let the existing speaker control restore it.

   *Alternative considered:* Call the SDK's `interrupt()` or send `user_activity`. Rejected because WebRTC `interrupt()` is explicitly a no-op in the installed SDK, and `user_activity` is not a cancellation command.

3. **Respect the loudspeaker echo guard.** While temporary local mute is active, treat agent playback as inaudible for the guard, but preserve the 600 ms quiet tail before opening the microphone. This lets users tap before speaking without bypassing the protection against speaker echo.

   *Alternative considered:* Keep the mic muted for the full provider speaking state. Rejected because the provider cannot detect speech while the mic remains closed, making the tap fallback ineffective in loudspeaker mode.

4. **Expose the action only for hosted sessions.** Add a hosted-specific action to the shared voice-session view and render an accessible control from the existing home-page voice dock. Keep persistent mic/speaker controls and backend modes unchanged. Label the action to make clear that it mutes reply playback locally rather than guaranteeing a remote stop.

## Risks / Trade-offs

- **The provider may not interrupt after the user speaks** → Keep the local mute active until provider yield or explicit speaker unmute, and do not describe the tap as a remote cancellation.
- **Echo may briefly remain after local mute** → Retain the existing 600 ms echo-guard tail before opening the mic in loudspeaker mode.
- **Provider state and persistent speaker preference may race** → Keep temporary mute and user speaker intent as separate state; only restore playback when the provider yields and the user still intends speaker output.

## Migration Plan

No database or backend migration is required. Deploy the web-client change with the existing backend. Admins who want natural barge-in must enable provider interruption behavior in the ElevenLabs agent dashboard; rollback consists of reverting the web client, with no persisted state to migrate.

## Open Questions

None.
