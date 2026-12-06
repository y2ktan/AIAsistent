package rag

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"math"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"
)

type memRAGStore struct {
	mu     sync.Mutex
	docs   map[string]*Document
	chunks map[string][]DocumentChunk
	seq    int
}

func newMemRAGStore() *memRAGStore {
	return &memRAGStore{
		docs:   make(map[string]*Document),
		chunks: make(map[string][]DocumentChunk),
	}
}

func (m *memRAGStore) CreateDocument(_ context.Context, doc *Document) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if doc.Origin == "" {
		doc.Origin = DocumentOriginApplication
	}
	if doc.HostedSourceDocID != "" {
		for _, existing := range m.docs {
			if existing.HostedSourceProvider == doc.HostedSourceProvider &&
				existing.HostedSourceAgentID == doc.HostedSourceAgentID &&
				existing.HostedSourceDocID == doc.HostedSourceDocID {
				return ErrHostedSourceAlreadyImported
			}
		}
	}
	m.seq++
	doc.ID = "doc-" + string(rune('0'+m.seq))
	doc.CreatedAt = time.Now()
	doc.UpdatedAt = time.Now()
	cp := *doc
	m.docs[doc.ID] = &cp
	return nil
}

func (m *memRAGStore) UpdateDocumentStatus(_ context.Context, docID, status, errMsg string, chunkCount int) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	d, ok := m.docs[docID]
	if !ok {
		return ErrNotFound
	}
	d.Status = status
	d.ErrorMessage = errMsg
	d.ChunkCount = chunkCount
	return nil
}

func (m *memRAGStore) UpdateExtractedText(_ context.Context, docID, extractedText string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	d, ok := m.docs[docID]
	if !ok {
		return ErrNotFound
	}
	d.ExtractedText = extractedText
	d.HasExtractedText = strings.TrimSpace(extractedText) != ""
	return nil
}

func (m *memRAGStore) PrepareHostedImport(_ context.Context, doc *Document) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if doc.Origin != DocumentOriginHostedImport || doc.HostedSourceProvider == "" ||
		doc.HostedSourceAgentID == "" || doc.HostedSourceDocID == "" {
		return ErrInvalidHostedImport
	}
	for _, existing := range m.docs {
		if existing.HostedSourceProvider != doc.HostedSourceProvider ||
			existing.HostedSourceAgentID != doc.HostedSourceAgentID ||
			existing.HostedSourceDocID != doc.HostedSourceDocID {
			continue
		}
		doc.ID = existing.ID
		doc.CreatedAt = existing.CreatedAt
		doc.UpdatedAt = time.Now()
		doc.ErrorMessage = ""
		doc.ChunkCount = 0
		doc.ExtractedText = ""
		doc.HasExtractedText = false
		doc.ElevenLabsDocID = ""
		doc.ElevenLabsSyncedHash = ""
		doc.ElevenLabsAgentID = ""
		doc.ElevenLabsSyncStatus = "not_synced"
		doc.ElevenLabsSyncError = ""
		cp := *doc
		m.docs[doc.ID] = &cp
		delete(m.chunks, doc.ID)
		return nil
	}
	m.seq++
	doc.ID = "doc-" + string(rune('0'+m.seq))
	doc.CreatedAt = time.Now()
	doc.UpdatedAt = doc.CreatedAt
	cp := *doc
	m.docs[doc.ID] = &cp
	delete(m.chunks, doc.ID)
	return nil
}

func (m *memRAGStore) ReplaceDocumentChunks(_ context.Context, docID string, chunks []DocumentChunk, extractedText string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	d, ok := m.docs[docID]
	if !ok {
		return ErrNotFound
	}
	m.chunks[docID] = append([]DocumentChunk(nil), chunks...)
	d.Status = "ready"
	d.ErrorMessage = ""
	d.ChunkCount = len(chunks)
	d.ExtractedText = extractedText
	d.HasExtractedText = strings.TrimSpace(extractedText) != ""
	d.ElevenLabsSyncStatus = "not_synced"
	d.ElevenLabsSyncError = ""
	return nil
}

func (m *memRAGStore) ReplaceFailedDocument(
	_ context.Context,
	docID, filename, mimeType string,
	sizeBytes int64,
	sha256Hash string,
	chunks []DocumentChunk,
	extractedText string,
) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	doc, ok := m.docs[docID]
	if !ok {
		return ErrNotFound
	}
	if doc.Status != "failed" || doc.MimeType != "application/pdf" {
		return ErrDocumentNotFailed
	}
	m.chunks[docID] = append([]DocumentChunk(nil), chunks...)
	doc.Filename = filename
	doc.MimeType = mimeType
	doc.SizeBytes = sizeBytes
	doc.SHA256Hash = sha256Hash
	doc.Status = "ready"
	doc.ErrorMessage = ""
	doc.ChunkCount = len(chunks)
	doc.ExtractedText = extractedText
	doc.HasExtractedText = strings.TrimSpace(extractedText) != ""
	doc.ElevenLabsSyncStatus = "not_synced"
	doc.ElevenLabsSyncError = ""
	return nil
}

func (m *memRAGStore) DeleteDocument(_ context.Context, docID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.docs[docID]; !ok {
		return ErrNotFound
	}
	delete(m.docs, docID)
	delete(m.chunks, docID)
	return nil
}

func (m *memRAGStore) GetDocument(_ context.Context, docID string) (*Document, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	d, ok := m.docs[docID]
	if !ok {
		return nil, ErrNotFound
	}
	cp := *d
	cp.HasExtractedText = strings.TrimSpace(cp.ExtractedText) != ""
	return &cp, nil
}

func (m *memRAGStore) GetDocumentByHostedSource(
	_ context.Context,
	provider, agentID, sourceDocID string,
) (*Document, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, doc := range m.docs {
		if doc.HostedSourceProvider == provider && doc.HostedSourceAgentID == agentID &&
			doc.HostedSourceDocID == sourceDocID {
			cp := *doc
			cp.HasExtractedText = strings.TrimSpace(cp.ExtractedText) != ""
			return &cp, nil
		}
	}
	return nil, ErrNotFound
}

func (m *memRAGStore) ListDocuments(_ context.Context) ([]Document, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	var out []Document
	for _, d := range m.docs {
		cp := *d
		cp.HasExtractedText = strings.TrimSpace(cp.ExtractedText) != ""
		out = append(out, cp)
	}
	return out, nil
}

func (m *memRAGStore) ListReadyDocumentsForHostedSync(_ context.Context) ([]Document, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	var out []Document
	for id, d := range m.docs {
		if d.Status != "ready" || d.Origin != DocumentOriginApplication {
			continue
		}
		cp := *d
		if cp.ExtractedText == "" {
			cp.ExtractedText = reconstructTextFromChunks(m.chunks[id])
		}
		out = append(out, cp)
	}
	return out, nil
}

func (m *memRAGStore) UpdateElevenLabsSyncState(
	_ context.Context,
	docID, elevenLabsDocID, syncedHash, agentID, status, errMsg string,
) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	d, ok := m.docs[docID]
	if !ok {
		return ErrNotFound
	}
	d.ElevenLabsDocID = elevenLabsDocID
	d.ElevenLabsSyncedHash = syncedHash
	d.ElevenLabsAgentID = agentID
	d.ElevenLabsSyncStatus = status
	d.ElevenLabsSyncError = errMsg
	return nil
}

func cosineSim(a, b []float32) float64 {
	var dot, na, nb float64
	for i := range a {
		if i >= len(b) {
			break
		}
		dot += float64(a[i]) * float64(b[i])
		na += float64(a[i]) * float64(a[i])
		nb += float64(b[i]) * float64(b[i])
	}
	if na == 0 || nb == 0 {
		return 0
	}
	return dot / (math.Sqrt(na) * math.Sqrt(nb))
}

func (m *memRAGStore) SearchSimilar(_ context.Context, queryVec []float32, topK int, minSimilarity float64) ([]RetrievedChunk, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	var results []RetrievedChunk
	for docID, d := range m.docs {
		if d.Status != "ready" {
			continue
		}
		for _, c := range m.chunks[docID] {
			sim := cosineSim(queryVec, c.Embedding)
			if sim >= minSimilarity {
				results = append(results, RetrievedChunk{
					DocumentID:    docID,
					DocumentTitle: d.Title,
					ChunkIndex:    c.ChunkIndex,
					Content:       c.Content,
					Similarity:    sim,
				})
			}
		}
	}
	sort.Slice(results, func(i, j int) bool {
		return results[i].Similarity > results[j].Similarity
	})
	if len(results) > topK {
		results = results[:topK]
	}
	return results, nil
}

type mockEmbedder struct {
	fail bool
}

func (e *mockEmbedder) Embed(_ context.Context, texts []string) ([][]float32, error) {
	if e.fail {
		return nil, errors.New("upstream error with Bearer sk-secret1234567890")
	}
	out := make([][]float32, len(texts))
	for i, t := range texts {
		lower := strings.ToLower(t)
		v := []float32{0.01, 0.01, 0.01}
		if strings.Contains(lower, "webrtc") || strings.Contains(lower, "pion") {
			v = []float32{1, 0, 0}
		} else if strings.Contains(lower, "database") || strings.Contains(lower, "pgvector") {
			v = []float32{0, 1, 0}
		}
		out[i] = v
	}
	return out, nil
}

func buildTestDOCX(t *testing.T, text string) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	w, err := zw.Create("word/document.xml")
	if err != nil {
		t.Fatal(err)
	}
	_, _ = w.Write([]byte(`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>` + text + `</w:t></w:r></w:p></w:body></w:document>`))
	_ = zw.Close()
	return buf.Bytes()
}

func TestValidateUploadRejectsSpoofedAndOversized(t *testing.T) {
	// Spoofed PDF (ELF header renamed to .pdf)
	if _, _, err := ValidateUpload("evil.pdf", []byte("\x7fELF\x01\x01\x01"), 1024); !errors.Is(err, ErrUnsupportedType) {
		t.Fatalf("expected ErrUnsupportedType for spoofed pdf, got %v", err)
	}
	// Spoofed DOCX (non-zip)
	if _, _, err := ValidateUpload("evil.docx", []byte("not a zip"), 1024); !errors.Is(err, ErrUnsupportedType) {
		t.Fatalf("expected ErrUnsupportedType for spoofed docx, got %v", err)
	}
	// Binary null bytes in .txt
	if _, _, err := ValidateUpload("bin.txt", []byte("hello\x00world"), 1024); !errors.Is(err, ErrUnsupportedType) {
		t.Fatalf("expected ErrUnsupportedType for binary txt, got %v", err)
	}
	// Oversized
	if _, _, err := ValidateUpload("big.md", []byte("12345678901"), 10); !errors.Is(err, ErrPayloadTooLarge) {
		t.Fatalf("expected ErrPayloadTooLarge, got %v", err)
	}
	// Valid PDF
	if dt, _, err := ValidateUpload("ok.pdf", []byte("%PDF-1.7\n"), 1024); err != nil || dt != DocTypePDF {
		t.Fatalf("expected valid pdf, got dt=%v err=%v", dt, err)
	}
	// Valid DOCX
	docx := buildTestDOCX(t, "Hello DOCX")
	if dt, _, err := ValidateUpload("ok.docx", docx, 10240); err != nil || dt != DocTypeDOCX {
		t.Fatalf("expected valid docx, got dt=%v err=%v", dt, err)
	}
}

func TestExtractionAndChunking(t *testing.T) {
	docx := buildTestDOCX(t, "Aegis Voice uses Pion WebRTC.")
	txt, err := ExtractText(DocTypeDOCX, docx)
	if err != nil || !strings.Contains(txt, "Pion WebRTC") {
		t.Fatalf("DOCX extraction failed: %q err=%v", txt, err)
	}
	installFakePDFTools(t)
	t.Setenv("PDF_TEXT", "Pion WebRTC Guide")
	pdf := []byte("%PDF-1.4\n1 0 obj\n<< /Length 44 >>\nstream\nBT /F1 12 Tf 72 712 Td (Pion WebRTC Guide) Tj ET\nendstream\nendobj")
	ptxt, err := ExtractText(DocTypePDF, pdf)
	if err != nil || !strings.Contains(ptxt, "Pion WebRTC Guide") {
		t.Fatalf("PDF extraction failed: %q err=%v", ptxt, err)
	}

	longText := strings.Repeat("Sentence one about Pion WebRTC. ", 200)
	chunks := ChunkText(longText, 500, 100)
	if len(chunks) < 5 {
		t.Fatalf("expected multiple overlapping chunks, got %d", len(chunks))
	}
}

func TestReconstructTextFromChunksTrimsOverlapInChunkOrder(t *testing.T) {
	overlap := strings.Repeat("x", 360)
	chunks := []DocumentChunk{
		{ChunkIndex: 1, Content: overlap + "second"},
		{ChunkIndex: 0, Content: "first" + overlap},
	}

	if got, want := reconstructTextFromChunks(chunks), "first"+overlap+"second"; got != want {
		t.Fatalf("reconstructed text mismatch:\ngot  %q\nwant %q", got, want)
	}
}

func TestReconstructTextFromChunksSeparatesNonOverlappingChunks(t *testing.T) {
	chunks := []DocumentChunk{
		{ChunkIndex: 0, Content: "first"},
		{ChunkIndex: 1, Content: "second"},
	}

	if got, want := reconstructTextFromChunks(chunks), "first\n\nsecond"; got != want {
		t.Fatalf("reconstructed text mismatch: got %q, want %q", got, want)
	}
}

func TestIngestRetrieveAndDelete(t *testing.T) {
	store := newMemRAGStore()
	svc := NewService(store, DefaultMaxUploadBytes)
	emb := &mockEmbedder{}

	doc, err := svc.Ingest(context.Background(), "Pion Architecture", "pion.md", []byte("# Pion\nWe use Pion WebRTC for media."), "admin-1", emb)
	if err != nil || doc.Status != "ready" {
		t.Fatalf("expected ready document, got doc=%+v err=%v", doc, err)
	}
	if stored, err := store.GetDocument(context.Background(), doc.ID); err != nil || stored.ExtractedText != "# Pion\nWe use Pion WebRTC for media." {
		t.Fatalf("expected extracted text to be stored, got doc=%+v err=%v", stored, err)
	}

	// Retrieve matching query
	hits, err := svc.Retrieve(context.Background(), "How does Pion WebRTC work?", 3, 0.5, emb)
	if err != nil || len(hits) != 1 || hits[0].DocumentTitle != "Pion Architecture" {
		t.Fatalf("expected 1 matching citation, got %+v err=%v", hits, err)
	}

	// Query below threshold returns empty
	empty, err := svc.Retrieve(context.Background(), "unrelated topic xyz", 3, 0.9, emb)
	if err != nil || len(empty) != 0 {
		t.Fatalf("expected 0 results below threshold, got %+v", empty)
	}

	// Delete removes document from future retrieval
	if err := svc.Delete(context.Background(), doc.ID); err != nil {
		t.Fatalf("Delete failed: %v", err)
	}
	afterDel, err := svc.Retrieve(context.Background(), "Pion WebRTC", 3, 0.5, emb)
	if err != nil || len(afterDel) != 0 {
		t.Fatalf("expected 0 results after deletion, got %+v", afterDel)
	}

	// Embedding failure marks document failed with redacted message
	badEmb := &mockEmbedder{fail: true}
	failDoc, err := svc.Ingest(context.Background(), "Broken", "broken.txt", []byte("some text"), "admin-1", badEmb)
	if err == nil {
		t.Fatal("expected error when embedder fails")
	}
	stored, _ := store.GetDocument(context.Background(), failDoc.ID)
	if stored.Status != "failed" || strings.Contains(stored.ErrorMessage, "secret1234567890") {
		t.Fatalf("expected failed status with redacted error, got %+v", stored)
	}
	if !stored.HasExtractedText || stored.ExtractedText != "some text" {
		t.Fatalf("expected extracted text to remain available for retry, got %+v", stored)
	}
	if err := svc.Reindex(context.Background(), failDoc.ID, emb); err != nil {
		t.Fatalf("retrying indexing failed: %v", err)
	}
	retried, err := store.GetDocument(context.Background(), failDoc.ID)
	if err != nil || retried.Status != "ready" || !retried.HasExtractedText {
		t.Fatalf("expected retry to make retained text ready, doc=%+v err=%v", retried, err)
	}
}

func TestDocumentOriginAndHostedSourceIdentity(t *testing.T) {
	store := newMemRAGStore()
	appDoc := &Document{Title: "Local", Filename: "local.txt", MimeType: "text/plain"}
	if err := store.CreateDocument(context.Background(), appDoc); err != nil {
		t.Fatal(err)
	}
	if appDoc.Origin != DocumentOriginApplication {
		t.Fatalf("existing application document origin = %q", appDoc.Origin)
	}

	imported := &Document{
		Title: "Hosted", Filename: "hosted.txt", MimeType: "text/plain",
		Origin: DocumentOriginHostedImport, HostedSourceProvider: "elevenlabs",
		HostedSourceAgentID: "agent-1", HostedSourceDocID: "kb-doc-1", HostedSourceHash: "content-hash",
	}
	if err := store.CreateDocument(context.Background(), imported); err != nil {
		t.Fatal(err)
	}
	loaded, err := store.GetDocumentByHostedSource(context.Background(), "elevenlabs", "agent-1", "kb-doc-1")
	if err != nil || loaded.ID != imported.ID || loaded.Origin != DocumentOriginHostedImport ||
		loaded.HostedSourceHash != "content-hash" {
		t.Fatalf("hosted provenance was not persisted: doc=%+v err=%v", loaded, err)
	}

	duplicate := &Document{
		Title: "Duplicate", Filename: "duplicate.txt", MimeType: "text/plain",
		Origin: DocumentOriginHostedImport, HostedSourceProvider: "elevenlabs",
		HostedSourceAgentID: "agent-1", HostedSourceDocID: "kb-doc-1",
	}
	if err := store.CreateDocument(context.Background(), duplicate); !errors.Is(err, ErrHostedSourceAlreadyImported) {
		t.Fatalf("duplicate hosted identity was accepted: %v", err)
	}
}

func TestImportHostedTextRefreshesIdentityAndCanRetryIndexing(t *testing.T) {
	store := newMemRAGStore()
	svc := NewService(store, DefaultMaxUploadBytes)
	doc, err := svc.ImportHostedText(
		context.Background(), "Hosted policy", "Initial hosted content.",
		"elevenlabs", "agent-1", "kb-doc-1", &mockEmbedder{},
	)
	if err != nil || doc.Status != "ready" || doc.Origin != DocumentOriginHostedImport {
		t.Fatalf("hosted import failed: doc=%+v err=%v", doc, err)
	}

	refreshed, err := svc.ImportHostedText(
		context.Background(), "Updated hosted policy", "Updated remote content.",
		"elevenlabs", "agent-1", "kb-doc-1", &mockEmbedder{},
	)
	if err != nil || refreshed.ID != doc.ID || refreshed.Title != "Updated hosted policy" ||
		refreshed.ExtractedText != "Updated remote content." || refreshed.HostedSourceHash == doc.HostedSourceHash {
		t.Fatalf("re-import did not refresh the existing local snapshot: doc=%+v err=%v", refreshed, err)
	}
	docs, err := svc.List(context.Background())
	if err != nil || len(docs) != 1 {
		t.Fatalf("re-import created a duplicate local record: docs=%+v err=%v", docs, err)
	}

	failed, err := svc.ImportHostedText(
		context.Background(), "Failed import", "Retained text for later indexing.",
		"elevenlabs", "agent-1", "kb-doc-2", &mockEmbedder{fail: true},
	)
	if err == nil || failed == nil || failed.Status != "failed" ||
		!failed.HasExtractedText || failed.ExtractedText != "Retained text for later indexing." {
		t.Fatalf("embedding failure did not preserve a retryable import: doc=%+v err=%v", failed, err)
	}
	if err := svc.Reindex(context.Background(), failed.ID, &mockEmbedder{}); err != nil {
		t.Fatalf("retrying failed hosted import failed: %v", err)
	}
	retried, err := svc.GetDocument(context.Background(), failed.ID)
	if err != nil || retried.Status != "ready" {
		t.Fatalf("hosted import retry did not become ready: doc=%+v err=%v", retried, err)
	}
}

func TestIngestProgressOnlyCompletesAfterIndexingSucceeds(t *testing.T) {
	tests := []struct {
		name         string
		embedder     Embedder
		wantComplete bool
	}{
		{name: "successful indexing", embedder: &mockEmbedder{}, wantComplete: true},
		{name: "embedding failure", embedder: &mockEmbedder{fail: true}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var progress []Progress
			_, _ = NewService(newMemRAGStore(), DefaultMaxUploadBytes).IngestWithProgress(
				context.Background(),
				"Progress test",
				"progress.txt",
				[]byte(strings.Repeat("searchable content ", 300)),
				"admin",
				tt.embedder,
				func(event Progress) {
					progress = append(progress, event)
				},
			)

			if len(progress) == 0 || progress[0] != (Progress{Phase: "extracting", Percentage: 0}) {
				t.Fatalf("unexpected initial progress: %+v", progress)
			}
			last := progress[len(progress)-1]
			if (last.Percentage == 100) != tt.wantComplete {
				t.Fatalf("completion progress = %+v, wantComplete=%t", last, tt.wantComplete)
			}
			for i := 1; i < len(progress); i++ {
				if progress[i].Percentage < progress[i-1].Percentage {
					t.Fatalf("progress regressed: %+v", progress)
				}
			}
		})
	}
}

func TestReplaceFailedPDFIsAtomic(t *testing.T) {
	t.Run("success replaces source and chunks", func(t *testing.T) {
		installFakePDFTools(t)
		t.Setenv("PDF_TEXT", "Corrected PDF policy text")
		store := newMemRAGStore()
		doc := &Document{
			Title: "Policy", Filename: "broken.pdf", MimeType: "application/pdf",
			SizeBytes: 10, SHA256Hash: "old-hash", Status: "failed", ErrorMessage: "old extraction error",
		}
		if err := store.CreateDocument(context.Background(), doc); err != nil {
			t.Fatal(err)
		}
		store.chunks[doc.ID] = []DocumentChunk{{DocumentID: doc.ID, ChunkIndex: 0, Content: "old chunk"}}

		source := []byte("%PDF-1.7\ncorrected source")
		updated, err := NewService(store, DefaultMaxUploadBytes).ReplaceFailedPDF(
			context.Background(), doc.ID, "corrected.pdf", source, &mockEmbedder{},
		)
		if err != nil {
			t.Fatalf("ReplaceFailedPDF returned an error: %v", err)
		}
		if updated.ID != doc.ID || updated.Status != "ready" || updated.Filename != "corrected.pdf" ||
			updated.SizeBytes != int64(len(source)) || updated.SHA256Hash == "old-hash" ||
			updated.ExtractedText != "Corrected PDF policy text" {
			t.Fatalf("replacement metadata was not committed: %+v", updated)
		}
		if chunks := store.chunks[doc.ID]; len(chunks) != 1 || chunks[0].Content != "Corrected PDF policy text" {
			t.Fatalf("replacement chunks were not committed: %+v", chunks)
		}
	})

	t.Run("extraction failure preserves source and chunks", func(t *testing.T) {
		installFakePDFTools(t)
		store := newMemRAGStore()
		doc := &Document{
			Title: "Policy", Filename: "broken.pdf", MimeType: "application/pdf",
			SizeBytes: 10, SHA256Hash: "old-hash", Status: "failed", ErrorMessage: "old extraction error",
			ChunkCount: 1,
		}
		if err := store.CreateDocument(context.Background(), doc); err != nil {
			t.Fatal(err)
		}
		store.chunks[doc.ID] = []DocumentChunk{{DocumentID: doc.ID, ChunkIndex: 0, Content: "preserved chunk"}}

		updated, err := NewService(store, DefaultMaxUploadBytes).ReplaceFailedPDF(
			context.Background(), doc.ID, "replacement.pdf", []byte("%PDF-1.7\nempty"), &mockEmbedder{},
		)
		if !errors.Is(err, ErrExtractionFailed) {
			t.Fatalf("expected extraction failure, got %v", err)
		}
		if updated == nil || updated.Status != "failed" || updated.Filename != "broken.pdf" || updated.SHA256Hash != "old-hash" {
			t.Fatalf("failed replacement changed source metadata or readiness: %+v", updated)
		}
		if chunks := store.chunks[doc.ID]; len(chunks) != 1 || chunks[0].Content != "preserved chunk" {
			t.Fatalf("failed replacement changed existing chunks: %+v", chunks)
		}
		if updated.ErrorMessage == "" || !strings.Contains(updated.ErrorMessage, "no readable text") {
			t.Fatalf("expected actionable extraction error, got %q", updated.ErrorMessage)
		}
	})

	t.Run("embedding failure preserves source and chunks", func(t *testing.T) {
		installFakePDFTools(t)
		t.Setenv("PDF_TEXT", "replacement text")
		store := newMemRAGStore()
		doc := &Document{
			Title: "Policy", Filename: "broken.pdf", MimeType: "application/pdf",
			SizeBytes: 10, SHA256Hash: "old-hash", Status: "failed", ChunkCount: 1,
		}
		if err := store.CreateDocument(context.Background(), doc); err != nil {
			t.Fatal(err)
		}
		store.chunks[doc.ID] = []DocumentChunk{{DocumentID: doc.ID, ChunkIndex: 0, Content: "preserved chunk"}}

		updated, err := NewService(store, DefaultMaxUploadBytes).ReplaceFailedPDF(
			context.Background(), doc.ID, "replacement.pdf", []byte("%PDF-1.7\nreplacement"), &mockEmbedder{fail: true},
		)
		if err == nil || updated == nil || updated.Status != "failed" || updated.Filename != "broken.pdf" {
			t.Fatalf("expected failed non-ready replacement, doc=%+v err=%v", updated, err)
		}
		if chunks := store.chunks[doc.ID]; len(chunks) != 1 || chunks[0].Content != "preserved chunk" {
			t.Fatalf("failed replacement changed existing chunks: %+v", chunks)
		}
		if strings.Contains(updated.ErrorMessage, "secret1234567890") {
			t.Fatalf("replacement failure leaked provider secret: %q", updated.ErrorMessage)
		}
	})
}

func TestIngestPersistsSanitizedPDFExtractionError(t *testing.T) {
	installFakePDFTools(t)
	t.Setenv("PDF_PAGES", "101")
	store := newMemRAGStore()

	doc, err := NewService(store, DefaultMaxUploadBytes).Ingest(
		context.Background(), "Long PDF", "long.pdf", []byte("%PDF-1.7\nmany pages"), "admin-1", &mockEmbedder{},
	)
	if !errors.Is(err, ErrExtractionFailed) {
		t.Fatalf("expected extraction failure, got %v", err)
	}
	stored, getErr := store.GetDocument(context.Background(), doc.ID)
	if getErr != nil {
		t.Fatal(getErr)
	}
	if stored.Status != "failed" || !strings.Contains(stored.ErrorMessage, "100-page processing limit") {
		t.Fatalf("expected actionable extraction error, got %+v", stored)
	}
}
