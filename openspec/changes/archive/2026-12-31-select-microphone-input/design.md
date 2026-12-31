# Design

## Context

The web voice client has separate capture paths for backend WebRTC and ElevenLabs hosted sessions. Both currently use the browser's default input. See `proposal.md` for the motivation and the spec deltas for the observable behavior.

## Goals / Non-Goals

**Goals:**
- Keep one browser-selected input consistent across both voice transports and later sessions.
- Preserve the current system-default behavior unless the user chooses a specific device.
- Avoid keeping a microphone capture stream open merely to enumerate devices.

**Non-Goals:**
- Switch microphone tracks in an active call.
- Change native mobile routing or add server-side device preferences.

## Decisions

- Use browser `MediaDeviceInfo.deviceId` values as the selection key and store only the selected ID in local storage. Device labels are presented for user choice but are not persisted.
- Request microphone permission only when the user asks to find inputs, stop the temporary stream immediately, then enumerate labeled audio inputs. This avoids an unsolicited permission prompt during page load.
- Apply an explicit selection to backend capture constraints and hosted-session startup options. Leaving the selection at the system default omits a device constraint.
- Keep the input control unavailable during connection and active-call phases. Applying a different input therefore happens on the next session, avoiding transport-specific live track replacement behavior.

## Risks / Trade-offs

- [Browser device IDs can change or an input can be unplugged] → Report that the selected input is unavailable and let the user choose another device or restore the system default.
- [Microphone labels are hidden before permission is granted] → The picker offers an explicit permission-backed device discovery action.
- [Changing input requires ending the call] → Disable the control during a session and explain that the call must end before a new selection.

## Migration Plan

No server migration is required. Existing users retain the browser's default input until they select a device. Rollback removes the picker and its local storage preference; the existing default capture path remains usable.
