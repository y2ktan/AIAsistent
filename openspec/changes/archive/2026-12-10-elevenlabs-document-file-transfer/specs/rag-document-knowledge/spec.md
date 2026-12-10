# Spec Delta

## ADDED Requirements

### Requirement: Download original files from the hosted Knowledge Base
The system SHALL let an administrator download the original source file of a file-type document attached to the configured ElevenLabs agent, without exposing provider credentials. Hosted text and URL documents without an original file SHALL report that no source file is available.

#### Scenario: Administrator downloads an attached hosted file
- **WHEN** an administrator requests the original file for a file-type Knowledge Base document attached to the configured agent
- **THEN** the system verifies the attachment and returns the original file for download using its provider-reported filename

#### Scenario: Administrator requests a non-file hosted document
- **WHEN** an administrator requests an original-file download for a text or URL Knowledge Base document
- **THEN** the system reports that no original source file is available and does not create a substitute file

#### Scenario: Document is not attached to the configured agent
- **WHEN** an administrator requests a source file for a document not attached to the configured agent
- **THEN** the system denies the request without retrieving or returning the source file

### Requirement: Upload files directly to hosted Knowledge Base
The system SHALL let an administrator upload a supported file directly to the configured ElevenLabs agent for provider-side Knowledge Base storage and RAG indexing, without creating a local RAG document or generating local chunks or embeddings.

#### Scenario: Administrator uploads a supported file
- **WHEN** an administrator uploads a supported file while the configured conversation mode is `elevenlabs_agent`
- **THEN** the system creates the file in the ElevenLabs Knowledge Base, attaches it to the configured agent for hosted RAG use, and reports the hosted upload result without creating a locally indexed document

#### Scenario: Direct upload while application RAG sync is disabled
- **WHEN** an administrator directly uploads a supported file while application RAG synchronization is disabled
- **THEN** the system still performs the explicit hosted upload and attachment without enabling local RAG synchronization

#### Scenario: Direct upload or hosted attachment fails
- **WHEN** the provider rejects the file or the system cannot verify its attachment to the configured agent
- **THEN** the interface reports an actionable failure and does not report the upload as ready for hosted use

### Requirement: Direct hosted uploads persist independently of local RAG sync
The system SHALL keep files uploaded directly to ElevenLabs independent of local-document synchronization state and SHALL NOT remove or detach them when application RAG synchronization is disabled.

#### Scenario: Administrator disables application RAG synchronization
- **WHEN** application RAG synchronization is disabled after a direct hosted upload
- **THEN** the system preserves the directly uploaded Knowledge Base document and its agent attachment
