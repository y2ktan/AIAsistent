import { getCsrfToken } from "@/lib/api-client";

export interface RAGUploadProgress {
  uploadPercentage?: number;
  phase?: string;
  processingPercentage?: number;
}

interface ProgressEventMessage {
  type: "progress";
  phase: string;
  percentage: number;
}

interface ResultEventMessage {
  type: "result";
  [key: string]: unknown;
}

type StreamEvent = ProgressEventMessage | ResultEventMessage;

function parseStreamEvent(line: string): StreamEvent {
  const parsed: unknown = JSON.parse(line);
  if (!parsed || typeof parsed !== "object" || !("type" in parsed)) {
    throw new Error("Invalid upload progress response");
  }

  const event = parsed as Record<string, unknown>;
  if (event.type === "progress") {
    if (
      typeof event.phase !== "string" ||
      typeof event.percentage !== "number" ||
      !Number.isFinite(event.percentage) ||
      event.percentage < 0 ||
      event.percentage > 100
    ) {
      throw new Error("Invalid upload progress event");
    }
    return {
      type: "progress",
      phase: event.phase,
      percentage: event.percentage,
    };
  }
  if (event.type === "result") {
    return event as ResultEventMessage;
  }
  throw new Error("Invalid upload progress event type");
}

function responseError(text: string, status: number): Error {
  if (text) {
    try {
      const body: unknown = JSON.parse(text);
      if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
        return new Error(body.error);
      }
    } catch {
      return new Error(text);
    }
  }
  return new Error(`Request failed (${status})`);
}

export function uploadRAGDocument<T>(
  path: string,
  formData: FormData,
  onProgress: (progress: RAGUploadProgress) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const request = new XMLHttpRequest();
    let responseOffset = 0;
    let pendingResponse = "";
    let terminalResult: ResultEventMessage | undefined;
    let settled = false;

    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    const consumeLine = (line: string) => {
      if (!line.trim()) return;
      const event = parseStreamEvent(line);
      if (event.type === "progress") {
        onProgress({
          phase: event.phase,
          processingPercentage: event.percentage,
        });
        return;
      }
      terminalResult = event;
    };

    const consumeResponse = (final: boolean) => {
      const text = request.responseText.slice(responseOffset);
      responseOffset = request.responseText.length;
      pendingResponse += text;
      let newline = pendingResponse.indexOf("\n");
      while (newline !== -1) {
        consumeLine(pendingResponse.slice(0, newline).replace(/\r$/, ""));
        pendingResponse = pendingResponse.slice(newline + 1);
        newline = pendingResponse.indexOf("\n");
      }
      if (final && pendingResponse.trim()) {
        consumeLine(pendingResponse.replace(/\r$/, ""));
        pendingResponse = "";
      }
    };

    request.open("POST", path);
    request.withCredentials = true;
    request.setRequestHeader("Accept", "application/x-ndjson");
    const csrfToken = getCsrfToken();
    if (csrfToken) request.setRequestHeader("X-CSRF-Token", csrfToken);

    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress({
          uploadPercentage: Math.min(100, Math.round((event.loaded / event.total) * 100)),
        });
      }
    };

    request.onprogress = () => {
      if (!(request.getResponseHeader("Content-Type") || "").includes("application/x-ndjson")) {
        return;
      }
      try {
        consumeResponse(false);
      } catch (error) {
        fail(error instanceof Error ? error : new Error("Invalid upload progress response"));
      }
    };

    request.onerror = () => fail(new Error("Upload network error"));
    request.ontimeout = () => fail(new Error("Upload timed out"));
    request.onabort = () => fail(new Error("Upload was cancelled"));
    request.onload = () => {
      if (settled) return;
      if (request.status < 200 || request.status >= 300) {
        fail(responseError(request.responseText, request.status));
        return;
      }

      const contentType = request.getResponseHeader("Content-Type") || "";
      if (!contentType.includes("application/x-ndjson")) {
        try {
          const result: unknown = JSON.parse(request.responseText);
          if (result && typeof result === "object") {
            settled = true;
            resolve(result as T);
            return;
          }
        } catch {
          fail(responseError(request.responseText, request.status));
          return;
        }
        fail(new Error("Upload response did not include a result"));
        return;
      }

      try {
        consumeResponse(true);
      } catch (error) {
        fail(error instanceof Error ? error : new Error("Invalid upload progress response"));
        return;
      }

      if (terminalResult) {
        if (typeof terminalResult.error === "string") {
          fail(new Error(terminalResult.error));
          return;
        }
        settled = true;
        resolve(terminalResult as T);
        return;
      }
      fail(new Error("Upload response did not include a result"));
    };

    request.send(formData);
  });
}
