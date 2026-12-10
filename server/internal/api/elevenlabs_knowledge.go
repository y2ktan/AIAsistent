package api

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"net/url"
	"path/filepath"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"aegis-voice/server/internal/rag"
	"aegis-voice/server/internal/security"
	"github.com/google/uuid"
	htmlparser "golang.org/x/net/html"
)

const (
	hostedRAGMinimumBytes         = 500
	hostedRAGModel                = "e5_mistral_7b_instruct"
	hostedDocumentSyncTimeout     = 60 * time.Second
	hostedDocumentImportTimeout   = 10 * time.Minute
	hostedSyncStateSaveTimeout    = 5 * time.Second
	hostedKnowledgeBasePageSize   = 100
	hostedKnowledgeBaseMaxPages   = 100
	maxHostedDocumentContentBytes = 1 << 20
	maxHostedSourceFileBytes      = rag.DefaultMaxUploadBytes
)

var errHostedSourceFileTooLarge = errors.New("hosted source file exceeds the download size limit")

type adminHostedKnowledgeBaseDocument struct {
	ID              string `json:"id"`
	Name            string `json:"name"`
	Type            string `json:"type"`
	Imported        bool   `json:"imported"`
	LocalDocumentID string `json:"localDocumentId,omitempty"`
	LocalStatus     string `json:"localStatus,omitempty"`
	LocalHasText    bool   `json:"localHasExtractedText"`
	DirectUploadID  string `json:"directUploadId,omitempty"`
	DirectStatus    string `json:"directUploadStatus,omitempty"`
	DirectError     string `json:"directUploadError,omitempty"`
}

type hostedKnowledgeBaseContent struct {
	ID                 string `json:"id"`
	Name               string `json:"name"`
	Type               string `json:"type"`
	ExtractedInnerHTML string `json:"extracted_inner_html"`
	ContentFormat      string `json:"content_format"`
	Filename           string `json:"filename"`
}

type hostedKnowledgeBaseFileDetails struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Type     string `json:"type"`
	Filename string `json:"filename"`
}

func (s *Server) HandleListHostedKnowledgeBaseDocuments(w http.ResponseWriter, r *http.Request) {
	config, err := s.adminStore.GetAgentConfig(r.Context())
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load hosted agent configuration"})
		return
	}
	if config == nil || config.Mode != "elevenlabs_agent" {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "Switch to hosted mode before importing Knowledge Base documents."})
		return
	}
	if s.ragSvc == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "local document storage is unavailable"})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), hostedDocumentSyncTimeout)
	defer cancel()
	agent, key, client, err := s.hostedKnowledgeBaseAgent(ctx, config)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}

	attachedIDs, err := attachedHostedKnowledgeBaseIDs(agent)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	items, err := listAttachedHostedKnowledgeBaseDocuments(ctx, client, key, attachedIDs)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].Name == items[j].Name {
			return items[i].ID < items[j].ID
		}
		return items[i].Name < items[j].Name
	})
	for i := range items {
		doc, err := s.ragSvc.GetDocumentByHostedSource(
			ctx, "elevenlabs", config.ElevenLabsAgentID, items[i].ID,
		)
		if errors.Is(err, rag.ErrNotFound) {
			continue
		}
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load imported document status"})
			return
		}
		items[i].Imported = true
		items[i].LocalDocumentID = doc.ID
		items[i].LocalStatus = doc.Status
		items[i].LocalHasText = doc.HasExtractedText
	}
	uploads, err := s.adminStore.ListHostedDocumentUploads(ctx, config.ElevenLabsAgentID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load hosted upload status"})
		return
	}
	uploadsByProviderID := make(map[string]HostedDocumentUploadRecord, len(uploads))
	for _, upload := range uploads {
		if upload.ProviderDocumentID != "" {
			uploadsByProviderID[upload.ProviderDocumentID] = upload
		}
	}
	for i := range items {
		if upload, ok := uploadsByProviderID[items[i].ID]; ok {
			items[i].DirectUploadID = upload.ID
			items[i].DirectStatus = upload.Status
			items[i].DirectError = upload.ErrorMessage
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"documents": items, "uploads": uploads})
}

func (s *Server) HandleGetHostedKnowledgeBaseDocumentContent(w http.ResponseWriter, r *http.Request) {
	config, err := s.adminStore.GetAgentConfig(r.Context())
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load hosted agent configuration"})
		return
	}
	if config == nil || config.Mode != "elevenlabs_agent" {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "Switch to hosted mode before importing Knowledge Base documents."})
		return
	}
	docID := r.PathValue("id")
	if !validHostedID(docID) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid hosted document ID"})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), hostedDocumentSyncTimeout)
	defer cancel()
	agent, key, client, err := s.hostedKnowledgeBaseAgent(ctx, config)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	attachedIDs, err := attachedHostedKnowledgeBaseIDs(agent)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	if _, attached := attachedIDs[docID]; !attached {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "document is not attached to the configured hosted agent"})
		return
	}
	content, err := getHostedKnowledgeBaseDocumentContent(
		ctx, client, key, config.ElevenLabsAgentID, docID,
	)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"document": content})
}

func (s *Server) HandleDownloadHostedKnowledgeBaseDocument(w http.ResponseWriter, r *http.Request) {
	config, err := s.adminStore.GetAgentConfig(r.Context())
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load hosted agent configuration"})
		return
	}
	if config == nil || config.Mode != "elevenlabs_agent" {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "Switch to hosted mode before downloading Knowledge Base documents."})
		return
	}
	docID := r.PathValue("id")
	if !validHostedID(docID) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid hosted document ID"})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), hostedDocumentSyncTimeout)
	defer cancel()
	agent, key, client, err := s.hostedKnowledgeBaseAgent(ctx, config)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	attachedIDs, err := attachedHostedKnowledgeBaseIDs(agent)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	if _, attached := attachedIDs[docID]; !attached {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "document is not attached to the configured hosted agent"})
		return
	}

	var details hostedKnowledgeBaseFileDetails
	detailsPath := "/v1/convai/knowledge-base/" + url.PathEscape(docID) + "?agent_id=" +
		url.QueryEscape(config.ElevenLabsAgentID)
	if err := hostedRequest(ctx, client, key, detailsPath, &details); err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	if details.ID != docID || details.Type != "file" {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "Original source files are available only for file-type Knowledge Base documents."})
		return
	}
	filename := hostedSourceFilename(details.Filename)
	if filename == "" {
		filename = hostedSourceFilename(details.Name)
	}
	if filename == "" {
		filename = "hosted-document"
	}

	var source struct {
		SignedURL string `json:"signed_url"`
	}
	sourcePath := "/v1/convai/knowledge-base/" + url.PathEscape(docID) + "/source-file-url"
	if err := hostedRequest(ctx, client, key, sourcePath, &source); err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	data, err := downloadHostedSourceFile(ctx, newHostedSourceFileClient(s.allowPrivate), source.SignedURL, s.allowPrivate)
	if errors.Is(err, errHostedSourceFileTooLarge) {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "hosted source file exceeds the download size limit"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "could not safely download the hosted source file"})
		return
	}

	disposition := mime.FormatMediaType("attachment", map[string]string{"filename": filename})
	if disposition == "" {
		disposition = `attachment; filename="hosted-document"`
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", disposition)
	w.Header().Set("Content-Length", fmt.Sprint(len(data)))
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (s *Server) HandleUploadHostedDocument(w http.ResponseWriter, r *http.Request) {
	config, err := s.adminStore.GetAgentConfig(r.Context())
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load hosted agent configuration"})
		return
	}
	if config == nil || config.Mode != "elevenlabs_agent" {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "Switch to hosted mode before uploading Knowledge Base documents."})
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, rag.DefaultMaxUploadBytes+(1<<20))
	if err := r.ParseMultipartForm(rag.DefaultMaxUploadBytes); err != nil {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "upload exceeds maximum size"})
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "missing file field"})
		return
	}
	defer func() { _ = file.Close() }()
	data, err := io.ReadAll(io.LimitReader(file, rag.DefaultMaxUploadBytes+1))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "failed to read file"})
		return
	}
	_, mimeType, err := rag.ValidateUpload(header.Filename, data, rag.DefaultMaxUploadBytes)
	if err != nil {
		if errors.Is(err, rag.ErrPayloadTooLarge) {
			writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	filename := hostedSourceFilename(header.Filename)
	if filename == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid filename"})
		return
	}
	name := strings.TrimSpace(r.FormValue("name"))
	if name == "" {
		name = strings.TrimSuffix(filename, filepath.Ext(filename))
	}
	if len(name) > 256 || strings.ContainsRune(name, '\x00') || !utf8.ValidString(name) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid document name"})
		return
	}
	if !validHostedID(config.ElevenLabsAgentID) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Configure a valid private ElevenLabs agent ID."})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), hostedDocumentImportTimeout)
	defer cancel()
	_, key, client, err := s.hostedKnowledgeBaseAgent(ctx, config)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	sum := sha256.Sum256(data)
	upload := &HostedDocumentUploadRecord{
		AgentID:    config.ElevenLabsAgentID,
		Name:       name,
		Filename:   filename,
		MimeType:   mimeType,
		SizeBytes:  int64(len(data)),
		SHA256Hash: hex.EncodeToString(sum[:]),
		Status:     "creating",
	}
	if err := s.adminStore.CreateHostedDocumentUploadIntent(ctx, upload); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "could not record hosted upload intent"})
		return
	}

	providerID, ambiguous, err := createHostedKnowledgeBaseFile(
		ctx, client, key, filename, mimeType, name, data,
	)
	if err != nil {
		status := "failed"
		if ambiguous {
			status = "reconciliation_pending"
		}
		if saveErr := s.setHostedDocumentUploadState(ctx, upload, status, err); saveErr != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "hosted upload failed and its state could not be saved"})
			return
		}
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": upload.ErrorMessage, "upload": upload})
		return
	}
	upload.ProviderDocumentID = providerID
	if err := s.setHostedDocumentUploadState(ctx, upload, "attaching", nil); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "hosted file was created but its provider ID could not be saved"})
		return
	}
	if err := s.finishHostedDocumentUpload(ctx, config, upload); err != nil {
		if saveErr := s.setHostedDocumentUploadState(ctx, upload, "failed", err); saveErr != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "hosted upload failed and its state could not be saved"})
			return
		}
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": upload.ErrorMessage, "upload": upload})
		return
	}
	s.audit(r.Context(), r, "admin.rag.hosted_file_upload", "hosted_document", providerID, "success", map[string]any{
		"filename": filename, "status": upload.Status,
	})
	statusCode := http.StatusCreated
	if upload.Status == "indexing" {
		statusCode = http.StatusAccepted
	}
	writeJSON(w, statusCode, map[string]any{"upload": upload})
}

func (s *Server) HandleListHostedDocumentUploads(w http.ResponseWriter, r *http.Request) {
	config, err := s.adminStore.GetAgentConfig(r.Context())
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load hosted agent configuration"})
		return
	}
	if config == nil || config.Mode != "elevenlabs_agent" {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "Switch to hosted mode to view hosted uploads."})
		return
	}
	uploads, err := s.adminStore.ListHostedDocumentUploads(r.Context(), config.ElevenLabsAgentID)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load hosted uploads"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"uploads": uploads})
}

func (s *Server) HandleRetryHostedDocumentUpload(w http.ResponseWriter, r *http.Request) {
	config, err := s.adminStore.GetAgentConfig(r.Context())
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load hosted agent configuration"})
		return
	}
	if config == nil || config.Mode != "elevenlabs_agent" {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "Switch to hosted mode before retrying hosted uploads."})
		return
	}
	uploadID := r.PathValue("id")
	if _, err := uuid.Parse(uploadID); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid hosted upload ID"})
		return
	}
	upload, err := s.adminStore.GetHostedDocumentUpload(r.Context(), uploadID)
	if errors.Is(err, ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "hosted upload not found"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load hosted upload"})
		return
	}
	if upload.AgentID != config.ElevenLabsAgentID {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "hosted upload not found"})
		return
	}
	if upload.ProviderDocumentID == "" {
		writeJSON(w, http.StatusConflict, map[string]any{
			"error":  "This upload has no verified provider ID. Reconcile it in ElevenLabs before starting another upload.",
			"upload": upload,
		})
		return
	}
	if upload.Status == "ready" {
		writeJSON(w, http.StatusOK, map[string]any{"upload": upload})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), hostedDocumentSyncTimeout)
	defer cancel()
	if err := s.finishHostedDocumentUpload(ctx, config, upload); err != nil {
		if saveErr := s.setHostedDocumentUploadState(ctx, upload, "failed", err); saveErr != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "hosted retry failed and its state could not be saved"})
			return
		}
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": upload.ErrorMessage, "upload": upload})
		return
	}
	statusCode := http.StatusOK
	if upload.Status == "indexing" {
		statusCode = http.StatusAccepted
	}
	writeJSON(w, statusCode, map[string]any{"upload": upload})
}

func (s *Server) HandleImportHostedKnowledgeBaseDocument(w http.ResponseWriter, r *http.Request) {
	config, err := s.adminStore.GetAgentConfig(r.Context())
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load hosted agent configuration"})
		return
	}
	if config == nil || config.Mode != "elevenlabs_agent" {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "Switch to hosted mode before importing Knowledge Base documents."})
		return
	}
	if s.ragSvc == nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "local document storage is unavailable"})
		return
	}
	docID := r.PathValue("id")
	if !validHostedID(docID) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid hosted document ID"})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), hostedDocumentImportTimeout)
	defer cancel()
	agent, key, client, err := s.hostedKnowledgeBaseAgent(ctx, config)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	attachedIDs, err := attachedHostedKnowledgeBaseIDs(agent)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	if _, attached := attachedIDs[docID]; !attached {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "document is not attached to the configured hosted agent"})
		return
	}
	content, err := getHostedKnowledgeBaseDocumentContent(
		ctx, client, key, config.ElevenLabsAgentID, docID,
	)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	text, err := normalizeHostedKnowledgeBaseContent(content)
	if err != nil {
		writeJSON(w, http.StatusUnprocessableEntity, map[string]string{"error": err.Error()})
		return
	}
	embedder, embedderErr := s.activeEmbedder(ctx)
	doc, err := s.ragSvc.ImportHostedText(
		ctx, content.Name, text, "elevenlabs", config.ElevenLabsAgentID, docID, embedder,
	)
	if err != nil && doc == nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to save imported document"})
		return
	}
	if err != nil {
		s.audit(r.Context(), r, "admin.rag.hosted_import", "document", doc.ID, "failed", map[string]any{"status": doc.Status})
		warning := "Imported content was retained locally but indexing failed: " + doc.ErrorMessage
		if embedderErr != nil {
			warning = "Imported content was retained locally but indexing failed. Configure the embedding endpoint, model, and provider API key in AI Agent settings, then retry indexing."
		}
		writeJSON(w, http.StatusOK, map[string]any{"document": doc, "warning": warning})
		return
	}
	s.audit(r.Context(), r, "admin.rag.hosted_import", "document", doc.ID, "success", map[string]any{"status": doc.Status})
	writeJSON(w, http.StatusOK, map[string]any{"document": doc})
}

func hostedSourceFilename(filename string) string {
	filename = strings.ReplaceAll(filename, `\`, "/")
	filename = filepath.Base(filename)
	filename = strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f {
			return -1
		}
		return r
	}, filename)
	if filename == "." || filename == "/" {
		return ""
	}
	return strings.TrimSpace(filename)
}

func newHostedSourceFileClient(allowPrivate bool) *http.Client {
	client := security.NewSafeHTTPClient(allowPrivate, hostedDocumentSyncTimeout)
	policy := security.SSRFPolicy{AllowPrivate: allowPrivate}
	client.CheckRedirect = func(req *http.Request, via []*http.Request) error {
		if len(via) >= 3 || req.URL.Scheme != "https" || req.URL.User != nil {
			return errors.New("unsafe hosted source file redirect")
		}
		if _, err := policy.ValidateHTTPURL(req.URL.String()); err != nil {
			return errors.New("unsafe hosted source file redirect")
		}
		return nil
	}
	return client
}

func downloadHostedSourceFile(
	ctx context.Context,
	client *http.Client,
	rawURL string,
	allowPrivate bool,
) ([]byte, error) {
	sourceURL, err := url.Parse(rawURL)
	if err != nil || sourceURL.Scheme != "https" || sourceURL.Hostname() == "" || sourceURL.User != nil {
		return nil, errors.New("ElevenLabs returned an invalid source file URL.")
	}
	policy := security.SSRFPolicy{AllowPrivate: allowPrivate}
	if _, err := policy.ValidateHTTPURL(rawURL); err != nil {
		return nil, errors.New("ElevenLabs returned an unsafe source file URL.")
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, sourceURL.String(), nil)
	if err != nil {
		return nil, errors.New("Could not prepare the hosted source file request.")
	}
	request.Header.Set("Accept-Encoding", "identity")
	response, err := client.Do(request)
	if err != nil {
		return nil, errors.New("Could not retrieve the hosted source file.")
	}
	defer response.Body.Close()
	if response.StatusCode < http.StatusOK || response.StatusCode >= http.StatusMultipleChoices {
		return nil, errors.New("ElevenLabs could not provide the hosted source file.")
	}
	if response.ContentLength > maxHostedSourceFileBytes {
		return nil, errHostedSourceFileTooLarge
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, maxHostedSourceFileBytes+1))
	if err != nil {
		return nil, errors.New("Could not read the hosted source file.")
	}
	if int64(len(data)) > maxHostedSourceFileBytes {
		return nil, errHostedSourceFileTooLarge
	}
	return data, nil
}

func createHostedKnowledgeBaseFile(
	ctx context.Context,
	client *http.Client,
	key, filename, mimeType, name string,
	data []byte,
) (string, bool, error) {
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	headers := make(textproto.MIMEHeader)
	headers.Set("Content-Disposition", mime.FormatMediaType("form-data", map[string]string{
		"name": "file", "filename": filename,
	}))
	headers.Set("Content-Type", mimeType)
	part, err := writer.CreatePart(headers)
	if err != nil {
		return "", false, errors.New("Could not prepare the ElevenLabs file upload.")
	}
	if _, err := part.Write(data); err != nil {
		return "", false, errors.New("Could not prepare the ElevenLabs file upload.")
	}
	if err := writer.WriteField("name", name); err != nil {
		return "", false, errors.New("Could not prepare the ElevenLabs file upload.")
	}
	if err := writer.Close(); err != nil {
		return "", false, errors.New("Could not prepare the ElevenLabs file upload.")
	}
	request, err := http.NewRequestWithContext(
		ctx, http.MethodPost, strings.TrimRight(elevenLabsAdminAPIBaseURL, "/")+"/v1/convai/knowledge-base/file",
		&body,
	)
	if err != nil {
		return "", false, errors.New("Could not prepare the ElevenLabs file upload.")
	}
	request.Header.Set("xi-api-key", key)
	request.Header.Set("Content-Type", writer.FormDataContentType())
	response, err := client.Do(request)
	if err != nil {
		return "", true, errors.New("ElevenLabs upload outcome is uncertain; reconcile the Knowledge Base before retrying.")
	}
	defer response.Body.Close()
	if response.StatusCode < http.StatusOK || response.StatusCode >= http.StatusMultipleChoices {
		ambiguous := response.StatusCode >= http.StatusInternalServerError ||
			response.StatusCode >= http.StatusMultipleChoices && response.StatusCode < http.StatusBadRequest
		return "", ambiguous, &hostedProviderError{status: response.StatusCode}
	}
	const maxHostedFileCreateResponseBytes = 2 << 20
	responseBody, err := io.ReadAll(io.LimitReader(response.Body, maxHostedFileCreateResponseBytes+1))
	if err != nil || len(responseBody) > maxHostedFileCreateResponseBytes {
		return "", true, errors.New("ElevenLabs upload outcome is uncertain; reconcile the Knowledge Base before retrying.")
	}
	var result struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	if err := json.Unmarshal(responseBody, &result); err != nil || !validHostedID(result.ID) {
		return "", true, errors.New("ElevenLabs upload outcome is uncertain; reconcile the Knowledge Base before retrying.")
	}
	return result.ID, false, nil
}

func hostedKnowledgeBaseWithDirectUpload(
	currentEntries []json.RawMessage,
	docID, name string,
) ([]json.RawMessage, error) {
	entries := make([]json.RawMessage, 0, len(currentEntries)+1)
	for _, raw := range currentEntries {
		var entry hostedKnowledgeBaseEntry
		if err := json.Unmarshal(raw, &entry); err != nil || !validHostedID(entry.ID) {
			return nil, errors.New("ElevenLabs returned an invalid Knowledge Base entry.")
		}
		if entry.ID == docID {
			if entry.Type != "file" {
				return nil, errors.New("The hosted upload ID conflicts with a non-file Knowledge Base entry.")
			}
			return currentEntries, nil
		}
		entries = append(entries, raw)
	}
	entry, err := json.Marshal(hostedKnowledgeBaseEntry{
		ID:        docID,
		Name:      name,
		Type:      "file",
		UsageMode: "auto",
	})
	if err != nil {
		return nil, errors.New("Could not encode the hosted Knowledge Base configuration.")
	}
	return append(entries, entry), nil
}

func (s *Server) setHostedDocumentUploadState(
	ctx context.Context,
	upload *HostedDocumentUploadRecord,
	status string,
	stateErr error,
) error {
	upload.Status = status
	upload.ErrorMessage = ""
	if stateErr != nil {
		upload.ErrorMessage = security.RedactString(stateErr.Error())
	}
	err := s.adminStore.UpdateHostedDocumentUpload(ctx, upload)
	if err != nil && ctx.Err() != nil {
		persistCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), hostedSyncStateSaveTimeout)
		defer cancel()
		err = s.adminStore.UpdateHostedDocumentUpload(persistCtx, upload)
	}
	if err != nil {
		return errors.New("Could not save hosted upload status.")
	}
	return nil
}

func (s *Server) finishHostedDocumentUpload(
	ctx context.Context,
	config *AgentConfigRecord,
	upload *HostedDocumentUploadRecord,
) error {
	if !validHostedID(upload.ProviderDocumentID) || upload.AgentID != config.ElevenLabsAgentID {
		return errors.New("The hosted upload reference is invalid.")
	}
	if err := s.setHostedDocumentUploadState(ctx, upload, "attaching", nil); err != nil {
		return err
	}
	agent, key, client, err := s.hostedKnowledgeBaseAgent(ctx, config)
	if err != nil {
		return err
	}
	prompt := agent.Conversation.Agent.Prompt
	knowledgeBase, err := hostedKnowledgeBaseWithDirectUpload(
		prompt.KnowledgeBase,
		upload.ProviderDocumentID,
		upload.Name,
	)
	if err != nil {
		return err
	}
	ragSettings, err := hostedRAGSettings(prompt.RAG)
	if err != nil {
		return err
	}
	agentPath := "/v1/convai/agents/" + url.PathEscape(config.ElevenLabsAgentID)
	payload := map[string]any{
		"conversation_config": map[string]any{
			"agent": map[string]any{
				"prompt": map[string]any{
					"knowledge_base": knowledgeBase,
					"rag":            ragSettings,
				},
			},
		},
	}
	if err := hostedPatch(ctx, client, key, agentPath, payload); err != nil {
		return err
	}
	verified, err := loadHostedAgent(ctx, client, key, config.ElevenLabsAgentID)
	if err != nil {
		return fmt.Errorf("Hosted Knowledge Base update could not be verified: %w", err)
	}
	if err := verifyHostedKnowledgeBase(
		verified.Conversation.Agent.Prompt.KnowledgeBase,
		knowledgeBase,
		map[string]struct{}{upload.ProviderDocumentID: {}},
	); err != nil {
		return err
	}
	fileAttached := false
	for _, raw := range verified.Conversation.Agent.Prompt.KnowledgeBase {
		var entry hostedKnowledgeBaseEntry
		if err := json.Unmarshal(raw, &entry); err != nil {
			return errors.New("ElevenLabs returned an invalid Knowledge Base entry.")
		}
		if entry.ID == upload.ProviderDocumentID {
			if entry.Type != "file" {
				return errors.New("The uploaded Knowledge Base document was not verified as a file.")
			}
			fileAttached = true
			break
		}
	}
	if !fileAttached {
		return errors.New("Hosted Knowledge Base file attachment could not be verified.")
	}
	var verifiedRAG struct {
		Enabled bool `json:"enabled"`
	}
	if err := json.Unmarshal(verified.Conversation.Agent.Prompt.RAG, &verifiedRAG); err != nil || !verifiedRAG.Enabled {
		return errors.New("Hosted RAG enablement could not be verified.")
	}

	status := "ready"
	if upload.SizeBytes >= hostedRAGMinimumBytes {
		if err := s.setHostedDocumentUploadState(ctx, upload, "indexing", nil); err != nil {
			return err
		}
		indexStatus, err := computeHostedRAGIndex(ctx, client, key, upload.ProviderDocumentID)
		if err != nil {
			return err
		}
		if indexStatus == "indexing" {
			status = "indexing"
		}
	}
	return s.setHostedDocumentUploadState(ctx, upload, status, nil)
}

func normalizeHostedKnowledgeBaseContent(content *hostedKnowledgeBaseContent) (string, error) {
	if content == nil || !utf8.ValidString(content.ExtractedInnerHTML) ||
		strings.ContainsRune(content.ExtractedInnerHTML, '\x00') {
		return "", errors.New("The selected Knowledge Base document contains unsupported text.")
	}
	var raw string
	if content.ContentFormat == "markdown" {
		raw = content.ExtractedInnerHTML
	} else if content.ContentFormat == "html" {
		root, err := htmlparser.Parse(strings.NewReader(content.ExtractedInnerHTML))
		if err != nil {
			return "", errors.New("The selected Knowledge Base document could not be converted to text.")
		}
		var output strings.Builder
		var walk func(*htmlparser.Node)
		walk = func(node *htmlparser.Node) {
			if node.Type == htmlparser.ElementNode {
				switch node.Data {
				case "head", "script", "style", "template", "noscript", "svg", "iframe", "object":
					return
				}
				if isHostedHTMLBlock(node.Data) {
					output.WriteByte('\n')
				}
			}
			if node.Type == htmlparser.TextNode {
				output.WriteString(node.Data)
			}
			for child := node.FirstChild; child != nil; child = child.NextSibling {
				walk(child)
			}
			if node.Type == htmlparser.ElementNode && isHostedHTMLBlock(node.Data) {
				output.WriteByte('\n')
			}
		}
		walk(root)
		raw = output.String()
	} else {
		return "", errors.New("The selected Knowledge Base document uses an unsupported content format.")
	}
	text := normalizeHostedTextWhitespace(raw)
	if text == "" {
		return "", errors.New("The selected Knowledge Base document has no readable text.")
	}
	return text, nil
}

func isHostedHTMLBlock(tag string) bool {
	switch tag {
	case "address", "article", "blockquote", "br", "dd", "div", "dl", "dt", "fieldset",
		"figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6",
		"header", "hr", "li", "main", "ol", "p", "pre", "section", "table", "tbody",
		"td", "tfoot", "th", "thead", "tr", "ul":
		return true
	default:
		return false
	}
}

func normalizeHostedTextWhitespace(raw string) string {
	raw = strings.ReplaceAll(raw, "\r\n", "\n")
	lines := strings.Split(raw, "\n")
	normalized := make([]string, 0, len(lines))
	lastBlank := true
	for _, line := range lines {
		line = strings.Join(strings.Fields(line), " ")
		if line == "" {
			if !lastBlank {
				normalized = append(normalized, "")
				lastBlank = true
			}
			continue
		}
		normalized = append(normalized, line)
		lastBlank = false
	}
	return strings.TrimSpace(strings.Join(normalized, "\n"))
}

func (s *Server) hostedKnowledgeBaseAgent(
	ctx context.Context,
	config *AgentConfigRecord,
) (*hostedAgent, string, *http.Client, error) {
	key, err := s.hostedKey(config)
	if err != nil {
		return nil, "", nil, err
	}
	if !validHostedID(config.ElevenLabsAgentID) {
		return nil, "", nil, errors.New("Configure a valid private ElevenLabs agent ID.")
	}
	client := newHostedClientWithTimeout(s.allowPrivate, hostedDocumentSyncTimeout)
	agent, err := loadHostedAgent(ctx, client, key, config.ElevenLabsAgentID)
	if err != nil {
		return nil, "", nil, err
	}
	return agent, key, client, nil
}

func attachedHostedKnowledgeBaseIDs(agent *hostedAgent) (map[string]struct{}, error) {
	if agent == nil || agent.Conversation == nil || agent.Conversation.Agent == nil ||
		agent.Conversation.Agent.Prompt == nil {
		return nil, errors.New("ElevenLabs returned incomplete agent configuration.")
	}
	attached := make(map[string]struct{})
	for _, raw := range agent.Conversation.Agent.Prompt.KnowledgeBase {
		var entry hostedKnowledgeBaseEntry
		if err := json.Unmarshal(raw, &entry); err != nil || !validHostedID(entry.ID) {
			return nil, errors.New("ElevenLabs returned an invalid Knowledge Base attachment.")
		}
		if entry.Type != "folder" {
			attached[entry.ID] = struct{}{}
		}
	}
	return attached, nil
}

func listAttachedHostedKnowledgeBaseDocuments(
	ctx context.Context,
	client *http.Client,
	key string,
	attachedIDs map[string]struct{},
) ([]adminHostedKnowledgeBaseDocument, error) {
	if len(attachedIDs) == 0 {
		return []adminHostedKnowledgeBaseDocument{}, nil
	}
	found := make(map[string]adminHostedKnowledgeBaseDocument, len(attachedIDs))
	cursor := ""
	for pageNumber := 0; pageNumber < hostedKnowledgeBaseMaxPages; pageNumber++ {
		query := url.Values{"page_size": {fmt.Sprint(hostedKnowledgeBasePageSize)}}
		if cursor != "" {
			query.Set("cursor", cursor)
		}
		var page struct {
			Documents  []hostedKnowledgeBaseEntry `json:"documents"`
			HasMore    bool                       `json:"has_more"`
			NextCursor string                     `json:"next_cursor"`
		}
		if err := hostedRequest(ctx, client, key, "/v1/convai/knowledge-base?"+query.Encode(), &page); err != nil {
			return nil, err
		}
		for _, doc := range page.Documents {
			if _, attached := attachedIDs[doc.ID]; !attached {
				continue
			}
			found[doc.ID] = adminHostedKnowledgeBaseDocument{
				ID: doc.ID, Name: doc.Name, Type: doc.Type,
			}
		}
		if len(found) == len(attachedIDs) || !page.HasMore {
			items := make([]adminHostedKnowledgeBaseDocument, 0, len(found))
			for _, doc := range found {
				items = append(items, doc)
			}
			return items, nil
		}
		if page.NextCursor == "" || page.NextCursor == cursor {
			return nil, errors.New("ElevenLabs returned an invalid Knowledge Base page cursor.")
		}
		cursor = page.NextCursor
	}
	return nil, errors.New("Knowledge Base discovery exceeded the supported pagination limit.")
}

func getHostedKnowledgeBaseDocumentContent(
	ctx context.Context,
	client *http.Client,
	key, agentID, docID string,
) (*hostedKnowledgeBaseContent, error) {
	if !validHostedID(agentID) || !validHostedID(docID) {
		return nil, errors.New("The hosted Knowledge Base document reference is invalid.")
	}
	query := url.Values{"agent_id": {agentID}}
	path := "/v1/convai/knowledge-base/" + url.PathEscape(docID) + "?" + query.Encode()
	var content hostedKnowledgeBaseContent
	if err := hostedRequest(ctx, client, key, path, &content); err != nil {
		return nil, err
	}
	if content.ID != docID || content.Type != "text" && content.Type != "url" && content.Type != "file" {
		return nil, errors.New("The selected Knowledge Base document has an unsupported content type.")
	}
	if strings.TrimSpace(content.Name) == "" || len(content.ExtractedInnerHTML) == 0 {
		return nil, errors.New("The selected Knowledge Base document has no readable content.")
	}
	if len([]byte(content.ExtractedInnerHTML)) > maxHostedDocumentContentBytes {
		return nil, errors.New("The selected Knowledge Base document exceeds the import size limit.")
	}
	if content.ContentFormat == "" {
		content.ContentFormat = "html"
	}
	if content.ContentFormat != "html" && content.ContentFormat != "markdown" {
		return nil, errors.New("The selected Knowledge Base document uses an unsupported content format.")
	}
	return &content, nil
}

func (s *Server) syncHostedDocuments(ctx context.Context, config *AgentConfigRecord) error {
	if config == nil || config.Mode != "elevenlabs_agent" {
		return errors.New("Hosted document synchronization requires hosted mode.")
	}
	if !config.ElevenLabsRAGSyncEnabled {
		return nil
	}
	if s.ragSvc == nil {
		return errors.New("Local document storage is unavailable for hosted synchronization.")
	}
	readyDocs, err := s.ragSvc.ListReadyDocumentsForHostedSync(ctx)
	if err != nil {
		return errors.New("Could not load ready local documents for hosted synchronization.")
	}
	applicationDocs := readyDocs[:0]
	for _, doc := range readyDocs {
		if doc.Origin == rag.DocumentOriginApplication {
			applicationDocs = append(applicationDocs, doc)
		}
	}
	readyDocs = applicationDocs
	markReadyFailed := func(syncErr error) error {
		for i := range readyDocs {
			doc := &readyDocs[i]
			if err := s.saveHostedSyncState(
				ctx,
				doc,
				doc.ElevenLabsAgentID,
				doc.ElevenLabsDocID,
				doc.ElevenLabsSyncedHash,
				"failed",
				syncErr,
			); err != nil {
				return err
			}
		}
		return syncErr
	}
	key, err := s.hostedKey(config)
	if err != nil {
		return markReadyFailed(err)
	}
	ctx, cancel := context.WithTimeout(ctx, hostedDocumentSyncTimeout)
	defer cancel()
	client := newHostedClientWithTimeout(s.allowPrivate, hostedDocumentSyncTimeout)
	agentPath := "/v1/convai/agents/" + url.PathEscape(config.ElevenLabsAgentID)
	current := &hostedAgent{}
	if err := hostedRequest(ctx, client, key, agentPath, current); err != nil {
		return markReadyFailed(err)
	}
	if _, err := validateHostedAgentConfig(ctx, client, key, config.ElevenLabsAgentID, current); err != nil {
		return markReadyFailed(err)
	}
	managedIDs := make(map[string]struct{}, len(readyDocs))
	for _, doc := range readyDocs {
		if doc.ElevenLabsDocID != "" {
			managedIDs[doc.ElevenLabsDocID] = struct{}{}
		}
	}
	var syncFailures []error
	for i := range readyDocs {
		doc := &readyDocs[i]
		if strings.TrimSpace(doc.ExtractedText) == "" {
			err := errors.New("document has no extracted text")
			if stateErr := s.saveHostedSyncState(ctx, doc, config.ElevenLabsAgentID, doc.ElevenLabsDocID, doc.ElevenLabsSyncedHash, "failed", err); stateErr != nil {
				return stateErr
			}
			syncFailures = append(syncFailures, fmt.Errorf("%s: %w", doc.Title, err))
			continue
		}

		textHashBytes := sha256.Sum256([]byte(doc.ExtractedText))
		textHash := hex.EncodeToString(textHashBytes[:])
		hostedDocID := doc.ElevenLabsDocID
		sameContent := hostedDocID != "" &&
			doc.ElevenLabsAgentID == config.ElevenLabsAgentID &&
			doc.ElevenLabsSyncedHash == textHash
		if !sameContent {
			if hostedDocID != "" {
				if err := deleteHostedKnowledgeBaseDocument(ctx, client, key, hostedDocID); err != nil {
					if stateErr := s.saveHostedSyncState(ctx, doc, doc.ElevenLabsAgentID, hostedDocID, doc.ElevenLabsSyncedHash, "failed", err); stateErr != nil {
						return stateErr
					}
					syncFailures = append(syncFailures, fmt.Errorf("%s: %w", doc.Title, err))
					continue
				}
				if err := s.saveHostedSyncState(ctx, doc, config.ElevenLabsAgentID, "", "", "not_synced", nil); err != nil {
					return err
				}
			}
			hostedDocID, err = createHostedKnowledgeBaseDocument(ctx, client, key, doc.Title, doc.ExtractedText)
			if err != nil {
				if stateErr := s.saveHostedSyncState(ctx, doc, doc.ElevenLabsAgentID, doc.ElevenLabsDocID, doc.ElevenLabsSyncedHash, "failed", err); stateErr != nil {
					return stateErr
				}
				syncFailures = append(syncFailures, fmt.Errorf("%s: %w", doc.Title, err))
				continue
			}
			if err := s.saveHostedSyncState(ctx, doc, config.ElevenLabsAgentID, hostedDocID, textHash, "not_synced", nil); err != nil {
				return err
			}
		}

		status := doc.ElevenLabsSyncStatus
		if !sameContent || status != "synced" {
			if len([]byte(doc.ExtractedText)) >= hostedRAGMinimumBytes {
				status, err = computeHostedRAGIndex(ctx, client, key, hostedDocID)
				if err != nil {
					if stateErr := s.saveHostedSyncState(ctx, doc, config.ElevenLabsAgentID, hostedDocID, textHash, "failed", err); stateErr != nil {
						return stateErr
					}
					syncFailures = append(syncFailures, fmt.Errorf("%s: %w", doc.Title, err))
					continue
				}
			} else {
				status = "synced"
			}
		}
		if err := s.saveHostedSyncState(ctx, doc, config.ElevenLabsAgentID, hostedDocID, textHash, status, nil); err != nil {
			return err
		}
	}

	if err := ctx.Err(); err != nil {
		if len(syncFailures) > 0 {
			return fmt.Errorf("Some local documents could not be synchronized: %w", errors.Join(syncFailures...))
		}
		return err
	}

	allDocs, err := s.ragSvc.List(ctx)
	if err != nil {
		return errors.New("Could not reload local document synchronization state.")
	}
	for _, doc := range allDocs {
		if doc.Origin == rag.DocumentOriginApplication && doc.ElevenLabsDocID != "" {
			managedIDs[doc.ElevenLabsDocID] = struct{}{}
		}
	}
	knowledgeBase, err := hostedKnowledgeBaseForSync(current.Conversation.Agent.Prompt.KnowledgeBase, managedIDs, allDocs, config.ElevenLabsAgentID)
	if err != nil {
		return err
	}
	ragSettings, err := hostedRAGSettings(current.Conversation.Agent.Prompt.RAG)
	if err != nil {
		return err
	}
	payload := map[string]any{
		"conversation_config": map[string]any{
			"agent": map[string]any{
				"prompt": map[string]any{
					"knowledge_base": knowledgeBase,
					"rag":            ragSettings,
				},
			},
		},
	}
	if err := hostedPatch(ctx, client, key, agentPath, payload); err != nil {
		if stateErr := s.markHostedSyncFailures(ctx, allDocs, err); stateErr != nil {
			return stateErr
		}
		return err
	}
	if _, err := inspectHostedAgent(ctx, client, key, config.ElevenLabsAgentID); err != nil {
		if stateErr := s.markHostedSyncFailures(ctx, allDocs, err); stateErr != nil {
			return stateErr
		}
		return fmt.Errorf("Hosted Knowledge Base update could not be verified: %w", err)
	}
	if len(syncFailures) > 0 {
		return fmt.Errorf("Some local documents could not be synchronized: %w", errors.Join(syncFailures...))
	}
	return nil
}

func (s *Server) syncHostedDocument(ctx context.Context, config *AgentConfigRecord, docID string) error {
	if config == nil || config.Mode != "elevenlabs_agent" {
		return errors.New("Hosted document synchronization requires hosted mode.")
	}
	if !config.ElevenLabsRAGSyncEnabled {
		return errors.New("Application RAG synchronization is disabled. Enable and save it in AI Agent settings before retrying.")
	}
	if s.ragSvc == nil {
		return errors.New("Local document storage is unavailable for hosted synchronization.")
	}
	docs, err := s.ragSvc.List(ctx)
	if err != nil {
		return errors.New("Could not load local document synchronization state.")
	}
	managedIDs := make(map[string]struct{}, len(docs)+1)
	for _, currentDoc := range docs {
		if currentDoc.Origin == rag.DocumentOriginApplication && currentDoc.ElevenLabsDocID != "" {
			managedIDs[currentDoc.ElevenLabsDocID] = struct{}{}
		}
	}
	doc, err := s.ragSvc.GetDocument(ctx, docID)
	if err != nil {
		return err
	}
	if doc.Status != "ready" {
		return errors.New("Document must be locally ready before hosted synchronization.")
	}
	if doc.Origin != rag.DocumentOriginApplication {
		return errors.New("Imported Knowledge Base documents cannot be synchronized back to ElevenLabs.")
	}
	if doc.ElevenLabsDocID != "" {
		managedIDs[doc.ElevenLabsDocID] = struct{}{}
	}
	if strings.TrimSpace(doc.ExtractedText) == "" {
		err := errors.New("Document has no extracted text.")
		if stateErr := s.saveHostedSyncState(ctx, doc, doc.ElevenLabsAgentID, doc.ElevenLabsDocID, doc.ElevenLabsSyncedHash, "failed", err); stateErr != nil {
			return stateErr
		}
		return err
	}

	key, err := s.hostedKey(config)
	if err != nil {
		if stateErr := s.saveHostedSyncState(ctx, doc, doc.ElevenLabsAgentID, doc.ElevenLabsDocID, doc.ElevenLabsSyncedHash, "failed", err); stateErr != nil {
			return stateErr
		}
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, hostedDocumentSyncTimeout)
	defer cancel()
	client := newHostedClientWithTimeout(s.allowPrivate, hostedDocumentSyncTimeout)
	agentPath := "/v1/convai/agents/" + url.PathEscape(config.ElevenLabsAgentID)
	current, err := loadHostedAgent(ctx, client, key, config.ElevenLabsAgentID)
	if err != nil {
		if stateErr := s.saveHostedSyncState(ctx, doc, doc.ElevenLabsAgentID, doc.ElevenLabsDocID, doc.ElevenLabsSyncedHash, "failed", err); stateErr != nil {
			return stateErr
		}
		return err
	}
	fail := func(syncErr error) error {
		if stateErr := s.saveHostedSyncState(
			ctx, doc, doc.ElevenLabsAgentID, doc.ElevenLabsDocID, doc.ElevenLabsSyncedHash, "failed", syncErr,
		); stateErr != nil {
			return stateErr
		}
		return syncErr
	}

	textHashBytes := sha256.Sum256([]byte(doc.ExtractedText))
	textHash := hex.EncodeToString(textHashBytes[:])
	hostedDocID := doc.ElevenLabsDocID
	sameContent := hostedDocID != "" &&
		doc.ElevenLabsAgentID == config.ElevenLabsAgentID &&
		doc.ElevenLabsSyncedHash == textHash
	if !sameContent {
		if hostedDocID != "" {
			if err := deleteHostedKnowledgeBaseDocument(ctx, client, key, hostedDocID); err != nil {
				return fail(err)
			}
			if err := s.saveHostedSyncState(ctx, doc, config.ElevenLabsAgentID, "", "", "not_synced", nil); err != nil {
				return err
			}
		}
		hostedDocID, err = createHostedKnowledgeBaseDocument(ctx, client, key, doc.Title, doc.ExtractedText)
		if err != nil {
			return fail(err)
		}
		if err := s.saveHostedSyncState(ctx, doc, config.ElevenLabsAgentID, hostedDocID, textHash, "not_synced", nil); err != nil {
			return err
		}
	}

	status := doc.ElevenLabsSyncStatus
	if !sameContent || status != "synced" {
		if len([]byte(doc.ExtractedText)) >= hostedRAGMinimumBytes {
			status, err = computeHostedRAGIndex(ctx, client, key, hostedDocID)
			if err != nil {
				return fail(err)
			}
		} else {
			status = "synced"
		}
	}
	if err := s.saveHostedSyncState(ctx, doc, config.ElevenLabsAgentID, hostedDocID, textHash, status, nil); err != nil {
		return err
	}

	allDocs, err := s.ragSvc.List(ctx)
	if err != nil {
		return errors.New("Could not reload local document synchronization state.")
	}
	for _, currentDoc := range allDocs {
		if currentDoc.Origin == rag.DocumentOriginApplication && currentDoc.ElevenLabsDocID != "" {
			managedIDs[currentDoc.ElevenLabsDocID] = struct{}{}
		}
	}
	knowledgeBase, err := hostedKnowledgeBaseForSync(
		current.Conversation.Agent.Prompt.KnowledgeBase,
		managedIDs,
		allDocs,
		config.ElevenLabsAgentID,
	)
	if err != nil {
		return err
	}
	ragSettings, err := hostedRAGSettings(current.Conversation.Agent.Prompt.RAG)
	if err != nil {
		return err
	}
	payload := map[string]any{
		"conversation_config": map[string]any{
			"agent": map[string]any{
				"prompt": map[string]any{
					"knowledge_base": knowledgeBase,
					"rag":            ragSettings,
				},
			},
		},
	}
	if err := hostedPatch(ctx, client, key, agentPath, payload); err != nil {
		return fail(err)
	}
	verified, err := loadHostedAgent(ctx, client, key, config.ElevenLabsAgentID)
	if err != nil {
		return fail(fmt.Errorf("Hosted Knowledge Base update could not be verified: %w", err))
	}
	if err := verifyHostedKnowledgeBase(verified.Conversation.Agent.Prompt.KnowledgeBase, knowledgeBase, managedIDs); err != nil {
		return fail(err)
	}
	return nil
}

func verifyHostedKnowledgeBase(actual, expected []json.RawMessage, managedIDs map[string]struct{}) error {
	actualIDs := make(map[string]struct{}, len(actual))
	for _, raw := range actual {
		var entry hostedKnowledgeBaseEntry
		if err := json.Unmarshal(raw, &entry); err != nil || entry.ID == "" {
			return errors.New("ElevenLabs returned an invalid Knowledge Base entry.")
		}
		actualIDs[entry.ID] = struct{}{}
	}
	expectedIDs := make(map[string]struct{}, len(expected))
	for _, raw := range expected {
		var entry hostedKnowledgeBaseEntry
		if err := json.Unmarshal(raw, &entry); err != nil || entry.ID == "" {
			return errors.New("Could not verify the targeted hosted Knowledge Base entry.")
		}
		expectedIDs[entry.ID] = struct{}{}
		if _, ok := actualIDs[entry.ID]; !ok {
			return errors.New("Hosted Knowledge Base update could not be verified.")
		}
	}
	for id := range managedIDs {
		if _, expected := expectedIDs[id]; !expected {
			if _, actual := actualIDs[id]; actual {
				return errors.New("Hosted Knowledge Base retained a stale application-managed entry.")
			}
		}
	}
	return nil
}

func (s *Server) saveHostedSyncState(
	ctx context.Context,
	doc *rag.Document,
	agentID, hostedDocID, contentHash, status string,
	syncErr error,
) error {
	errMessage := ""
	if syncErr != nil {
		errMessage = security.RedactString(syncErr.Error())
	}
	err := s.ragSvc.UpdateElevenLabsSyncState(
		ctx, doc.ID, hostedDocID, contentHash, agentID, status, errMessage,
	)
	if err != nil && ctx.Err() != nil {
		persistCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), hostedSyncStateSaveTimeout)
		defer cancel()
		err = s.ragSvc.UpdateElevenLabsSyncState(
			persistCtx, doc.ID, hostedDocID, contentHash, agentID, status, errMessage,
		)
	}
	if err != nil {
		return errors.New("Could not save local hosted document synchronization status.")
	}
	doc.ElevenLabsDocID = hostedDocID
	doc.ElevenLabsSyncedHash = contentHash
	doc.ElevenLabsAgentID = agentID
	doc.ElevenLabsSyncStatus = status
	doc.ElevenLabsSyncError = errMessage
	return nil
}

func (s *Server) markHostedSyncFailures(
	ctx context.Context,
	docs []rag.Document,
	syncErr error,
) error {
	for i := range docs {
		if docs[i].Origin != rag.DocumentOriginApplication ||
			docs[i].Status != "ready" || docs[i].ElevenLabsSyncStatus == "failed" {
			continue
		}
		if err := s.saveHostedSyncState(
			ctx,
			&docs[i],
			docs[i].ElevenLabsAgentID,
			docs[i].ElevenLabsDocID,
			docs[i].ElevenLabsSyncedHash,
			"failed",
			syncErr,
		); err != nil {
			return err
		}
	}
	return nil
}

func createHostedKnowledgeBaseDocument(ctx context.Context, client *http.Client, key, title, text string) (string, error) {
	var response struct {
		ID string `json:"id"`
	}
	err := hostedJSONRequest(ctx, client, key, http.MethodPost, "/v1/convai/knowledge-base/text", map[string]string{
		"name": title,
		"text": text,
	}, &response)
	if err != nil {
		return "", err
	}
	if !validHostedID(response.ID) {
		return "", errors.New("ElevenLabs returned an invalid Knowledge Base document ID.")
	}
	return response.ID, nil
}

func computeHostedRAGIndex(ctx context.Context, client *http.Client, key, docID string) (string, error) {
	if !validHostedID(docID) {
		return "", errors.New("The tracked ElevenLabs Knowledge Base document ID is invalid.")
	}
	var response struct {
		ID     string `json:"id"`
		Status string `json:"status"`
	}
	err := hostedJSONRequest(
		ctx,
		client,
		key,
		http.MethodPost,
		"/v1/convai/knowledge-base/"+url.PathEscape(docID)+"/rag-index",
		map[string]string{"model": hostedRAGModel},
		&response,
	)
	if err != nil {
		return "", err
	}
	if !validHostedID(response.ID) {
		return "", errors.New("ElevenLabs returned an invalid RAG index status.")
	}
	switch response.Status {
	case "succeeded":
		return "synced", nil
	case "new", "created", "processing":
		return "indexing", nil
	case "failed", "rag_limit_exceeded", "document_too_small", "cannot_index_folder":
		return "", fmt.Errorf("ElevenLabs RAG indexing failed with status %q.", response.Status)
	default:
		return "", errors.New("ElevenLabs returned an unknown RAG index status.")
	}
}

func deleteHostedKnowledgeBaseDocument(ctx context.Context, client *http.Client, key, docID string) error {
	if !validHostedID(docID) {
		return errors.New("The tracked ElevenLabs Knowledge Base document ID is invalid.")
	}
	path := "/v1/convai/knowledge-base/" + url.PathEscape(docID) + "?force=true"
	err := hostedJSONRequest(ctx, client, key, http.MethodDelete, path, nil, nil)
	var providerErr *hostedProviderError
	if errors.As(err, &providerErr) && providerErr.status == http.StatusNotFound {
		return nil
	}
	return err
}

func hostedKnowledgeBaseForSync(
	currentEntries []json.RawMessage,
	managedIDs map[string]struct{},
	docs []rag.Document,
	agentID string,
) ([]json.RawMessage, error) {
	entries := make([]json.RawMessage, 0, len(currentEntries)+len(docs))
	entryIDs := make(map[string]struct{}, len(currentEntries)+len(docs))
	for _, raw := range currentEntries {
		var entry hostedKnowledgeBaseEntry
		if err := json.Unmarshal(raw, &entry); err != nil {
			return nil, errors.New("ElevenLabs returned an invalid Knowledge Base entry.")
		}
		if _, managed := managedIDs[entry.ID]; managed {
			continue
		}
		entries = append(entries, raw)
		if entry.ID != "" {
			entryIDs[entry.ID] = struct{}{}
		}
	}
	sort.Slice(docs, func(i, j int) bool {
		if docs[i].Title == docs[j].Title {
			return docs[i].ID < docs[j].ID
		}
		return docs[i].Title < docs[j].Title
	})
	for _, doc := range docs {
		if doc.Origin != rag.DocumentOriginApplication ||
			doc.Status != "ready" ||
			doc.ElevenLabsAgentID != agentID ||
			doc.ElevenLabsDocID == "" ||
			doc.ElevenLabsSyncStatus != "synced" && doc.ElevenLabsSyncStatus != "indexing" {
			continue
		}
		if _, exists := entryIDs[doc.ElevenLabsDocID]; exists {
			continue
		}
		entry, err := json.Marshal(hostedKnowledgeBaseEntry{
			ID:        doc.ElevenLabsDocID,
			Name:      doc.Title,
			Type:      "text",
			UsageMode: "auto",
		})
		if err != nil {
			return nil, errors.New("Could not encode the hosted Knowledge Base configuration.")
		}
		entries = append(entries, entry)
		entryIDs[doc.ElevenLabsDocID] = struct{}{}
	}
	return entries, nil
}

func hostedRAGSettings(raw json.RawMessage) (map[string]json.RawMessage, error) {
	settings := make(map[string]json.RawMessage)
	if len(raw) > 0 && string(raw) != "null" {
		if err := json.Unmarshal(raw, &settings); err != nil {
			return nil, errors.New("ElevenLabs returned invalid RAG settings.")
		}
	}
	if settings == nil {
		settings = make(map[string]json.RawMessage)
	}
	settings["enabled"] = json.RawMessage("true")
	return settings, nil
}

func (s *Server) syncHostedDocumentsIfActive(ctx context.Context) error {
	config, err := s.adminStore.GetAgentConfig(ctx)
	if err != nil {
		return errors.New("Could not load hosted configuration for document synchronization.")
	}
	if config == nil || config.Mode != "elevenlabs_agent" || !config.ElevenLabsRAGSyncEnabled {
		return nil
	}
	return s.syncHostedDocuments(ctx, config)
}

func (s *Server) syncHostedResources(ctx context.Context, config *AgentConfigRecord) error {
	if err := s.syncHostedPrompt(ctx, config); err != nil {
		return err
	}
	if err := s.syncHostedDocuments(ctx, config); err != nil {
		return err
	}
	if err := s.syncHostedMCP(ctx, config); err != nil {
		return err
	}
	return s.validateHostedSkillAvailability(ctx, config)
}

func (s *Server) cleanupDisabledHostedRAG(ctx context.Context, config *AgentConfigRecord) error {
	if s.ragSvc == nil {
		return errors.New("Local document storage is unavailable for hosted cleanup.")
	}
	docs, err := s.ragSvc.List(ctx)
	if err != nil {
		return errors.New("Could not load tracked hosted documents for cleanup.")
	}
	byAgent := make(map[string][]rag.Document)
	for _, doc := range docs {
		if doc.Origin != rag.DocumentOriginApplication || doc.ElevenLabsDocID == "" {
			continue
		}
		if !validHostedID(doc.ElevenLabsAgentID) || !validHostedID(doc.ElevenLabsDocID) {
			return errors.New("Tracked hosted document ownership could not be verified. RAG synchronization remains unchanged.")
		}
		byAgent[doc.ElevenLabsAgentID] = append(byAgent[doc.ElevenLabsAgentID], doc)
	}
	if len(byAgent) == 0 {
		return nil
	}
	key, err := s.hostedKey(config)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	client := newHostedClient(s.allowPrivate)
	agentIDs := make([]string, 0, len(byAgent))
	for id := range byAgent {
		agentIDs = append(agentIDs, id)
	}
	sort.Strings(agentIDs)
	for _, agentID := range agentIDs {
		tracked := byAgent[agentID]
		managedIDs := make(map[string]struct{}, len(tracked))
		for _, doc := range tracked {
			managedIDs[doc.ElevenLabsDocID] = struct{}{}
		}
		current, err := loadHostedAgent(ctx, client, key, agentID)
		if err != nil {
			return fmt.Errorf("Hosted RAG cleanup could not inspect the tracked agent: %w", err)
		}
		retained, err := hostedKnowledgeBaseForSync(current.Conversation.Agent.Prompt.KnowledgeBase, managedIDs, nil, agentID)
		if err != nil {
			return err
		}
		agentPath := "/v1/convai/agents/" + url.PathEscape(agentID)
		if len(retained) != len(current.Conversation.Agent.Prompt.KnowledgeBase) {
			if err := hostedPatch(ctx, client, key, agentPath, map[string]any{
				"conversation_config": map[string]any{
					"agent": map[string]any{
						"prompt": map[string]any{"knowledge_base": retained},
					},
				},
			}); err != nil {
				return fmt.Errorf("Hosted RAG cleanup could not detach tracked documents: %w", err)
			}
		}
		verified, err := loadHostedAgent(ctx, client, key, agentID)
		if err != nil {
			return fmt.Errorf("Hosted RAG detachment could not be verified: %w", err)
		}
		actual := make(map[string]bool)
		for _, raw := range verified.Conversation.Agent.Prompt.KnowledgeBase {
			var entry hostedKnowledgeBaseEntry
			if json.Unmarshal(raw, &entry) != nil {
				return errors.New("Hosted RAG cleanup returned an invalid attachment.")
			}
			if _, managed := managedIDs[entry.ID]; managed {
				return errors.New("Hosted RAG cleanup could not verify document detachment. Retry the configuration save.")
			}
			actual[entry.ID] = true
		}
		for _, raw := range retained {
			var entry hostedKnowledgeBaseEntry
			if json.Unmarshal(raw, &entry) != nil || !actual[entry.ID] {
				return errors.New("Hosted RAG cleanup could not verify preservation of dashboard attachments.")
			}
		}
		sort.Slice(tracked, func(i, j int) bool { return tracked[i].ID < tracked[j].ID })
		for i := range tracked {
			doc := &tracked[i]
			if err := deleteHostedKnowledgeBaseDocument(ctx, client, key, doc.ElevenLabsDocID); err != nil {
				return fmt.Errorf("Hosted RAG cleanup could not remove a tracked document. Retry the configuration save: %w", err)
			}
			err := hostedRequest(ctx, client, key, "/v1/convai/knowledge-base/"+url.PathEscape(doc.ElevenLabsDocID), nil)
			var providerErr *hostedProviderError
			if !errors.As(err, &providerErr) || providerErr.status != http.StatusNotFound {
				return errors.New("Hosted RAG cleanup could not verify tracked document removal. Retry the configuration save.")
			}
			if err := s.saveHostedSyncState(ctx, doc, "", "", "", "not_synced", nil); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *Server) deleteTrackedHostedDocument(ctx context.Context, doc *rag.Document) error {
	if doc == nil || doc.Origin != rag.DocumentOriginApplication || doc.ElevenLabsDocID == "" {
		return nil
	}
	config, err := s.adminStore.GetAgentConfig(ctx)
	if err != nil {
		return errors.New("Local document was deleted, but hosted configuration could not be loaded.")
	}
	if config == nil || len(config.ElevenLabsAPIKeyCiphertext) == 0 {
		return nil
	}
	key, err := s.hostedKey(config)
	if err != nil {
		return err
	}
	return deleteHostedKnowledgeBaseDocument(ctx, newHostedClient(s.allowPrivate), key, doc.ElevenLabsDocID)
}
