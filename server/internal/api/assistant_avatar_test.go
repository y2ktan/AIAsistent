package api

import (
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"testing"

	"aegis-voice/server/internal/auth"
	"aegis-voice/server/internal/mcp"
	"aegis-voice/server/internal/rag"
	"aegis-voice/server/internal/rtc"
	"aegis-voice/server/internal/security"
)

func TestAssistantAvatarUploadAndAuthenticatedRead(t *testing.T) {
	store := newMockAllStore()
	vault, err := security.NewVault(make([]byte, 32))
	if err != nil {
		t.Fatal(err)
	}
	authSvc := auth.NewService(store, auth.Config{
		WebOrigin:           "https://aegis.local",
		AdminBootstrapToken: "boot-123",
	}, nil)
	rtcMgr, err := rtc.NewManager(rtc.Config{}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer rtcMgr.Close()

	router := NewServer(authSvc, store, store, rag.NewService(nil, 0), rtcMgr, mcp.NewHost(false), vault, false, nil).Router()
	bootstrapRequest := httptest.NewRequest(http.MethodPost, "/api/v1/auth/bootstrap", bytes.NewBufferString(
		`{"bootstrapToken":"boot-123","email":"admin@aegis.local","password":"AdminPassword!2026"}`,
	))
	bootstrapRequest.Header.Set("Origin", "https://aegis.local")
	bootstrapResponse := httptest.NewRecorder()
	router.ServeHTTP(bootstrapResponse, bootstrapRequest)
	if bootstrapResponse.Code != http.StatusCreated {
		t.Fatalf("admin bootstrap failed: %d %s", bootstrapResponse.Code, bootstrapResponse.Body.String())
	}
	cookie := bootstrapResponse.Result().Cookies()[0]
	var bootstrap struct {
		CSRFToken string `json:"csrfToken"`
	}
	if err := json.Unmarshal(bootstrapResponse.Body.Bytes(), &bootstrap); err != nil {
		t.Fatal(err)
	}

	send := func(request *http.Request, withCSRF bool) *httptest.ResponseRecorder {
		request.AddCookie(cookie)
		request.Header.Set("Origin", "https://aegis.local")
		if withCSRF {
			request.Header.Set("X-CSRF-Token", bootstrap.CSRFToken)
		}
		response := httptest.NewRecorder()
		router.ServeHTTP(response, request)
		return response
	}

	response := httptest.NewRecorder()
	router.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/api/v1/assistant-avatar", nil))
	if response.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated avatar read returned %d, want 401", response.Code)
	}
	if response = send(httptest.NewRequest(http.MethodGet, "/api/v1/assistant-avatar", nil), false); response.Code != http.StatusNotFound {
		t.Fatalf("unconfigured avatar read returned %d, want 404", response.Code)
	}

	var pngData bytes.Buffer
	source := image.NewRGBA(image.Rect(0, 0, 160, 160))
	source.Set(80, 80, color.White)
	if err := png.Encode(&pngData, source); err != nil {
		t.Fatal(err)
	}
	newUploadRequest := func() *http.Request {
		var body bytes.Buffer
		writer := multipart.NewWriter(&body)
		part, err := writer.CreateFormFile("file", "assistant.png")
		if err != nil {
			t.Fatal(err)
		}
		if _, err := part.Write(pngData.Bytes()); err != nil {
			t.Fatal(err)
		}
		if err := writer.Close(); err != nil {
			t.Fatal(err)
		}
		request := httptest.NewRequest(http.MethodPut, "/api/v1/admin/assistant-avatar", &body)
		request.Header.Set("Content-Type", writer.FormDataContentType())
		return request
	}

	uploadRequest := newUploadRequest()
	if response = send(uploadRequest, false); response.Code != http.StatusForbidden {
		t.Fatalf("avatar upload without CSRF returned %d, want 403", response.Code)
	}

	if response = send(newUploadRequest(), true); response.Code != http.StatusOK {
		t.Fatalf("avatar upload failed: %d %s", response.Code, response.Body.String())
	}

	response = send(httptest.NewRequest(http.MethodGet, "/api/v1/assistant-avatar", nil), false)
	if response.Code != http.StatusOK {
		t.Fatalf("avatar read failed: %d %s", response.Code, response.Body.String())
	}
	if response.Header().Get("Content-Type") != "image/png" || !bytes.Equal(response.Body.Bytes(), pngData.Bytes()) {
		t.Fatal("avatar read returned unexpected image content")
	}
}

func TestValidateAssistantAvatar(t *testing.T) {
	if _, err := validateAssistantAvatar([]byte("not an image")); err == nil {
		t.Fatal("invalid image data was accepted")
	}

	var smallPNG bytes.Buffer
	if err := png.Encode(&smallPNG, image.NewRGBA(image.Rect(0, 0, 64, 64))); err != nil {
		t.Fatal(err)
	}
	if _, err := validateAssistantAvatar(smallPNG.Bytes()); err == nil {
		t.Fatal("avatar smaller than the minimum dimensions was accepted")
	}
}
