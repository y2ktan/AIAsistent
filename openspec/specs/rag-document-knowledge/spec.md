# rag-document-knowledge Specification

## Purpose

Manages secure document ingestion, text extraction, semantic chunking, vector indexing, similarity retrieval, and knowledge lifecycle operations for grounding assistant responses.

## Requirements

### Requirement: Validated multi-format document ingestion
The system SHALL accept administrator uploads of supported text documents (PDF, Markdown, plain text, and DOCX), verify file content signatures and size limits, extract compressed and Unicode PDF text, use OCR when a PDF has no usable text layer, and index extracted chunks as vector embeddings.

#### Scenario: Administrator uploads a valid PDF document
- **WHEN** an administrator uploads a valid text-based PDF within the configured size limit
- **THEN** the system extracts its readable text, records the document, generates vector embeddings for its chunks, and transitions its status from `processing` to `ready`

#### Scenario: PDF contains compressed or Chinese text
- **WHEN** an administrator uploads a valid PDF whose text uses compressed streams or supported Unicode characters, including Chinese
- **THEN** the system extracts the readable text without silently treating supported text as empty

#### Scenario: Scanned PDF uses OCR fallback
- **WHEN** an administrator uploads a valid PDF with no usable text layer and OCR is available within configured resource limits
- **THEN** the system OCRs its pages, indexes the recognized text, and transitions the document to `ready`

#### Scenario: PDF extraction and OCR both produce no usable text
- **WHEN** an administrator uploads a PDF from which neither text extraction nor configured OCR can produce usable text
- **THEN** the system marks the document `failed` with an actionable sanitized diagnostic and does not create empty chunks or report successful ingestion

#### Scenario: Spoofed or oversized file upload rejected
- **WHEN** a file exceeds the size threshold or its binary magic bytes do not match an allowed document type
- **THEN** the system rejects the upload with HTTP `400 Bad Request` or `413 Payload Too Large` without parsing or storing the file

### Requirement: Failed PDF ingestion is recoverable
The system SHALL allow an administrator to replace and reprocess the source of a failed PDF without requiring the application to retain the original uploaded binary as durable storage.

#### Scenario: Administrator replaces a failed PDF source
- **WHEN** an administrator selects a failed PDF record and uploads its corrected or replacement source
- **THEN** the system reruns extraction, OCR when needed, chunking, and embedding for that record and displays the resulting ready or failed status

#### Scenario: Replacement upload is invalid
- **WHEN** an administrator replaces a failed PDF with an unsupported or oversized file
- **THEN** the system rejects the replacement without discarding the existing document record or reporting it as ready

### Requirement: Semantic similarity retrieval with citation metadata
The system SHALL retrieve the highest-relevance indexed document chunks exceeding a configurable similarity threshold for a query and attach source title and chunk identifiers.

#### Scenario: Query matches indexed knowledge chunks
- **WHEN** the conversational pipeline submits a semantic retrieval query matching indexed documents
- **THEN** the system returns the top-ranked chunks ordered by vector similarity along with document name and section metadata

#### Scenario: Query has no relevant matches above threshold
- **WHEN** no indexed chunk meets the minimum similarity score for a query
- **THEN** the system returns an empty retrieval set so the assistant does not fabricate document citations

### Requirement: Atomic document deletion and reindexing
The system SHALL allow administrators to delete or reindex any ingested document and SHALL immediately remove deleted chunks from future retrieval results.

#### Scenario: Administrator deletes an indexed document
- **WHEN** an administrator deletes a previously ingested document
- **THEN** the system removes the document record and all associated vector chunks so subsequent queries never retrieve its content

### Requirement: Embedding failures can be retried
When text extraction succeeds but embedding generation fails, the system SHALL retain extracted text and provide a retry action that can re-embed it after the provider is configured, without requiring the original upload.

#### Scenario: Embedding failure marks document status safely
- **WHEN** embedding generation fails during ingestion due to an upstream provider error
- **THEN** the system marks the document status as `failed` with a sanitized diagnostic reason and exposes a retry/reindex action

#### Scenario: Missing embedding provider can be configured and retried
- **WHEN** an administrator uploads a document whose text is extracted but no embedding provider is configured
- **THEN** the document remains `failed` with its extracted text retained and an actionable configuration error, and the administrator can configure embeddings and retry indexing without uploading the file again

### Requirement: Additive ElevenLabs Knowledge Base synchronization
When `elevenlabs_agent` mode is active, activated, or manually synchronized and application RAG synchronization is enabled, the server SHALL upload only application-originated `ready` local documents to ElevenLabs from extracted or chunk text, trigger RAG indexing for documents of at least 500 bytes, enable hosted RAG, and attach them with `usage_mode: "auto"` while preserving unmanaged dashboard documents. Imported dashboard documents SHALL NOT be re-uploaded as application-managed entries.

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

### Requirement: Application-managed hosted entries can be cleaned up
Disabling application RAG synchronization SHALL detach and remove only application-managed hosted entries after preserving local pgvector documents and dashboard-owned entries. Local document deletion SHALL remove its tracked ElevenLabs entry when credentials and ownership evidence exist.

#### Scenario: Application RAG synchronization is disabled
- **WHEN** application RAG synchronization is disabled and an administrator uploads, reindexes, or manually synchronizes application-originated local documents
- **THEN** the system preserves local pgvector operations and does not call ElevenLabs Knowledge Base or agent attachment synchronization for those documents

#### Scenario: Administrator turns application RAG synchronization off
- **WHEN** application RAG synchronization is enabled with application-managed hosted entries and an administrator disables it
- **THEN** the system detaches and removes only tracked application-managed entries, preserves local documents and unmanaged dashboard entries, and completes the setting change only after provider cleanup is verified

#### Scenario: Hosted RAG cleanup cannot be verified
- **WHEN** disabling application RAG synchronization cannot detach or remove a tracked application-managed entry
- **THEN** hosted save fails with a sanitized diagnostic, the previous synchronization setting remains active, and subsequent retry attempts target only the tracked application-managed resources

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

### Requirement: Document ingestion progress reporting
The system SHALL show administrators per-document upload progress and backend-reported processing progress for RAG document ingestion and failed-PDF replacement.

#### Scenario: Upload is in progress
- **WHEN** an administrator uploads one or more RAG documents
- **THEN** the interface shows the current document's upload percentage based on bytes transferred and identifies which document is being uploaded

#### Scenario: Document is being processed
- **WHEN** a document has finished uploading and the server is extracting, chunking, embedding, or indexing it
- **THEN** the interface shows the current processing percentage reported by the server, identifies the processing phase, and updates as progress is reported

#### Scenario: Upload or processing fails
- **WHEN** a document upload or processing operation fails
- **THEN** the interface stops advancing that document's progress, displays the existing actionable error, and does not present the document as successfully indexed

#### Scenario: Failed PDF replacement is in progress
- **WHEN** an administrator uploads a replacement for a failed PDF
- **THEN** the interface shows upload and server-reported processing progress for that replacement until it succeeds or fails
