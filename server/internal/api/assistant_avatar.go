package api

import (
	"bytes"
	"errors"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"strconv"

	"aegis-voice/server/internal/auth"
)

const maxAssistantAvatarBytes = 5 << 20

func validateAssistantAvatar(data []byte) (string, error) {
	mimeType := http.DetectContentType(data)
	if mimeType != "image/jpeg" && mimeType != "image/png" {
		return "", errors.New("avatar must be a JPEG or PNG image")
	}

	config, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || (format != "jpeg" && format != "png") {
		return "", errors.New("avatar image is invalid")
	}
	if config.Width < 128 || config.Height < 128 || config.Width > 4096 || config.Height > 4096 {
		return "", errors.New("avatar image dimensions must be between 128 and 4096 pixels")
	}
	return mimeType, nil
}

func (s *Server) HandleGetAssistantAvatar(w http.ResponseWriter, r *http.Request) {
	avatar, err := s.adminStore.GetAssistantAvatar(r.Context())
	if errors.Is(err, ErrNotFound) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "assistant avatar is not configured"})
		return
	}
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to load assistant avatar"})
		return
	}

	w.Header().Set("Content-Type", avatar.MIMEType)
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Length", strconv.Itoa(len(avatar.ImageData)))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(avatar.ImageData)
}

func (s *Server) HandleUploadAssistantAvatar(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, maxAssistantAvatarBytes+(1<<20))
	if err := r.ParseMultipartForm(maxAssistantAvatarBytes); err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "avatar upload exceeds 5 MB"})
		} else {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid multipart upload"})
		}
		return
	}
	if r.MultipartForm != nil {
		defer func() { _ = r.MultipartForm.RemoveAll() }()
	}

	file, _, err := r.FormFile("file")
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "missing avatar file"})
		return
	}
	defer func() { _ = file.Close() }()

	data, err := io.ReadAll(io.LimitReader(file, maxAssistantAvatarBytes+1))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "failed to read avatar image"})
		return
	}
	if len(data) > maxAssistantAvatarBytes {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "avatar upload exceeds 5 MB"})
		return
	}
	mimeType, err := validateAssistantAvatar(data)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	user, ok := auth.UserFromContext(r.Context())
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "authentication required"})
		return
	}
	if err := s.adminStore.UpsertAssistantAvatar(r.Context(), data, mimeType, user.ID); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "failed to save assistant avatar"})
		return
	}

	s.audit(r.Context(), r, "admin.assistant_avatar.upload", "assistant_avatar", "default", "success", map[string]any{
		"mimeType":  mimeType,
		"sizeBytes": len(data),
	})
	writeJSON(w, http.StatusOK, map[string]string{"mimeType": mimeType})
}
