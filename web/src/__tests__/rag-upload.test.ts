import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setCsrfToken } from "@/lib/api-client";
import { uploadRAGDocument } from "@/lib/rag-upload";

class MockXMLHttpRequest {
  static latest: MockXMLHttpRequest;
  upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null };
  onprogress: ((event: ProgressEvent) => void) | null = null;
  onerror: ((event: ProgressEvent) => void) | null = null;
  ontimeout: ((event: ProgressEvent) => void) | null = null;
  onabort: ((event: ProgressEvent) => void) | null = null;
  onload: ((event: ProgressEvent) => void) | null = null;
  withCredentials = false;
  responseText = "";
  status = 0;
  headers = new Map<string, string>();
  responseHeaders = new Map<string, string>();

  constructor() {
    MockXMLHttpRequest.latest = this;
  }

  open() {}

  setRequestHeader(name: string, value: string) {
    this.headers.set(name, value);
  }

  getResponseHeader(name: string) {
    return this.responseHeaders.get(name) || null;
  }

  send() {}

  reportUpload(loaded: number, total: number) {
    this.upload.onprogress?.({ lengthComputable: true, loaded, total } as ProgressEvent);
  }

  receiveResponse() {
    this.onprogress?.({} as ProgressEvent);
  }
}

describe("uploadRAGDocument", () => {
  beforeEach(() => {
    vi.stubGlobal("XMLHttpRequest", MockXMLHttpRequest);
    setCsrfToken("csrf-token");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    setCsrfToken("");
  });

  it("reports byte and partial server progress, then resolves the terminal result", async () => {
    const onProgress = vi.fn();
    const result = uploadRAGDocument<{ document: { id: string } }>(
      "/api/v1/admin/documents",
      new FormData(),
      onProgress,
    );
    const request = MockXMLHttpRequest.latest;

    expect(request.withCredentials).toBe(true);
    expect(request.headers.get("Accept")).toBe("application/x-ndjson");
    expect(request.headers.get("X-CSRF-Token")).toBe("csrf-token");
    request.responseHeaders.set("Content-Type", "application/x-ndjson");

    request.reportUpload(25, 100);
    expect(onProgress).toHaveBeenLastCalledWith({ uploadPercentage: 25 });

    request.responseText = '{"type":"progress","phase":"embedding",';
    request.receiveResponse();
    expect(onProgress).toHaveBeenCalledTimes(1);

    request.responseText += '"percentage":45}\n';
    request.receiveResponse();
    expect(onProgress).toHaveBeenLastCalledWith({
      phase: "embedding",
      processingPercentage: 45,
    });

    request.responseText += '{"type":"result","document":{"id":"doc-1"}}';
    request.status = 201;
    request.onload?.({} as ProgressEvent);

    await expect(result).resolves.toEqual({ type: "result", document: { id: "doc-1" } });
  });

  it("rejects transport errors", async () => {
    const result = uploadRAGDocument("/api/v1/admin/documents", new FormData(), vi.fn());
    MockXMLHttpRequest.latest.onerror?.({} as ProgressEvent);
    await expect(result).rejects.toThrow("Upload network error");
  });

  it("preserves server JSON errors and non-stream success responses", async () => {
    const failedResult = uploadRAGDocument("/api/v1/admin/documents", new FormData(), vi.fn());
    const failedRequest = MockXMLHttpRequest.latest;
    failedRequest.status = 400;
    failedRequest.responseText = '{"error":"unsupported file"}\n';
    failedRequest.onload?.({} as ProgressEvent);
    await expect(failedResult).rejects.toThrow("unsupported file");

    const successfulResult = uploadRAGDocument<{ document: { id: string } }>(
      "/api/v1/admin/documents",
      new FormData(),
      vi.fn(),
    );
    const successfulRequest = MockXMLHttpRequest.latest;
    successfulRequest.status = 201;
    successfulRequest.responseText = '{"document":{"id":"doc-2"}}\n';
    successfulRequest.responseHeaders.set("Content-Type", "application/json");
    successfulRequest.onload?.({} as ProgressEvent);
    await expect(successfulResult).resolves.toEqual({ document: { id: "doc-2" } });
  });
});
