# Spec Delta

## ADDED Requirements

### Requirement: Provider-managed hosted-agent barge-in
During an `elevenlabs_agent` session, user speech SHALL be available to the hosted provider's turn-taking while the agent is speaking, subject to the user's microphone setting and protection from audible playback. The application SHALL NOT apply its backend wake-name gate or claim to cancel provider generation locally.

#### Scenario: User speaks over a hosted reply
- **WHEN** the hosted agent permits interruptions and the user speaks while an agent reply is playing
- **THEN** the provider determines whether to interrupt, the hosted call remains connected, and the application presents provider interruption state and transcript updates

#### Scenario: Hosted agent does not permit speech interruption
- **WHEN** the provider's turn-taking does not interrupt an agent reply after the user speaks
- **THEN** the application does not claim that the reply was remotely stopped and the user can use the local tap fallback

### Requirement: One-shot local tap-to-interrupt fallback
The hosted voice interface SHALL provide a distinct tap fallback that silences current agent playback locally without ending the conversation. It SHALL preserve the user's microphone intent, permit speech once local output is silent and echo protection allows capture, and restore playback after the provider reports that the agent has yielded unless persistent speaker mute is enabled.

#### Scenario: User taps to take the floor
- **WHEN** the user activates the tap fallback during a hosted agent reply
- **THEN** local playback is silenced immediately, the connection remains active, and the microphone remains open or becomes available once echo protection permits the user to speak without audible reply audio

#### Scenario: Provider confirms interruption
- **WHEN** the provider reports that the agent has yielded after a tap fallback
- **THEN** the one-shot local mute clears and playback is restored for subsequent agent speech unless the user has independently muted the speaker

#### Scenario: Provider does not yield after local muting
- **WHEN** the user has activated the tap fallback but the provider continues the same reply without reporting an interruption
- **THEN** playback remains locally muted, the application does not imply remote cancellation, and the user can restore audio with the persistent speaker control

#### Scenario: User taps in loudspeaker mode
- **WHEN** the user activates the tap fallback while loudspeaker echo protection is suppressing microphone capture
- **THEN** local playback is silenced, the echo guard releases microphone capture after its required quiet tail, and the user can speak while the hosted connection remains active

### Requirement: Hosted interruption controls do not change backend modes
The hosted tap fallback SHALL remain visible in the voice dock throughout `elevenlabs_agent` mode and be disabled whenever a reply cannot be locally silenced. It SHALL NOT appear in `cascaded` or `realtime` sessions or alter their existing interruption behavior.

#### Scenario: Hosted reply cannot be silenced
- **WHEN** the hosted call is disconnected, the agent is not speaking, speaker output is muted, or a local interruption mute is already active
- **THEN** the tap fallback remains visible but disabled

#### Scenario: Hosted speaking state briefly fluctuates
- **WHEN** the provider's speaking state changes for less than 200 ms
- **THEN** the tap fallback's enabled appearance does not flicker

#### Scenario: User starts a backend voice mode
- **WHEN** a user starts a `cascaded` or `realtime` session
- **THEN** the hosted tap fallback is absent and the configured backend interruption behavior remains in effect
