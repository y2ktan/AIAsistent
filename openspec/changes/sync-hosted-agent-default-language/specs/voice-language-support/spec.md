# Spec Delta

## MODIFIED Requirements

### Requirement: Hosted language-policy boundary
Application-managed runtime language selection, per-language voice assignment, and unsupported-language notices SHALL apply to existing backend modes only. In hosted mode, the server SHALL synchronize the configured default language as a preferred fallback while preserving the hosted agent's ability to reply in other languages it supports; hosted voice settings remain dashboard-managed.

#### Scenario: Hosted voice differs from saved local voice
- **WHEN** the dashboard agent has a different voice configuration from the application's saved language table
- **THEN** the hosted session uses the dashboard voice without sending local voices as overrides

#### Scenario: Administrator changes the default while hosted mode is active
- **WHEN** an administrator saves a different default language while `elevenlabs_agent` mode is active
- **THEN** the hosted agent receives the new default as its preferred fallback, continues to reply in other supported languages when appropriate, and retains its dashboard-managed voice

#### Scenario: Unsupported language in hosted mode
- **WHEN** a user speaks a language the hosted agent cannot handle
- **THEN** the hosted agent may use the synchronized default-language preference without the application injecting its backend once-per-session notice

#### Scenario: Default changes while hosted mode is inactive
- **WHEN** an administrator changes the default while a hosted agent is configured but the application is in cascaded or realtime mode
- **THEN** the configured hosted agent is not updated

#### Scenario: Hosted language synchronization fails
- **WHEN** valid language settings are saved while hosted mode is active but the hosted default-language update fails or cannot be verified
- **THEN** the application keeps the saved local settings and clearly reports that hosted synchronization failed so the administrator can retry
