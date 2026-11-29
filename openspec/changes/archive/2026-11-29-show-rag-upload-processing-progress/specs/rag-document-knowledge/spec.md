# Spec Delta

## ADDED Requirements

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
