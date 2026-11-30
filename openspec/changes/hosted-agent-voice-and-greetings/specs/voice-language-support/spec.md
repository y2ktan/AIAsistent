# Spec Delta

## MODIFIED Requirements

### Requirement: Hosted language-policy boundary
Application-managed runtime language selection and unsupported-language notices SHALL apply to existing backend modes only. Hosted sessions SHALL use the hosted agent's supported-language behavior while applying the application's configured ElevenLabs voice for each reply language, falling back to the configured default-language voice when available. If neither voice is configured, the hosted agent's existing voice SHALL remain in use. The configured default language SHALL remain preferred fallback guidance, without restricting other supported-language replies.

#### Scenario: Hosted reply uses its configured language voice
- **WHEN** a hosted reply is in a language with an ElevenLabs voice assigned in the application
- **THEN** the hosted reply uses that language's configured voice instead of the dashboard voice

#### Scenario: Hosted voice differs from saved local voice
- **WHEN** the hosted agent's dashboard voice differs from the application's saved voice for the reply language
- **THEN** the hosted reply uses the application's language-specific voice when configured, and otherwise retains the dashboard voice unless the configured default-language voice is available

#### Scenario: Hosted reply has no language-specific voice
- **WHEN** a hosted reply is in a supported language without an assigned ElevenLabs voice and the default language has one
- **THEN** the hosted reply uses the configured default-language voice

#### Scenario: No application voice is configured
- **WHEN** neither the reply language nor the configured default language has an assigned ElevenLabs voice
- **THEN** the hosted reply uses the hosted agent's existing dashboard voice

#### Scenario: Hosted language differs from the configured default
- **WHEN** a user speaks a language supported by the hosted agent that differs from the application's saved default language
- **THEN** the hosted agent replies in that supported language and uses its configured language voice when one is assigned

#### Scenario: Unsupported language in hosted mode
- **WHEN** a user speaks a language the hosted agent cannot handle
- **THEN** the hosted agent may use the synchronized default-language preference without the application injecting its backend once-per-session notice

#### Scenario: Other hosted settings remain provider-managed
- **WHEN** the application applies configured language voices to a hosted session
- **THEN** the agent's dashboard-managed model, turn-taking, interruption, and other unrelated settings remain unchanged

## ADDED Requirements

### Requirement: Per-language hosted greeting configuration
The system SHALL let administrators save optional opening greeting text for each supported voice language, and SHALL allow a greeting to be left blank.

#### Scenario: Administrator saves a greeting for a language
- **WHEN** an administrator saves a non-empty opening greeting for a supported language
- **THEN** the greeting is retained for use by subsequent hosted sessions

#### Scenario: Administrator leaves a language greeting blank
- **WHEN** an administrator saves voice-language settings with an empty greeting for a supported language
- **THEN** the empty greeting is accepted and does not prevent saving the language settings
