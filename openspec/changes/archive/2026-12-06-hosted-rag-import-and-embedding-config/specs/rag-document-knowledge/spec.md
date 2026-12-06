# Spec Delta

## MODIFIED Requirements

### Requirement: Atomic document deletion and reindexing
The system SHALL allow administrators to delete or reindex any ingested document and SHALL immediately remove deleted chunks from future retrieval results. When text extraction succeeds but embedding generation fails, the system SHALL retain extracted text and provide a retry action that can re-embed it after the provider is configured, without requiring the original upload.

#### Scenario: Administrator deletes an indexed document
- **WHEN** an administrator deletes a previously ingested document
- **THEN** the system removes the document record and all associated vector chunks so subsequent queries never retrieve its content

#### Scenario: Embedding failure marks document status safely
- **WHEN** embedding generation fails during ingestion due to an upstream provider error
- **THEN** the system marks the document status as `failed` with a sanitized diagnostic reason and exposes a retry/reindex action

#### Scenario: Missing embedding provider can be configured and retried
- **WHEN** an administrator uploads a document whose text is extracted but no embedding provider is configured
- **THEN** the document remains `failed` with its extracted text retained and an actionable configuration error, and the administrator can configure embeddings and retry indexing without uploading the file again

### Requirement: Additive ElevenLabs Knowledge Base synchronization
When `elevenlabs_agent` mode is active, activated, or manually synchronized and application RAG synchronization is enabled, the server SHALL upload only application-originated `ready` local documents to the ElevenLabs Knowledge Base from extracted or chunk text, trigger RAG indexing for documents of at least 500 bytes, enable hosted RAG, and attach them with `usage_mode: "auto"` while preserving unmanaged dashboard documents. Imported dashboard documents SHALL NOT be re-uploaded as application-managed entries. Disabling application RAG synchronization SHALL detach and remove only application-managed hosted entries after preserving the local pgvector documents and dashboard-owned entries; local document deletion SHALL remove its tracked ElevenLabs entry when credentials and ownership evidence exist.

#### Scenario: Ready local documents sync and preserve manual dashboard entries
- **WHEN** an administrator activates `elevenlabs_agent` or uploads/reindexes an application-originated local document while `elevenlabs_agent` is active, application RAG synchronization is enabled, and the hosted agent also has an unmanaged dashboard document
- **THEN** the backend creates or replaces the tracked ElevenLabs Knowledge Base text entry, triggers RAG indexing when at least 500 bytes, enables hosted RAG, and updates the agent's `knowledge_base` list while retaining the unmanaged dashboard document

#### Scenario: Short local document attached without failing RAG index threshold
- **WHEN** an application-originated `ready` local document has fewer than 500 UTF-8 bytes of text during enabled hosted Knowledge Base synchronization
- **THEN** the backend creates and attaches the ElevenLabs Knowledge Base document without failing on ElevenLabs' 500-byte RAG indexing minimum

#### Scenario: Deleting a synced local document cleans up ElevenLabs Knowledge Base
- **WHEN** an administrator deletes a local document that has a tracked application-managed ElevenLabs `documentation_id`
- **THEN** the system removes the local document and chunks from pgvector and deletes the tracked ElevenLabs Knowledge Base entry with `force=true` without removing unmanaged dashboard documents

#### Scenario: Upstream ElevenLabs sync failure preserves local pgvector readiness
- **WHEN** local text extraction and pgvector indexing succeed during application-originated document upload, but enabled ElevenLabs Knowledge Base upload or indexing fails
- **THEN** the local document remains `ready` for backend modes while its hosted sync state is recorded as `failed` with a sanitized error and retry capability

#### Scenario: Application RAG synchronization is disabled
- **WHEN** application RAG synchronization is disabled and an administrator uploads, reindexes, or manually synchronizes application-originated local documents
- **THEN** the system preserves local pgvector operations and does not call ElevenLabs Knowledge Base or agent attachment synchronization for those documents

#### Scenario: Administrator turns application RAG synchronization off
- **WHEN** application RAG synchronization is enabled with application-managed hosted entries and an administrator disables it
- **THEN** the system detaches and removes only tracked application-managed entries, preserves local documents and unmanaged dashboard entries, and completes the setting change only after provider cleanup is verified

#### Scenario: Hosted RAG cleanup cannot be verified
- **WHEN** disabling application RAG synchronization cannot detach or remove a tracked application-managed entry
- **THEN** hosted save fails with a sanitized diagnostic, the previous synchronization setting remains active, and subsequent retry attempts target only the tracked application-managed resources

## ADDED Requirements

### Requirement: Embedding configuration remains available in hosted mode
The system SHALL let administrators configure the local embedding endpoint, model, and write-only provider credential while `elevenlabs_agent` mode is selected, without enabling or exposing unrelated local speech settings.

#### Scenario: Administrator configures local embeddings in hosted mode
- **WHEN** an administrator opens AI Agent settings while `elevenlabs_agent` mode is selected
- **THEN** the administrator can view and update the embedding endpoint and model, replace the provider credential without revealing its saved value, and save the configuration without switching conversation modes

#### Scenario: Existing provider credential is retained
- **WHEN** an administrator saves embedding settings without entering a replacement provider credential
- **THEN** the existing encrypted provider credential remains configured

### Requirement: Explicit import of hosted Knowledge Base documents
The system SHALL let an administrator explicitly select documents attached to the configured hosted agent and import their available content into the application's local RAG workspace, where each imported document is indexed using the configured local embedding provider.

#### Scenario: Administrator imports a selected hosted document
- **WHEN** an administrator selects an available document attached to the configured hosted agent and imports it
- **THEN** the system retrieves its content, creates a local document record, indexes its chunks, and shows the imported document and status in RAG Knowledge

#### Scenario: Hosted document content is unavailable
- **WHEN** the administrator selects a hosted document whose content cannot be retrieved or converted into supported text
- **THEN** the import fails with an actionable sanitized error, creates no ready local document, and leaves the hosted source and attachment unchanged

#### Scenario: Embedding provider is unavailable during import
- **WHEN** an administrator starts an import without a usable local embedding provider
- **THEN** the system reports that embedding configuration is required, does not mark the import as ready, and leaves the hosted document unchanged

### Requirement: Imported hosted documents remain independently owned
The system SHALL record hosted-document provenance separately from application-owned outbound synchronization state. Imported copies SHALL not be automatically uploaded back to ElevenLabs, and deleting a local imported copy SHALL NOT delete or detach its hosted source.

#### Scenario: Imported document is excluded from outbound sync
- **WHEN** hosted synchronization processes ready local documents
- **THEN** it skips documents imported from ElevenLabs and does not create duplicate application-managed Knowledge Base entries

#### Scenario: Administrator deletes an imported local copy
- **WHEN** an administrator deletes a document imported from the hosted Knowledge Base
- **THEN** the system removes only the local document and its chunks and leaves the hosted source and agent attachment unchanged

#### Scenario: Administrator imports an already imported hosted document again
- **WHEN** an administrator explicitly imports a hosted document whose source ID is already recorded locally
- **THEN** the system refreshes that local imported copy without creating a duplicate or modifying the hosted source
