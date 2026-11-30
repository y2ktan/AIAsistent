# Spec Delta

## MODIFIED Requirements

### Requirement: Provider-owned conversation behavior with server-synchronized persona
Hosted sessions SHALL apply the server-synchronized agent prompt (`assistantName`, `systemInstructions`, and enabled declarative Agent Skills), use the application's configured voice for each reply language with the configured default-language voice as fallback, and select the initial greeting from the configured default language with English fallback. If neither the reply language nor the default language has an application voice, the dashboard voice SHALL remain in use. The hosted agent's dashboard-managed model, turn-taking, interruption, and TTS settings SHALL remain unchanged. Hosted settings SHALL disclose provider ownership, external processing, potential charges, and application feature limits before activation; the voice screen SHALL NOT repeat this disclosure.

#### Scenario: Speech without a wake name
- **WHEN** a user speaks without the application's configured wake name in a hosted session
- **THEN** the application does not discard the utterance through its backend wake gate and allows the hosted agent's turn policy to handle it

#### Scenario: Hosted reply uses its configured language voice
- **WHEN** the hosted agent replies in a language with a voice assigned in the application's voice-language settings
- **THEN** the hosted reply uses that language's assigned voice

#### Scenario: Synchronized persona and skills apply while voice and language remain dashboard-owned
- **WHEN** an administrator has synchronized `assistantName`, `systemInstructions`, and enabled Agent Skills while the hosted agent's dashboard voice differs from the application's saved language voices
- **THEN** the hosted agent uses the server-synchronized prompt and the application's configured voice for the reply language, while preserving dashboard-managed language support and other unrelated settings

#### Scenario: Hosted reply falls back to the configured default voice
- **WHEN** the hosted agent replies in a language without an assigned application voice and the default language has one
- **THEN** the hosted reply uses the assigned voice for the application's configured default language

#### Scenario: No application voice is configured
- **WHEN** neither the reply language nor the configured default language has an assigned application voice
- **THEN** the hosted reply uses its existing dashboard-configured voice

#### Scenario: Initial greeting uses the configured default-language text
- **WHEN** a hosted session starts and a greeting is configured for the application's default language
- **THEN** the agent opens with that greeting

#### Scenario: Initial greeting falls back to English
- **WHEN** a hosted session starts and no greeting is configured for the application's default language
- **THEN** the agent opens with the configured English greeting

#### Scenario: Existing hosted greeting is preserved when English is unset
- **WHEN** a hosted session starts and neither the default language nor English has a configured greeting
- **THEN** the agent retains its existing dashboard-configured opening greeting

#### Scenario: Hosted disclosure remains in settings, not the voice screen
- **WHEN** an administrator configures hosted mode and a user opens the hosted voice screen
- **THEN** hosted settings disclose provider ownership, external processing, potential charges, and application feature limits, while the voice screen omits the repeated disclosure
