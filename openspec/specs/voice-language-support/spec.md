# voice-language-support Specification

## Purpose

Defines which spoken languages the assistant handles, how administrators manage that list and the voice used for each language, and how the assistant chooses the language and voice of each reply.

## Requirements

### Requirement: Administrator-managed supported voice languages
The system SHALL let administrators on `/admin` view, add, and remove the languages the assistant supports for voice conversation, and SHALL apply the saved list to sessions started after the change.

#### Scenario: Administrator adds a language
- **WHEN** an administrator adds a recognised language that is not already in the list and saves
- **THEN** the language appears in the supported list, applies to sessions started afterwards, and an audit entry records the change

#### Scenario: Administrator removes a language
- **WHEN** an administrator removes a supported language that is not the default language and saves
- **THEN** the language no longer appears in the list, later sessions treat it as unsupported, and an audit entry records the change

#### Scenario: Duplicate language rejected
- **WHEN** an administrator attempts to add a language that is already in the supported list
- **THEN** the system rejects the request with a validation message and leaves the list unchanged

#### Scenario: Non-administrator cannot change language settings
- **WHEN** an authenticated user with role `user` attempts to add, remove, or edit a supported language
- **THEN** the system refuses the request and the language settings are unchanged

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

### Requirement: Initial supported languages
On an installation with no saved language settings, the system SHALL start with English, Mandarin Chinese, Cantonese, and Malay as the supported languages, with English as the default language.

#### Scenario: Language settings opened before any have been saved
- **WHEN** an administrator opens the language settings on an installation where none have been saved
- **THEN** the list shows English, Mandarin Chinese, Cantonese, and Malay, with English marked as the default

### Requirement: Default reply language
The system SHALL require exactly one supported language with an assigned voice to be designated the default language, used whenever the assistant cannot reply in the language the user spoke.

#### Scenario: Administrator changes the default language
- **WHEN** an administrator designates a different supported language that has an assigned voice as the default and saves
- **THEN** later sessions use that language for fallback replies

#### Scenario: Removing the default language is prevented
- **WHEN** an administrator attempts to remove the language currently designated as the default
- **THEN** the system rejects the request and explains that another default must be chosen first

#### Scenario: Language without a voice cannot be the default
- **WHEN** an administrator attempts to designate a language with no assigned voice as the default, or to clear the voice of the current default language
- **THEN** the system rejects the request and the default language keeps its voice

### Requirement: Per-language voice assignment
The system SHALL let administrators assign a speech voice to each supported language from discovered provider voices when available—falling back to manual entry otherwise—and SHALL treat a supported language with no assigned voice as understood but not spoken.

#### Scenario: Administrator assigns a voice to a language
- **WHEN** an administrator sets a voice for a supported language and saves
- **THEN** sessions started afterwards speak replies in that language with that voice

#### Scenario: Administrator selects a voice from discovered provider voices
- **WHEN** the configured text-to-speech provider exposes available voices and an administrator opens `/admin`
- **THEN** the Voice languages card offers a dropdown populated with those voices (including an empty option for no voice)

#### Scenario: Voice input falls back when provider does not list voices
- **WHEN** the configured text-to-speech provider does not expose a voice list or is unreachable
- **THEN** `/admin` falls back to a text input so the administrator can still enter or clear a voice name

#### Scenario: Language saved without a voice
- **WHEN** an administrator adds a language and leaves its voice empty
- **THEN** the language is saved and the settings view indicates that the assistant will answer that language in the default language

### Requirement: Voice assignments are isolated by speech provider
The system SHALL maintain separate voice assignments for each speech provider while retaining the shared supported-language list and default language. A provider's voice identifier SHALL NOT be used with another provider.

#### Scenario: Existing assignments survive upgrade
- **WHEN** an installation with saved voice languages is upgraded
- **THEN** its existing voice assignments remain available for the existing provider

#### Scenario: Switching between providers
- **WHEN** an administrator configures distinct voices for both providers and switches between them
- **THEN** new sessions use the active provider's assignments and switching back restores the previously configured voices

#### Scenario: Language has no voice for the active provider
- **WHEN** a non-default supported language has no voice assigned for the active provider
- **THEN** the existing default-language fallback and once-per-session notice apply without using a voice from another provider

#### Scenario: Default voice is required for the selected provider
- **WHEN** an administrator attempts to save settings that leave the active provider's default language without a voice
- **THEN** the system rejects the save and keeps the previous settings

### Requirement: Replies follow the user's spoken language
The system SHALL reply, in both transcript text and speech, in the language of the user's most recent utterance when that language is supported and has an assigned voice, and SHALL prefer the configured default language when disambiguating ambiguous same-script utterances or falling back when no language is detected on an initial turn.

#### Scenario: User speaks a supported language
- **WHEN** Mandarin Chinese is supported with an assigned voice and the user asks a question in Mandarin
- **THEN** the assistant's transcript reply is in Mandarin and the reply is spoken in Mandarin

#### Scenario: User switches language during a conversation
- **WHEN** a user who has been speaking English asks their next question in another supported language that has an assigned voice
- **THEN** the assistant replies to that question in the new language

#### Scenario: Utterance mixes two supported languages
- **WHEN** a single utterance mixes two supported languages
- **THEN** the assistant replies in the language that makes up most of the utterance

#### Scenario: Ambiguous same-script utterance prefers configured default language
- **WHEN** the dominant script of an utterance matches multiple configured languages and speech-to-text does not provide a matching language label, while the configured default language belongs to that script family
- **THEN** the assistant resolves the utterance to the configured default language

#### Scenario: Language of an utterance cannot be determined
- **WHEN** the language of an utterance cannot be determined, such as a one-word acknowledgement or unclear audio
- **THEN** the assistant replies in the language of its previous reply in that session, or in the configured default language (such as Mandarin Chinese when set as default) if there is no previous reply

### Requirement: Spoken replies use the voice of the reply language
In `cascaded` mode, the system SHALL synthesize each spoken reply with the voice assigned to the language the reply is written in.

#### Scenario: Reply spoken with the matching voice
- **WHEN** the assistant produces a reply in Mandarin while voices are assigned to both English and Mandarin
- **THEN** the reply audio is produced with the voice assigned to Mandarin and not the voice assigned to English

### Requirement: Fallback for languages the assistant cannot speak
The system SHALL, when the user speaks a language that is unsupported or has no assigned voice, interpret the utterance as well as it can and reply in the default language. It SHALL tell the user that it cannot reply in that language the first time this happens for that language in a session, and SHALL NOT repeat the notice for the same language later in that session.

#### Scenario: Supported language without a voice
- **WHEN** Cantonese is supported with no assigned voice and the user asks a question in Cantonese for the first time in a session
- **THEN** the assistant answers the question in the default language and tells the user it cannot yet speak Cantonese

#### Scenario: Unsupported language
- **WHEN** the user speaks a language that is not in the supported list for the first time in a session
- **THEN** the assistant replies in the default language and tells the user it cannot reply in that language

#### Scenario: Notice is not repeated within a session
- **WHEN** the user keeps speaking a language the assistant has already said it cannot reply in during the same session
- **THEN** the assistant answers in the default language without repeating the notice

#### Scenario: Notice is given again in a new session
- **WHEN** the user starts a new session and speaks a language the assistant cannot reply in
- **THEN** the assistant again tells the user it cannot reply in that language

### Requirement: Hosted language-policy boundary
Runtime language selection and unsupported-language notices SHALL apply only to backend modes. Hosted sessions SHALL use hosted language support and the synchronized default as fallback guidance without restricting supported replies. They SHALL apply configured per-language voices, falling back to the configured default voice or dashboard voice; backend notices SHALL NOT be injected.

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
- **THEN** the hosted agent's existing dashboard voice is retained

#### Scenario: Hosted language differs from the configured default
- **WHEN** a user speaks a language supported by the hosted agent that differs from the application's saved default language
- **THEN** the hosted agent replies in that supported language and uses its configured language voice when one is assigned

#### Scenario: Unsupported language in hosted mode
- **WHEN** a user speaks a language to the hosted agent
- **THEN** the hosted agent may use the synchronized default-language preference without the application injecting its backend once-per-session notice

#### Scenario: Administrator changes the default while hosted mode is active
- **WHEN** an administrator saves a different default language while `elevenlabs_agent` mode is active
- **THEN** the hosted agent receives the new default as its preferred fallback and continues to reply in other supported languages when appropriate

#### Scenario: Default changes while hosted mode is inactive
- **WHEN** an administrator changes the default while a hosted agent is configured but the application is in cascaded or realtime mode
- **THEN** the configured hosted agent is not updated

#### Scenario: Hosted language synchronization fails
- **WHEN** valid language settings are saved while hosted mode is active but the hosted default-language update fails or cannot be verified
- **THEN** the application keeps the saved local settings and clearly reports that hosted synchronization failed so the administrator can retry

#### Scenario: Other hosted settings remain provider-managed
- **WHEN** the application applies configured language voices and default-language guidance to a hosted session
- **THEN** the agent's dashboard-managed model, turn-taking, interruption, and other unrelated settings remain unchanged

### Requirement: Per-language hosted greeting configuration
The system SHALL let administrators save optional opening greeting text for each supported voice language, and SHALL allow a greeting to be left blank.

#### Scenario: Administrator saves a greeting for a language
- **WHEN** an administrator saves a non-empty opening greeting for a supported language
- **THEN** the greeting is retained for use by subsequent hosted sessions

#### Scenario: Administrator leaves a language greeting blank
- **WHEN** an administrator saves voice-language settings with an empty greeting for a supported language
- **THEN** the empty greeting is accepted and does not prevent saving the language settings

### Requirement: Local language configuration survives hosted selection
Selecting hosted mode SHALL NOT alter the application's saved supported languages, default language, or either provider's voice assignments. Hosted activation SHALL NOT require a local default-language voice. Editing retained local settings SHALL preserve their existing invariants for later backend sessions.

#### Scenario: Hosted activation without local ElevenLabs voice
- **WHEN** an administrator activates a valid hosted agent while the local language table lacks a default ElevenLabs voice
- **THEN** hosted activation succeeds without inventing a local voice mapping or changing the table

#### Scenario: Return to backend language settings
- **WHEN** an administrator returns to cascaded mode
- **THEN** the selected speech provider's existing default-voice validation applies and new sessions use the retained application language settings
