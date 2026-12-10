package api

import (
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"aegis-voice/server/internal/auth"
	"aegis-voice/server/internal/rag"
)

func TestDirectHostedUploadWorksWithLocalSyncDisabledAndRetriesKnownProviderID(t *testing.T) {
	store, router, cookie := newHostedAPITest(t, auth.RoleAdmin)
	store.agentCfg.Mode = "elevenlabs_agent"
	store.agentCfg.ElevenLabsRAGSyncEnabled = false
	var currentAgent map[string]any
	if err := json.Unmarshal([]byte(hostedAgentWithKnowledgeBase(
		`{"id":"existing_file","name":"Existing","type":"file","usage_mode":"auto"}`,
	)), &currentAgent); err != nil {
		t.Fatal(err)
	}
	fileCreates, patchCalls, ragCalls := 0, 0, 0
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/v1/convai/agents/agent_fixture":
			_ = json.NewEncoder(w).Encode(currentAgent)
		case r.Method == http.MethodPost && r.URL.Path == "/v1/convai/knowledge-base/file":
			fileCreates++
			if r.Header.Get("xi-api-key") != hostedFixtureKey || !strings.HasPrefix(r.Header.Get("Content-Type"), "multipart/form-data;") {
				t.Error("file upload did not use authenticated multipart")
			}
			if err := r.ParseMultipartForm(rag.DefaultMaxUploadBytes); err != nil {
				t.Errorf("invalid multipart upload: %v", err)
			}
			file, header, err := r.FormFile("file")
			if err != nil {
				t.Errorf("upload omitted file: %v", err)
			} else {
				defer file.Close()
				data, _ := io.ReadAll(file)
				if header.Filename != "handbook.txt" || header.Header.Get("Content-Type") != "text/plain" ||
					string(data) != strings.Repeat("hosted policy ", 50) {
					t.Error("provider received unexpected uploaded file data")
				}
			}
			if r.FormValue("name") != "Handbook" {
				t.Errorf("provider received unexpected document name: %q", r.FormValue("name"))
			}
			w.WriteHeader(http.StatusCreated)
			_, _ = w.Write([]byte(`{"id":"hosted_file_1","name":"Handbook"}`))
		case r.Method == http.MethodPatch && r.URL.Path == "/v1/convai/agents/agent_fixture":
			patchCalls++
			if patchCalls == 1 {
				http.Error(w, "temporary", http.StatusInternalServerError)
				return
			}
			var patch map[string]any
			if err := json.NewDecoder(r.Body).Decode(&patch); err != nil {
				t.Errorf("could not decode agent patch: %v", err)
				return
			}
			conversation := currentAgent["conversation_config"].(map[string]any)
			agent := conversation["agent"].(map[string]any)
			prompt := agent["prompt"].(map[string]any)
			patchConversation := patch["conversation_config"].(map[string]any)
			patchAgent := patchConversation["agent"].(map[string]any)
			patchPrompt := patchAgent["prompt"].(map[string]any)
			prompt["knowledge_base"] = patchPrompt["knowledge_base"]
			prompt["rag"] = patchPrompt["rag"]
			_, _ = w.Write([]byte(`{}`))
		case r.Method == http.MethodPost && r.URL.Path == "/v1/convai/knowledge-base/hosted_file_1/rag-index":
			ragCalls++
			_, _ = w.Write([]byte(`{"id":"hosted_file_1","status":"succeeded"}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer upstream.Close()
	previous := elevenLabsAdminAPIBaseURL
	elevenLabsAdminAPIBaseURL = upstream.URL
	defer func() { elevenLabsAdminAPIBaseURL = previous }()

	data := []byte(strings.Repeat("hosted policy ", 50))
	response := hostedMultipartUploadAPIRequest(t, router, cookie, "handbook.txt", "Handbook", data)
	if response.Code != http.StatusBadGateway {
		t.Fatalf("expected attachment failure before retry, got %d: %s", response.Code, response.Body.String())
	}
	var first struct {
		Upload HostedDocumentUploadRecord `json:"upload"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &first); err != nil {
		t.Fatal(err)
	}
	if first.Upload.Status != "failed" || first.Upload.ProviderDocumentID != "hosted_file_1" {
		t.Fatalf("failed upload did not retain known provider ID: %+v", first.Upload)
	}

	response = hostedAPIRequest(
		router, cookie, http.MethodPost,
		"/api/v1/admin/hosted-document-uploads/"+first.Upload.ID+"/retry", "",
	)
	if response.Code != http.StatusOK {
		t.Fatalf("retry failed: %d %s", response.Code, response.Body.String())
	}
	var retried struct {
		Upload HostedDocumentUploadRecord `json:"upload"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &retried); err != nil {
		t.Fatal(err)
	}
	if retried.Upload.Status != "ready" || retried.Upload.ProviderDocumentID != "hosted_file_1" {
		t.Fatalf("retry did not complete hosted upload: %+v", retried.Upload)
	}
	response = hostedAPIRequest(router, cookie, http.MethodGet, "/api/v1/admin/hosted-document-uploads", "")
	var listed struct {
		Uploads []HostedDocumentUploadRecord `json:"uploads"`
	}
	if response.Code != http.StatusOK || json.Unmarshal(response.Body.Bytes(), &listed) != nil ||
		len(listed.Uploads) != 1 || listed.Uploads[0].Status != "ready" {
		t.Fatalf("hosted upload state was not retained: %d %s", response.Code, response.Body.String())
	}
	if fileCreates != 1 || patchCalls != 2 || ragCalls != 1 {
		t.Fatalf("retry did not reuse provider file: creates=%d patches=%d rag=%d", fileCreates, patchCalls, ragCalls)
	}
	prompt := currentAgent["conversation_config"].(map[string]any)["agent"].(map[string]any)["prompt"].(map[string]any)
	var attached []hostedKnowledgeBaseEntry
	entries, err := json.Marshal(prompt["knowledge_base"])
	if err != nil || json.Unmarshal(entries, &attached) != nil || len(attached) != 2 ||
		attached[0].ID != "existing_file" || attached[1].ID != "hosted_file_1" {
		t.Fatalf("upload did not preserve existing Knowledge Base entries: %s", entries)
	}
	var ragSettings struct {
		Enabled bool `json:"enabled"`
	}
	ragRaw, _ := json.Marshal(prompt["rag"])
	if err := json.Unmarshal(ragRaw, &ragSettings); err != nil || !ragSettings.Enabled {
		t.Fatalf("hosted RAG was not enabled: %s", ragRaw)
	}
	store.ragStore.mu.Lock()
	localDocumentCount := len(store.ragStore.docs)
	store.ragStore.mu.Unlock()
	if localDocumentCount != 0 || store.agentCfg.ElevenLabsRAGSyncEnabled {
		t.Fatal("direct hosted upload created local RAG documents or depended on local sync")
	}
}

func TestDirectHostedUploadAmbiguousCreateOutcomeCannotBeRetried(t *testing.T) {
	store, router, cookie := newHostedAPITest(t, auth.RoleAdmin)
	store.agentCfg.Mode = "elevenlabs_agent"
	store.agentCfg.ElevenLabsRAGSyncEnabled = false
	var fileCreates int
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/v1/convai/agents/agent_fixture":
			_, _ = w.Write([]byte(hostedAgentWithKnowledgeBase("")))
		case r.Method == http.MethodPost && r.URL.Path == "/v1/convai/knowledge-base/file":
			fileCreates++
			http.Error(w, "uncertain provider result", http.StatusServiceUnavailable)
		default:
			http.NotFound(w, r)
		}
	}))
	defer upstream.Close()
	previous := elevenLabsAdminAPIBaseURL
	elevenLabsAdminAPIBaseURL = upstream.URL
	defer func() { elevenLabsAdminAPIBaseURL = previous }()

	response := hostedMultipartUploadAPIRequest(
		t, router, cookie, "policy.txt", "Policy", []byte("valid text file"),
	)
	if response.Code != http.StatusBadGateway {
		t.Fatalf("expected provider error, got %d: %s", response.Code, response.Body.String())
	}
	var failed struct {
		Upload HostedDocumentUploadRecord `json:"upload"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &failed); err != nil {
		t.Fatal(err)
	}
	if failed.Upload.Status != "reconciliation_pending" || failed.Upload.ProviderDocumentID != "" {
		t.Fatalf("ambiguous create was not retained safely: %+v", failed.Upload)
	}
	response = hostedAPIRequest(
		router, cookie, http.MethodPost,
		"/api/v1/admin/hosted-document-uploads/"+failed.Upload.ID+"/retry", "",
	)
	if response.Code != http.StatusConflict || fileCreates != 1 {
		t.Fatalf("ambiguous upload retry could create a duplicate: status=%d creates=%d body=%s",
			response.Code, fileCreates, response.Body.String())
	}
	if store.agentCfg.ElevenLabsRAGSyncEnabled {
		t.Fatal("test setup unexpectedly enabled local RAG synchronization")
	}
}

func TestDirectHostedUploadRejectsSpoofedFileBeforeCreatingIntent(t *testing.T) {
	store, router, cookie := newHostedAPITest(t, auth.RoleAdmin)
	store.agentCfg.Mode = "elevenlabs_agent"
	store.agentCfg.ElevenLabsRAGSyncEnabled = false
	response := hostedMultipartUploadAPIRequest(
		t, router, cookie, "policy.pdf", "Policy", []byte("not a PDF"),
	)
	if response.Code != http.StatusBadRequest || len(store.hostedUploads) != 0 {
		t.Fatalf("spoofed file was not rejected before provider intent: %d %s", response.Code, response.Body.String())
	}
}

func hostedMultipartUploadAPIRequest(
	t *testing.T,
	router http.Handler,
	cookie *http.Cookie,
	filename, name string,
	data []byte,
) *httptest.ResponseRecorder {
	t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	file, err := writer.CreateFormFile("file", filename)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := file.Write(data); err != nil {
		t.Fatal(err)
	}
	if err := writer.WriteField("name", name); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodPost, "/api/v1/admin/hosted-document-uploads", &body)
	request.Header.Set("Content-Type", writer.FormDataContentType())
	request.Header.Set("Origin", "https://aegis.local")
	request.Header.Set("X-CSRF-Token", "fixture-csrf")
	request.AddCookie(cookie)
	response := httptest.NewRecorder()
	router.ServeHTTP(response, request)
	return response
}
