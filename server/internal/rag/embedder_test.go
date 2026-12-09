package rag

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strconv"
	"testing"
)

func TestOpenAIEmbedderBatchesInputsAndPreservesOrder(t *testing.T) {
	var batchSizes []int
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if got := r.Header.Get("Authorization"); got != "Bearer test-key" {
			t.Errorf("authorization = %q, want bearer test-key", got)
		}
		var request struct {
			Model string   `json:"model"`
			Input []string `json:"input"`
		}
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			t.Errorf("decode request: %v", err)
			http.Error(w, "invalid request", http.StatusBadRequest)
			return
		}
		if request.Model != "test-model" {
			t.Errorf("model = %q, want test-model", request.Model)
		}
		batchSizes = append(batchSizes, len(request.Input))

		type embedding struct {
			Index     int       `json:"index"`
			Embedding []float32 `json:"embedding"`
		}
		data := make([]embedding, 0, len(request.Input))
		for i := len(request.Input) - 1; i >= 0; i-- {
			value, err := strconv.Atoi(request.Input[i])
			if err != nil {
				t.Errorf("parse input %q: %v", request.Input[i], err)
				http.Error(w, "invalid input", http.StatusBadRequest)
				return
			}
			data = append(data, embedding{
				Index:     i,
				Embedding: []float32{float32(value)},
			})
		}
		if err := json.NewEncoder(w).Encode(map[string]any{"data": data}); err != nil {
			t.Errorf("encode response: %v", err)
		}
	}))
	defer server.Close()

	embedder, err := NewOpenAIEmbedder(server.URL, "test-key", "test-model", true)
	if err != nil {
		t.Fatal(err)
	}
	texts := make([]string, 9)
	for i := range texts {
		texts[i] = strconv.Itoa(i)
	}

	vectors, err := embedder.Embed(context.Background(), texts)
	if err != nil {
		t.Fatalf("Embed returned error: %v", err)
	}
	if want := []int{embeddingBatchSize, embeddingBatchSize, 1}; !reflect.DeepEqual(batchSizes, want) {
		t.Fatalf("request batch sizes = %v, want %v", batchSizes, want)
	}
	for i, vector := range vectors {
		if len(vector) != 1 || vector[0] != float32(i) {
			t.Errorf("vector %d = %v, want [%d]", i, vector, i)
		}
	}
}
