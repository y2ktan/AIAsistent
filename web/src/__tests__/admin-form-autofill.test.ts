import { act, createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type TestMCPServer = {
  id: string;
  name: string;
  transport: "streamable_http" | "sse";
  endpointUrl: string;
  authHeaderPreview: string;
  enabled: boolean;
  allowedTools: string[];
  discoveredTools: { name: string; description?: string }[];
  timeoutMs: number;
};

const mcpMocks = vi.hoisted(() => ({
  servers: [] as TestMCPServer[],
  updates: [] as { path: string; options?: RequestInit }[],
  agentConfigSaves: [] as Record<string, unknown>[],
  voiceLanguageSaves: [] as Record<string, unknown>[],
  voiceDiscoveryRequests: [] as string[],
  voiceLanguageSettings: {} as Record<string, unknown>,
  agentConfig: {} as Record<string, unknown>,
  connectionTests: [] as Record<string, unknown>[],
  connectionError: "",
  saveConfigError: "",
  voiceLanguageSaveError: "",
  hostedDefaultLanguage: "",
  hostedLanguagePresets: [] as { code: string; elevenLabsVoice?: string; greeting?: string }[],
  hostedLanguageError: "",
  documents: [] as Record<string, unknown>[],
  hostedDocuments: [] as Record<string, unknown>[],
  hostedUploads: [] as Record<string, unknown>[],
  hostedUploadCalls: [] as string[],
  hostedUploadRetries: [] as string[],
  hostedUploadStatus: "ready",
  hostedUploadError: "",
  hostedImportCalls: [] as string[],
  hostedSyncCalls: 0,
  hostedSyncError: "",
  documentSyncCalls: [] as string[],
  documentSyncStatus: "synced",
  documentReindexCalls: [] as string[],
  upload: vi.fn(),
}));

vi.mock("next/navigation", () => {
  const router = { push: vi.fn() };
  return { useRouter: () => router };
});

vi.mock("next/link", () => ({
  default: ({ children }: { children: ReactNode }) => createElement("a", null, children),
}));

vi.mock("@/lib/api-client", () => ({
  fetchSession: async () => ({
    user: { id: "admin", email: "admin@example.com", role: "admin" },
  }),
  apiFetch: async (path: string, options?: RequestInit) => {
    if (path.endsWith("/agent-config/test")) {
      mcpMocks.connectionTests.push(JSON.parse(String(options?.body || "{}")));
      if (mcpMocks.connectionError) throw new Error(mcpMocks.connectionError);
      return { ok: true, message: "Private RAG-only agent verified. Test grounding and playback separately." };
    }
    if (path.endsWith("/users")) return { users: [] };
    if (path.includes("/hosted-document-uploads/") && path.endsWith("/retry")) {
      const uploadID = path.split("/").at(-2) || "";
      mcpMocks.hostedUploadRetries.push(uploadID);
      const upload = mcpMocks.hostedUploads.find((item) => item.id === uploadID) || {};
      const updated = { ...upload, status: "ready", errorMessage: "" };
      mcpMocks.hostedUploads = mcpMocks.hostedUploads.map((item) =>
        item.id === uploadID ? updated : item
      );
      return { upload: updated };
    }
    if (path === "/api/v1/admin/hosted-document-uploads" && options?.method === "POST") {
      if (mcpMocks.hostedUploadError) throw new Error(mcpMocks.hostedUploadError);
      const formData = options.body as FormData;
      const file = formData.get("file") as File;
      mcpMocks.hostedUploadCalls.push(file.name);
      const upload = {
        id: "upload-direct-1",
        providerDocumentId: "provider-file-1",
        name: file.name,
        filename: file.name,
        mimeType: file.type || "text/plain",
        sizeBytes: file.size,
        status: mcpMocks.hostedUploadStatus,
      };
      mcpMocks.hostedUploads = [upload, ...mcpMocks.hostedUploads];
      return { upload };
    }
    if (path === "/api/v1/admin/hosted-document-uploads") return { uploads: mcpMocks.hostedUploads };
    if (path.endsWith("/hosted-documents")) {
      return { documents: mcpMocks.hostedDocuments, uploads: mcpMocks.hostedUploads };
    }
    if (path.includes("/hosted-documents/") && path.endsWith("/import")) {
      const hostedDocumentID = path.split("/").at(-2) || "";
      mcpMocks.hostedImportCalls.push(hostedDocumentID);
      const document = {
        id: `local-${hostedDocumentID}`,
        title: `Imported ${hostedDocumentID}`,
        filename: `${hostedDocumentID}.txt`,
        sizeBytes: 16,
        status: "ready",
        hasExtractedText: true,
        chunkCount: 1,
        createdAt: "2026-01-01T00:00:00Z",
      };
      return { document };
    }
    if (path.endsWith("/documents")) return { documents: mcpMocks.documents };
    if (path.endsWith("/reindex") && path.includes("/documents/")) {
      const docId = path.split("/").at(-2) || "";
      mcpMocks.documentReindexCalls.push(docId);
      mcpMocks.documents = mcpMocks.documents.map((doc) =>
        doc.id === docId ? { ...doc, status: "ready" } : doc
      );
      return { document: mcpMocks.documents.find((doc) => doc.id === docId) };
    }
    if (path.endsWith("/sync") && path.includes("/documents/")) {
      const docId = path.split("/").at(-2) || "";
      mcpMocks.documentSyncCalls.push(docId);
      const updated = mcpMocks.documents.map((doc) =>
        doc.id === docId ? { ...doc, elevenLabsSyncStatus: mcpMocks.documentSyncStatus } : doc
      );
      mcpMocks.documents = updated;
      return { document: updated.find((doc) => doc.id === docId) };
    }
    if (path.endsWith("/agent-config/sync")) {
      mcpMocks.hostedSyncCalls++;
      if (mcpMocks.hostedSyncError) throw new Error(mcpMocks.hostedSyncError);
      return {};
    }
    if (path.endsWith("/voice-languages/hosted")) {
      if (mcpMocks.hostedLanguageError) throw new Error(mcpMocks.hostedLanguageError);
      return {
        defaultLanguage: mcpMocks.hostedDefaultLanguage,
        languagePresets: mcpMocks.hostedLanguagePresets,
      };
    }
    if (path.endsWith("/voice-languages")) {
      if (options?.method === "PUT") {
        if (mcpMocks.voiceLanguageSaveError) throw new Error(mcpMocks.voiceLanguageSaveError);
        const body = JSON.parse(String(options.body)) as Record<string, unknown>;
        mcpMocks.voiceLanguageSaves.push(body);
        return { ...body, saved: true, catalog: mcpMocks.voiceLanguageSettings.catalog };
      }
      return mcpMocks.voiceLanguageSettings;
    }
    if (options?.method === "PUT" && path.endsWith("/agent-config")) {
      if (mcpMocks.saveConfigError) throw new Error(mcpMocks.saveConfigError);
      const body = JSON.parse(String(options.body)) as Record<string, unknown>;
      mcpMocks.agentConfigSaves.push(body);
      mcpMocks.agentConfig = { ...mcpMocks.agentConfig, ...body };
      return {
        config: {
          mode: body.mode || "cascaded",
          assistantName: body.assistantName,
          wakeAliases: body.wakeAliases,
          audioFocusEnabled: body.audioFocusEnabled,
          embeddingBaseUrl: body.embeddingBaseUrl,
          embeddingModel: body.embeddingModel,
          embeddingDim: body.embeddingDim,
          elevenLabsRagSyncEnabled: body.elevenLabsRagSyncEnabled,
          elevenLabsAgentSkillsSyncEnabled: body.elevenLabsAgentSkillsSyncEnabled,
        },
      };
    }
    if (path.endsWith("/agent-config")) return { config: mcpMocks.agentConfig };
    if (options?.method === "PUT" && path.includes("/mcp-servers/")) {
      mcpMocks.updates.push({ path, options });
      const serverId = path.split("/").pop();
      const body = JSON.parse(String(options.body)) as { allowedTools: string[] };
      mcpMocks.servers = mcpMocks.servers.map((server) =>
        server.id === serverId ? { ...server, allowedTools: body.allowedTools } : server
      );
      return {};
    }
    if (path.endsWith("/mcp-servers")) return { servers: mcpMocks.servers };
    if (path.endsWith("/audit-logs")) return { logs: [] };
    if (path.includes("/tts-voices")) {
      mcpMocks.voiceDiscoveryRequests.push(path);
      if (path.includes("provider=elevenlabs")) {
        return {
          voices: ["ashraf-voice", "english-hosted-voice", "jessica-voice"],
          voiceOptions: [
            { id: "ashraf-voice", name: "Ashraf", language: "ms" },
            { id: "english-hosted-voice", name: "English Voice", language: "en" },
            { id: "jessica-voice", name: "Jessica", language: "zh" },
          ],
          supported: true,
        };
      }
      return { voices: [], supported: false };
    }
    if (path.endsWith("/stt-models")) return { models: [], supported: false };
    return {};
  },
}));

vi.mock("@/lib/rag-upload", () => ({
  uploadRAGDocument: (...args: unknown[]) => mcpMocks.upload(...args),
}));

import AdminPage from "@/app/admin/page";

describe("admin form autofill settings", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mcpMocks.servers = [];
    mcpMocks.updates = [];
    mcpMocks.agentConfigSaves = [];
    mcpMocks.voiceLanguageSaves = [];
    mcpMocks.voiceDiscoveryRequests = [];
    mcpMocks.voiceLanguageSettings = {
      languages: [
        {
          code: "en",
          name: "English",
          voice: "af_heart",
          elevenLabsVoice: "",
        },
      ],
      defaultLanguage: "en",
      saved: true,
      catalog: [],
    };
    mcpMocks.agentConfig = {};
    mcpMocks.connectionTests = [];
    mcpMocks.connectionError = "";
    mcpMocks.saveConfigError = "";
    mcpMocks.voiceLanguageSaveError = "";
    mcpMocks.hostedDefaultLanguage = "";
    mcpMocks.hostedLanguagePresets = [
      { code: "ms", elevenLabsVoice: "ashraf-voice", greeting: "Hai dari hosted" },
      { code: "unknown" },
    ];
    mcpMocks.hostedLanguageError = "";
    mcpMocks.documents = [];
    mcpMocks.hostedDocuments = [];
    mcpMocks.hostedUploads = [];
    mcpMocks.hostedUploadCalls = [];
    mcpMocks.hostedUploadRetries = [];
    mcpMocks.hostedUploadStatus = "ready";
    mcpMocks.hostedUploadError = "";
    mcpMocks.hostedImportCalls = [];
    mcpMocks.hostedSyncCalls = 0;
    mcpMocks.hostedSyncError = "";
    mcpMocks.documentSyncCalls = [];
    mcpMocks.documentSyncStatus = "synced";
    mcpMocks.documentReindexCalls = [];
    mcpMocks.upload.mockReset();
  });

  afterEach(async () => {
    if (root) {
      await act(async () => root.unmount());
    }
    container?.remove();
    vi.unstubAllGlobals();
  });

  it("renders empty Add User and Register MCP inputs with explicit autocomplete settings", async () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => {
      root.render(createElement(AdminPage));
    });

    const userForm = container.querySelector("form");
    expect(userForm?.getAttribute("autocomplete")).toBe("off");

    const userEmail = userForm?.querySelector<HTMLInputElement>('input[name="new-user-email"]');
    const userPassword = userForm?.querySelector<HTMLInputElement>('input[name="new-user-password"]');
    expect(userEmail?.value).toBe("");
    expect(userEmail?.getAttribute("autocomplete")).toBe("off");
    expect(userPassword?.value).toBe("");
    expect(userPassword?.getAttribute("autocomplete")).toBe("new-password");

    const mcpTab = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("MCP Servers")
    );
    expect(mcpTab).toBeDefined();
    await act(async () => {
      mcpTab?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const mcpForm = container.querySelector("form");
    expect(mcpForm?.getAttribute("autocomplete")).toBe("off");

    const serverName = mcpForm?.querySelector<HTMLInputElement>('input[name="mcp-server-name"]');
    const serverUrl = mcpForm?.querySelector<HTMLInputElement>('input[name="mcp-server-url"]');
    const bearerToken = mcpForm?.querySelector<HTMLInputElement>('input[name="mcp-bearer-token"]');
    expect(serverName?.value).toBe("");
    expect(serverName?.getAttribute("autocomplete")).toBe("off");
    expect(serverUrl?.value).toBe("");
    expect(serverUrl?.getAttribute("autocomplete")).toBe("off");
    expect(bearerToken?.value).toBe("");
    expect(bearerToken?.getAttribute("autocomplete")).toBe("new-password");
  });

  it("offers JPEG and PNG assistant avatar uploads in AI Agent settings", async () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => root.render(createElement(AdminPage)));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    const agentTab = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("AI Agent")
    );
    await act(async () => agentTab?.click());

    const avatarInput = container.querySelector<HTMLInputElement>("#assistant-avatar-file");
    expect(avatarInput?.accept).toContain("image/jpeg");
    expect(avatarInput?.accept).toContain("image/png");
    expect(container.textContent).toContain("Assistant Avatar");
    expect(Array.from(container.querySelectorAll("button")).some((button) =>
      button.textContent?.trim() === "Upload avatar"
    )).toBe(true);
  });

  it("explains disabled per-document sync policy", async () => {
    mcpMocks.agentConfig = {
      mode: "elevenlabs_agent",
      elevenLabsRagSyncEnabled: false,
      elevenLabsAgentSkillsSyncEnabled: true,
    };
    mcpMocks.documents = [{
      id: "doc-1",
      title: "Support policy",
      filename: "support.pdf",
      status: "ready",
      chunkCount: 2,
      elevenLabsSyncStatus: "failed",
      elevenLabsSyncError: "Provider unavailable.",
    }];
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => root.render(createElement(AdminPage)));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    const ragTab = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("RAG Knowledge")
    );
    await act(async () => ragTab?.click());

    const syncButton = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.trim() === "Sync / retry"
    );
    expect(syncButton?.disabled).toBe(true);
    expect(container.textContent).toContain("Enable and save in AI Agent settings");
    expect(container.textContent).toContain("Application sync disabled");
    expect(mcpMocks.documentSyncCalls).toHaveLength(0);
  });

  it.each(["synced", "indexing", "failed"] as const)("syncs one ready document and refreshes the %s status", async (status) => {
    mcpMocks.agentConfig = { mode: "elevenlabs_agent", elevenLabsRagSyncEnabled: true };
    mcpMocks.documents = [{
      id: "doc-2",
      title: "Operations policy",
      filename: "operations.pdf",
      status: "ready",
      chunkCount: 1,
      elevenLabsSyncStatus: "not_synced",
    }];
    mcpMocks.documentSyncStatus = status;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(AdminPage)));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("RAG Knowledge"))
        ?.click();
    });
    const syncButton = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.trim() === "Sync / retry"
    );
    await act(async () => syncButton?.click());
    expect(mcpMocks.documentSyncCalls).toEqual(["doc-2"]);
    expect(container.textContent).toContain(status);
  });

  it("imports selected hosted documents, retries failed indexing, and shows already-imported actions", async () => {
    mcpMocks.agentConfig = { mode: "elevenlabs_agent", elevenLabsAgentId: "agent_fixture" };
    mcpMocks.hostedDocuments = [
      {
        id: "hosted-new",
        name: "New hosted policy",
        type: "text",
        imported: false,
        localHasExtractedText: false,
      },
      {
        id: "hosted-failed",
        name: "Failed hosted policy",
        type: "text",
        imported: true,
        localDocumentId: "local-failed",
        localStatus: "failed",
        localHasExtractedText: true,
      },
      {
        id: "hosted-existing",
        name: "Existing hosted policy",
        type: "text",
        imported: true,
        localDocumentId: "local-existing",
        localStatus: "ready",
        localHasExtractedText: true,
      },
    ];
    mcpMocks.documents = [
      {
        id: "local-failed",
        title: "Failed hosted policy",
        filename: "failed.txt",
        status: "failed",
        hasExtractedText: true,
        chunkCount: 0,
      },
      {
        id: "local-existing",
        title: "Existing hosted policy",
        filename: "existing.txt",
        status: "ready",
        hasExtractedText: true,
        chunkCount: 1,
      },
    ];
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(AdminPage)));
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("RAG Knowledge"))
        ?.click();
    });

    expect(container.textContent).toContain("Already imported · ready");
    expect(Array.from(container.querySelectorAll("button")).some((button) =>
      button.textContent?.trim() === "Re-import snapshot"
    )).toBe(true);

    const newDocumentCheckbox = container.querySelector<HTMLInputElement>(
      'input[aria-label="Select hosted document New hosted policy"]'
    );
    await act(async () => newDocumentCheckbox?.click());
    const importButton = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.trim() === "Import / refresh selected"
    );
    await act(async () => importButton?.click());
    expect(mcpMocks.hostedImportCalls).toEqual(["hosted-new"]);
    expect(container.textContent).toContain("New hosted policy");
    expect(container.textContent).toContain("Already imported · ready");

    const retryButton = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.trim() === "Retry indexing"
    );
    await act(async () => retryButton?.click());
    expect(mcpMocks.documentReindexCalls).toEqual(["local-failed"]);
    expect(container.textContent).toContain("Already imported · ready");
    expect(Array.from(container.querySelectorAll("button")).some((button) =>
      button.textContent?.trim() === "Re-import snapshot"
    )).toBe(true);
  });

  it("offers original downloads only for hosted files and displays download errors", async () => {
    mcpMocks.agentConfig = { mode: "elevenlabs_agent", elevenLabsAgentId: "agent_fixture" };
    mcpMocks.hostedDocuments = [
      { id: "hosted-file", name: "Hosted policy", type: "file", imported: false, localHasExtractedText: false },
      { id: "hosted-text", name: "Hosted text", type: "text", imported: false, localHasExtractedText: false },
      { id: "hosted-url", name: "Hosted URL", type: "url", imported: false, localHasExtractedText: false },
    ];
    const downloadFetch = vi.fn(async () => ({
      ok: false,
      json: async () => ({ error: "The hosted source file is unavailable." }),
    }));
    vi.stubGlobal("fetch", downloadFetch);

    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(AdminPage)));
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("RAG Knowledge"))
        ?.click();
    });

    const downloadButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Download original",
    );
    expect(downloadButton).toBeDefined();
    expect(container.textContent).toContain("Original file unavailable");
    await act(async () => downloadButton?.click());

    expect(downloadFetch).toHaveBeenCalledWith(
      "/api/v1/admin/hosted-documents/hosted-file/download",
      expect.objectContaining({ credentials: "same-origin", cache: "no-store" }),
    );
    expect(container.textContent).toContain("The hosted source file is unavailable.");
  });

  it("uploads directly to ElevenLabs when application RAG sync is disabled", async () => {
    mcpMocks.agentConfig = {
      mode: "elevenlabs_agent",
      elevenLabsAgentId: "agent_fixture",
      elevenLabsRagSyncEnabled: false,
    };
    mcpMocks.hostedUploadStatus = "indexing";
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(AdminPage)));
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("RAG Knowledge"))
        ?.click();
    });

    expect(container.textContent).toContain("Direct uploads remain hosted when application RAG synchronization is disabled");
    const input = container.querySelector<HTMLInputElement>(
      'input[aria-label="Upload file directly to hosted Knowledge Base"]',
    );
    expect(input).not.toBeNull();
    const file = new File(["hosted policy"], "guide.txt", { type: "text/plain" });
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    await act(async () => input?.dispatchEvent(new Event("change", { bubbles: true })));
    const submit = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.trim() === "Upload to hosted agent");
    await act(async () => submit?.click());

    expect(mcpMocks.hostedUploadCalls).toEqual(["guide.txt"]);
    expect(mcpMocks.hostedUploads[0]).toMatchObject({ status: "indexing", filename: "guide.txt" });
    expect(container.textContent).toContain("ElevenLabs indexing is in progress.");
    expect(container.textContent).toContain("Indexing");
    expect(mcpMocks.documents).toHaveLength(0);
  });

  it("offers retry only for hosted uploads with a known provider ID", async () => {
    mcpMocks.agentConfig = { mode: "elevenlabs_agent", elevenLabsAgentId: "agent_fixture" };
    mcpMocks.hostedUploads = [
      {
        id: "known-upload",
        providerDocumentId: "provider-file",
        name: "Known file",
        filename: "known.txt",
        status: "failed",
        errorMessage: "Attachment verification failed.",
      },
      {
        id: "uncertain-upload",
        name: "Uncertain file",
        filename: "uncertain.txt",
        status: "reconciliation_pending",
        errorMessage: "Provider outcome is uncertain.",
      },
    ];
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(AdminPage)));
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("RAG Knowledge"))
        ?.click();
    });

    const retryButtons = Array.from(container.querySelectorAll("button"))
      .filter((button) => button.textContent?.trim() === "Retry hosted upload");
    expect(retryButtons).toHaveLength(1);
    expect(container.textContent).toContain("Attachment verification failed.");
    expect(container.textContent).toContain("Check ElevenLabs before submitting this file again");
    await act(async () => retryButtons[0].click());
    expect(mcpMocks.hostedUploadRetries).toEqual(["known-upload"]);
    expect(container.textContent).toContain("Hosted upload is ready.");
  });

  it("shows upload and processing progress, then clears it and preserves the error notice on failure", async () => {
    let reportProgress!: (progress: {
      uploadPercentage?: number;
      phase?: string;
      processingPercentage?: number;
    }) => void;
    let failUpload!: (error: Error) => void;
    mcpMocks.upload.mockImplementation((_path: string, _formData: FormData, onProgress: typeof reportProgress) => {
      reportProgress = onProgress;
      return new Promise((_resolve, reject) => {
        failUpload = reject;
      });
    });

    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(AdminPage)));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("RAG Knowledge"))
        ?.click();
    });

    const file = new File(["policy"], "new-policy.txt", { type: "text/plain" });
    const input = container.querySelector<HTMLInputElement>('input[type="file"][multiple]');
    expect(input).not.toBeNull();
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    await act(async () => input?.dispatchEvent(new Event("change", { bubbles: true })));
    await act(async () => reportProgress({ uploadPercentage: 42 }));
    expect(container.textContent).toContain("new-policy.txt");
    expect(container.textContent).toContain("Upload 42%");

    await act(async () => reportProgress({ phase: "embedding", processingPercentage: 45 }));
    expect(container.textContent).toContain("Processing Embedding 45%");
    await act(async () => failUpload(new Error("Upload network error")));
    expect(container.textContent).toContain("Upload network error");
    expect(container.textContent).not.toContain("Processing Embedding 45%");
  });

  it("shows replacement upload and processing progress", async () => {
    mcpMocks.documents = [{
      id: "failed-doc",
      title: "Failed policy",
      filename: "failed.pdf",
      status: "failed",
      chunkCount: 0,
    }];
    let reportProgress!: (progress: {
      uploadPercentage?: number;
      phase?: string;
      processingPercentage?: number;
    }) => void;
    let finishUpload!: (result: { document: Record<string, unknown> }) => void;
    mcpMocks.upload.mockImplementation((_path: string, _formData: FormData, onProgress: typeof reportProgress) => {
      reportProgress = onProgress;
      return new Promise((resolve) => {
        finishUpload = resolve;
      });
    });

    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(AdminPage)));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("RAG Knowledge"))
        ?.click();
    });

    const file = new File(["replacement"], "corrected.pdf", { type: "application/pdf" });
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Replace failed PDF Failed policy"]');
    expect(input).not.toBeNull();
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    await act(async () => input?.dispatchEvent(new Event("change", { bubbles: true })));
    await act(async () => reportProgress({ uploadPercentage: 73 }));
    await act(async () => reportProgress({ phase: "chunking", processingPercentage: 25 }));
    expect(container.textContent).toContain("corrected.pdf");
    expect(container.textContent).toContain("Upload 73%");
    expect(container.textContent).toContain("Processing Chunking 25%");

    await act(async () => finishUpload({
      document: { ...mcpMocks.documents[0], filename: "corrected.pdf", status: "ready" },
    }));
    expect(container.textContent).not.toContain("Processing Chunking 25%");
    expect(container.textContent).toContain("Replacement PDF processed and indexed.");
  });

  it("offers indexing retry only when failed documents have retained text", async () => {
    mcpMocks.documents = [
      {
        id: "retry-doc", title: "Retry policy", filename: "retry.txt", status: "failed",
        chunkCount: 0, hasExtractedText: true,
      },
      {
        id: "legacy-doc", title: "Legacy policy", filename: "legacy.txt", status: "failed",
        chunkCount: 0, hasExtractedText: false,
      },
    ];
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(AdminPage)));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    await act(async () => {
      Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("RAG Knowledge"))
        ?.click();
    });

    expect(container.textContent).toContain("No extracted text was retained. Upload this source again");
    const retry = Array.from(container.querySelectorAll("button"))
      .find((button) => button.textContent?.includes("Retry indexing"));
    expect(retry).toBeDefined();
    await act(async () => retry?.click());
    expect(mcpMocks.documentReindexCalls).toEqual(["retry-doc"]);
    expect(container.textContent).toContain("Document indexing completed.");
  });

  it("renders Audio Focus enabled by default in AI Agent settings", async () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => {
      root.render(createElement(AdminPage));
    });

    const agentTab = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("AI Agent")
    );
    await act(async () => {
      agentTab?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(container.textContent).toContain("Audio Focus");
    const audioFocusCheckbox = Array.from(container.querySelectorAll<HTMLInputElement>("input[type='checkbox']"))
      .find((input) => input.closest("label")?.textContent?.includes("Audio Focus"));
    expect(audioFocusCheckbox?.checked).toBe(true);

    const assistantNameInput = container.querySelector<HTMLInputElement>(
      'input[name="assistant-name"]'
    );
    const wakeAliasesInput = container.querySelector<HTMLInputElement>(
      'input[name="wake-aliases"]'
    );
    expect(assistantNameInput?.value).toBe("Aegis");
    expect(assistantNameInput?.getAttribute("autocomplete")).toBe("off");
    expect(wakeAliasesInput?.value).toBe("");
    expect(wakeAliasesInput?.getAttribute("autocomplete")).toBe("off");
  });

  it("submits English and Chinese assistantName and wakeAliases from AI Agent settings", async () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => {
      root.render(createElement(AdminPage));
    });

    const agentTab = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("AI Agent")
    );
    await act(async () => {
      agentTab?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const assistantNameInput = container.querySelector<HTMLInputElement>(
      'input[name="assistant-name"]'
    );
    const wakeAliasesInput = container.querySelector<HTMLInputElement>(
      'input[name="wake-aliases"]'
    );
    expect(assistantNameInput).toBeDefined();
    expect(wakeAliasesInput).toBeDefined();

    const setNativeValue = (input: HTMLInputElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };

    await act(async () => {
      setNativeValue(assistantNameInput!, "Jarvis");
      setNativeValue(wakeAliasesInput!, "小智， Aegis, 阿智");
    });

    const agentForm = assistantNameInput!.closest("form");
    await act(async () => {
      agentForm?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(mcpMocks.agentConfigSaves).toHaveLength(1);
    expect(mcpMocks.agentConfigSaves[0]).toMatchObject({
      assistantName: "Jarvis",
      wakeAliases: ["小智", "Aegis", "阿智"],
    });
  });

  it("hides OpenAI-compatible speech settings when ElevenLabs is selected", async () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => {
      root.render(createElement(AdminPage));
    });

    const agentTab = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("AI Agent")
    );
    await act(async () => {
      agentTab?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const providerSelect = Array.from(container.querySelectorAll("select")).find((select) =>
      Array.from(select.options).some((option) => option.text.includes("ElevenLabs STT + TTS"))
    );
    expect(providerSelect).toBeDefined();
    expect(container.textContent).toContain("STT Base URL");
    expect(container.textContent).toContain("TTS Base URL");

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLSelectElement.prototype,
        "value"
      )?.set;
      setter?.call(providerSelect, "elevenlabs");
      providerSelect?.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(container.textContent).not.toContain("STT Base URL");
    expect(container.textContent).not.toContain("TTS Base URL");
    expect(container.textContent).toContain("ElevenLabs API Key");
    expect(container.textContent).toContain("ElevenLabs STT Model");
    expect(container.textContent).toContain("LLM Base URL");
    expect(container.querySelector('[aria-label="ElevenLabs voice for English"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Voice for English"]')).toBeNull();
    expect(container.textContent).not.toContain("Existing provider voice");
  });

  it("saves hosted mode without a local default voice and preserves hidden settings", async () => {
    mcpMocks.agentConfig = {
      mode: "cascaded", speechProvider: "elevenlabs", elevenLabsAgentId: "agent_fixture",
      elevenLabsApiKeyPreview: "*****cret", llmBaseUrl: "https://llm.example/v1",
      apiKeyPreview: "*****vider", embeddingBaseUrl: "https://embed.example/v1",
      embeddingModel: "embed-model", llmModel: "retained-model", systemInstructions: "Retained backend prompt",
    };
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(AdminPage)));
    const agentTab = Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes("AI Agent"));
    await act(async () => agentTab?.click());
    const mode = container.querySelector<HTMLSelectElement>("#pipeline-mode");
    await act(async () => {
      mode!.value = "elevenlabs_agent";
      mode!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.querySelector<HTMLInputElement>("#elevenlabs-api-key")?.value).toBe("");
    expect(container.querySelector<HTMLInputElement>("#elevenlabs-agent-id")?.value).toBe("agent_fixture");
    expect(container.querySelector<HTMLInputElement>("#embedding-base-url")?.value).toBe("https://embed.example/v1");
    expect(container.querySelector<HTMLInputElement>("#embedding-model")?.value).toBe("embed-model");
    expect(container.querySelector<HTMLInputElement>("#provider-api-key")?.value).toBe("");
    expect(container.querySelector("fieldset")?.disabled).toBe(true);
    const instructions = container.querySelector<HTMLTextAreaElement>("#system-instructions");
    expect(instructions?.disabled).toBe(false);
    expect(instructions?.value).toBe("Retained backend prompt");

    const setInputValue = (input: HTMLInputElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const embeddingBaseURL = container.querySelector<HTMLInputElement>("#embedding-base-url")!;
    const embeddingModel = container.querySelector<HTMLInputElement>("#embedding-model")!;
    const providerKey = container.querySelector<HTMLInputElement>("#provider-api-key")!;
    expect(embeddingBaseURL.disabled).toBe(false);
    expect(embeddingModel.disabled).toBe(false);
    expect(providerKey.disabled).toBe(false);
    await act(async () => {
      setInputValue(embeddingBaseURL, "http://host.docker.internal:11434/v1");
      setInputValue(embeddingModel, "nomic-embed-text");
      setInputValue(providerKey, "ollama");
    });

    await act(async () => container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(mcpMocks.agentConfigSaves[0]).toMatchObject({
      mode: "elevenlabs_agent", elevenLabsAgentId: "agent_fixture", elevenLabsApiKey: "",
      apiKey: "ollama", embeddingBaseUrl: "http://host.docker.internal:11434/v1", embeddingModel: "nomic-embed-text",
      speechProvider: "elevenlabs", llmModel: "retained-model",
      llmBaseUrl: "https://llm.example/v1", systemInstructions: "Retained backend prompt",
    });
    expect(embeddingBaseURL.value).toBe("http://host.docker.internal:11434/v1");
    expect(embeddingModel.value).toBe("nomic-embed-text");
    expect(providerKey.value).toBe("");
    expect(container.textContent).toContain("dashboard owns the LLM");
    expect(container.textContent).toContain("independently optional and enabled by default");
    expect(container.textContent).toContain("supported workflow and server-side tools");
    expect(container.textContent).toContain("cause side effects");
    const ragTab = Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes("RAG Knowledge"));
    await act(async () => ragTab?.click());
    expect(container.textContent).toContain("Ready local documents sync additively");
    expect(container.textContent).toContain("dashboard-managed documents are preserved");
  });

  it("explains saved voice-language settings and points to hosted retry after sync failure", async () => {
    mcpMocks.agentConfig = { mode: "elevenlabs_agent", elevenLabsAgentId: "agent_fixture" };
    mcpMocks.voiceLanguageSaveError =
      'Voice languages were saved locally, but hosted language synchronization failed: provider unavailable. Use the "Sync / retry hosted agent" button on the RAG Knowledge tab to retry.';
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(AdminPage)));

    const agentTab = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("AI Agent")
    );
    await act(async () => agentTab?.click());
    expect(container.textContent).toContain("saving syncs assigned ElevenLabs voices and optional greetings");
    const saveButton = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Save Voice Languages")
    );
    await act(async () => saveButton?.click());

    expect(container.textContent).toContain("Voice languages were saved locally");
    expect(container.textContent).toContain("hosted language synchronization failed");
    expect(container.textContent).toContain("Sync / retry hosted agent");

    const ragTab = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("RAG Knowledge")
    );
    await act(async () => ragTab?.click());
    const retryButton = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Sync / retry hosted agent")
    );
    expect(retryButton).toBeDefined();
    await act(async () => retryButton?.click());
    expect(mcpMocks.hostedSyncCalls).toBe(1);
  });

  it("imports hosted voices into the draft in hosted mode while preserving local settings", async () => {
    mcpMocks.agentConfig = {
      mode: "elevenlabs_agent",
      elevenLabsAgentId: "agent_fixture",
      speechProvider: "local",
    };
    mcpMocks.voiceLanguageSettings = {
      languages: [
        {
          code: "en",
          name: "English",
          voice: "alloy",
          elevenLabsVoice: "",
          greeting: "Saved greeting",
        },
        {
          code: "zh",
          name: "Mandarin Chinese",
          voice: "local-zh",
          elevenLabsVoice: "",
          greeting: "Saved Chinese greeting",
        },
      ],
      defaultLanguage: "en",
      saved: true,
      catalog: [
        { code: "en", name: "English", script: "latin" },
        { code: "ms", name: "Malay", script: "latin" },
        { code: "zh", name: "Mandarin Chinese", script: "han" },
      ],
    };
    mcpMocks.hostedLanguagePresets = [
      { code: "ms", elevenLabsVoice: "ashraf-voice", greeting: "Hai dari hosted" },
      { code: "unknown" },
      { code: "zh", elevenLabsVoice: "jessica-voice", greeting: "你好，Hosted" },
      { code: "en", elevenLabsVoice: "english-hosted-voice", greeting: "Hello from hosted" },
      { code: "ms", elevenLabsVoice: "duplicate-ms" },
    ];
    mcpMocks.hostedDefaultLanguage = "zh";
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(AdminPage)));

    const agentTab = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("AI Agent")
    );
    await act(async () => agentTab?.click());

    const englishGreeting = container.querySelector<HTMLTextAreaElement>(
      '[aria-label="Opening greeting for English"]'
    );
    const setTextareaValue = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype,
      "value"
    )?.set;
    await act(async () => {
      setTextareaValue?.call(englishGreeting, "Unsaved greeting");
      englishGreeting?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const syncButton = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Sync languages from ElevenLabs")
    );
    expect(syncButton).toBeDefined();
    await act(async () => syncButton?.click());

    expect(container.querySelector('[aria-label="Opening greeting for Malay"]')).not.toBeNull();
    expect(container.querySelector<HTMLSelectElement>(
      '[aria-label="ElevenLabs voice for Malay"]'
    )?.value).toBe("ashraf-voice");
    expect(container.querySelector<HTMLSelectElement>(
      '[aria-label="ElevenLabs voice for English"]'
    )?.value).toBe("english-hosted-voice");
    expect(container.querySelector<HTMLSelectElement>(
      '[aria-label="ElevenLabs voice for Mandarin Chinese"]'
    )?.value).toBe("jessica-voice");
    expect(container.querySelector<HTMLSelectElement>(
      '[aria-label="ElevenLabs voice for Malay"]'
    )?.selectedOptions[0].textContent).toContain("Ashraf");
    expect(container.querySelector<HTMLSelectElement>(
      '[aria-label="ElevenLabs voice for English"]'
    )?.selectedOptions[0].textContent).toContain("English Voice");
    expect(mcpMocks.voiceDiscoveryRequests).toContain(
      "/api/v1/admin/tts-voices?provider=elevenlabs"
    );
    expect(container.querySelector('[aria-label="Voice for English"]')).toBeNull();
    expect(container.querySelector<HTMLTextAreaElement>(
      '[aria-label="Opening greeting for Malay"]'
    )?.value).toBe("Hai dari hosted");
    expect(container.querySelector<HTMLTextAreaElement>(
      '[aria-label="Opening greeting for English"]'
    )?.value).toBe("Hello from hosted");
    expect(container.querySelector<HTMLTextAreaElement>(
      '[aria-label="Opening greeting for Mandarin Chinese"]'
    )?.value).toBe("你好，Hosted");
    const defaultLanguageRadios = container.querySelectorAll<HTMLInputElement>(
      'input[name="defaultVoiceLanguage"]'
    );
    expect(defaultLanguageRadios[0].checked).toBe(false);
    expect(defaultLanguageRadios[1].checked).toBe(true);
    expect(mcpMocks.voiceLanguageSaves).toHaveLength(0);
    expect(container.textContent).toContain("Added Malay");
    expect(container.textContent).toContain("Updated ElevenLabs voices for Mandarin Chinese, English.");
    expect(container.textContent).toContain("Updated opening greetings for Mandarin Chinese, English.");
    expect(container.textContent).toContain("Default language set to Mandarin Chinese.");
    expect(container.textContent).toContain("Unsupported hosted preset codes skipped: unknown");

    const saveButton = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Save Voice Languages")
    );
    await act(async () => saveButton?.click());
    expect(mcpMocks.voiceLanguageSaves).toHaveLength(1);
    expect(mcpMocks.voiceLanguageSaves[0]).toMatchObject({
      defaultLanguage: "zh",
      languages: [
        {
          code: "en",
          voice: "alloy",
          elevenLabsVoice: "english-hosted-voice",
          greeting: "Hello from hosted",
        },
        {
          code: "zh",
          voice: "local-zh",
          elevenLabsVoice: "jessica-voice",
          greeting: "你好，Hosted",
        },
        {
          code: "ms",
          voice: "",
          elevenLabsVoice: "ashraf-voice",
          greeting: "Hai dari hosted",
        },
      ],
    });
  });

  it("reports when hosted presets have no new catalog languages", async () => {
    mcpMocks.agentConfig = { mode: "elevenlabs_agent", elevenLabsAgentId: "agent_fixture" };
    mcpMocks.voiceLanguageSettings = {
      languages: [{ code: "en", name: "English", voice: "af_heart", elevenLabsVoice: "" }],
      defaultLanguage: "en",
      saved: true,
      catalog: [{ code: "en", name: "English", script: "latin" }],
    };
    mcpMocks.hostedLanguagePresets = [{ code: "en" }];
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(AdminPage)));
    const agentTab = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("AI Agent")
    );
    await act(async () => agentTab?.click());
    const syncButton = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Sync languages from ElevenLabs")
    );
    await act(async () => syncButton?.click());

    expect(container.textContent).toContain("No hosted languages, voice assignments, or greetings needed updating.");
    expect(mcpMocks.voiceLanguageSaves).toHaveLength(0);
  });

  it("keeps the language draft unchanged when hosted preset retrieval fails", async () => {
    mcpMocks.agentConfig = { mode: "elevenlabs_agent", elevenLabsAgentId: "agent_fixture" };
    mcpMocks.voiceLanguageSettings = {
      languages: [{ code: "en", name: "English", voice: "af_heart", elevenLabsVoice: "" }],
      defaultLanguage: "en",
      saved: true,
      catalog: [
        { code: "en", name: "English", script: "latin" },
        { code: "ms", name: "Malay", script: "latin" },
      ],
    };
    mcpMocks.hostedLanguageError = "Hosted provider unavailable.";
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(AdminPage)));
    const agentTab = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("AI Agent")
    );
    await act(async () => agentTab?.click());
    const syncButton = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Sync languages from ElevenLabs")
    );
    await act(async () => syncButton?.click());

    expect(container.textContent).toContain("Hosted provider unavailable.");
    expect(container.querySelector('[aria-label="Opening greeting for Malay"]')).toBeNull();
    expect(mcpMocks.voiceLanguageSaves).toHaveLength(0);
  });

  it("saves optional per-language greetings and explains English fallback", async () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(AdminPage)));

    const agentTab = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("AI Agent")
    );
    await act(async () => agentTab?.click());

    const greeting = container.querySelector<HTMLTextAreaElement>(
      '[aria-label="Opening greeting for English"]'
    );
    expect(greeting).not.toBeNull();
    expect(container.textContent).toContain("default-language greeting, then English");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        "value"
      )?.set;
      setter?.call(greeting, "Hello, welcome!");
      greeting?.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const saveButton = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("Save Voice Languages")
    );
    await act(async () => saveButton?.click());

    expect(mcpMocks.voiceLanguageSaves[0]?.languages).toEqual([
      expect.objectContaining({ code: "en", greeting: "Hello, welcome!" }),
    ]);
  });

  it.each([
    { rag: false, skills: true },
    { rag: true, skills: false },
    { rag: false, skills: false },
  ])("submits independent hosted policies including explicit false: %j", async ({ rag, skills }) => {
    mcpMocks.agentConfig = { mode: "elevenlabs_agent", elevenLabsAgentId: "agent_fixture" };
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(AdminPage)));
    const agentTab = Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes("AI Agent"));
    await act(async () => agentTab?.click());
    const ragToggle = container.querySelector<HTMLInputElement>("#hosted-rag-sync")!;
    const skillsToggle = container.querySelector<HTMLInputElement>("#hosted-skills-sync")!;
    expect(ragToggle.checked).toBe(true);
    expect(skillsToggle.checked).toBe(true);
    if (!rag) await act(async () => ragToggle.click());
    if (!skills) await act(async () => skillsToggle.click());
    expect(ragToggle.checked).toBe(rag);
    expect(skillsToggle.checked).toBe(skills);
    expect(container.textContent).toContain("Local pgvector documents and dashboard-managed knowledge remain unchanged");
    expect(container.textContent).toContain("Local skills and unrelated dashboard-managed configuration remain unchanged");
    await act(async () => container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(mcpMocks.agentConfigSaves[0]).toMatchObject({
      elevenLabsRagSyncEnabled: rag,
      elevenLabsAgentSkillsSyncEnabled: skills,
    });
  });

  it("shows per-document hosted sync states and surfaces retry errors", async () => {
    mcpMocks.agentConfig = { mode: "elevenlabs_agent", elevenLabsAgentId: "agent_fixture" };
    mcpMocks.documents = [
      { id: "doc-synced", title: "Synced", filename: "synced.txt", status: "ready", chunkCount: 1, elevenLabsSyncStatus: "synced" },
      { id: "doc-indexing", title: "Indexing", filename: "indexing.txt", status: "ready", chunkCount: 1, elevenLabsSyncStatus: "indexing" },
      { id: "doc-failed", title: "Failed", filename: "failed.txt", status: "ready", chunkCount: 1, elevenLabsSyncStatus: "failed", elevenLabsSyncError: "Provider unavailable." },
      { id: "doc-not-synced", title: "Not synced", filename: "local.txt", status: "ready", chunkCount: 1, elevenLabsSyncStatus: "not_synced" },
    ];
    mcpMocks.hostedSyncError = "Hosted synchronization failed safely.";
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(AdminPage)));
    const ragTab = Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes("RAG Knowledge"));
    await act(async () => ragTab?.click());

    for (const status of ["synced", "indexing", "failed", "not_synced", "Provider unavailable."]) {
      expect(container.textContent).toContain(status);
    }
    const retryButton = Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes("Sync / retry hosted agent"));
    expect(retryButton).toBeDefined();
    await act(async () => retryButton?.click());
    expect(mcpMocks.hostedSyncCalls).toBe(1);
    expect(container.textContent).toContain("Hosted synchronization failed safely.");
  });

  it.each([
    { rag: true, skills: true },
    { rag: false, skills: true },
    { rag: true, skills: false },
    { rag: false, skills: false },
  ])("reports saved hosted domain status without treating disabled sync as failed: %j", async ({ rag, skills }) => {
    mcpMocks.agentConfig = {
      mode: "elevenlabs_agent", elevenLabsAgentId: "agent_fixture",
      elevenLabsRagSyncEnabled: rag, elevenLabsAgentSkillsSyncEnabled: skills,
    };
    mcpMocks.documents = [{
      id: "historical", title: "Local document", filename: "local.txt", status: "ready", chunkCount: 1,
      elevenLabsSyncStatus: "failed", elevenLabsSyncError: "Historical provider error.",
    }];
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(AdminPage)));
    const clickTab = async (label: string) => {
      const button = Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes(label));
      await act(async () => button?.click());
    };
    await clickTab("RAG Knowledge");
    expect(container.textContent).toContain(rag ? "Ready local documents sync additively" : "RAG application sync disabled");
    if (!rag) {
      expect(container.textContent).toContain("Last known hosted state: failed");
      expect(container.textContent).not.toContain("Historical provider error.");
    }
    const retry = Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes("Sync / retry hosted agent"))!;
    expect(retry.disabled).toBe(false);
    await act(async () => retry.click());
    expect(mcpMocks.hostedSyncCalls).toBe(1);
    expect(container.textContent).toContain(`RAG documents: ${rag ? "synchronized" : "application sync disabled"}`);
    expect(container.textContent).toContain(`Agent Skills: ${skills ? "synchronized" : "application sync disabled"}`);
    expect(container.textContent).toContain("Hosted base prompt and selected MCP sync completed");
    await clickTab("Agent Skills");
    expect(container.textContent).toContain(skills ? "Agent Skill application sync enabled" : "Agent Skill application sync disabled");
  });

  it("keeps status on the saved policy when an unsaved disable fails", async () => {
    mcpMocks.agentConfig = { mode: "elevenlabs_agent", elevenLabsAgentId: "agent_fixture" };
    mcpMocks.saveConfigError = "Cleanup could not be verified.";
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(AdminPage)));
    const agentTab = Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes("AI Agent"));
    await act(async () => agentTab?.click());
    await act(async () => container.querySelector<HTMLInputElement>("#hosted-rag-sync")!.click());
    await act(async () => container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(container.textContent).toContain("Cleanup could not be verified.");
    const ragTab = Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes("RAG Knowledge"));
    await act(async () => ragTab?.click());
    expect(container.textContent).toContain("Ready local documents sync additively");
    expect(container.textContent).not.toContain("RAG application sync disabled");
  });

  it("tests an unsaved hosted candidate and shows safe errors without saving", async () => {
    mcpMocks.agentConfig = { mode: "elevenlabs_agent", elevenLabsAgentId: "candidate_agent", elevenLabsApiKeyPreview: "*****cret" };
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(AdminPage)));
    const agentTab = Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes("AI Agent"));
    await act(async () => agentTab?.click());
    const testButton = Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes("Test Connection"));
    await act(async () => testButton?.click());
    expect(mcpMocks.connectionTests[0]).toEqual({ mode: "elevenlabs_agent", elevenLabsAgentId: "candidate_agent", elevenLabsApiKey: "" });
    expect(mcpMocks.agentConfigSaves).toHaveLength(0);
    expect(container.textContent).toContain("Test grounding and playback separately");
    mcpMocks.connectionError = "Enable private agent authentication.";
    await act(async () => testButton?.click());
    expect(container.textContent).toContain("Enable private agent authentication.");
    expect(container.querySelector<HTMLInputElement>("#elevenlabs-api-key")?.value).toBe("");
  });

  it("shows hosted activation errors without exposing a saved key", async () => {
    mcpMocks.agentConfig = {
      mode: "cascaded",
      elevenLabsAgentId: "candidate_agent",
      elevenLabsApiKeyPreview: "*****cret",
    };
    mcpMocks.saveConfigError = "Private agent validation failed.";
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(createElement(AdminPage)));
    const agentTab = Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes("AI Agent"));
    await act(async () => agentTab?.click());
    const mode = container.querySelector<HTMLSelectElement>("#pipeline-mode");
    await act(async () => {
      mode!.value = "elevenlabs_agent";
      mode!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(container.textContent).toContain("Private agent validation failed.");
    expect(container.querySelector<HTMLInputElement>("#elevenlabs-api-key")?.value).toBe("");
    expect(container.textContent).not.toContain("fixture-elevenlabs-secret");
    expect(mcpMocks.agentConfigSaves).toHaveLength(0);
  });

  it("hides discovered tools per server without changing server cards or allowlists", async () => {
    mcpMocks.servers = [
      {
        id: "server-one",
        name: "Search MCP",
        transport: "streamable_http",
        endpointUrl: "https://search.example/mcp",
        authHeaderPreview: "",
        enabled: true,
        allowedTools: ["web_search"],
        discoveredTools: [{ name: "web_search", description: "Search the web" }],
        timeoutMs: 10000,
      },
      {
        id: "server-two",
        name: "Data MCP",
        transport: "streamable_http",
        endpointUrl: "https://data.example/mcp",
        authHeaderPreview: "",
        enabled: true,
        allowedTools: [],
        discoveredTools: [{ name: "query_data", description: "Query records" }],
        timeoutMs: 10000,
      },
    ];

    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);

    await act(async () => {
      root.render(createElement(AdminPage));
    });

    const mcpTab = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("MCP Servers")
    );
    await act(async () => {
      mcpTab?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const searchCard = Array.from(container.querySelectorAll("h3"))
      .find((heading) => heading.textContent === "Search MCP")
      ?.closest("div.rounded-2xl");
    const dataCard = Array.from(container.querySelectorAll("h3"))
      .find((heading) => heading.textContent === "Data MCP")
      ?.closest("div.rounded-2xl");
    expect(searchCard).toBeDefined();
    expect(dataCard).toBeDefined();
    expect(searchCard?.textContent).toContain("web_search");
    expect(dataCard?.textContent).toContain("query_data");

    const hideSearch = Array.from(searchCard?.querySelectorAll("button") || []).find(
      (button) => button.textContent === "Hide Tools"
    );
    await act(async () => {
      hideSearch?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(searchCard?.textContent).toContain("Search MCP");
    expect(searchCard?.textContent).not.toContain("web_search");
    expect(dataCard?.textContent).toContain("query_data");
    expect(mcpMocks.updates).toHaveLength(0);

    const dataCheckbox = dataCard?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(dataCheckbox?.checked).toBe(false);
    await act(async () => {
      dataCheckbox?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const refreshedSearchCard = Array.from(container.querySelectorAll("h3"))
      .find((heading) => heading.textContent === "Search MCP")
      ?.closest("div.rounded-2xl");
    const refreshedDataCard = Array.from(container.querySelectorAll("h3"))
      .find((heading) => heading.textContent === "Data MCP")
      ?.closest("div.rounded-2xl");
    expect(refreshedSearchCard?.textContent).not.toContain("web_search");
    expect(refreshedSearchCard?.textContent).toContain("Show Tools");
    expect(refreshedDataCard?.textContent).toContain("query_data");
    expect(refreshedDataCard?.textContent).toContain("Hide Tools");
    expect(mcpMocks.updates).toHaveLength(1);
    expect(JSON.parse(String(mcpMocks.updates[0].options?.body))).toMatchObject({
      allowedTools: ["query_data"],
    });
  });
});
