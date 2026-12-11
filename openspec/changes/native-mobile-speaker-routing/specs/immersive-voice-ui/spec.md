# Spec Delta

## ADDED Requirements

### Requirement: Mobile handset output route control
The native mobile voice interface SHALL let users switch active call playback between the built-in handset receiver and loudspeaker without changing speaker mute state.

#### Scenario: User switches handset playback to loudspeaker
- **WHEN** a user taps the output-route control during a native mobile voice call using the handset receiver
- **THEN** the call audio plays through the built-in loudspeaker and the accessible control reports the selected route

#### Scenario: Browser interface does not claim native route control
- **WHEN** a user opens the web application in a browser without the native mobile audio bridge
- **THEN** the interface retains its existing mute/unmute control and does not present an unavailable route switch as reliable
