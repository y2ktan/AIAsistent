# Spec Delta

## ADDED Requirements

### Requirement: Import hosted language presets into the local language editor
The system SHALL let an administrator fetch language preset codes and assigned voice IDs from the configured hosted agent and add recognized, missing languages to the editable local Voice languages list without changing hosted configuration.

#### Scenario: Administrator imports a language supported by the hosted agent
- **WHEN** an administrator requests import and the hosted agent has a language preset whose code is in the application catalog
- **THEN** the language appears in the editable local list with its catalog name, hosted ElevenLabs voice assignment when present, and empty greeting, while existing local rows, provider voice assignments, greetings, and default language remain unchanged

#### Scenario: Import preserves local-only languages
- **WHEN** an administrator imports hosted presets and the local list contains languages without matching hosted presets
- **THEN** those local languages remain in the editable list

#### Scenario: Hosted preset code is not in the application catalog
- **WHEN** the hosted agent has a preset with a code the application does not recognize
- **THEN** the import skips that code and reports it as unsupported without discarding other recognized imports

#### Scenario: No new recognized language is available
- **WHEN** an administrator imports presets and every recognized hosted language is already in the local list
- **THEN** the editor remains unchanged and reports that there are no new languages to add

### Requirement: Review imported languages before saving
The system SHALL place imported languages in the editable local draft and SHALL NOT persist them until the administrator uses the existing Save Voice Languages action.

#### Scenario: Administrator reviews and saves imported languages
- **WHEN** an administrator imports one or more missing language presets and then saves the language settings
- **THEN** the imported languages are persisted with the existing local settings and the normal voice-language validation and audit behavior applies

#### Scenario: Administrator leaves without saving imported languages
- **WHEN** an administrator imports languages but does not save the language settings
- **THEN** the imported rows are not persisted

### Requirement: Retrieve hosted language presets securely
The system SHALL restrict hosted preset retrieval to administrators, use the server-held ElevenLabs credential, and preserve the local editor state when retrieval fails.

#### Scenario: Non-administrator requests hosted language import
- **WHEN** an authenticated non-administrator requests hosted language presets
- **THEN** the request is denied and no local or hosted settings change

#### Scenario: Hosted preset retrieval fails
- **WHEN** hosted-agent configuration is missing, inaccessible, or unavailable
- **THEN** the administrator receives a sanitized actionable error and the local editor remains unchanged
