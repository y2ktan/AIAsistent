CREATE TABLE IF NOT EXISTS hosted_document_uploads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_id TEXT NOT NULL,
    provider_document_id TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
    sha256_hash TEXT NOT NULL CHECK (sha256_hash ~ '^[0-9a-f]{64}$'),
    status TEXT NOT NULL DEFAULT 'creating'
        CHECK (status IN ('creating', 'attaching', 'indexing', 'ready', 'failed', 'reconciliation_pending')),
    error_message TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS hosted_document_uploads_provider_identity
    ON hosted_document_uploads (agent_id, provider_document_id)
    WHERE provider_document_id <> '';

CREATE INDEX IF NOT EXISTS hosted_document_uploads_agent_created
    ON hosted_document_uploads (agent_id, created_at, id);
