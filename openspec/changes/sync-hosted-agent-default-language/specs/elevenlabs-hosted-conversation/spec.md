# Spec Delta

## MODIFIED Requirements

### Requirement: Provider-owned conversation behavior with server-synchronized persona
Hosted sessions SHALL apply the server-synchronized agent prompt (`assistantName`, `systemInstructions`, enabled declarative Agent Skills, and the configured application default language as a preferred fallback) while using the agent's dashboard-defined turn-taking, interruption, voice, TTS model, and LLM settings without client-side runtime overrides. The hosted agent SHALL continue replying in other languages it supports. Hosted settings SHALL disclose provider ownership, external processing, potential charges, and application feature limits before activation; the voice screen SHALL NOT repeat this disclosure.

#### Scenario: Speech without a wake name
- **WHEN** a user speaks without the application's configured wake name in a hosted session
- **THEN** the application does not discard the utterance through its backend wake gate and allows the hosted agent's turn policy to handle it

#### Scenario: Synchronized persona and skills apply while voice and language remain dashboard-owned
- **WHEN** an administrator has synchronized `assistantName`, `systemInstructions`, enabled Agent Skills, and the application default language while the hosted agent's voice configuration differs from the application's saved language table
- **THEN** the hosted agent uses the server-synchronized prompt and default-language preference without client-side voice or language overrides, while retaining its dashboard-managed voice

#### Scenario: Default language is a fallback preference, not a language restriction
- **WHEN** a user speaks a language supported by the hosted agent that differs from the synchronized application default
- **THEN** the hosted agent replies in the user's supported language rather than forcing every reply into the application default

#### Scenario: Hosted disclosure remains in settings, not the voice screen
- **WHEN** an administrator configures hosted mode and a user opens the hosted voice screen
- **THEN** hosted settings disclose provider ownership, external processing, potential charges, and application feature limits, while the voice screen omits the repeated disclosure
