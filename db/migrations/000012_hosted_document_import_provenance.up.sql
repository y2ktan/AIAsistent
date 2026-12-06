ALTER TABLE documents
    ADD COLUMN IF NOT EXISTS origin TEXT NOT NULL DEFAULT 'application',
    ADD COLUMN IF NOT EXISTS hosted_source_provider TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS hosted_source_agent_id TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS hosted_source_document_id TEXT NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS hosted_source_hash TEXT NOT NULL DEFAULT '';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'documents_origin_check'
    ) THEN
        ALTER TABLE documents
            ADD CONSTRAINT documents_origin_check
            CHECK (origin IN ('application', 'hosted_import'));
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'documents_hosted_source_check'
    ) THEN
        ALTER TABLE documents
            ADD CONSTRAINT documents_hosted_source_check
            CHECK (
                (origin = 'application'
                    AND hosted_source_provider = ''
                    AND hosted_source_agent_id = ''
                    AND hosted_source_document_id = '')
                OR
                (origin = 'hosted_import'
                    AND hosted_source_provider <> ''
                    AND hosted_source_agent_id <> ''
                    AND hosted_source_document_id <> '')
            );
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_documents_hosted_source_identity
    ON documents (hosted_source_provider, hosted_source_agent_id, hosted_source_document_id)
    WHERE hosted_source_document_id <> '';
