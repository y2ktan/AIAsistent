DROP INDEX IF EXISTS idx_documents_hosted_source_identity;
ALTER TABLE documents
    DROP CONSTRAINT IF EXISTS documents_hosted_source_check,
    DROP CONSTRAINT IF EXISTS documents_origin_check,
    DROP COLUMN IF EXISTS hosted_source_hash,
    DROP COLUMN IF EXISTS hosted_source_document_id,
    DROP COLUMN IF EXISTS hosted_source_agent_id,
    DROP COLUMN IF EXISTS hosted_source_provider,
    DROP COLUMN IF EXISTS origin;
