# Spec Delta

## MODIFIED Requirements

### Requirement: Accessible media controls and live camera preview
The system SHALL provide prominent, keyboard-accessible controls on the home page to start/end a call, mute/unmute microphone and speaker audio, select the microphone input, and toggle the user camera with a live self-view overlay.

#### Scenario: User activates camera during voice session
- **WHEN** the user clicks the camera toggle on the home page and grants browser camera permission
- **THEN** a floating picture-in-picture camera preview appears with an active vision indicator while video streams to the assistant

#### Scenario: Browser denies microphone or camera permission
- **WHEN** the browser blocks media device access
- **THEN** the interface displays an inline, non-crashing recovery prompt explaining how to re-enable device permissions

#### Scenario: User selects a browser microphone
- **WHEN** a user with microphone permission chooses an available input from the voice controls before starting a call
- **THEN** the UI indicates the selected microphone and prevents changing it until the active call ends
