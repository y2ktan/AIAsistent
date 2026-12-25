CREATE TABLE IF NOT EXISTS assistant_avatars (
    id SMALLINT PRIMARY KEY CHECK (id = 1),
    image_data BYTEA NOT NULL,
    mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png')),
    uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
