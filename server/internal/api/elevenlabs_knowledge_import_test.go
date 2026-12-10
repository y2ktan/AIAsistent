package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"aegis-voice/server/internal/auth"
	"aegis-voice/server/internal/rag"
)

type hostedRoundTripFunc func(*http.Request) (*http.Response, error)

func (f hostedRoundTripFunc) RoundTrip(request *http.Request) (*http.Response, error) {
	return f(request)
}

func TestListAttachedHostedKnowledgeBaseDocumentsPaginatesAndMarksImports(t *testing.T) {
	agentResponse := hostedAgentWithKnowledgeBase(
		`{"id":"attached_one","name":"Attached one","type":"text"},` +
			`{"id":"attached_two","name":"Attached two","type":"file"}`,
	)
	var pageRequests int
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/v1/convai/agents/agent_fixture":
			_, _ = w.Write([]byte(agentResponse))
		case r.Method == http.MethodGet && r.URL.Path == "/v1/convai/knowledge-base":
			if r.URL.Query().Get("page_size") != "100" {
				t.Errorf("unexpected Knowledge Base page size: %s", r.URL.RawQuery)
			}
			pageRequests++
			if pageRequests == 1 {
				_, _ = w.Write([]byte(`{"documents":[{"id":"unattached","name":"Unattached","type":"text"},{"id":"attached_one","name":"First","type":"text"}],"has_more":true,"next_cursor":"next_page"}`))
			} else {
				if r.URL.Query().Get("cursor") != "next_page" {
					t.Errorf("missing provider pagination cursor: %s", r.URL.RawQuery)
				}
				_, _ = w.Write([]byte(`{"documents":[{"id":"attached_two","name":"Second","type":"file"}],"has_more":false}`))
			}
		default:
			t.Errorf("unexpected provider request: %s %s", r.Method, r.URL.String())
			http.NotFound(w, r)
		}
	}))
	defer upstream.Close()
	previous := elevenLabsAdminAPIBaseURL
	elevenLabsAdminAPIBaseURL = upstream.URL
	defer func() { elevenLabsAdminAPIBaseURL = previous }()

	store, router, cookie := newHostedAPITest(t, auth.RoleAdmin)
	store.agentCfg.Mode = "elevenlabs_agent"
	imported := &rag.Document{
		Title: "First", Filename: "first.txt", MimeType: "text/plain", Status: "ready",
		Origin: rag.DocumentOriginHostedImport, HostedSourceProvider: "elevenlabs",
		HostedSourceAgentID: "agent_fixture", HostedSourceDocID: "attached_one",
	}
	if err := store.ragStore.CreateDocument(context.Background(), imported); err != nil {
		t.Fatal(err)
	}

	response := hostedAPIRequest(router, cookie, http.MethodGet, "/api/v1/admin/hosted-documents", "")
	if response.Code != http.StatusOK {
		t.Fatalf("hosted Knowledge Base discovery failed: %d %s", response.Code, response.Body.String())
	}
	var result struct {
		Documents []adminHostedKnowledgeBaseDocument `json:"documents"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if pageRequests != 2 || len(result.Documents) != 2 {
		t.Fatalf("discovery did not paginate or filter attached documents: pages=%d docs=%+v", pageRequests, result.Documents)
	}
	if result.Documents[0].ID != "attached_one" || !result.Documents[0].Imported ||
		result.Documents[0].LocalDocumentID != imported.ID || result.Documents[0].LocalStatus != "ready" ||
		result.Documents[1].ID != "attached_two" || result.Documents[1].Imported {
		t.Fatalf("unexpected attached document results: %+v", result.Documents)
	}
}

func TestHostedKnowledgeBaseDiscoveryIsAdminOnlyAndSanitizesProviderErrors(t *testing.T) {
	agentResponse := hostedAgentWithKnowledgeBase(
		`{"id":"attached_one","name":"Attached one","type":"text"}`,
	)
	var knowledgeRequests int
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/v1/convai/agents/agent_fixture" {
			_, _ = w.Write([]byte(agentResponse))
			return
		}
		knowledgeRequests++
		http.Error(w, "provider secret should not escape", http.StatusUnauthorized)
	}))
	defer upstream.Close()
	previous := elevenLabsAdminAPIBaseURL
	elevenLabsAdminAPIBaseURL = upstream.URL
	defer func() { elevenLabsAdminAPIBaseURL = previous }()

	_, userRouter, userCookie := newHostedAPITest(t, auth.RoleUser)
	response := hostedAPIRequest(userRouter, userCookie, http.MethodGet, "/api/v1/admin/hosted-documents", "")
	if response.Code != http.StatusForbidden || knowledgeRequests != 0 {
		t.Fatalf("non-admin discovery was not blocked: %d requests=%d body=%s", response.Code, knowledgeRequests, response.Body.String())
	}

	store, adminRouter, adminCookie := newHostedAPITest(t, auth.RoleAdmin)
	store.agentCfg.Mode = "elevenlabs_agent"
	response = hostedAPIRequest(adminRouter, adminCookie, http.MethodGet, "/api/v1/admin/hosted-documents", "")
	if response.Code != http.StatusBadGateway || strings.Contains(response.Body.String(), "provider secret") {
		t.Fatalf("provider error was not safely reported: %d %s", response.Code, response.Body.String())
	}
}

func TestGetHostedKnowledgeBaseDocumentContentSupportedFormats(t *testing.T) {
	fixtures := []struct {
		name, docType, format string
	}{
		{name: "text html", docType: "text", format: "html"},
		{name: "url html", docType: "url", format: "html"},
		{name: "file markdown", docType: "file", format: "markdown"},
	}
	for _, fixture := range fixtures {
		t.Run(fixture.name, func(t *testing.T) {
			upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != "/v1/convai/knowledge-base/doc_fixture" ||
					r.URL.Query().Get("agent_id") != "agent_fixture" {
					t.Errorf("unexpected content request: %s", r.URL.String())
				}
				_, _ = w.Write([]byte(`{"id":"doc_fixture","name":"Fixture","type":"` + fixture.docType +
					`","content_format":"` + fixture.format + `","extracted_inner_html":"<p>Supported content</p>"}`))
			}))
			defer upstream.Close()
			previous := elevenLabsAdminAPIBaseURL
			elevenLabsAdminAPIBaseURL = upstream.URL
			defer func() { elevenLabsAdminAPIBaseURL = previous }()

			content, err := getHostedKnowledgeBaseDocumentContent(
				context.Background(), newHostedClient(true), hostedFixtureKey, "agent_fixture", "doc_fixture",
			)
			if err != nil || content.ContentFormat != fixture.format ||
				content.ExtractedInnerHTML != "<p>Supported content</p>" {
				t.Fatalf("supported content fixture failed: content=%+v err=%v", content, err)
			}
		})
	}
}

func TestHostedKnowledgeBaseContentRequiresAttachmentAndEnforcesSizeLimit(t *testing.T) {
	agentResponse := hostedAgentWithKnowledgeBase(
		`{"id":"doc_fixture","name":"Fixture","type":"text"}`,
	)
	var contentRequests int
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v1/convai/agents/agent_fixture":
			_, _ = w.Write([]byte(agentResponse))
		case "/v1/convai/knowledge-base/doc_fixture":
			contentRequests++
			_, _ = w.Write([]byte(`{"id":"doc_fixture","name":"Fixture","type":"text","extracted_inner_html":"<p>Attached content</p>"}`))
		case "/v1/convai/knowledge-base/oversized":
			contentRequests++
			_, _ = w.Write([]byte(`{"id":"oversized","name":"Oversized","type":"text","extracted_inner_html":"` +
				strings.Repeat("x", maxHostedDocumentContentBytes+1) + `"}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer upstream.Close()
	previous := elevenLabsAdminAPIBaseURL
	elevenLabsAdminAPIBaseURL = upstream.URL
	defer func() { elevenLabsAdminAPIBaseURL = previous }()

	store, router, cookie := newHostedAPITest(t, auth.RoleAdmin)
	store.agentCfg.Mode = "elevenlabs_agent"
	response := hostedAPIRequest(
		router, cookie, http.MethodGet, "/api/v1/admin/hosted-documents/doc_fixture/content", "",
	)
	if response.Code != http.StatusOK || !strings.Contains(response.Body.String(), "Attached content") {
		t.Fatalf("attached content request failed: %d %s", response.Code, response.Body.String())
	}
	response = hostedAPIRequest(
		router, cookie, http.MethodGet, "/api/v1/admin/hosted-documents/not_attached/content", "",
	)
	if response.Code != http.StatusNotFound || contentRequests != 1 {
		t.Fatalf("unattached content was retrieved: %d content requests=%d", response.Code, contentRequests)
	}

	_, err := getHostedKnowledgeBaseDocumentContent(
		context.Background(), newHostedClient(true), hostedFixtureKey, "agent_fixture", "oversized",
	)
	if err == nil || !strings.Contains(err.Error(), "size limit") {
		t.Fatalf("oversized hosted content was accepted: %v", err)
	}
}

func TestDownloadHostedSourceFileUsesBoundedCredentialFreeRequest(t *testing.T) {
	client := &http.Client{Transport: hostedRoundTripFunc(func(request *http.Request) (*http.Response, error) {
		if request.Method != http.MethodGet || request.Header.Get("Accept-Encoding") != "identity" ||
			request.Header.Get("xi-api-key") != "" {
			t.Errorf("unexpected source-file request: method=%s headers=%v", request.Method, request.Header)
		}
		return &http.Response{
			StatusCode:    http.StatusOK,
			Header:        make(http.Header),
			Body:          io.NopCloser(strings.NewReader("original file bytes")),
			ContentLength: int64(len("original file bytes")),
		}, nil
	})}
	data, err := downloadHostedSourceFile(
		context.Background(), client, "https://8.8.8.8/source?token=short-lived", false,
	)
	if err != nil || string(data) != "original file bytes" {
		t.Fatalf("source file download failed: data=%q err=%v", data, err)
	}
}

func TestDownloadHostedSourceFileRejectsUnsafeURLsAndOversizedContent(t *testing.T) {
	requests := 0
	client := &http.Client{Transport: hostedRoundTripFunc(func(request *http.Request) (*http.Response, error) {
		requests++
		return &http.Response{
			StatusCode:    http.StatusOK,
			Header:        make(http.Header),
			Body:          io.NopCloser(strings.NewReader("unused")),
			ContentLength: int64(maxHostedSourceFileBytes + 1),
		}, nil
	})}
	for _, rawURL := range []string{
		"http://8.8.8.8/source",
		"https://user:secret@8.8.8.8/source",
		"https://127.0.0.1/source",
	} {
		if _, err := downloadHostedSourceFile(context.Background(), client, rawURL, false); err == nil {
			t.Errorf("unsafe source file URL was accepted: %q", rawURL)
		}
	}
	if _, err := downloadHostedSourceFile(
		context.Background(), client, "https://8.8.8.8/source", false,
	); !errors.Is(err, errHostedSourceFileTooLarge) {
		t.Errorf("oversized source file did not fail safely: %v", err)
	}
	if requests != 1 {
		t.Fatalf("unsafe URLs reached the source server: requests=%d", requests)
	}
}

func TestDownloadHostedKnowledgeBaseDocumentRequiresAttachedFile(t *testing.T) {
	agentResponse := hostedAgentWithKnowledgeBase(
		`{"id":"file_fixture","name":"File","type":"file"},` +
			`{"id":"text_fixture","name":"Text","type":"text"}`,
	)
	var sourceURLRequests int
	failSourceURL := false
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/v1/convai/agents/agent_fixture":
			_, _ = w.Write([]byte(agentResponse))
		case r.Method == http.MethodGet && r.URL.Path == "/v1/convai/knowledge-base/file_fixture":
			_, _ = w.Write([]byte(`{"id":"file_fixture","name":"Policy","type":"file","filename":"policy.pdf"}`))
		case r.Method == http.MethodGet && r.URL.Path == "/v1/convai/knowledge-base/text_fixture":
			_, _ = w.Write([]byte(`{"id":"text_fixture","name":"Text","type":"text"}`))
		case r.Method == http.MethodGet && r.URL.Path == "/v1/convai/knowledge-base/file_fixture/source-file-url":
			sourceURLRequests++
			if failSourceURL {
				http.Error(w, "provider secret should not escape", http.StatusBadGateway)
				return
			}
			_, _ = w.Write([]byte(`{"signed_url":"http://127.0.0.1/source"}`))
		default:
			t.Errorf("unexpected provider request: %s %s", r.Method, r.URL.String())
			http.NotFound(w, r)
		}
	}))
	defer upstream.Close()
	previous := elevenLabsAdminAPIBaseURL
	elevenLabsAdminAPIBaseURL = upstream.URL
	defer func() { elevenLabsAdminAPIBaseURL = previous }()

	store, router, cookie := newHostedAPITest(t, auth.RoleAdmin)
	store.agentCfg.Mode = "elevenlabs_agent"

	response := hostedAPIRequest(
		router, cookie, http.MethodGet, "/api/v1/admin/hosted-documents/not_attached/download", "",
	)
	if response.Code != http.StatusNotFound || sourceURLRequests != 0 {
		t.Fatalf("unattached file was retrieved: status=%d source URL requests=%d", response.Code, sourceURLRequests)
	}

	response = hostedAPIRequest(
		router, cookie, http.MethodGet, "/api/v1/admin/hosted-documents/text_fixture/download", "",
	)
	if response.Code != http.StatusConflict || sourceURLRequests != 0 {
		t.Fatalf("non-file document was offered as a source download: status=%d requests=%d", response.Code, sourceURLRequests)
	}

	response = hostedAPIRequest(
		router, cookie, http.MethodGet, "/api/v1/admin/hosted-documents/file_fixture/download", "",
	)
	if response.Code != http.StatusBadGateway || strings.Contains(response.Body.String(), "127.0.0.1") {
		t.Fatalf("unsafe source URL was not rejected safely: status=%d body=%s", response.Code, response.Body.String())
	}

	failSourceURL = true
	response = hostedAPIRequest(
		router, cookie, http.MethodGet, "/api/v1/admin/hosted-documents/file_fixture/download", "",
	)
	if response.Code != http.StatusBadGateway || strings.Contains(response.Body.String(), "provider secret") {
		t.Fatalf("provider error was not sanitized: status=%d body=%s", response.Code, response.Body.String())
	}
}

func TestImportHostedKnowledgeBaseDocumentCreatesAndRefreshesLocalSnapshot(t *testing.T) {
	agentResponse := hostedAgentWithKnowledgeBase(
		`{"id":"doc_fixture","name":"Fixture","type":"text"}`,
	)
	remoteContent := "First remote snapshot."
	var providerRequests int
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			t.Errorf("import modified the hosted source: %s %s", r.Method, r.URL.Path)
		}
		providerRequests++
		switch r.URL.Path {
		case "/v1/convai/agents/agent_fixture":
			_, _ = w.Write([]byte(agentResponse))
		case "/v1/convai/knowledge-base/doc_fixture":
			response, err := json.Marshal(hostedKnowledgeBaseContent{
				ID: "doc_fixture", Name: "Hosted policy", Type: "text",
				ContentFormat: "markdown", ExtractedInnerHTML: remoteContent,
			})
			if err != nil {
				t.Error(err)
			}
			_, _ = w.Write(response)
		default:
			t.Errorf("unexpected provider request: %s", r.URL.String())
			http.NotFound(w, r)
		}
	}))
	defer provider.Close()
	previous := elevenLabsAdminAPIBaseURL
	elevenLabsAdminAPIBaseURL = provider.URL
	defer func() { elevenLabsAdminAPIBaseURL = previous }()

	embedding := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"data":[{"index":0,"embedding":[0.1,0.2,0.3]}]}`))
	}))
	defer embedding.Close()

	store, router, cookie := newHostedAPITest(t, auth.RoleAdmin)
	store.agentCfg.Mode = "elevenlabs_agent"
	store.agentCfg.EmbeddingBaseURL = embedding.URL
	store.agentCfg.EmbeddingModel = "fixture"
	store.agentCfg.EmbeddingDim = 3

	importURL := "/api/v1/admin/hosted-documents/doc_fixture/import"
	response := hostedAPIRequest(router, cookie, http.MethodPost, importURL, `{}`)
	var first struct {
		Document rag.Document `json:"document"`
		Warning  string       `json:"warning"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &first); err != nil {
		t.Fatal(err)
	}
	if response.Code != http.StatusOK || first.Warning != "" || first.Document.Status != "ready" ||
		first.Document.Origin != rag.DocumentOriginHostedImport || first.Document.ExtractedText != "" {
		t.Fatalf("initial import failed or exposed private text: %d result=%+v body=%s", response.Code, first, response.Body.String())
	}
	local, err := store.ragStore.GetDocument(context.Background(), first.Document.ID)
	if err != nil || local.ExtractedText != remoteContent {
		t.Fatalf("imported snapshot was not stored: doc=%+v err=%v", local, err)
	}

	remoteContent = "Updated remote snapshot."
	response = hostedAPIRequest(router, cookie, http.MethodPost, importURL, `{}`)
	var second struct {
		Document rag.Document `json:"document"`
		Warning  string       `json:"warning"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &second); err != nil {
		t.Fatal(err)
	}
	local, err = store.ragStore.GetDocument(context.Background(), second.Document.ID)
	docs, listErr := store.ragStore.ListDocuments(context.Background())
	if response.Code != http.StatusOK || second.Document.ID != first.Document.ID ||
		err != nil || local.ExtractedText != remoteContent || listErr != nil || len(docs) != 1 {
		t.Fatalf("re-import did not refresh the same local record: response=%d doc=%+v stored=%+v docs=%d err=%v",
			response.Code, second.Document, local, len(docs), err)
	}
	if providerRequests != 4 {
		t.Fatalf("unexpected hosted provider request count: %d", providerRequests)
	}
}

func TestNormalizeHostedKnowledgeBaseContent(t *testing.T) {
	htmlContent, err := normalizeHostedKnowledgeBaseContent(&hostedKnowledgeBaseContent{
		ContentFormat: "html",
		ExtractedInnerHTML: `<h1>Title &amp; More</h1><p>Text <strong>inside</strong>.</p>` +
			`<script>untrusted()</script><div>last</div>`,
	})
	if err != nil || htmlContent != "Title & More\n\nText inside.\n\nlast" {
		t.Fatalf("HTML content was not safely normalized: %q err=%v", htmlContent, err)
	}

	markdownContent, err := normalizeHostedKnowledgeBaseContent(&hostedKnowledgeBaseContent{
		ContentFormat: "markdown", ExtractedInnerHTML: " # Title \r\n\r\n some\tcontent ",
	})
	if err != nil || markdownContent != "# Title\n\nsome content" {
		t.Fatalf("Markdown content was not normalized: %q err=%v", markdownContent, err)
	}
}

func TestHostedKnowledgeBaseSyncPreservesImportedSource(t *testing.T) {
	sourceEntry, err := json.Marshal(hostedKnowledgeBaseEntry{
		ID: "remote_source", Name: "Hosted source", Type: "text", UsageMode: "auto",
	})
	if err != nil {
		t.Fatal(err)
	}
	imported := []rag.Document{{
		ID: "local-copy", Status: "ready", Origin: rag.DocumentOriginHostedImport,
		HostedSourceProvider: "elevenlabs", HostedSourceAgentID: "agent_fixture",
		HostedSourceDocID: "remote_source", ElevenLabsDocID: "remote_source",
		ElevenLabsAgentID: "agent_fixture", ElevenLabsSyncStatus: "synced",
	}}
	entries, err := hostedKnowledgeBaseForSync(
		[]json.RawMessage{sourceEntry}, map[string]struct{}{}, imported, "agent_fixture",
	)
	if err != nil || len(entries) != 1 || string(entries[0]) != string(sourceEntry) {
		t.Fatalf("outbound sync did not preserve the imported remote source: entries=%s err=%v",
			entries, err)
	}
}

func TestImportedDocumentsCannotSyncOrDeleteHostedSources(t *testing.T) {
	var providerRequests int
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		providerRequests++
		http.Error(w, "unexpected provider request", http.StatusInternalServerError)
	}))
	defer upstream.Close()
	previous := elevenLabsAdminAPIBaseURL
	elevenLabsAdminAPIBaseURL = upstream.URL
	defer func() { elevenLabsAdminAPIBaseURL = previous }()

	store, router, cookie := newHostedAPITest(t, auth.RoleAdmin)
	store.agentCfg.Mode = "elevenlabs_agent"
	doc := &rag.Document{
		Title: "Imported source", Filename: "hosted-import.txt", MimeType: "text/plain",
		Status: "ready", Origin: rag.DocumentOriginHostedImport,
		HostedSourceProvider: "elevenlabs", HostedSourceAgentID: "agent_fixture",
		HostedSourceDocID: "remote_source", ElevenLabsDocID: "remote_source",
		ElevenLabsAgentID: "agent_fixture", ElevenLabsSyncStatus: "synced",
	}
	if err := store.ragStore.CreateDocument(context.Background(), doc); err != nil {
		t.Fatal(err)
	}

	response := hostedAPIRequest(
		router, cookie, http.MethodPost, "/api/v1/admin/documents/"+doc.ID+"/sync", `{}`,
	)
	if response.Code != http.StatusConflict || providerRequests != 0 {
		t.Fatalf("imported document was sent to outbound sync: %d requests=%d body=%s",
			response.Code, providerRequests, response.Body.String())
	}

	response = hostedAPIRequest(
		router, cookie, http.MethodDelete, "/api/v1/admin/documents/"+doc.ID, "",
	)
	if response.Code != http.StatusOK || providerRequests != 0 {
		t.Fatalf("deleting imported local copy touched its remote source: %d requests=%d body=%s",
			response.Code, providerRequests, response.Body.String())
	}
	if _, err := store.ragStore.GetDocument(context.Background(), doc.ID); err != rag.ErrNotFound {
		t.Fatalf("local imported copy was not deleted: %v", err)
	}
}
