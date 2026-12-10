package api

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestHostedDocumentUploadPersistenceMigrationAndStore(t *testing.T) {
	dsn := os.Getenv("HOSTED_MCP_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires an isolated PostgreSQL test database")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()

	migration, err := os.ReadFile(filepath.Join("..", "..", "..", "db", "migrations", "000013_hosted_document_uploads.up.sql"))
	if err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if _, err := pool.Exec(ctx, string(migration)); err != nil {
			t.Fatalf("migration was not repeatable: %v", err)
		}
	}

	agentID := uuid.NewString()
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM hosted_document_uploads WHERE agent_id = $1`, agentID)
	})
	store := NewPGAdminStore(pool)
	upload := &HostedDocumentUploadRecord{
		AgentID:    agentID,
		Name:       "Policy",
		Filename:   "policy.pdf",
		MimeType:   "application/pdf",
		SizeBytes:  123,
		SHA256Hash: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
		Status:     "creating",
	}
	if err := store.CreateHostedDocumentUploadIntent(ctx, upload); err != nil {
		t.Fatal(err)
	}
	if upload.ID == "" || upload.CreatedAt.IsZero() {
		t.Fatalf("upload intent was not persisted: %+v", upload)
	}

	upload.ProviderDocumentID = "hosted-" + uuid.NewString()
	upload.Status = "ready"
	if err := store.UpdateHostedDocumentUpload(ctx, upload); err != nil {
		t.Fatal(err)
	}
	saved, err := store.GetHostedDocumentUpload(ctx, upload.ID)
	if err != nil || saved.ProviderDocumentID != upload.ProviderDocumentID ||
		saved.Status != "ready" || saved.Filename != upload.Filename {
		t.Fatalf("hosted upload did not round-trip: saved=%+v err=%v", saved, err)
	}
	listed, err := store.ListHostedDocumentUploads(ctx, agentID)
	if err != nil || len(listed) != 1 || listed[0].ID != upload.ID {
		t.Fatalf("hosted upload list did not round-trip: listed=%+v err=%v", listed, err)
	}
}
