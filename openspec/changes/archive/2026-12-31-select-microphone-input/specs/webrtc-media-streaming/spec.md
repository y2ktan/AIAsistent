# Spec Delta

## MODIFIED Requirements

### Requirement: Encrypted peer-to-peer audio and video session establishment
The system SHALL negotiate encrypted real-time media carrying inbound microphone audio and outbound assistant speech. In `cascaded` and `realtime` modes, the backend media session SHALL additionally support optional inbound camera video and its existing signaling and control transport. In `elevenlabs_agent` mode, media SHALL connect directly to the hosted provider as audio-only.

#### Scenario: Authenticated user starts a conversation session
- **WHEN** an authenticated user activates a cascaded or realtime voice session with a valid signaling token
- **THEN** the system completes SDP offer/answer and ICE negotiation over TLS and establishes encrypted audio and data channels

#### Scenario: Peer disconnection cleans up server resources
- **WHEN** the user ends the session or the peer connection drops beyond the recovery timeout
- **THEN** the system closes all associated media tracks, cancels in-flight speech synthesis, and releases session memory

#### Scenario: Hosted session connects directly
- **WHEN** an authenticated user starts hosted voice with valid provider-issued access
- **THEN** the browser establishes an encrypted audio connection with the hosted provider without creating a backend media peer

#### Scenario: Selected microphone supplies session audio
- **WHEN** a user selects a non-default browser microphone and starts a cascaded, realtime, or hosted voice session
- **THEN** the selected device supplies microphone audio for that session and remains selected for later sessions until the user changes it or restores the system default
