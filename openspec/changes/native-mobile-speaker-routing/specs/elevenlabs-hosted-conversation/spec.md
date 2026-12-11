# Spec Delta

## ADDED Requirements

### Requirement: Native handset routing for hosted voice sessions
The native mobile client SHALL route hosted-agent reply audio between the built-in handset receiver and loudspeaker without ending or muting the hosted conversation.

#### Scenario: User changes output route during a hosted call
- **WHEN** a user switches between receiver and loudspeaker during an active native hosted voice session
- **THEN** playback changes route while the hosted connection and microphone session remain active

#### Scenario: External audio route is active
- **WHEN** a wired or Bluetooth output is active during a hosted voice session
- **THEN** the application leaves the external route under operating-system control and does not force the built-in loudspeaker

#### Scenario: Hosted call ends
- **WHEN** a hosted voice session ends, disconnects, or its view is closed
- **THEN** the native audio route override is released and the operating system's default route is restored
