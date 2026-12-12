# Spec Delta

## ADDED Requirements

### Requirement: Native handset routing for backend voice sessions
The native mobile client SHALL route backend WebRTC reply audio between the built-in handset receiver and loudspeaker without interrupting the active peer connection.

#### Scenario: User changes output route during a backend call
- **WHEN** a user switches between receiver and loudspeaker during an active native backend WebRTC session
- **THEN** playback changes route while the peer connection and microphone session remain active

#### Scenario: External audio route is active
- **WHEN** a wired or Bluetooth output is active during a backend WebRTC session
- **THEN** the application leaves the external route under operating-system control and does not force the built-in loudspeaker

#### Scenario: Backend call ends
- **WHEN** a backend WebRTC session ends, disconnects, or its view is closed
- **THEN** the native audio route override is released and the operating system's default route is restored
